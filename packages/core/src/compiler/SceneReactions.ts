/**
 * SceneReactions: "when this, then that" in a scene (docs/proposals/when-this-then-that.md).
 *
 *   object "Ball" {
 *     geometry: "sphere"
 *     color: "#cc3333"
 *     on_click() { this.color = "#2255cc" }
 *   }
 *
 * The compiler turns what is inside `on_click`, `on_hover_enter` and `on_hover_exit` into plain
 * data (a list of "make this look be that"), and a window follows the list. Nothing here runs
 * code, calls a function or opens an address: a scene can come from a stranger. A step can also start
 * an animation (`animate "Door" { animation: "open" }`, SceneAnimation.ts). A reaction with
 * one line that is not on the list is left out whole and named in `whenThenLeftOut`, so a window
 * can say so instead of doing half of it.
 *
 * Browser-safe and pure: it imports SceneMotion, for the names of the movements, and SceneAnimation.
 */
import type { HoloEventHandler, HoloExpression, HoloStatement } from '../parser/HoloCompositionTypes';
import type { SceneIRNode } from './scene-ir-types';
import { canAnimate, checkSceneAnimations, readSceneAnimation, type SceneAnimation } from './SceneAnimation';
import { SCENE_MOTIONS } from './SceneMotion';

export type SceneMoment = 'click' | 'hover_enter' | 'hover_exit';
export type SceneLook =
  | 'color' | 'scale' | 'position' | 'rotation' | 'opacity' | 'emissive' | 'emissiveIntensity'
  | 'animate' | 'animSpeed' | 'visible';
export type SceneLookValue = string | number | boolean | number[];
/** A plain value, or one of two depending on how a thing looks right now. */
export type SceneChoice =
  | { is: SceneLookValue }
  | { ask: { of: string; look: SceneLook; is: SceneLookValue; not?: true }; yes: SceneChoice; no: SceneChoice };
/** `of` is 'this' or the name of another thing. */
export interface SceneChange {
  of: string;
  look: SceneLook;
  to: SceneChoice;
}
/** The name of an animation the thing has, or the words of one that is written in the step. */
export type SceneMove = string | Readonly<Record<string, unknown>>;
export interface SceneStart {
  of: string;
  play: SceneMove;
}
export interface SceneReaction {
  on: SceneMoment;
  /** The action of the scene's `.hsplus` file that this does (SceneFiles.ts). It then changes no look itself. */
  does?: string;
  then: (SceneChange | SceneStart)[];
}
/** An animation that was started, and how many had been for this thing by then. */
export interface ScenePlay {
  move: SceneMove;
  count: number;
}
/** What has changed since the scene was opened, by the thing's place in the tree ('0', '2.1'). */
type SceneChanged = Partial<Record<SceneLook, SceneLookValue>> & { plays?: readonly ScenePlay[] };
export type SceneChanges = Readonly<Record<string, Readonly<SceneChanged>>>;

