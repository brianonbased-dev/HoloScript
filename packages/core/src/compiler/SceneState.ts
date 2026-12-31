/**
 * SceneState: what a scene's `.hsplus` file keeps track of, and how the scene follows it.
 *
 * SceneFiles joins a scene to the files that say how it behaves and decides. What comes of it is
 * plain data on the scene, so nothing here reads code. `height: bind(state.tall)` is drawn as tall
 * as `tall` is now. A thing with a `state { }` of its own keeps its own, and so does all in it.
 *
 * Browser-safe and pure.
 */
import type { HoloAction, HoloState } from '../parser/HoloCompositionTypes';
import type { SceneIRNode } from './scene-ir-types';

export type SceneStateValue = string | number | boolean | number[];
export type SceneStateValues = Readonly<Record<string, SceneStateValue>>;
export interface SceneBehavior {
  /** What each word is when the scene opens. */
  state: SceneStateValues;
  actions: HoloAction[];
  /** The `.hs` files as steps for the UAAL machine, and where in them each rule begins. */
  steps: { opCode: number; operands?: unknown[] }[][];
  rules: Record<string, { file: number; at: number; takes: number }>;
  /** What must stay so, and the action done when one of these stops being so. */
  watch?: SceneWatch;
  /** The copies of the scene that its actions can `rehearse`, by the change made in each (`rehearsed`). */
  copies?: Record<string, SceneCopy>;
}
/** A changed scene, cut down to what moves in it and what it does; or why it cannot be run. */
export type SceneCopy = { scene: SceneIRNode; /** What the number is in the scene itself. */ was: number } | { why: string };
/** What the copy with one number changed is kept under. */
export const rehearsed = (part: string, property: string, value: number): string => JSON.stringify([part, property, value]);
export interface SceneWatch {
  /** Each `invariant`, by its name. Its action puts yes or no in the word `holds` of the state it is given. */
  must: { name: string; ask: HoloAction }[];
  /** The action `on_wrong` does, if the scene has one, and what it calls the name it is told, when it is told one. */
  does?: string;
  told?: string;
}
/** The state now, by the place in the tree of the thing that keeps it ('' is the scene). */
export type SceneStates = Readonly<Record<string, SceneStateValues>>;

/** The settings that change how a thing is drawn as the state changes, and all that can follow it. */
export const SHOWS = ['height', 'radius', 'radiusTop', 'radiusBottom', 'position', 'visible', 'text'];
export const FOLLOWS = [...SHOWS, 'muted', 'beats_done', 'beats_remaining'];
/** And of its traits, written inside their own { }. */
export const IN_TRAITS: Readonly<Record<string, string>> = { pendulum: 'oscillating', latch: 'engaged', lockable: 'locked' };

/** Takes each `bind(state.x)` out of a compiled thing's settings, and notes which follows what. */
export function bindState(node: SceneIRNode, own: HoloState | undefined, first: SceneStateValues): void {
  for (const [trait, setting] of Object.entries(IN_TRAITS)) {
    const { [setting]: value, ...rest } = (node.props[trait] ?? {}) as Record<string, unknown>;
    const { __bind, source } = (value ?? {}) as { __bind?: true; source?: string };
    if (!__bind) continue;
    node.props[trait] = rest;
    node.bound = { ...node.bound, [setting]: String(source).replace(/^state\./, '') };
  }
  for (const [setting, value] of Object.entries(node.props)) {
    const { __bind, source } = (value ?? {}) as { __bind?: true; source?: string };
    if (!__bind) continue;
    const word = String(source).replace(/^state\./, '');
    delete node.props[setting];
    if (!FOLLOWS.includes(setting)) continue;
    node.bound = { ...node.bound, [setting]: word };
    node.props[setting] = first[word];
  }
  if (own) node.state = Object.fromEntries(own.properties.map(({ key, value }) => [key, value as SceneStateValue]));
}

