/**
 * A jar of starter that lives: the scene draws, one file keeps its state, one file decides.
 * What it should say comes from King Arthur Baking's side by side test of three ways to feed one.
 */
import { describe, expect, it } from 'vitest';
import * as hs from '@holoscript/wasm/node';
import { joinScene, parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { sceneWithStates, type SceneBehavior } from '@holoscript/core/compiler/scene-render-helpers';
import { act, decide } from '../utils/behavior';

const SCENE = `import { feed, passTwoHours, moveLid } from "./starter.hsplus"
composition "Living jar" {
  object "Jar" {
    geometry: "cylinder" radius: 0.05 height: 0.147 position: [0, 0.0735, 0]
    object "Starter" { geometry: "cylinder" radiusTop: bind(state.wide) radiusBottom: 0.0387 height: bind(state.tall) position: [0, -0.0354, 0] }
    object "Lid" { geometry: "cylinder" radius: 0.055 height: 0.007 position: bind(state.lid) on_click() { moveLid() } }
    object "Flour" { geometry: "cube" on_click() { feed() } }
    object "Clock" { geometry: "cylinder" on_click() { passTwoHours() } }
  }
  text "Says" { text: bind(state.says) }
}
`;
const STARTER = `// starter.hsplus
@import { peak, stage } from "./feed.hs"
composition "Living starter" {
  state { parts: 1 hours: 0 stage: 0 tall: 0.066 wide: 0.0434 says: "Just fed" lidOn: true lid: [0, 0.079, 0] }
  logic {
    action feed() { state.hours = 0  look() }
    action passTwoHours() { state.hours = state.hours + 2  look() }
    action moveLid() {
      state.lidOn = !state.lidOn
      state.lid = state.lidOn ? [0, 0.079, 0] : [0, 0.119, 0]
    }
    action look() {
      state.stage = stage(state.parts, state.hours)
      state.tall = 0.066 + 0.054 * min(1, state.hours / peak(state.parts))
      if (state.stage > 1) { state.tall = 0.093 }
      state.wide = 0.0387 + 0.0718 * state.tall
      state.says = state.stage == 0 ? "Rising" : state.stage == 1 ? "Ready to bake" : state.stage == 2 ? "Sinking" : "Feed me"
    }
  }
}
`;
const FEED = `// feed.hs
export function peak(parts: i32): i32 {
  if (parts == 4) { return 12 }
  if (parts == 2) { return 8 }
  return 4
}
export function stage(parts: i32, hours: i32): i32 {
  if (hours >= 24) { return 3 }
  if (hours < peak(parts)) { return 0 }
  if (hours < peak(parts) + 4) { return 1 }
  return 2
}
`;
const join = (scene = SCENE, starter = STARTER, feed = FEED) => joinScene(scene + starter + feed, hs);
const read = (starter = STARTER, feed = FEED) => {
  const joined = join(SCENE, starter, feed);
  if (!joined || 'wrong' in joined) throw new Error(JSON.stringify(joined));
  return joined;
};
const after = async (behavior: SceneBehavior, ...names: string[]) => {
  let state = behavior.state;
  for (const name of names) state = await act(behavior, () => state, name);
  return state;
};

describe('a living jar', () => {
  // Parts of flour for each of starter, hours since, and what it was: 0 rising, 1 ready, 2 sinking, 3 hungry.
  it.each([[1, 4, 1], [1, 8, 2], [1, 12, 2], [2, 4, 0], [2, 8, 1], [2, 12, 2], [4, 4, 0], [4, 8, 0], [4, 12, 1], [1, 24, 3]])('fed %i to 1, after %i hours: %i', async (parts, hours, seen) => {
    expect(await decide(read().behavior, 'stage', [parts, hours])).toBe(seen);
  });
  it('rises, is ready, sinks and is hungry, and feeding it starts it again', async () => {
    const { behavior } = read();
    const pass = (times: number) => Array<string>(times).fill('passTwoHours');
    expect(await after(behavior, ...pass(1))).toMatchObject({ hours: 2, says: 'Rising' });
    const ready = await after(behavior, ...pass(2));
    expect(ready).toMatchObject({ hours: 4, says: 'Ready to bake' });
    expect(ready.tall).toBeCloseTo(0.12, 6);
    expect(await after(behavior, ...pass(4))).toMatchObject({ says: 'Sinking', tall: 0.093 });
    expect(await after(behavior, ...pass(12))).toMatchObject({ hours: 24, says: 'Feed me' });
    expect(await after(behavior, ...pass(12), 'feed')).toMatchObject({ hours: 0, says: 'Rising', tall: 0.066 });
  });
  it('the lid lifts and comes back', async () => {
    const { behavior } = read();
    expect((await after(behavior, 'moveLid')).lid).toEqual([0, 0.119, 0]);
    expect((await after(behavior, 'moveLid', 'moveLid')).lid).toEqual([0, 0.079, 0]);
  });
  it('is drawn as its state is, from its foot up', async () => {
    const { holo, behavior } = read();
    const root = new SceneIRCompiler({ behavior }).compileComposition(parseHolo(holo).ast!) as never;
    const text = JSON.stringify(sceneWithStates(root, { '': await after(behavior, 'passTwoHours', 'passTwoHours') }));
    expect(text).toContain('"Ready to bake"');
    expect(text).toContain('0.12');
    expect(JSON.stringify(sceneWithStates(root, {}))).toContain('"Just fed"');
  });
  it('an action that breaks halfway changes nothing', async () => {
    const { behavior } = read(STARTER.replace('state.hours = 0  look()', 'state.hours = 0  state.tall = 1 / state.hours'));
    const state = await after(behavior, 'passTwoHours');
    const kept = JSON.stringify(state);
    await expect(act(behavior, () => state, 'feed')).rejects.toThrow();
    expect(JSON.stringify(state)).toBe(kept);
  });
  it('a rule that never ends is stopped', async () => {
    const { behavior } = read(STARTER, FEED.replace('if (hours >= 24) { return 3 }', 'var n: i32 = 0\n  while (n < 1) { n = 0 }'));
    await expect(decide(behavior, 'stage', [1, 4])).rejects.toThrow(/gave no answer/);
  });
  it('a step the machine does not know gives no answer', async () => {
    const { behavior } = read();
    const plus = 0x20;
    const strange = { ...behavior, steps: behavior.steps.map((file) => file.map((step) => (step.opCode === plus ? { ...step, opCode: 0xfe } : step))) };
    expect(JSON.stringify(strange.steps)).not.toBe(JSON.stringify(behavior.steps));
    await expect(decide(strange, 'stage', [1, 8])).rejects.toThrow(/gave no answer/);
  });
  it.each([NaN, Infinity, -Infinity])('%d is not an answer', async (odd) => {
    const { behavior } = read();
    expect(await decide(behavior, 'stage', [1, 24])).toBe(3);
    const steps = behavior.steps.map((file) => file.map((step) => (step.opCode === 0x01 && step.operands?.[0] === 3 ? { ...step, operands: [odd] } : step)));
    await expect(decide({ ...behavior, steps }, 'stage', [1, 24])).rejects.toThrow(/gave no answer/);
  });
  it.each([
    ['a rule spelt wrong', STARTER.replace('= stage(', '= stgae('), FEED, 'starter.hsplus', 'stgae'],
    ['a rule given too little', STARTER.replace('stage(state.parts, state.hours)', 'stage(state.parts)'), FEED, 'starter.hsplus', 'takes 2'],
    ['a word of the state spelt wrong', STARTER.replace('state.wide =', 'state.wied ='), FEED, 'starter.hsplus', 'wied'],
    ['a rule calling what is not there', STARTER, FEED.replace('hours < peak(parts))', 'hours < paek(parts))'), 'feed.hs', 'paek'],
    ['chance in a rule', STARTER, FEED.replace('return 2', 'return random()'), 'feed.hs', 'random'],
    ['a file left out', STARTER, '', 'starter.hsplus', 'feed.hs is not here'],
  ])('%s is refused by name', (_what, starter, feed, file, wrong) => {
    expect(join(SCENE, starter, feed)).toMatchObject({ file, wrong: expect.stringContaining(wrong) });
  });
  // 2026-12-30: main began to drop what a click does when it changes no look by itself. All of the jar's do so.
  const clicks = (scene: string) => {
    const joined = join(scene);
    if (!joined || 'wrong' in joined) throw new Error(JSON.stringify(joined));
    type Node = { id?: string; whenThen?: { on: string; does?: string }[]; whenThenLeftOut?: string[]; remembers?: unknown; children?: Node[] };
    const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
    const root = new SceneIRCompiler({ behavior: joined.behavior }).compileComposition(parseHolo(joined.holo).ast!) as unknown as Node;
    return all(root).filter(({ whenThen, whenThenLeftOut, remembers }) => whenThen || whenThenLeftOut || remembers).map(({ id, whenThen, whenThenLeftOut, remembers }) => [id, whenThen?.map(({ does }) => does), whenThenLeftOut, remembers]);
  };
  it('every click of it is kept', () => {
    expect(clicks(SCENE)).toEqual([['Lid', ['moveLid'], undefined, undefined], ['Flour', ['feed'], undefined, undefined], ['Clock', ['passTwoHours'], undefined, undefined]]);
  });
  it('only its file changes the state: a click that would do so by itself is named, not half done', () => {
    const own = SCENE.replace('object "Flour" { geometry: "cube" on_click() { feed() } }', 'object "Flour" { geometry: "cube" state { hours: 1 } on_click() { if (state.hours == 1) { state.hours = 0  this.color = "red" } } }');
    expect(own).not.toBe(SCENE);
    expect(clicks(own)).toContainEqual(['Flour', undefined, ['click'], undefined]);
  });
});
