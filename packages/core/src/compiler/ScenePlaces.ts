/**
 * ScenePlaces: "on top of" and "next to" (docs/proposals/on-top-of-and-next-to.md).
 *
 *   object "Lamp"  { geometry: "sphere"  on_top_of: "Table" }
 *   object "Dog"   { geometry: "capsule" next_to: ["Table", "left"] }
 *
 * The compiler works out each place from the real sizes of the two things and writes it as an
 * ordinary `position`, so whatever draws the scene needs to know nothing about it. When that
 * cannot be done, nothing is guessed: the thing stays where its numbers put it, and the words
 * that were not followed are named in `placeLeftOut`.
 *
 * Sizes are those the scene window draws (r3f-renderer: getGeometry, sceneForWindow, MeshNode);
 * its scenePlaces test holds the two together. Pure, and browser-safe: no imports at run time.
 */
import type { SceneIRNode } from './scene-ir-types';

export type ScenePlaceWord = 'on_top_of' | 'next_to' | 'position';

type Three = [number, number, number];
/** Three rows of [x, y, z, moved by]. */
type Frame = [number, number, number, number][];
/** The outermost points of a shape, and how far it is rounded out from each of them. */
interface Outside {
  points: Three[];
  round: number;
}
interface Box {
  min: Three;
  max: Three;
}
interface Thing {
  node: SceneIRNode;
  /** Everything it is in, outermost first: groups, and the things it is written inside. */
  around: SceneIRNode[];
  /** The same, to look in. */
  within: Set<SceneIRNode>;
}

/** The gap `next_to` leaves. */
const GAP = 0.1;
/** The most shapes measured for one scene: a scene can come from a stranger. */
const MAX_MEASURED = 200_000;
/** The most things followed down from one to find where it stands. Written bottom first, any stack will do. */
const MAX_FOLLOWED = 200;
/** Which way each side is: [axis, direction]. The viewer looks along -z, so the front is +z. */
const SIDES: ReadonlyMap<unknown, readonly [0 | 2, 1 | -1]> = new Map([
  ['right', [0, 1]],
  ['left', [0, -1]],
  ['front', [2, 1]],
  ['behind', [2, -1]],
]);
/** Star, heart, gear and bolt: how deep the rim is and how deep the slightly smaller face is. */
const RIM_DEPTH = 0.1;
const FACE_DEPTH = 0.13;
const FACE_SIZE = 0.96;
/** Their outermost points, as extruded. */
const OUTLINES: ReadonlyMap<string, [number, number][]> = new Map([
  ['star', [[-0.502, 0.113], [-0.311, -0.478], [0.311, -0.478], [0.502, 0.113], [0, 0.478]]],
  [
    'gear',
    [
      [-0.517, 0.07], [-0.499, -0.149], [-0.459, -0.247], [-0.316, -0.414], [-0.226, -0.47], [-0.012, -0.521],
      [0.093, -0.513], [0.296, -0.429], [0.377, -0.36], [0.492, -0.173], [0.517, -0.07], [0.499, 0.149],
      [0.459, 0.247], [0.316, 0.414], [0.226, 0.47], [0.012, 0.521], [-0.093, 0.513], [-0.296, 0.429],
      [-0.377, 0.36], [-0.492, 0.173],
    ],
  ],
  [
    'heart',
    [
      [-0.52, 0.208], [-0.507, 0.124], [-0.468, 0.043], [-0.409, -0.033], [0, -0.476], [0.409, -0.033],
      [0.468, 0.043], [0.507, 0.124], [0.52, 0.208], [0.506, 0.291], [0.467, 0.365], [0.406, 0.423],
      [0.331, 0.462], [0.25, 0.476], [-0.25, 0.476], [-0.331, 0.462], [-0.406, 0.423], [-0.467, 0.365],
      [-0.506, 0.291],
    ],
  ],
  ['lightning', [[-0.305, -0.07], [-0.131, -0.523], [0.305, 0.116], [0.264, 0.518], [0.11, 0.523]]],
]);

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Three numbers (or, for a size, one for all three), `unsaid` when nothing is said, else null. */
function three(value: unknown, unsaid: Three, single = false): Three | null {
  if (value === undefined) return [...unsaid];
  if (single && isNumber(value)) return [value, value, value];
  return Array.isArray(value) && value.length === 3 && value.every(isNumber) ? [value[0], value[1], value[2]] : null;
}

/**
 * Does this plane lie flat, as a floor, before it is turned? Its own numbers say so first:
 *
 *   - [4, 2, 1] and [4, 2, 0.1] are 4 wide and 2 high: a sign or a wall, which stands;
 *   - [20, 1, 20] is a floor, also when it is turned: with [180, 0, 0] it is a ceiling.
 *
 * Where they do not, one with no turn lies, and one with a turn stands until it is turned.
 *
 * This is the language's rule (docs/guides/objects.md, "Planes"). Whatever draws a plane follows it.
 */