const MOMENTS: ReadonlyMap<string, SceneMoment> = new Map([
  ['on_click', 'click'],
  ['onClick', 'click'],
  ['on_hover_enter', 'hover_enter'],
  ['onHoverEnter', 'hover_enter'],
  ['on_hover_exit', 'hover_exit'],
  ['onHoverExit', 'hover_exit'],
]);
const MAX_CHANGES = 50;
const MAX_CHOICES = 12;

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const COLOUR = /^(?:#[0-9a-f]{3}|#[0-9a-f]{6}|[a-z]{3,30}|(?:rgb|hsl)a?\([\d\s.,%]{1,40}\))$/i;
const colour = (v: unknown) => (typeof v === 'string' && COLOUR.test(v.trim()) ? v.trim() : null);
const three = (v: unknown) => (Array.isArray(v) && v.length === 3 && v.every(isNumber) ? [...(v as number[])] : null);
const number = (v: unknown) => (isNumber(v) ? v : null);

/** Each look: the values it takes (null for one it does not), and what it is when nothing says. */
const LOOKS: ReadonlyMap<string, { read: (v: unknown) => SceneLookValue | null; unsaid?: SceneLookValue }> = new Map(
  Object.entries({
    color: { read: colour },
    emissive: { read: colour },
    emissiveIntensity: { read: (v: unknown) => (isNumber(v) && v >= 0 ? v : null), unsaid: 1 },
    opacity: { read: (v: unknown) => (isNumber(v) && v >= 0 && v <= 1 ? v : null), unsaid: 1 },
    scale: { read: (v: unknown) => (isNumber(v) ? [v, v, v] : three(v)), unsaid: [1, 1, 1] },
    position: { read: three, unsaid: [0, 0, 0] },
    rotation: { read: three, unsaid: [0, 0, 0] },
    animSpeed: { read: number, unsaid: 1 },
    animate: {
      read: (v: unknown) => {
        const word = typeof v === 'string' ? v.trim().toLowerCase() : '';
        return word === 'none' || (SCENE_MOTIONS as readonly string[]).includes(word) ? word : null;
      },
      unsaid: 'none',
    },
    visible: { read: (v: unknown) => (typeof v === 'boolean' ? v : null), unsaid: true },
  })
);

const PLACE = ['position', 'rotation', 'scale', 'animate', 'animSpeed', 'visible'];
/** Does this kind of thing have this look? One it lacks would change nothing without a word. */
function has(node: SceneIRNode, look: string): boolean {
  if (node.type === 'mesh') return true;
  if (node.type === 'Text') return look === 'color' || PLACE.includes(look);
  if (node.type === 'group') return PLACE.includes(look);
  if (/^(?:point|spot|directional|rectArea)Light$/.test(node.type)) return look === 'color' || look === 'position' || look === 'visible';
  if (/^(?:ambient|hemisphere)Light$/.test(node.type)) return look === 'color' || look === 'visible';
  return false;
}

// ── From the reader's words to the list ──────────────────────────────────────

/** `this.color` as ['this', 'color'], when it names a look. */
function nameAndLook(path: string): { of: string; look: SceneLook } | null {
  const [of, look, ...more] = path.split('.');
  return of && look && !more.length && LOOKS.has(look) ? { of, look: look as SceneLook } : null;
}

function plainValue(e: HoloExpression | undefined): unknown {
  if (e?.type === 'Literal') return e.value;
  if (e?.type === 'UnaryExpression' && e.operator === '-') {
    const n = plainValue(e.argument);
    return typeof n === 'number' ? -n : undefined;
  }
  if (e?.type === 'ArrayExpression') return e.elements.map((one) => plainValue(one));
  return undefined;
}

function readChoice(look: SceneLook, e: HoloExpression | undefined, depth = 0): SceneChoice | null {
  if (!e || depth > MAX_CHOICES) return null;
  if (e.type !== 'ConditionalExpression') {
    const is = LOOKS.get(look)!.read(plainValue(e));
    return is === null ? null : { is };
  }
  const { test } = e;
  if (test.type !== 'BinaryExpression' || !/^[=!]==?$/.test(test.operator)) return null;
  const { left } = test;
  if (left.type !== 'MemberExpression' || left.computed || left.object.type !== 'Identifier') return null;
  const about = nameAndLook(`${left.object.name}.${left.property}`);
  const is = about && LOOKS.get(about.look)!.read(plainValue(test.right));
  const yes = readChoice(look, e.consequent, depth + 1);
  const no = readChoice(look, e.alternate, depth + 1);
  if (!about || is === null || !yes || !no) return null;
  return { ask: { ...about, is, ...(test.operator.startsWith('!') ? { not: true as const } : {}) }, yes, no };
}

function readChange(line: HoloStatement): SceneChange | SceneStart | null {
  if (line.type === 'AnimateStatement') {
    const { target, properties } = line;
    return { of: target, play: typeof properties.animation === 'string' ? properties.animation : { ...properties } };
  }
  if (line.type !== 'Assignment' || line.operator !== '=') return null;
  const about = nameAndLook(line.target);
  const to = about && readChoice(about.look, line.value);
  return about && to ? { ...about, to } : null;
}

/**
 * What an object's kept handlers ask for: the reactions a window can follow, and the moments it
 * cannot. Handlers for other moments (on_grab, on_update and so on) are not looked at.
 */
export function readSceneReactions(handlers: readonly HoloEventHandler[] | undefined, actions?: readonly { name: string }[]): {
  whenThen: SceneReaction[];
  leftOut: SceneMoment[];
} {
  const whenThen: SceneReaction[] = [];
  const leftOut: SceneMoment[] = [];
  for (const { event, body } of handlers ?? []) {
    const on = MOMENTS.get(event);
    if (!on) continue;
    const [only] = body.length === 1 && body[0].type === 'ExpressionStatement' && actions ? [body[0].expression] : [];
    const does = only?.type === 'CallExpression' && only.callee.type === 'Identifier' && !only.arguments.length ? only.callee.name : '';
    if (actions?.some(({ name }) => name === does)) {
      whenThen.push({ on, does, then: [] });
      continue;
    }
    const then = body.length <= MAX_CHANGES ? body.map(readChange) : [];
    if (then.length && then.every((change) => change !== null)) whenThen.push({ on, then: then as SceneReaction['then'] });
    else leftOut.push(on);
  }
  return { whenThen, leftOut };
}

/** An object's own handlers, and its template's for the moments it says nothing about itself. */
export function handlersWithTemplate(
  own: readonly HoloEventHandler[] | undefined,
  template: readonly HoloEventHandler[] | undefined
): readonly HoloEventHandler[] | undefined {
  if (!template?.length) return own;
  const moment = ({ event }: HoloEventHandler) => MOMENTS.get(event) ?? event;
  const said = new Set((own ?? []).map(moment));
  return [...template.filter((handler) => !said.has(moment(handler))), ...(own ?? [])];
}

// ── In the scene ─────────────────────────────────────────────────────────────

type Placed = { key: string; node: SceneIRNode };

function everything(node: SceneIRNode, key = '', out: Placed[] = []): Placed[] {
  out.push({ key, node });
  (node.children ?? []).forEach((child, i) => everything(child, key ? `${key}.${i}` : `${i}`, out));
  return out;
}

/** The things a change is about. Empty when there are none, or one of them has no such look. */
function targets(all: readonly Placed[], self: Placed, of: string, look: string): Placed[] {
  const found = of === 'this' ? [self] : all.filter(({ node }) => node.id === of);
  return found.every(({ node }) => has(node, look)) ? found : [];
}

/** Where a thing is and how it looks, for an animation that does not say where it begins. */
const saidBy = ({ props }: SceneIRNode) => (word: string) =>
  props[word] ?? (props.materialProps as Record<string, unknown> | undefined)?.[word];

/**
 * The animation a step starts on a thing, or null when it has none of that name, or nothing to move.
 * `now` says how the thing is at this moment.
 */
export function startedAnimation(node: SceneIRNode, move: unknown, now: (word: string) => unknown = saidBy(node)): SceneAnimation | null {
  const found =
    typeof move === 'string'
      ? checkSceneAnimations(node.animations).find(({ name }) => name === move)
      : readSceneAnimation(move, now);
  if (!found || !found.tracks.every(({ property }) => canAnimate(node.type, property))) return null;
  // Someone who asked for less motion gets the end of it at once.
  return node.props.motionReduced ? { ...found, seconds: 0.001, delay: 0, runs: 1, backAndForth: false } : found;
}

/** The things a step starts an animation of. Empty when there are none, or one of them cannot. */
function starts(all: readonly Placed[], self: Placed, { of, play }: SceneStart): Placed[] {
  const found = of === 'this' ? [self] : all.filter(({ node }) => node.id === of);
  return found.every(({ node }) => startedAnimation(node, play)) ? found : [];
}

/** Everything a reaction names is there and has the look it names. */
function canFollow(all: readonly Placed[], self: Placed, reaction: SceneReaction): boolean {
  const choice = (to: SceneChoice, look: string): boolean => {
    if ('is' in to) return LOOKS.get(look)!.read(to.is) !== null;
    const about = LOOKS.get(to.ask.look);
    return !!about && about.read(to.ask.is) !== null && targets(all, self, to.ask.of, to.ask.look).length > 0 && choice(to.yes, look) && choice(to.no, look);
  };
  return reaction.then.every((step) => {
    if ('play' in step) return starts(all, self, step).length > 0;
    return LOOKS.has(step.look) && targets(all, self, step.of, step.look).length > 0 && choice(step.to, step.look);
  });
}

/**
 * Once the whole scene is compiled, and so every name is known: reactions that name a thing that
 * is not there, or a look it does not have, move to the left-out list.
 */
export function settleSceneReactions(root: SceneIRNode): void {
  const all = everything(root);
  for (const self of all) {
    const { node } = self;
    if (!node.whenThen) continue;
    const works = node.type === 'mesh' || node.type === 'Text';
    const kept = node.whenThen.filter((reaction) => works && canFollow(all, self, reaction));
    const lost = node.whenThen.filter((reaction) => !kept.includes(reaction)).map(({ on }) => on);
    if (lost.length) node.whenThenLeftOut = [...new Set([...(node.whenThenLeftOut ?? []), ...lost])];
    if (kept.length) node.whenThen = kept;
    else delete node.whenThen;
  }
  // An animation that waits for a step nobody wrote never plays.
  const started = new Set(
    all.flatMap((self) =>
      (self.node.whenThen ?? []).flatMap(({ then }) =>
        then.flatMap((step) => ('play' in step ? starts(all, self, step).map(({ key }) => `${key} ${String(step.play)}`) : []))
      )
    )
  );
  for (const { key, node } of all) {
    const idle = (node.animations ?? []).filter((one) => !one.starts && !node.props.motionReduced && !started.has(`${key} ${one.name}`));
    if (idle.length) node.animationsLeftOut = [...new Set([...(node.animationsLeftOut ?? []), ...idle.map(({ name }) => name)])];
  }
}

/** Is there anything in this scene that reacts? */
export function anyReaction(node: SceneIRNode): boolean {
  return !!node.whenThen?.length || (node.children ?? []).some(anyReaction);
}

/**
 * Which thing answers when the pointer is on `key`: the thing itself, or the nearest one it is a
 * part of that has such a reaction. Null when none does.
 */
export function reactingKey(root: SceneIRNode, key: string, to: 'click' | 'hover'): string | null {
  const steps = key ? key.split('.') : [];
  let node: SceneIRNode | undefined = root;
  let found: string | null = null;
  for (let i = 0; node; i++) {
    if (node.whenThen?.some(({ on }) => on.startsWith(to))) found = steps.slice(0, i).join('.');
    if (i >= steps.length) return found;
    node = node.children?.[Number(steps[i])];
  }
  return null;
}

/** How a thing looks right now, with what has changed. */
function lookNow({ key, node }: Placed, changes: SceneChanges, look: SceneLook): SceneLookValue | undefined {
  const { read, unsaid } = LOOKS.get(look)!;
  const material = node.props.materialProps as Record<string, unknown> | undefined;
  return changes[key]?.[look] ?? read(material?.[look]) ?? read(node.props[look]) ?? unsaid;
}

function same(a: SceneLookValue | undefined, b: SceneLookValue): boolean {
  const plain = (v: SceneLookValue | undefined) =>
    typeof v === 'string' ? v.toLowerCase().replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : JSON.stringify(v);
  return plain(a) === plain(b);
}

/**
 * The changes after `moment` happens to the thing at `key`. Returns the very same object when
 * nothing happens. The list is checked again here, because a scene can reach a window without
 * having come from this compiler.
 */
export function applySceneReaction(root: SceneIRNode, changes: SceneChanges, key: string, moment: SceneMoment): SceneChanges {
  const all = everything(root);
  const self = all.find((one) => one.key === key);
  let now = changes;
  for (const reaction of self?.node.whenThen ?? []) {
    if (reaction.on !== moment || !canFollow(all, self!, reaction)) continue;
    for (const step of reaction.then) {
      if ('play' in step) {
        const next = { ...now };
        for (const { key: at } of starts(all, self!, step)) {
          const before = now[at]?.plays ?? [];
          const count = (before[before.length - 1]?.count ?? 0) + 1;
          next[at] = { ...now[at], plays: [...before, { move: step.play, count }].slice(-MAX_CHANGES) };
        }
        now = next;
        continue;
      }
      const { of, look, to } = step;
      let choice = to;
      while ('ask' in choice) {
        const { ask }: { ask: { of: string; look: SceneLook; is: SceneLookValue; not?: true } } = choice;
        const is = LOOKS.get(ask.look)!.read(ask.is)!;
        const yes = same(lookNow(targets(all, self!, ask.of, ask.look)[0], now, ask.look), is) !== !!ask.not;
        choice = yes ? choice.yes : choice.no;
      }
      const value = LOOKS.get(look)!.read(choice.is)!;
      const next = { ...now };
      for (const target of targets(all, self!, of, look)) next[target.key] = { ...now[target.key], [look]: value };
      now = next;
    }
  }
  return now;
}

function changedProps(node: SceneIRNode, { plays: _plays, ...change }: SceneChanges[string]): Record<string, unknown> {
  const props: Record<string, unknown> = { ...node.props, ...change };
  if (node.type !== 'mesh') return props;
  const before = node.props.materialProps as Record<string, unknown> | undefined;
  const material: Record<string, unknown> = { ...before };
  for (const look of ['color', 'opacity', 'emissive', 'emissiveIntensity'] as const) {
    if (change[look] !== undefined) material[look] = change[look];
  }
  if (typeof change.opacity === 'number') material.transparent = change.opacity < 1 || Number(before?.transmission) > 0;
  // A glow the compiler took from the thing's colour goes with the colour.
  const colourBefore = before?.color ?? node.props.color;
  if (change.color !== undefined && change.emissive === undefined && colourBefore && before?.emissive === colourBefore) {
    material.emissive = change.color;
  }
  props.materialProps = material;
  return props;
}

/** The scene as it looks after `changes`. Leaves the one it was given alone. */
export function sceneWithChanges(root: SceneIRNode, changes: SceneChanges): SceneIRNode {
  if (!Object.keys(changes).length) return root;
  const walk = (node: SceneIRNode, key: string): SceneIRNode => ({
    ...node,
    props: changes[key] ? changedProps(node, changes[key]) : node.props,
    ...(changes[key]?.plays && { plays: changes[key].plays }),
    children: node.children?.map((child, i) => walk(child, key ? `${key}.${i}` : `${i}`)),
  });
  return walk(root, '');
}
