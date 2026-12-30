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
 * an animation (`animate "Door" { animation: "open" }`, SceneAnimation.ts), and a thing can remember
 * something from one click to the next (`state { on: false }`, `if (state.on) { … }`). A reaction with
 * one line that is not on the list is left out whole and named in `whenThenLeftOut`, so a window
 * can say so instead of doing half of it.
 *
 * Browser-safe and pure: it imports SceneMotion, for the names of the movements, and SceneAnimation.
 */
import type { HoloEventHandler, HoloExpression, HoloStatement } from '../parser/HoloCompositionTypes';
import type { SceneIRNode } from './scene-ir-types';
import { canAnimate, checkSceneAnimations, readSceneAnimation, type SceneAnimation } from './SceneAnimation';
import { SCENE_MOTIONS } from './SceneMotion';

/** A `beat` is each time a part has gone once more: a pendulum's swing, a hammer's blow (SceneWorks.ts). */
export type SceneMoment = 'click' | 'hover_enter' | 'hover_exit' | 'beat';
export type SceneLook =
  | 'color' | 'scale' | 'position' | 'rotation' | 'opacity' | 'emissive' | 'emissiveIntensity'
  | 'animate' | 'animSpeed' | 'visible';
/** What a thing remembers: `state.on` for the `on` of its `state { on: false }`. */
export type SceneMemory = `state.${string}`;
export type SceneLookValue = string | number | boolean | number[];
/** Is a thing like this right now? `of` is as in SceneChange. */
export interface SceneAsk {
  of: string;
  look: SceneLook | SceneMemory;
  is: SceneLookValue;
  not?: true;
}
/** A plain value, or one of two depending on how a thing is right now. */
export type SceneChoice = { is: SceneLookValue } | { ask: SceneAsk; yes: SceneChoice; no: SceneChoice };
/**
 * `of` is 'this' or the name of another thing. Of a memory it can be 'state' too: that of the thing
 * itself, or the scene's when the thing has none by that name.
 */
export interface SceneChange {
  of: string;
  look: SceneLook | SceneMemory;
  to: SceneChoice;
}
/** The name of an animation the thing has, or the words of one that is written in the step. */
export type SceneMove = string | Readonly<Record<string, unknown>>;
export interface SceneStart {
  of: string;
  play: SceneMove;
}
/** `if (state.on) { … } else { … }`. It asks once, before either. */
export interface SceneFork {
  ask: SceneAsk;
  yes: SceneStep[];
  no: SceneStep[];
}
export type SceneStep = SceneChange | SceneStart | SceneFork;
export interface SceneReaction {
  on: SceneMoment;
  /** The action of the scene's `.hsplus` file that this does (SceneFiles.ts). It then changes no look itself. */
  does?: string;
  then: SceneStep[];
}
/** An animation that was started, and how many had been for this thing by then. */
export interface ScenePlay {
  move: SceneMove;
  count: number;
}
/** What has changed since the scene was opened, by the thing's place in the tree ('0', '2.1'). */
type SceneChanged = Partial<Record<SceneLook | SceneMemory, SceneLookValue>> & { plays?: readonly ScenePlay[] };
export type SceneChanges = Readonly<Record<string, Readonly<SceneChanged>>>;

const MOMENTS: ReadonlyMap<string, SceneMoment> = new Map([
  ['on_click', 'click'],
  ['onClick', 'click'],
  ['on_hover_enter', 'hover_enter'],
  ['onHoverEnter', 'hover_enter'],
  ['on_hover_exit', 'hover_exit'],
  ['onHoverExit', 'hover_exit'],
  ['on_beat', 'beat'],
]);
const MAX_CHANGES = 50;
const MAX_CHOICES = 12;
const MAX_STEPS = 200;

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

const LONGEST_WORDS = 200;
const isMemory = (look: unknown): look is SceneMemory =>
  typeof look === 'string' && /^state\.[A-Za-z_]\w{0,60}$/.test(look);
const MEMORY: { read: (v: unknown) => SceneLookValue | null; unsaid?: SceneLookValue } = {
  read: (v) => (typeof v === 'boolean' || isNumber(v) || (typeof v === 'string' && v.length <= LONGEST_WORDS) ? v : null),
};
const ruleOf = (look: string) => (isMemory(look) ? MEMORY : LOOKS.get(look));

/** What a `state { … }` block gives a thing to remember: words, numbers, and yes or no. */
export function readMemories(state: { properties?: unknown } | undefined): Record<string, SceneLookValue> | undefined {
  const all = Array.isArray(state?.properties) ? (state.properties as { key: string; value: unknown }[]) : [];
  const kept = all.filter(({ key, value }) => isMemory(`state.${key}`) && MEMORY.read(value) !== null);
  return kept.length ? (Object.fromEntries(kept.map(({ key, value }) => [key, value])) as Record<string, SceneLookValue>) : undefined;
}