export function planeLiesFlat(props: Record<string, unknown>): boolean {
  if (typeof props.height === 'number') return false;
  const { scale, rotation } = props;
  if (Array.isArray(scale) && scale.length === 3 && scale.every(isNumber)) {
    const [wide, high, deep] = scale as number[];
    if ((deep === 1 && high !== 1) || (deep < wide && deep <= high)) return false;
    if (high <= 1 && wide > 1 && deep > 1) return true;
  }
  return !(Array.isArray(rotation) && rotation.every(isNumber));
}

function ring(radius: number, sides: unknown, at: (a: number, b: number) => Three): Three[] {
  const n = Math.min(64, Math.max(3, Math.floor(isNumber(sides) ? sides : 32)));
  return Array.from({ length: n }, (_, i) => {
    const angle = (i / n) * Math.PI * 2;
    return at(Math.sin(angle) * radius, Math.cos(angle) * radius);
  });
}
function corners(x: number, y: number, z: number): Three[] {
  return [-x, x].flatMap((a) => [-y, y].flatMap((b) => [-z, z].map((c): Three => [a, b, c])));
}

/** The outside of a shape before it is sized, turned and moved. Null when its size is not known. */
function outsideOf(props: Record<string, unknown>): Outside | null {
  const word = props.hsType || 'box';
  if (props.size && !isNumber(props.size)) return null;
  const s = (props.size as number) || 1;
  const num = (v: unknown, unsaid: number) => (typeof v === 'number' ? v : unsaid);
  const radius = num(props.radius, s * 0.5);
  const height = num(props.height, s);
  const only = (points: Three[], round = 0): Outside => ({ points, round });
  const level = (y: number) => (a: number, b: number): Three => [a, y, b];
  const upright = (a: number, b: number): Three => [b, a, 0];
  const pipe = (top: number, bottom: number, high: number, sides: unknown) =>
    only([...ring(top, sides, level(high / 2)), ...ring(bottom, sides, level(-high / 2))]);
  const ball = (r: number) => only([[0, 0, 0]], Math.abs(r));
  switch (word) {
    case 'sphere':
    case 'orb':
      return ball(radius);
    case 'cylinder':
      return pipe(num(props.radiusTop, radius), num(props.radiusBottom, radius), height, props.radialSegments);
    case 'pyramid':
      return pipe(0, s * 0.5, s, 4);
    case 'cone':
      return pipe(0, radius, height, props.radialSegments);
    case 'circle':
    case 'disc':
      return only(ring(radius, props.radialSegments, upright));
    case 'ring':
      return only(ring(s * 0.5, 32, upright));
    case 'torus':
      return only(ring(s * 0.5, 32, upright), Math.abs(s * 0.15));
    case 'capsule':
      return only([[0, s * 0.25, 0], [0, s * -0.25, 0]], Math.abs(s * 0.3));
    case 'plane':
      return planeLiesFlat(props)
        ? only(corners(num(props.width, s) / 2, 0, s / 2))
        : only(corners(num(props.width, s) / 2, height / 2, 0));
    case 'crystal':
    case 'gem':
    case 'diamond': {
      const [x, y] = [s * 0.35, s * 0.55];
      return only([[x, 0, 0], [-x, 0, 0], [0, y, 0], [0, -y, 0], [0, 0, x], [0, 0, -x]]);
    }
    case 'hull':
    case 'metaball':
    case 'blob':
      return Array.isArray(props.blobs) ? null : ball(s * 0.5);
    case 'spline':
      return Array.isArray(props.points) ? null : pipe(s * 0.1, s * 0.1, s, 16);
    case 'membrane':
      return Array.isArray(props.anchors) ? null : only(corners(s / 2, s / 2, 0));
    default: {
      const outline = OUTLINES.get(word as string);
      if (!outline) return only(corners(s / 2, s / 2, s / 2));
      const [rim, face, f] = [RIM_DEPTH * s, FACE_DEPTH * s, FACE_SIZE * s];
      return only(
        outline.flatMap(([x, y]): Three[] => [
          [x * s, y * s, rim], [x * s, y * s, -rim], [x * f, y * f, face], [x * f, y * f, -face],
        ])
      );
    }
  }
}

