/**
 * The scene window plays the animations things have, and those a click starts. Runs the real renderer
 * frame by frame on scenes as Studio sends them: read from their text, and carried as data.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { Vector3, type Group, type InstancedMesh, type Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';
import { thingsIn } from '../utils/openingView';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
  vi.unstubAllGlobals();
});

/** A scene's text as the data a page is sent. */
function read(body: string): R3FNode {
  const parsed = parseHolo(`composition "S" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  return JSON.parse(JSON.stringify(toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!))));
}
const box = (inside: string, name = 'Box') => `object "${name}" {\n geometry: "cube"\n color: "#cc3333"\n${inside}\n}`;

async function open(scene: string | R3FNode) {
  const canvas = Object.assign(new EventTarget(), { style: {}, width: 100, height: 100 });
  const gl = {
    domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } });
  let state!: RootState;
  close = async () => {
    await act(async () => root.unmount());
  };
  const frame = (seconds: number) => state.internal.subscribers.forEach((s) => s.ref.current(state, seconds));
  const mesh = (id = 'Box') => {
    let found: Mesh | undefined;
    state.scene.traverse((o) => {
      if ((o as Mesh).isMesh && o.userData.nodeId === id) found = o as Mesh;
    });
    state.scene.updateMatrixWorld(true);
    return found!;
  };
  const page = {
    frame,
    mesh,
    scene: () => state.scene,
    async show(next: string | R3FNode, more: Record<string, unknown> = {}) {
      const node = typeof next === 'string' ? read(next) : next;
      await act(async () => {
        state = root.render(createElement(HoloSceneIRRenderer, { node, ...more })).getState();
      });
    },
    run(seconds: number) {
      for (let i = 0; i < Math.round(seconds * 50); i++) frame(0.02);
    },
    async click(id = 'Box') {
      const props = (mesh(id) as unknown as { __r3f: { props: Record<string, (e: unknown) => void> } }).__r3f.props;
      await act(async () => props.onClick({ stopPropagation() {}, pointerType: 'mouse' }));
    },
    at: (id?: string) => mesh(id).getWorldPosition(new Vector3()).toArray(),
    size: (id?: string) => mesh(id).getWorldScale(new Vector3()).toArray(),
    /** Which way its own `way` points. */
    points: (way: [number, number, number], id?: string) => new Vector3(...way).transformDirection(mesh(id).matrixWorld).toArray(),
    surface: (id?: string) => mesh(id).material as MeshPhysicalMaterial,
    color: (id?: string) => `#${new THREE.Color((mesh(id).material as MeshPhysicalMaterial).color).getHexString()}`,
  };
  await page.show(scene);
  return page;
}
const near = (actual: number[], expected: number[], digits = 5) =>
  actual.forEach((n, i) => expect(n, `${actual} is not ${expected}`).toBeCloseTo(expected[i], digits));

const RISE = 'animation "rise" { property: "position.y" from: 1 to: 3 duration: 2 loop: infinite }';

