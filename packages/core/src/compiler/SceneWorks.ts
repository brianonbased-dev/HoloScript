/**
 * SceneWorks: how one part moves another.
 *
 *   object "Centre wheel" { geometry: "gear" teeth: 70 drives: "Third pinion" }
 *   object "Line"         { geometry: "cylinder" radius: 0.0008 drives: "Drum" }
 *   object "Escape wheel" { geometry: "gear" teeth: 30 drives: "Pendulum" }
 *   object "Pendulum"     { @pendulum { length: 1 oscillating: bind(state.going) } catches: "Escape wheel" }
 *
 *   object "Count wheel"  { geometry: "gear" teeth: [1, 2, 3] }
 *   object "Latch"        { @latch { engaged: bind(state.caught) } catches: "Count wheel" }
 *   object "Pins"         { geometry: "gear" teeth: 8 drives: "Hammer" }
 *   object "Hammer"       { @lockable { locked: bind(state.held) } strikes: "Bell" }
 *
 * `drives` makes that part go, through a real link: teeth turn teeth, so nobody writes a ratio; a line
 * turns a drum, and what it hangs from comes down with it; a pin lifts a latch as it passes. `catches`
 * takes hold of that part until it lets go: a pendulum lets half a tooth past at each beat, and a latch
 * holds its wheel at a gap between two teeth. `strikes` hits that part. Parts fixed solidly together (what
 * is written inside a wheel) move as one piece, so neither drives the other.
 *
 * `teeth` is a number of equal teeth, or a list: each tooth's length compared with the others, never a size.
 * A wheel that drives, is driven or is caught needs from 5 to 1,000 of them. Any other wheel is only looked at:
 * its teeth stop no scene, and if they can't be drawn it is the plain gear it always was.
 * `beats_done` and `beats_remaining` are how many times a part has gone, and still can.
 *
 * Everything is worked out from the one count of beats, so no part can keep a time of its own. Turns
 * are kept as whole numbers, so nothing is lost in a week. Teeth are counted, not pressed on.
 * Browser-safe and pure.
 */
import { everyStep } from './SceneReactions';
import { SHOWS } from './SceneState';
import type { SceneIRNode as AnyNode } from './scene-ir-types';

/** A scene's node, with whatever its author wrote on it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each word is checked where it is read
type SceneIRNode = Omit<AnyNode, 'props' | 'children'> & { props: Record<string, any>; children?: SceneIRNode[] };
type Turn = [over: number, under: number];
/** Where each tooth of a wheel with unequal teeth begins and ends, in parts of a turn, and which way it turns. */
export interface ToothList {
  way: number;
  arcs: [from: number, to: number][];
}

/** How a thing moves with its train. It is on the thing's props as `works`. */
export interface SceneWork {
  /** Which train of the scene it goes with: the wheels that one pendulum or one hammer lets go. */
  train: number;
  /** The part of a turn it makes each beat. For a weight, its drum's. */
  turn?: Turn;
  /** It comes down as this drum lets out its line: the drum's radius, and the beats remaining when the scene opens. */
  drum?: number;
  full?: number;
  /** The line itself, which gets longer: how long it is when the scene opens. */
  line?: number;
  /** On a pendulum or a hammer: its length, and the words of the state it goes by. */
  hung?: number;
  follows?: Record<string, string>;
  /** On a pendulum: how far it swings to each side (degrees). */
  wide?: number;
  latch?: true;
  /** On a hammer: held still for good. */
  locked?: boolean;
  /** On a hammer: the wheel its latch catches, which way the hammer leans back, and how wide the bell is. */
  counts?: { turn: Turn; teeth: ToothList };
  back?: number;
  bell?: number;
  /** What lifts its latch: the wheel's turn at each beat of that train, and how much of a turn the pin is past the latch at none. */
  lifts?: { train: number; turn: Turn; past: number }[];
}

/** A GUESS: half the width of a gap in a wheel with unequal teeth, in blows. The wheel is drawn with it and stopped by it. */
const GAP = 0.25;
function toothList(teeth: readonly number[], way = 1, blow = 0): ToothList {
  const all = teeth.reduce((sum, one) => sum + one, 0);
  blow ||= 1 / all;
  let from = 0;
  return { way, arcs: teeth.map((one) => [from / all + GAP * blow, (from += one) / all - GAP * blow]) };
}
/** Parts that cannot work together: the thing it is about, and what in its text to point at. */
export class Unworkable extends Error {
  constructor(readonly thing: string, message: string, readonly says = thing) {
    super(message);
  }
}