/** Where a node puts what is in it: sized, then turned (degrees; x, y, z), then moved. */
function frameOf(props: Record<string, unknown>): Frame | null {
  const at = three(props.position, [0, 0, 0]);
  const turn = three(props.rotation, [0, 0, 0]);
  const size = three(props.scale, [1, 1, 1], true);
  if (!at || !turn || !size) return null;
  const [a, b, c, d, e, f] = turn.flatMap((n) => [Math.cos((n * Math.PI) / 180), Math.sin((n * Math.PI) / 180)]);
  const turned = [
    [c * e, -c * f, d],
    [a * f + b * e * d, a * e - b * f * d, -b * c],
    [b * f - a * e * d, b * e + a * f * d, a * c],
  ];
  return turned.map((row, i) => [row[0] * size[0], row[1] * size[1], row[2] * size[2], at[i]]);
}
function inside(outer: Frame, inner: Frame): Frame {
  return outer.map(([x, y, z, by]) => {
    const [i, j, k, l] = [0, 1, 2, 3].map((n) => x * inner[0][n] + y * inner[1][n] + z * inner[2][n]);
    return [i, j, k, l + by];
  });
}
/** The move inside `frame` that is `move` in the scene. Null when the frame is squashed flat. */
function undo(frame: Frame, move: Three): Three | null {
  const [[a, b, c], [d, e, f], [g, h, i]] = frame;
  const all = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (!isNumber(all) || Math.abs(all) < 1e-9) return null;
  const [x, y, z] = move;
  return [
    ((e * i - f * h) * x + (c * h - b * i) * y + (b * f - c * e) * z) / all,
    ((f * g - d * i) * x + (a * i - c * g) * y + (c * d - a * f) * z) / all,
    ((d * h - e * g) * x + (b * g - a * h) * y + (a * e - b * d) * z) / all,
  ];
}
const EVERYWHERE: Frame = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];

/**
 * What a thing asks for. `wrong` when the words are there and cannot be read. Written as an
 * ability, `@on_top_of`, it is a word the language does not have, and is named as one elsewhere.
 */
function asks(props: Record<string, unknown>) {
  const abilities = Array.isArray(props.__unrecognizedTraits) ? props.__unrecognizedTraits : [];
  const words = (['on_top_of', 'next_to'] as const).filter(
    (word) => props[word] !== undefined && !abilities.includes(word)
  );
  const named = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  const on = named(props.on_top_of);
  const next = Array.isArray(props.next_to) ? props.next_to : [props.next_to];
  const by = named(next[0]);
  const side = SIDES.get(next.length > 1 ? next[1] : 'right');
  const wrong =
    (props.on_top_of !== undefined && !on) || (props.next_to !== undefined && (!by || !side || next.length > 2));
  return { words, on, by, side, wrong };
}