/** The value as a look takes it, or null when it does not. */
export const readLook = (look: SceneLook | SceneMemory, value: unknown): SceneLookValue | null => ruleOf(look)!.read(value);
/** How a look is when nothing says it. */
export const unsaidLook = (look: SceneLook | SceneMemory): SceneLookValue | undefined => ruleOf(look)!.unsaid;

const PLACE = ['position', 'rotation', 'scale', 'animate', 'animSpeed', 'visible'];
/** Does this kind of thing have this look? One it lacks would change nothing without a word. */
function has(node: SceneIRNode, look: string): boolean {
  if (isMemory(look)) return node.remembers?.[look.slice(6)] !== undefined;
  if (node.type === 'mesh') return true;
  if (node.type === 'Text') return look === 'color' || PLACE.includes(look);
  if (node.type === 'group') return PLACE.includes(look);
  if (/^(?:point|spot|directional|rectArea)Light$/.test(node.type)) return look === 'color' || look === 'position' || look === 'visible';
  if (/^(?:ambient|hemisphere)Light$/.test(node.type)) return look === 'color' || look === 'visible';
  return false;
}

// ── From the reader's words to the list ──────────────────────────────────────

/** `this.color`, `Lamp.visible`, `state.on` or `Lamp.state.on`, when it names a look or a memory. */
function nameAndLook(path: string | undefined): Pick<SceneAsk, 'of' | 'look'> | null {
  const [of, look, memory, ...more] = path?.split('.') ?? [];
  if (!of || !look || more.length) return null;
  if (of === 'state') return !memory && isMemory(path) ? { of, look: path } : null;
  if (look === 'state') return isMemory(`state.${memory}`) ? { of, look: `state.${memory}` } : null;
  return memory === undefined && LOOKS.has(look) ? { of, look: look as SceneLook } : null;
}