/** A GUESS: how far a pendulum swings for the pull it gets, with an ordinary clock's rubbing. 3 degrees for a 6.35 kg weight. */
const SWING = 1181;

const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : Math.abs(a));
const isWheel = ({ props }: SceneIRNode): boolean => props?.hsType === 'gear' && props.teeth !== undefined;
/** How many equal teeth it has. */
const teethOf = (node: SceneIRNode): number => (isWheel(node) && !Array.isArray(node.props.teeth) ? node.props.teeth : 0);
/** Its teeth one by one, equal or not. */
const listOf = (node: SceneIRNode): number[] => (teethOf(node) ? Array(teethOf(node)).fill(1) : node.props.teeth);
/** Reads what a wheel says of its teeth, and whether that can work. */
function settleTeeth(node: SceneIRNode): boolean {
  const { teeth } = node.props;
  const fine = Array.isArray(teeth) ? teeth.length > 1 && teeth.length <= 1000 && teeth.every((one) => one > 0 && Number.isFinite(one)) : Number.isInteger(teeth) && teeth > 4 && teeth <= 1000;
  if (fine && Array.isArray(teeth)) node.props.toothList = toothList(teeth);
  return fine;
}
const roundOf = ({ props }: SceneIRNode): number => (props.hsType === 'cylinder' ? (props.radius ?? props.size / 2) : 0);
const massOf = (node: SceneIRNode): number =>
  (Number((node.props.rigidBody ?? node.props.physics)?.mass) || 0) + (node.children ?? []).reduce((sum, part) => sum + massOf(part), 0);