/** Puts every thing that asks to be on top of or next to another in its place. */
export function settleScenePlaces(root: SceneIRNode): void {
  const names = new Map<string, Thing[]>();
  const asking = new Map<SceneIRNode, Thing>();
  /** World mode's groups (SceneWorldMode): each stands where the thing it is in stands, and adds nothing to that. */
  const seats = new Set<SceneIRNode>();
  const collect = (node: SceneIRNode, around: SceneIRNode[]) => {
    const thing: Thing = { node, around, within: new Set(around) };
    if (node.id && node !== root) {
      const same = names.get(node.id.trim());
      if (same) same.push(thing);
      else names.set(node.id.trim(), [thing]);
    }
    if (node.type === 'mesh' && asks(node.props).words.length) asking.set(node, thing);
    const sameSpot = ({ props }: SceneIRNode) => JSON.stringify([props.position, props.rotation]) === JSON.stringify([node.props.position, node.props.rotation]);
    for (const child of node.children ?? []) {
      if (node.type === 'mesh' && child.type === 'group' && !child.id && sameSpot(child)) seats.add(child);
      collect(child, [...around, node]);
    }
  };
  if (!someoneAsks(root)) return;
  collect(root, []);
  /** The one of this name that is nearest: in the same thing or group, or else in what that is in. */
  const nearest = (name: string, { around }: Thing): Thing | undefined => {
    const all = names.get(name) ?? [];
    if (all.length < 2) return all[0];
    for (let i = around.length - 1; i >= 0; i--) {
      const near = all.filter(({ node, within }) => within.has(around[i]) || node === around[i]);
      if (near.length) return near.length === 1 ? near[0] : undefined;
    }
    return undefined;
  };

  let measured = 0;
  /** Where a thing or a group puts what is in it. The size of a thing is its own, but for `scale_parts`. */
  const holds = (node: SceneIRNode) =>
    seats.has(node) ? EVERYWHERE : frameOf(node.type === 'mesh' && node.props.scale_parts !== true ? { position: node.props.position, rotation: node.props.rotation } : node.props);
  const frameAt = (around: SceneIRNode[]): Frame | null => {
    let frame: Frame | null = EVERYWHERE;
    for (const one of around) {
      const own = holds(one);
      frame = own && frame && inside(frame, own);
    }
    return frame;
  };
  /** The box around a thing and its parts. `also`: parts that have a place of their own count too. */
  const boxOf = (thing: Thing, also: boolean): Box | null => {
    const box: Box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    const add = (node: SceneIRNode, frame: Frame): boolean => {
      if (node !== thing.node && !also && asking.has(node)) return true;
      if (/Light$/.test(node.type) || (node.type === 'Text' && node !== thing.node)) return true;
      if (++measured > MAX_MEASURED || (node.type !== 'mesh' && node.type !== 'group')) return false;
      const [own, held] = [frameOf(node.props), holds(node)];
      if (!own || !held) return false;
      const whole = inside(frame, own);
      const inner = inside(frame, held);
      if (node.type === 'mesh') {
        const outside = outsideOf(node.props);
        if (!outside) return false;
        whole.forEach(([x, y, z, by], i) => {
          const out = outside.round * Math.hypot(x, y, z);
          for (const [a, b, c] of outside.points) {
            const n = a * x + b * y + c * z + by;
            box.min[i] = Math.min(box.min[i], n - out);
            box.max[i] = Math.max(box.max[i], n + out);
          }
        });
      }
      return (node.children ?? []).every((child) =>
        node.type === 'mesh' && child.type !== 'mesh' && child.type !== 'group' ? true : add(child, inner)
      );
    };
    const frame = frameAt(thing.around);
    return frame && add(thing.node, frame) && [...box.min, ...box.max].every(isNumber) ? box : null;
  };
  /** Moves a thing. Its parts are placed from it, so they go along. */
  const shift = (node: SceneIRNode, by: Three) => {
    const from = three(node.props.position, [0, 0, 0]);
    if (from) node.props.position = from.map((n, i) => Math.round((n + by[i]) * 1e6) / 1e6 + 0);
    for (const child of node.children ?? []) if (seats.has(child)) child.props.position = node.props.position;
  };

  const done = new Set<SceneIRNode>();
  const waiting: SceneIRNode[] = [];
  const circular = new Set<SceneIRNode>();

  const place = (thing: Thing): ScenePlaceWord[] => {
    const { node } = thing;
    const { words, on, by, side, wrong } = asks(node.props);
    if (wrong) return words;
    const found = [on, by].map((name) => (name === null ? undefined : nearest(name, thing)));
    if ((on && !found[0]) || (by && !found[1])) return words;
    // What it is in must be in its own place first.
    for (const outer of thing.around) settle(outer);
    for (const other of found) {
      if (!other) continue;
      const mine = thing.within.has(other.node);
      // What it stands by must be in its own place first.
      settle(other.node);
      for (const outer of other.within) settle(outer);
      const also = other.node.type === 'group' && !mine;
      if (also) for (const [node, { within }] of asking) if (within.has(other.node)) settle(node);
    }
    if (circular.has(node)) return words;
    const measure = (other: Thing | undefined) =>
      other && boxOf(other, other.node.type === 'group' && !thing.within.has(other.node));
    const [under, beside] = [measure(found[0]), measure(found[1])];
    const own = boxOf(thing, false);
    const frame = frameAt(thing.around);
    if (!own || !frame || under === null || beside === null) return words;

    const middle = (box: Box, i: number) => (box.min[i] + box.max[i]) / 2;
    const move: Three = [0, 0, 0];
    const numbers = node.props.position !== undefined;
    if (beside && side) {
      const [axis, way] = side;
      const other = axis === 0 ? 2 : 0;
      move[axis] = way > 0 ? beside.max[axis] + GAP - own.min[axis] : beside.min[axis] - GAP - own.max[axis];
      move[other] = middle(beside, other) - middle(own, other);
      move[1] = beside.min[1] - own.min[1];
    } else if (under && !numbers) {
      for (const i of [0, 2]) move[i] = middle(under, i) - middle(own, i);
    }
    if (under) {
      move[1] = under.max[1] - own.min[1];
      // Off the edge it would hang in the air.
      for (const i of [0, 2]) {
        const at = middle(own, i) + move[i];
        if (at < under.min[i] - 1e-6 || at > under.max[i] + 1e-6) return words;
      }
    }
    const local = undo(frame, move);
    if (!local || !local.every(isNumber)) return words;
    shift(node, local);
    return beside && numbers ? ['position'] : [];
  };
  const settle = (node: SceneIRNode): void => {
    const thing = asking.get(node);
    if (!thing || done.has(node)) return;
    const from = waiting.indexOf(node);
    if (from >= 0) {
      for (const one of waiting.slice(from)) circular.add(one);
      return;
    }
    waiting.push(node);
    const left = waiting.length > MAX_FOLLOWED ? asks(node.props).words : place(thing);
    waiting.pop();
    done.add(node);
    if (left.length) node.placeLeftOut = left;
  };
  for (const node of asking.keys()) settle(node);
}

function someoneAsks(node: SceneIRNode): boolean {
  return (node.type === 'mesh' && asks(node.props).words.length > 0) || (node.children ?? []).some(someoneAsks);
}
