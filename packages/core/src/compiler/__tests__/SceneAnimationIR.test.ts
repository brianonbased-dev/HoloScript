/**
 * Animations in a compiled scene: what a thing has goes with it as data, what cannot play is named,
 * and a click can start one. How one is read is in SceneAnimation.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { checkSceneAnimations } from '../SceneAnimation';
import { SceneIRCompiler } from '../SceneIRCompiler';
import { toPlainSceneIR } from '../SceneIRTsxEmitter';
import { applySceneReaction, sceneWithChanges, startedAnimation, type SceneChanges } from '../SceneReactions';
import type { SceneIRNode } from '../scene-ir-types';

function scene(body: string): SceneIRNode {
  const read = parseHolo(`composition "S" {\n${body}\n}`);
  expect(read.errors ?? []).toEqual([]);
  return toPlainSceneIR(new SceneIRCompiler({}).compileComposition(read.ast!)) as SceneIRNode;
}
const find = (root: SceneIRNode, id: string): SceneIRNode =>
  root.id === id ? root : (root.children ?? []).map((c) => find(c, id)).find(Boolean)!;
const box = (inside: string, name = 'Box') => `object "${name}" {\n geometry: "cube"\n${inside}\n}`;
const only = (inside: string) => find(scene(box(inside)), 'Box');
const names = (node: SceneIRNode) => (node.animations ?? []).map(({ name }) => name);

const LOOPS = 'animation "bob" { property: "position.y" from: 0 to: 1 duration: 2 loop: infinite }';
const OPEN = 'animation "open" { property: "rotation.y" from: 0 to: 90 duration: 1 }';

describe('a thing takes its animations along', () => {
  it('its own, its template\'s and those of its trait', () => {
    expect(names(only(LOOPS))).toEqual(['bob']);
    expect(names(only('animation: { property: "scale" to: 2 }'))).toEqual(['']);
    expect(names(only('@animated(property: "scale", to: 2)'))).toEqual(['@animated']);
    const made = scene(`template "T" { geometry: "cube"\n ${LOOPS} }\nobject "Box" using "T" { position: [3, 5, 0] }`);
    expect(names(find(made, 'Box'))).toEqual(['bob']);
  });
  it('and a part and a group have theirs', () => {
    const made = scene(`spatial_group "G" {\n animation: { property: "position.x" from: 0 to: 1 loop: infinite }\n${box(box(LOOPS, 'Part'))}\n}`);
    expect(names(find(made, 'G'))).toEqual(['']);
    expect(names(find(made, 'Part'))).toEqual(['bob']);
    expect(find(made, 'Box').animations).toBeUndefined();
  });
  it('and nothing is added to a thing without any', () => {
    expect(only('')).not.toHaveProperty('animations');
    expect(only('')).not.toHaveProperty('animationsLeftOut');
  });
  it('`@animated(animation: "spin")` is `animate: "spin"`, unless it says that itself', () => {
    expect(only('@animated(animation: "spin", speed: 2)').props).toMatchObject({ animate: 'spin', animSpeed: 2 });
    expect(only('animate: "bounce"\n @animated(animation: "spin")').props.animate).toBe('bounce');
  });
});

describe('what cannot play is named', () => {
  it.each([
    ['one that nothing starts', OPEN, ['open']],
    ['one that follows something else', 'animation "bob" { property: "scale" to: 2 loop: infinite driver: "music" }', ['bob']],
    ['one of a bone', 'animation "wave" { property: "bone.arm" from: 0 to: 1 loop: infinite }', ['wave']],
    ['a word there is none of', '@animated(animation: "moonwalk")', ['@animated']],
    ['none, when it plays', LOOPS, undefined],
    ['none, when the trait only says how fast the rest goes', `${LOOPS}\n @animated(speed: 2)`, undefined],
    ['none, when it moves by a word', 'animate: "spin"\n @animated(speed: 2)', undefined],
    ['none, when a click starts it', `${OPEN}\n on_click() { animate "Box" { animation: "open" } }`, undefined],
    ['none, when it asks for calm', `@motion_reduced\n ${LOOPS}`, undefined],
  ])('%s', (_what, inside, left) => expect(only(inside).animationsLeftOut).toEqual(left));

  it('a sign has no glow, and a group no colour', () => {
    const made = scene('object "Sign" { geometry: "text" text: "HI"\n animation "glow" { property: "emissive" from: "#000000" to: "#ffffff" loop: infinite } }\nspatial_group "G" {\n animation: { property: "color" from: "#000000" to: "#ffffff" loop: infinite }\n}');
    for (const [id, name] of [['Sign', 'glow'], ['G', '']]) {
      expect(find(made, id).animations).toBeUndefined();
      expect(find(made, id).animationsLeftOut).toEqual([name]);
    }
  });
});

describe('a click starts an animation', () => {
  const start = (step: string, more = '') => scene(`${box(`${OPEN}\n on_click() { ${step} }`)}\n${more}`);
  it.each(['animate "Box" { animation: "open" }', 'animate "this" { animation: "open" }', 'animate "Box" { property: "position.y" to: 3 duration: 1 }'])('%s', (step) => {
    const root = start(step);
    expect(find(root, 'Box').whenThen).toHaveLength(1);
    const at = `${root.children!.findIndex(({ id }) => id === 'Box')}`;
    let changes: SceneChanges = {};
    for (let i = 0; i < 2; i++) changes = applySceneReaction(root, changes, at, 'click');
    const { plays, props } = find(sceneWithChanges(root, changes), 'Box');
    expect(plays!.map(({ count }) => count)).toEqual([1, 2]);
    expect(startedAnimation(find(root, 'Box'), plays![0].move)).toMatchObject({ seconds: 1, runs: 1 });
    expect(props).not.toHaveProperty('plays');
    expect(find(root, 'Box')).not.toHaveProperty('plays');
  });
  it.each([
    'animate "Box" { animation: "shut" }', 'animate "Nobody" { animation: "open" }', 'animate "Box" { property: "constructor" to: 3 }',
    'animate "Sign" { property: "emissive" from: "#000000" to: "#ffffff" }',
  ])('not when there is none: %s', (step) => {
    const root = start(step, 'object "Sign" { geometry: "text" text: "HI" }');
    expect(find(root, 'Box').whenThen).toBeUndefined();
    expect(find(root, 'Box').whenThenLeftOut).toEqual(['click']);
  });
  it('remembers no more of them than it needs, however often it is clicked', () => {
    const root = start('animate "Box" { animation: "open" }');
    const at = `${root.children!.findIndex(({ id }) => id === 'Box')}`;
    let changes: SceneChanges = {};
    for (let i = 0; i < 200; i++) changes = applySceneReaction(root, changes, at, 'click');
    expect(changes[at].plays!.length).toBeLessThanOrEqual(50);
    expect(changes[at].plays!.at(-1)!.count).toBe(200);
  });
  it('one that asks for calm gets the end of it', () => {
    const node = only(`@motion_reduced\n ${OPEN}`);
    expect(startedAnimation(node, 'open')).toMatchObject({ seconds: 0.001, delay: 0, runs: 1 });
  });
});

describe('animations that came as data', () => {
  it('are the same after going through text', () => {
    const { animations } = only(`${LOOPS}\n ${OPEN}\n animation "steps" { duration: 3 keyframes: { 0%: { color: "#ff0000" } 100%: { color: "#00ff00" } } loop: 3 easing: "ease-in" }`);
    expect(checkSceneAnimations(JSON.parse(JSON.stringify(animations)))).toEqual(animations);
    expect(animations![0].runs).toBe(Infinity);
  });
  it('are put in order, and only so many are taken', () => {
    const [good] = only(LOOPS).animations!;
    const [track] = good.tracks;
    const mixed = { ...good, tracks: [{ ...track, keys: [...track.keys].reverse() }] };
    expect(checkSceneAnimations([mixed])).toEqual([good]);
    expect(checkSceneAnimations(Array(500).fill(good)).length).toBe(50);
  });
  it.each([
    ['runs', 0], ['runs', 'many'], ['seconds', -1], ['seconds', null], ['tracks', [{ property: 'position.w', keys: [] }]],
    ['tracks', [{ property: 'color', keys: [{ at: 0, value: 1 }, { at: 1, value: 2 }] }]],
    ['tracks', [{ property: 'scale', keys: [{ at: 0, value: [1, 1] }, { at: 1, value: [2, 2] }] }]],
    ['tracks', [{ property: 'opacity', keys: [{ at: -1, value: 0 }, { at: 9, value: 1 }] }]],
  ])('are left out when %s is %j', (word, value) => {
    const [good] = only(LOOPS).animations!;
    expect(checkSceneAnimations([{ ...good, [word]: value }])).toEqual([]);
  });
});