/** Whose state the thing at `key` lives by: its own, or that of the nearest thing around it. */
export function stateKeeper(root: SceneIRNode, key: string): string {
  const steps = key ? key.split('.') : [];
  let node: SceneIRNode | undefined = root;
  let found = '';
  for (let i = 0; i < steps.length; i++) {
    node = node?.children?.[Number(steps[i])];
    if (node?.state) found = steps.slice(0, i + 1).join('.');
  }
  return found;
}

export function firstState(root: SceneIRNode, keeper: string): SceneStateValues {
  const node = (keeper ? keeper.split('.') : []).reduce<SceneIRNode | undefined>((n, i) => n?.children?.[Number(i)], root);
  return { ...root.behavior?.state, ...node?.state };
}

function following({ props, bound }: SceneIRNode, now: SceneStateValues, said: SceneStateValues, first: SceneStateValues): Record<string, unknown> {
  const next: Record<string, unknown> = { ...props };
  for (const [setting, word] of Object.entries(bound ?? {})) {
    next[setting] = setting === 'text' ? String(said[word]) : now[word];
    // What the scene moves is not falling while it is away from its place.
    if (setting === 'position' && String(now[word]) !== String(first[word])) next.physics = 'kinematic';
  }
  if (bound?.height && !bound.position) {
    // It stands on something, so it grows from its foot.
    const [x, y, z] = (props.position as number[] | undefined) ?? [0, 0, 0];
    next.position = [x, y + (Number(now[bound.height]) - Number(first[bound.height])) / 2, z];
  }
  return next;
}

/**
 * The scene as its state has it. Leaves the one it was given alone. Writing says what the state is
 * (`said`), also while sizes and places are still on their way there (nearerStates).
 */
export function sceneWithStates(root: SceneIRNode, states: SceneStates, said = states): SceneIRNode {
  const first = root.behavior?.state;
  if (!first) return root;
  const walk = (node: SceneIRNode, key: string, around: SceneStateValues[]): SceneIRNode => {
    const now = node.state || !key ? [states, said].map((one) => one[key] ?? firstState(root, key)) : around;
    return {
      ...node,
      props: node.bound ? following(node, now[0], now[1], first) : node.props,
      children: node.children?.map((child, i) => walk(child, key ? `${key}.${i}` : `${i}`, now)),
    };
  };
  return walk(root, '', []);
}

/** How quickly a thing gets to where the state has it, and what is too little to see. */
const HASTE = 6;
const UNSEEN = 1e-3;
function nearer(from: SceneStateValue, to: SceneStateValue, share: number): SceneStateValue {
  if (Array.isArray(from) && Array.isArray(to)) return to.map((n, i) => nearer(from[i], n, share) as number);
  if (typeof from !== 'number' || typeof to !== 'number' || Math.abs(to - from) < UNSEEN * Math.max(Math.abs(to), 0.1)) return to;
  return from + (to - from) * share;
}

const shown = new WeakMap<SceneIRNode, string[]>();
/** The words of the state that can be seen to change. */
function shownWords(node: SceneIRNode): string[] {
  const own = Object.entries(node.bound ?? {}).flatMap(([setting, word]) => (SHOWS.includes(setting) ? [word] : []));
  if (!shown.has(node)) shown.set(node, [...own, ...(node.children ?? []).flatMap(shownWords)]);
  return shown.get(node)!;
}
/** What to draw next on the way to `now`: sizes and places take a moment, the rest changes at once. */
export function nearerStates(root: SceneIRNode, drawn: SceneStates, now: SceneStates, seconds: number): SceneStates {
  const same = ([keeper, state]: [string, SceneStateValues]) => shownWords(root).every((word) => String((drawn[keeper] ?? firstState(root, keeper))[word]) === String(state[word]));
  if (Object.entries(now).every(same)) return drawn;
  const share = Math.min(1, seconds * HASTE);
  let there = true;
  const next = Object.entries(now).map(([keeper, state]) => {
    const from = drawn[keeper] ?? firstState(root, keeper);
    const words = Object.entries(state).map(([word, to]) => [word, nearer(from[word], to, share)] as const);
    there &&= words.every(([word, value]) => String(value) === String(state[word]));
    return [keeper, Object.fromEntries(words)] as const;
  });
  return there ? now : Object.fromEntries(next);
}