describe('an animation plays in the window', () => {
  it('moves a thing there and back, for ever, and only the way it says', async () => {
    const page = await open(box(`position: [5, 1, 2]\n ${RISE}`));
    near(page.at(), [5, 1, 2]);
    page.run(1);
    near(page.at(), [5, 2, 2]);
    page.run(1);
    near(page.at(), [5, 3, 2]);
    page.run(1);
    near(page.at(), [5, 2, 2]);
    page.run(41);
    near(page.at(), [5, 1, 2]);
  });
  it('turns in degrees, on the spot', async () => {
    const page = await open(box('position: [5, 1, 2]\n animation "go" { property: "rotation.y" from: 0 to: 360 duration: 4 loop: infinite }'));
    page.run(1);
    near(page.points([0, 0, 1]), [1, 0, 0]);
    near(page.at(), [5, 1, 2]);
    page.run(1);
    near(page.points([0, 0, 1]), [0, 0, -1]);
  });
  it('makes it bigger along one side', async () => {
    const page = await open(box('scale: [1, 2, 3]\n animation "go" { property: "scale.x" from: 1 to: 3 duration: 2 loop: infinite }'));
    page.run(1);
    near(page.size(), [2, 2, 3]);
  });
  it('changes its colour, its glow and how far it can be seen through', async () => {
    const page = await open(
      box('emissive: "#ffffff"\n animation "a" { property: "color" from: "#000000" to: "#ffffff" duration: 2 loop: infinite }\n animation "b" { property: "emissiveIntensity" from: 0 to: 4 duration: 2 loop: infinite }\n animation "c" { property: "opacity" from: 1 to: 0 duration: 2 loop: infinite }')
    );
    expect(page.surface().transparent).toBe(false);
    page.run(1);
    expect(page.color()).toBe('#808080');
    expect(page.surface().emissiveIntensity).toBeCloseTo(2);
    expect(page.surface().opacity).toBeCloseTo(0.5);
    expect(page.surface().transparent).toBe(true);
    page.run(0.5);
    expect(page.color()).toBe('#bfbfbf');
  });
  it('goes through steps', async () => {
    const page = await open(box('animation "go" { duration: 2 loop: true keyframes: { 0%: { position: [0, 0, 0] } 50%: { position: [4, 0, 0] } 100%: { position: [4, 2, 0] } } }'));
    page.run(1.5);
    near(page.at(), [4, 1, 0]);
  });
  it('comes from a template, and each thing made with it has its own', async () => {
    const page = await open(`template "T" { geometry: "cube"\n animation "go" { property: "position.y" to: 2 duration: 2 loop: infinite } }\nobject "A" using "T" { position: [1, 0, 0] }\nobject "B" using "T" { position: [2, 1, 0] }`);
    page.run(1);
    near(page.at('A'), [1, 1, 0]);
    near(page.at('B'), [2, 1.5, 0]);
  });
  it('a slow page skips nothing: the thing goes on from where it was', async () => {
    const page = await open(box(RISE));
    page.frame(60);
    near(page.at(), [0, 1.1, 0]);
  });
  it('a floor that is laid down turns and grows as a floor', async () => {
    const page = await open(`object "Box" { geometry: "plane" scale: [4, 1, 2]\n animation "a" { property: "rotation.y" from: 0 to: 360 duration: 4 loop: infinite }\n animation "b" { property: "scale.z" from: 2 to: 4 duration: 2 loop: infinite } }`);
    near(page.points([0, 0, 1]), [0, 1, 0]);
    page.run(1);
    near(page.points([0, 0, 1]), [0, 1, 0]);
    near(page.points([1, 0, 0]), [0, 0, -1]);
    near(page.mesh().scale.toArray(), [4, 3, 1]);
  });
  it('is on top of `animate`, which moves it too', async () => {
    const page = await open(box(`animate: "bounce"\n ${RISE.replace('position.y', 'position.x')}`));
    page.run(0.5);
    near(page.at(), [1.5, 1, 0]);
  });
  it('`@animated(animation: "bounce")` is `animate: "bounce"`', async () => {
    const page = await open(box('@animated(animation: "bounce")'));
    page.run(0.5);
    near(page.at(), [0, 1, 0]);
  });
  it('a thing that asks for calm stays still', async () => {
    const page = await open(box(`@motion_reduced\n position: [0, 1, 0]\n ${RISE}`));
    page.run(1);
    near(page.at(), [0, 1, 0]);
  });
});