/** `Lamp.state.on`, as it is written. */
function pathOf(e: HoloExpression): string | undefined {
  if (e.type === 'Identifier') return e.name;
  const before = e.type === 'MemberExpression' && !e.computed ? pathOf(e.object) : undefined;
  return before && e.type === 'MemberExpression' ? `${before}.${e.property}` : undefined;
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

/** One of two by what is asked: a look or a memory being so, with `!`, `&&` and `||`. */
function decide<T>(test: HoloExpression, yes: T, no: T, fork: (ask: SceneAsk, yes: T, no: T) => T, depth = 0): T | null {
  if (depth > MAX_CHOICES) return null;
  if (test.type === 'UnaryExpression' && test.operator === '!') return decide(test.argument, no, yes, fork, depth + 1);
  if (test.type !== 'BinaryExpression') {
    // On its own it is a question only of what is yes or no, which canFollow makes sure of.
    const about = nameAndLook(pathOf(test));
    return about && ruleOf(about.look)!.read(true) === true ? fork({ ...about, is: true }, yes, no) : null;
  }
  const { operator, left, right } = test;
  if (operator === '&&' || operator === '||') {
    const second = decide(right, yes, no, fork, depth + 1);
    if (second === null) return null;
    return operator === '&&' ? decide(left, second, no, fork, depth + 1) : decide(left, yes, second, fork, depth + 1);
  }
  if (!/^[=!]==?$/.test(operator)) return null;
  const about = nameAndLook(pathOf(left));
  const is = about && ruleOf(about.look)!.read(plainValue(right));
  if (!about || is === null) return null;
  return fork({ ...about, is, ...(operator.startsWith('!') ? { not: true as const } : {}) }, yes, no);
}

const choose = (ask: SceneAsk, yes: SceneChoice, no: SceneChoice): SceneChoice => ({ ask, yes, no });

function readChoice(look: string, e: HoloExpression | undefined, depth = 0): SceneChoice | null {
  if (!e || depth > MAX_CHOICES) return null;
  if (e.type === 'ConditionalExpression') {
    const yes = readChoice(look, e.consequent, depth + 1);
    const no = readChoice(look, e.alternate, depth + 1);
    return yes && no && decide(e.test, yes, no, choose);
  }
  const { read } = ruleOf(look)!;
  const is = read(plainValue(e));
  if (is !== null) return { is };
  // `state.on = !state.on`: yes or no, by a question.
  return read(true) === true ? decide<SceneChoice>(e, { is: true }, { is: false }, choose) : null;
}

const forkSteps = (ask: SceneAsk, yes: SceneStep[], no: SceneStep[]): SceneStep[] => [{ ask, yes, no }];

function readStep(line: HoloStatement, depth: number): SceneStep[] | null {
  if (line.type === 'AnimateStatement') {
    const { target, properties } = line;
    return [{ of: target, play: typeof properties.animation === 'string' ? properties.animation : { ...properties } }];
  }
  if (line.type === 'IfStatement') {
    const yes = readSteps(line.consequent, depth + 1);
    const no = readSteps(line.alternate ?? [], depth + 1);
    return yes && no && decide(line.condition, yes, no, forkSteps);
  }
  if (line.type !== 'Assignment' || line.operator !== '=') return null;
  const about = nameAndLook(line.target);
  const to = about && readChoice(about.look, line.value);
  return about && to ? [{ ...about, to }] : null;
}

function readSteps(lines: readonly HoloStatement[], depth = 0): SceneStep[] | null {
  if (depth > MAX_CHOICES || lines.length > MAX_CHANGES) return null;
  const steps = lines.map((line) => readStep(line, depth));
  return steps.every((one) => one !== null) ? steps.flat() : null;
}

/** Every step of a reaction, whichever way it goes. Of a fork that came twice, both. */
export function* everyStep(steps: readonly SceneStep[]): Generator<SceneStep> {
  for (const step of steps) {
    yield step;
    if ('yes' in step) {
      yield* everyStep(step.yes);
      yield* everyStep(step.no);
    }
  }
}

/** All that a step asks, before it does anything. */
export function* asksOf(step: SceneStep): Generator<SceneAsk> {
  if ('play' in step) return;
  const waiting: SceneChoice[] = 'to' in step ? [step.to] : [];
  if ('yes' in step) yield step.ask;
  for (let to = waiting.pop(); to; to = waiting.pop()) {
    if ('is' in to) continue;
    yield to.ask;
    waiting.push(to.no, to.yes);
  }
}

/**
 * `a || b ? x : y` writes `x` twice, and within one another that soon is more than any window can
 * follow. So it is what comes of it that is counted, and no further than the most there may be.
 */
function isShort(steps: readonly SceneStep[]): boolean {
  let count = 0;
  for (const step of everyStep(steps)) {
    if (++count > MAX_STEPS) return false;
    for (const _ of asksOf(step)) if (++count > MAX_STEPS) return false;
  }
  return count > 0;
}

/**
 * Of these reactions, those that come to something: they change what is seen, or something
 * remembered that such a one asks about. `where` names the memory a step is about.
 */
export function thatMatter<T extends { reaction: SceneReaction }>(all: readonly T[], where: (one: T, about: Pick<SceneAsk, 'of' | 'look'>) => string): T[] {
  const asked = new Set<string>();
  const kept = new Set<T>();
  for (let before = -1; before !== kept.size; ) {
    before = kept.size;
    for (const one of all) {
      if (kept.has(one)) continue;
      const steps = [...everyStep(one.reaction.then)];
      // What an action of the scene's file does is not for this list to know.
      const matters = !!one.reaction.does || steps.some((step) => 'play' in step || ('to' in step && (!isMemory(step.look) || asked.has(where(one, step)))));
      if (!matters) continue;
      kept.add(one);
      for (const step of steps) for (const ask of asksOf(step)) if (isMemory(ask.look)) asked.add(where(one, ask));
    }
  }
  return all.filter((one) => kept.has(one));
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
    const then = readSteps(body);
    if (then && isShort(then)) whenThen.push({ on, then });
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
  // The thing's own, or else the scene's. `all` begins with the scene.
  if (isMemory(look) && of === 'state') return [self, all[0]].filter(({ node }) => has(node, look)).slice(0, 1);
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
  // What is remembered stays of its kind: a yes or no does not become a word.
  const fits = (about: readonly Placed[], look: string, value: unknown): boolean =>
    about.length > 0 &&
    (ruleOf(look)?.read(value) ?? null) !== null &&
    (!isMemory(look) || about.every(({ node }) => typeof node.remembers![look.slice(6)] === typeof value));
  const asks = ({ of, look, is }: SceneAsk): boolean => fits(targets(all, self, of, look), look, is);
  const choice = (about: readonly Placed[], look: string, to: SceneChoice): boolean =>
    'is' in to ? fits(about, look, to.is) : asks(to.ask) && choice(about, look, to.yes) && choice(about, look, to.no);
  const follows = (step: SceneStep): boolean => {
    if ('play' in step) return starts(all, self, step).length > 0;
    if ('yes' in step) return asks(step.ask) && step.yes.every(follows) && step.no.every(follows);
    return choice(targets(all, self, step.of, step.look), step.look, step.to);
  };
  return reaction.then.every(follows);
}

/**
 * Once the whole scene is compiled, and so every name is known: reactions that name a thing that
 * is not there, or a look it does not have, move to the left-out list.
 */
export function settleSceneReactions(root: SceneIRNode): void {
  const all = everything(root);
  const wanted = all.flatMap((self) => (self.node.whenThen ?? []).map((reaction) => ({ self, reaction })));
  const memory = ({ self }: { self: Placed }, { of, look }: Pick<SceneAsk, 'of' | 'look'>) =>
    `${targets(all, self, of, look)[0]?.key} ${look}`;
  const kept = thatMatter<{ self: Placed; reaction: SceneReaction }>(
    wanted.filter(({ self, reaction }) => /^(?:mesh|Text)$/.test(self.node.type) && canFollow(all, self, reaction)),
    memory
  );
  const stays = new Set<string>();
  for (const one of kept) for (const step of everyStep(one.reaction.then)) for (const ask of asksOf(step)) stays.add(memory(one, ask));
  for (const { node } of all) {
    if (!node.whenThen) continue;
    const works = node.whenThen.filter((reaction) => kept.some((one) => one.self.node === node && one.reaction === reaction));
    const lost = node.whenThen.filter((reaction) => !works.includes(reaction)).map(({ on }) => on);
    if (lost.length) node.whenThenLeftOut = [...new Set([...(node.whenThenLeftOut ?? []), ...lost])];
    if (works.length) node.whenThen = works;
    else delete node.whenThen;
  }
  // Only what some step asks about is worth carrying, and what is changed has to be there too.
  for (const one of kept) for (const step of everyStep(one.reaction.then)) if ('to' in step && isMemory(step.look)) stays.add(memory(one, step));
  for (const { key, node } of all) {
    if (!node.remembers) continue;
    const some = Object.entries(node.remembers).filter(([name]) => stays.has(`${key} state.${name}`));
    if (some.length) node.remembers = Object.fromEntries(some);
    else delete node.remembers;
  }
  // An animation that waits for a step nobody wrote never plays.
  const started = new Set(
    all.flatMap((self) =>
      (self.node.whenThen ?? []).flatMap(({ then }) =>
        [...everyStep(then)].flatMap((step) => ('play' in step ? starts(all, self, step).map(({ key }) => `${key} ${String(step.play)}`) : []))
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
function lookNow({ key, node }: Placed, changes: SceneChanges, look: SceneLook | SceneMemory): SceneLookValue | undefined {
  if (isMemory(look)) return changes[key]?.[look] ?? node.remembers?.[look.slice(6)];
  const { read, unsaid } = LOOKS.get(look)!;
  const material = node.props.materialProps as Record<string, unknown> | undefined;
  return changes[key]?.[look] ?? read(material?.[look]) ?? read(node.props[look]) ?? unsaid;
}

/** Two values that look the same are written the same: `#C33` and `#cc3333`. What is remembered is as it was said. */
export const sameLook = (v: SceneLookValue, look?: string): string =>
  typeof v === 'string' && !isMemory(look) ? v.toLowerCase().replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : JSON.stringify(v);

/**
 * The changes after `moment` happens to the thing at `key`. Returns the very same object when
 * nothing happens. The list is checked again here, because a scene can reach a window without
 * having come from this compiler.
 */
export function applySceneReaction(root: SceneIRNode, changes: SceneChanges, key: string, moment: SceneMoment): SceneChanges {
  const all = everything(root);
  const self = all.find((one) => one.key === key);
  if (!self) return changes;
  let now = changes;
  const isSo = ({ of, look, is, not }: SceneAsk): boolean => {
    const found = lookNow(targets(all, self, of, look)[0], now, look);
    return (found !== undefined && sameLook(found, look) === sameLook(readLook(look, is)!, look)) !== !!not;
  };
  const follow = (steps: readonly SceneStep[]): void => {
    for (const step of steps) {
      if ('yes' in step) {
        follow(isSo(step.ask) ? step.yes : step.no);
        continue;
      }
      const next = { ...now };
      if ('play' in step) {
        for (const { key: at } of starts(all, self, step)) {
          const before = now[at]?.plays ?? [];
          const count = (before[before.length - 1]?.count ?? 0) + 1;
          next[at] = { ...now[at], plays: [...before, { move: step.play, count }].slice(-MAX_CHANGES) };
        }
      } else {
        const { of, look, to } = step;
        let choice = to;
        while ('ask' in choice) choice = isSo(choice.ask) ? choice.yes : choice.no;
        const value = readLook(look, choice.is)!;
        for (const target of targets(all, self, of, look)) next[target.key] = { ...now[target.key], [look]: value };
      }
      now = next;
    }
  };
  for (const reaction of self.node.whenThen ?? []) {
    if (reaction.on === moment && canFollow(all, self, reaction)) follow(reaction.then);
  }
  return now;
}

function changedProps(node: SceneIRNode, { plays: _plays, ...changed }: SceneChanges[string]): Record<string, unknown> {
  // What is remembered is not something seen.
  const change = Object.fromEntries(Object.entries(changed).filter(([look]) => !isMemory(look))) as typeof changed;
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