export function settleWorks(root: SceneIRNode): void {
  const around = new Map<SceneIRNode, SceneIRNode>();
  const all: SceneIRNode[] = [];
  const meet = (node: SceneIRNode) => {
    all.push(node);
    for (const part of node.children ?? []) {
      around.set(part, node);
      meet(part);
    }
  };
  meet(root);
  const odd = all.filter((node) => isWheel(node) && !settleTeeth(node));
  const drivers = all.filter(({ props }) => typeof props?.drives === 'string');
  if (!drivers.length) return;
  const named = new Set(all.flatMap(({ props }) => [props?.drives, props?.catches]));
  const unfit = odd.find(({ id, props }) => props.drives !== undefined || named.has(id));
  if (unfit) throw new Unworkable(unfit.id!, `"${unfit.id}" needs from 5 to 1,000 teeth, or a list of how long each is`);

  /** The thing that a part names after `word`. */
  const other = (node: SceneIRNode, word: 'drives' | 'catches' | 'strikes'): SceneIRNode | undefined => {
    const name = node.props[word];
    if (typeof name !== 'string') return undefined;
    const [to, another] = all.filter(({ id }) => id === name);
    if (!to || another) throw new Unworkable(node.id!, to ? `there are two things called "${name}"` : `there is no "${name}" for "${node.id}" to ${word.slice(0, -1)}`, name);
    return to;
  };

  /** The outermost thing it is part of that is such a thing. */
  const outermost = (node: SceneIRNode, is: (one: SceneIRNode) => unknown) => {
    let found: SceneIRNode | undefined;
    for (let one: SceneIRNode | undefined = node; one; one = around.get(one)) if (is(one)) found = one;
    return found;
  };
  /** Where it is, seen from the front. What is written inside a thing is placed from that thing's middle. */
  const place = (node: SceneIRNode): [number, number] => {
    let [x, y] = (node.props.position ?? [0, 0]).map(Number);
    for (let up = around.get(node); up; up = around.get(up)) {
      const [[a, b], turn] = [up.props.position ?? [0, 0], ((up.props.rotation?.[2] ?? 0) * Math.PI) / 180];
      [x, y] = [a + x * Math.cos(turn) - y * Math.sin(turn), b + x * Math.sin(turn) + y * Math.cos(turn)];
    }
    return [x, y];
  };
  const across = (node: SceneIRNode): number => place(node)[0];

  const pairs: { ends: [SceneIRNode, SceneIRNode]; teeth: [number, number]; by: SceneIRNode }[] = [];
  const lines: { line: SceneIRNode; drum: SceneIRNode; wheel: SceneIRNode }[] = [];
  /** What lets a train go: a pendulum, or a hammer that its teeth lift. */
  const paces: { wheel: SceneIRNode; by: SceneIRNode; pace: SceneIRNode }[] = [];
  const pins: { pin: SceneIRNode; wheel: SceneIRNode; latch: SceneIRNode }[] = [];
  for (const node of drivers) {
    const [name, to] = [node.props.drives as string, other(node, 'drives')!];
    const [from, wheel] = [outermost(node, isWheel), outermost(to, isWheel)];
    if (from && from === wheel) throw new Unworkable(node.id!, `"${node.id}" can't drive "${name}": they are fixed together in "${from.id}", so they move as one piece`, name);
    if (teethOf(node) && (to.props.pendulum || to.props.strikes)) paces.push({ wheel: from!, by: node, pace: to });
    else if (from && !isWheel(node) && to.props.latch) pins.push({ pin: node, wheel: from, latch: to });
    else if (teethOf(node) && teethOf(to)) pairs.push({ ends: [from!, wheel!], teeth: [teethOf(node), teethOf(to)], by: node });
    else if (!from && wheel && roundOf(to) > 0) lines.push({ line: node, drum: to, wheel });
    else throw new Unworkable(node.id!, `"${node.id}" can't drive "${name}": teeth drive teeth, a pendulum or a hammer that strikes, a line drives a drum on a wheel, and a pin on a wheel drives a latch`, name);
  }
  const latches = all.filter(({ props }) => props?.latch).flatMap((latch) => {
    const wheel = other(latch, 'catches');
    const pin = pins.find((one) => one.latch === latch);
    if (pin && !(wheel && isWheel(wheel) && latch.bound?.engaged)) throw new Unworkable(latch.id!, `"${latch.id}" needs ${latch.bound?.engaged ? 'a wheel to catch' : 'engaged: bind(...), to go by'}`);
    return wheel && isWheel(wheel) ? [{ latch, wheel }] : [];
  });

  const turns = new Map<SceneIRNode, Turn>();
  const hammers: { latch: SceneIRNode; props: SceneIRNode['props']; works: SceneWork }[] = [];
  paces.forEach(({ wheel: last, by, pace }, train) => {
    const { bound = {}, props } = pace;
    const swings = Boolean(props.pendulum);
    if (swings) {
      if (other(pace, 'catches') !== by) throw new Unworkable(pace.id!, `"${pace.id}" has to catch "${by.id}", the wheel that drives it`, props.catches);
      // Its length is said once. A height is only how it is drawn, and has to be the same.
      const { length } = props.pendulum;
      props.height ??= length;
      if (length > 0 && Math.abs(props.height - length) > length / 1000) throw new Unworkable(pace.id!, `"${pace.id}" is ${length} long and drawn ${props.height} high`);
    }
    const [hung, needs] = [swings ? props.pendulum.length : props.height, [...(swings ? ['oscillating'] : []), 'beats_done', 'beats_remaining'].find((word) => !bound[word])];
    if (needs || !(hung > 0)) throw new Unworkable(pace.id!, `"${pace.id}" needs ${needs ? `${needs}: bind(...), to go by` : `a ${swings ? 'length' : 'height'}`}`);

    const mine = [last];
    const turned = (wheel: SceneIRNode, over: number, under: number, driver: SceneIRNode) => {
      if (turns.has(wheel)) throw new Unworkable(driver.id!, `"${wheel.id}" is driven twice, or drives itself`, driver.props.drives);
      const same = divisor(over, under);
      turns.set(wheel, [over / same, under / same]);
    };
    turned(last, 1, (swings ? 2 : 1) * teethOf(by), by);
    for (const wheel of mine) {
      const [over, under] = turns.get(wheel)!;
      for (const pair of pairs.filter(({ ends }) => ends.includes(wheel))) {
        pairs.splice(pairs.indexOf(pair), 1);
        const at = pair.ends.indexOf(wheel);
        turned(pair.ends[1 - at], -over * pair.teeth[at], under * pair.teeth[1 - at], pair.by);
        mine.push(pair.ends[1 - at]);
      }
    }

    const pulling = lines.filter(({ wheel }) => mine.includes(wheel));
    // A line on the left of its drum turns it to the left. That is what sets which way the hands go.
    const [first] = pulling;
    if (first && turns.get(first.wheel)![0] * (across(first.drum) - across(first.line)) < 0) for (const wheel of mine) turns.get(wheel)![0] *= -1;
    for (const wheel of mine) wheel.props.works = { train, turn: turns.get(wheel)! } satisfies SceneWork;

    let pull = 0;
    for (const { line, drum, wheel } of pulling) {
      const weight = outermost(line, ({ type }) => type === 'mesh')!;
      const comesDown: SceneWork = { train, turn: turns.get(wheel)!, drum: roundOf(drum), full: Number(props.beats_remaining) };
      weight.props.works = comesDown;
      if (line !== weight) line.props.works = { ...comesDown, line: line.props.height } satisfies SceneWork;
      pull += massOf(weight) * roundOf(drum) * Math.PI * 2 * Math.abs(comesDown.turn![0] / comesDown.turn![1]);
    }
    if (swings) {
      props.works = { train, hung, wide: Math.min(20, SWING * Math.sqrt(pull / (massOf(pace) || 1) / hung)), follows: bound } satisfies SceneWork;
      return;
    }
    const [caught, another] = latches.filter(({ wheel }) => mine.includes(outermost(wheel, isWheel)!));
    if (!caught || another) throw new Unworkable(pace.id!, `"${pace.id}" needs one latch that catches a wheel of its own, or nothing would stop it`);
    const { latch, wheel } = caught;
    const [turn, bell] = [turns.get(outermost(wheel, isWheel)!)!, other(pace, 'strikes')!];
    const teeth = toothList(listOf(wheel), Math.sign(turn[0]), Math.abs(turn[0]) / turn[1]);
    if (teeth.arcs.some(([from, to]) => to <= from)) throw new Unworkable(wheel.id!, `"${wheel.id}" has a tooth too short to hold "${latch.id}" up for one blow`);
    wheel.props.toothList = teeth;
    if (!latch.bound?.engaged) throw new Unworkable(latch.id!, `"${latch.id}" needs engaged: bind(...), to go by`);
    latch.props.works = { train, latch: true } satisfies SceneWork;
    const follows = { ...bound, engaged: latch.bound.engaged, ...(bell.bound?.muted ? { muted: bell.bound.muted } : {}) };
    const back = across(bell) < across(pace) ? -1 : 1;
    // A bell that is simply `muted: true` never sounds.
    hammers.push({ latch, props, works: { train, hung, follows, back, counts: { turn, teeth }, locked: props.lockable?.locked === true, bell: bell.props.muted === true && !bell.bound?.muted ? 0 : roundOf(bell) * 2 } });
  });
  // Only now is it known how every wheel turns, and so when each pin comes to its latch.
  for (const { latch, props, works } of hammers) {
    const lifts = pins.filter((one) => one.latch === latch).map(({ pin, wheel }) => {
      const [middle, at, end] = [wheel, pin, latch].map(place);
      const [from, to] = [at, end].map(([x, y]) => Math.atan2(y - middle[1], x - middle[0]) / (Math.PI * 2));
      return { train: wheel.props.works?.train, turn: turns.get(wheel)!, past: from - to };
    });
    props.works = { ...works, lifts } satisfies SceneWork;
  }
  const idle = pins.find(({ wheel, latch }) => !latch.props.works || !turns.has(wheel))?.latch.id ?? pairs[0]?.ends[0].id ?? lines.find(({ wheel }) => !turns.has(wheel))?.drum.id;
  if (idle) throw new Unworkable(idle, `"${idle}" has no pendulum or hammer to let it go, so it would never move`);
  settlePieces(all, around);
}

/**
 * What is fixed to a wheel or a pendulum is one piece with it, and can be drawn as one. Left out is a part
 * that can come to look or stand different by itself: one that follows the state, moves, or that a click changes.
 */
function settlePieces(all: SceneIRNode[], around: Map<SceneIRNode, SceneIRNode>): void {
  const changed = new Set(all.flatMap(({ id, whenThen = [] }) => whenThen.flatMap(({ then }) => [...everyStep(then)].map((step) => ('of' in step && step.of !== 'this' ? step.of : id)))));
  for (const node of all) {
    const { id, props = {}, bound = {}, animations } = node;
    const still = !changed.has(id) && !animations && !props.animate && !props.keyframes && props.visible !== false && !SHOWS.some((word) => bound[word]);
    if (still && (props.works || around.get(node)?.props?.onePiece)) props.onePiece = true;
  }
}