describe('what goes with it', () => {
  it('its parts move, turn and grow with it, at their own size', async () => {
    const page = await open(
      box(`scale: 2\n animation "a" { property: "position.y" from: 0 to: 2 duration: 2 loop: infinite }\n animation "b" { property: "rotation.y" from: 0 to: 360 duration: 4 loop: infinite }\n animation "c" { property: "scale" from: 2 to: 4 duration: 2 loop: infinite }\n${box('position: [1, 0, 0]', 'Part')}`)
    );
    near(page.at('Part'), [1, 0, 0]);
    near(page.size('Part'), [1, 1, 1]);
    page.run(1);
    near(page.at('Part'), [0, 1, -1.5]);
    near(page.size('Part'), [1.5, 1.5, 1.5]);
  });
  it('its parts have its size with scale_parts, and grow with it', async () => {
    const page = await open(
      box(`scale: [2, 4, 1]\n scale_parts: true\n animation "a" { property: "scale" from: [2, 4, 1] to: [4, 8, 2] duration: 2 loop: infinite }\n${box('position: [0, 1, 0]\n scale: 0.5', 'Part')}`)
    );
    near(page.at('Part'), [0, 4, 0]);
    near(page.size('Part'), [1, 2, 0.5]);
    page.run(1);
    near(page.at('Part'), [0, 6, 0]);
    near(page.size('Part'), [1.5, 3, 0.75]);
  });
  it('a size that is set is of the thing alone, but for scale_parts', async () => {
    const scene = (words: string) => box(`scale: 2\n ${words}\n on_click() { this.scale = 3 }\n${box('position: [0, 1, 0]', 'Part')}`);
    const page = await open(scene(''));
    await page.click();
    near(page.size(), [3, 3, 3]);
    near(page.size('Part'), [1, 1, 1]);
    await page.show(scene('scale_parts: true'));
    near(page.at('Part'), [0, 2, 0]);
    await page.click();
    near(page.at('Part'), [0, 3, 0]);
    near(page.size('Part'), [3, 3, 3]);
  });
  it('a floor that lies flat sizes its parts the way it lies', async () => {
    const page = await open(`object "Box" {\n geometry: "plane"\n scale: [4, 1, 6]\n scale_parts: true\n${box('position: [1, 1, 1]', 'Part')}\n}`);
    near(page.at('Part'), [4, 1, 6]);
    near(page.size('Part'), [4, 1, 6]);
  });
  it('a part moves by itself, in what it is part of', async () => {
    const page = await open(box(`position: [5, 0, 0]\n${box(RISE, 'Part')}`));
    page.run(1);
    near(page.at('Part'), [5, 2, 0]);
    near(page.at(), [5, 0, 0]);
  });
  it('a group moves with everything in it', async () => {
    const page = await open(`spatial_group "G" {\n position: [1, 0, 0]\n animation: { property: "position.x" from: 1 to: 3 duration: 2 loop: infinite }\n${box('position: [0, 1, 0]')}\n}`);
    page.run(1);
    near(page.at(), [2, 1, 0]);
  });
  it('a sign moves, fades and changes colour', async () => {
    const pen = { measureText: () => ({ width: 50 }), scale() {}, fillText() {}, fillStyle: '' };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) });
    const page = await open('object "Sign" { geometry: "text" text: "HI" color: "#ff0000"\n animation "a" { property: "position.y" from: 0 to: 2 duration: 2 loop: infinite }\n animation "b" { property: "opacity" from: 1 to: 0 duration: 2 loop: infinite }\n animation "c" { property: "color" from: "#000000" to: "#ffffff" duration: 2 loop: infinite } }');
    let sign!: Mesh;
    page.scene().traverse((o) => {
      if (((o as Mesh).material as { map?: unknown } | undefined)?.map) sign = o as Mesh;
    });
    page.run(1);
    const material = sign.material as MeshPhysicalMaterial;
    expect(sign.position.y).toBeCloseTo(1);
    expect(material.opacity).toBeCloseTo(0.5);
    expect(new THREE.Color(material.color).getHexString()).toBe('808080');
    expect(pen.fillStyle, 'the letters are white under the colour').toBe('#ffffff');
  });
  it('a thing that moves does not fall, and is known by its place in the scene', async () => {
    const page = await open(box(`@physics\n position: [0, 1, 0]\n ${RISE}`));
    expect(page.mesh().userData.body.falls).toBe(false);
    page.run(1);
    const [seen] = thingsIn(page.scene().children[0] as Object3D);
    near(seen.middle.toArray(), [0, 1, 0]);
  });
  it('one of two alike that changes its colour is drawn by itself', async () => {
    const page = await open(`${box('position: [1, 0, 0]')}\n${box('position: [2, 0, 0]', 'B')}\n${box('position: [3, 0, 0]\n animation "a" { property: "color" from: "#cc3333" to: "#0000ff" duration: 2 loop: infinite }', 'C')}`);
    const together = page.scene().children.find((o) => (o.children[0] as InstancedMesh)?.isInstancedMesh) as Group;
    expect((together.children[0] as InstancedMesh).count).toBe(3);
    page.run(1);
    page.scene().updateMatrixWorld(true);
    expect((together.children[0] as InstancedMesh).count).toBe(2);
    expect(page.surface('C').visible).toBe(true);
  });
  it('whoever is a thing moves it, and not its animation', async () => {
    const page = await open(box(RISE));
    page.run(0.5);
    page.mesh().parent!.userData.driven = true;
    page.run(1);
    near(page.at(), [0, 1.5, 0]);
  });
});

const DOOR = 'animation "open" { property: "position.y" from: 0 to: 3 duration: 1000 }';
describe('a click starts one', () => {
  it('that waits, and it stays where it ends', async () => {
    const page = await open(box(`${DOOR}\n on_click() { animate "Box" { animation: "open" } }`));
    page.run(1);
    near(page.at(), [0, 0, 0]);
    await page.click();
    page.run(0.5);
    near(page.at(), [0, 1.5, 0]);
    page.run(2);
    near(page.at(), [0, 3, 0]);
    await page.click();
    page.run(0.5);
    near(page.at(), [0, 1.5, 0]);
  });
  it('of another thing, and of a group, which stays the same group', async () => {
    const page = await open(`${box('on_click() { animate "Door" { animation: "open" }\n animate "G" { property: "position.x" to: 2 duration: 1 } }', 'Button')}\n${box(DOOR, 'Door')}\nspatial_group "G" {\n${box('')}\n}`);
    const before = page.mesh();
    await page.click('Button');
    page.run(0.5);
    near(page.at('Door'), [0, 1.5, 0]);
    near(page.at(), [1, 0, 0]);
    expect(page.mesh()).toBe(before);
  });
  it('written in the step, from where the thing is at that moment', async () => {
    const page = await open(box(`position: [0, 1, 0]\n rotation: [0, 90, 0]\n on_click() { animate "Box" { property: "position.y" to: 5 duration: 1 }\n animate "Box" { property: "rotation.y" to: 0 duration: 1 } }`));
    await page.click();
    page.run(0.5);
    near(page.at(), [0, 3, 0]);
    near(page.points([0, 0, 1]), [Math.SQRT1_2, 0, Math.SQRT1_2]);
    await page.click();
    page.run(0.5);
    near(page.at(), [0, 4, 0]);
  });
  it('and a later click can put it somewhere else', async () => {
    const page = await open(`${box(`${DOOR}\n on_click() { animate "Box" { animation: "open" } }`)}\n${box('on_click() { Box.position = [7, 1, 0]\n Box.scale = 2 }', 'Back')}\n${box('on_click() { animate "Box" { property: "position.x" to: 9 duration: 1 } }', 'On')}`);
    await page.click();
    page.run(2);
    await page.click('Back');
    page.run(0.1);
    near(page.at(), [7, 1, 0]);
    near(page.size(), [2, 2, 2]);
    await page.click('On');
    page.run(0.5);
    near(page.at(), [8, 1, 0]);
  });
  it('at once, for a thing that asks for calm', async () => {
    const page = await open(box(`@motion_reduced\n ${DOOR}\n on_click() { animate "Box" { animation: "open" } }`));
    await page.click();
    page.frame(0.02);
    near(page.at(), [0, 3, 0]);
  });
});

describe('another scene', () => {
  it('puts back what an animation had moved, turned and coloured', async () => {
    const page = await open(box(`position: [0, 1, 0]\n ${RISE}\n animation "b" { property: "rotation.y" from: 0 to: 360 duration: 4 loop: infinite }\n animation "c" { property: "color" from: "#000000" to: "#ffffff" duration: 2 loop: infinite }\n animation "d" { property: "opacity" from: 1 to: 0 duration: 2 loop: infinite }\n${box('position: [0, 0, 1]', 'Part')}`));
    page.run(1);
    await page.show(box(`position: [0, 1, 0]\n${box('position: [0, 0, 1]', 'Part')}`));
    page.run(0.1);
    near(page.at(), [0, 1, 0]);
    near(page.at('Part'), [0, 1, 1]);
    expect(page.color()).toBe('#cc3333');
    expect(page.surface()).toMatchObject({ opacity: 1, transparent: false });
  });
  it('closes the door a click had opened', async () => {
    const door = box(`${DOOR}\n on_click() { animate "Box" { animation: "open" } }`);
    const page = await open(door);
    await page.click();
    page.run(2);
    await page.show(door);
    near(page.at(), [0, 0, 0]);
    await page.click();
    page.run(0.5);
    near(page.at(), [0, 1.5, 0]);
  });
  it('does not begin again what goes on in both', async () => {
    const page = await open(box(RISE));
    page.run(1);
    await page.show(`${box(RISE)}\n${box('', 'New')}`);
    page.run(0.5);
    near(page.at(), [0, 2.5, 0]);
  });
});

describe('a scene from a stranger', () => {
  const given = (animations: unknown): R3FNode => ({
    type: 'group', id: 'S', props: {},
    children: [{ type: 'mesh', id: 'Box', props: { hsType: 'cube' }, animations } as unknown as R3FNode],
  });
  const flash = { name: 'f', tracks: [{ property: 'opacity', keys: [{ at: 0, value: 0 }, { at: 1, value: 1 }] }], seconds: 0.02, delay: 0, runs: null, backAndForth: true, easing: 'linear', starts: true };
  it('cannot flash faster than any other', async () => {
    const page = await open(given([flash]));
    let turns = 0;
    let [was, going] = [page.surface().opacity, 0];
    for (let i = 0; i < 400; i++) {
      page.frame(0.005);
      const now = page.surface().opacity;
      const way = Math.sign(now - was);
      if (way && way !== going) turns++;
      if (way) going = way;
      was = now;
    }
    expect(turns).toBeGreaterThan(3);
    expect(turns / 2 / 2).toBeLessThanOrEqual(3.5);
  });
  it.each([
    ['not a list', 'go'],
    ['nothing in it', [null, 3, {}]],
    ['places that are no numbers', [{ ...flash, tracks: [{ property: 'position', keys: [{ at: 0, value: [0, 0, 0] }, { at: 1, value: ['a', null, 1] }] }] }]],
    ['a word it does not know', [{ ...flash, tracks: [{ property: 'constructor', keys: [{ at: 0, value: 0 }, { at: 1, value: 1 }] }] }]],
    ['no time at all', [{ ...flash, seconds: 0 }]],
    ['no steps', [{ ...flash, tracks: null }]],
  ])('with %s is drawn, and stays still', async (_what, animations) => {
    const page = await open(given(animations));
    page.run(0.5);
    near(page.at(), [0, 0, 0]);
    expect(page.surface().opacity).toBe(1);
  });
});
