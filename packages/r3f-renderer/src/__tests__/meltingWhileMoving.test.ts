/** Ice that an animation moves or resizes melts as still ice does. In the real window, frame by frame. */
import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { Box3, Vector3, type Mesh } from 'three';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const read = (body: string): R3FNode =>
  JSON.parse(JSON.stringify(toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parseHolo(`composition "S" {\n${body}\n}`).ast!))));
/** As damp as leaves melting ice neither dew nor makes it dry: what is looked at here is only that it moves. */
const HOT = 'environment { temperature: 80 humidity: 1.29 clock: 600 }';
const ice = (inside = '', at = '[0, 1, 0]') => `${HOT} object "Ice" { geometry: "cube" scale: 0.1 position: ${at} material: "ice" temperature: 0 ${inside} }`;
const SLIDES = 'animation "go" { property: "position.x" from: 0 to: 2 duration: 1000 easing: "linear" autoplay: true loop: infinite yoyo: true }';
const SWELLS = 'animation "go" { property: "scale" from: 0.1 to: 0.2 duration: 1000 easing: "linear" autoplay: true loop: infinite yoyo: true }';

/** `also` is put on what a scene holds first, for what one scene file alone does not give it. */
async function open(body: string, also: Record<string, unknown> = {}) {
  const canvas = Object.assign(new EventTarget(), { style: {}, width: 100, height: 100 });
  const gl = {
    domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } });
  let state!: RootState;
  close = async () => act(async () => root.unmount());
  const show = async (next: string) => {
    const node = read(next);
    Object.assign(node.children!.find(({ id }) => id === 'Ice')?.props ?? {}, also);
    await act(async () => void (state = root.render(createElement(HoloSceneIRRenderer, { node, falls: true } as never)).getState()));
  };
  await show(body);
  const mesh = () => {
    let found: Mesh | undefined;
    state.scene.traverse((o) => void (o.userData.nodeId === 'Ice' && (o as Mesh).isMesh && (found = o as Mesh)));
    return found!;
  };
  return {
    mesh,
    show,
    scene: () => state.scene,
    frames(count: number, each?: (ice: Mesh) => void) {
      for (let i = 0; i < count; i++) {
        state.internal.subscribers.forEach((s) => s.ref.current(state, 0.05));
        each?.(mesh());
      }
    },
  };
}
const sizeOf = (mesh: Mesh) => (mesh.updateWorldMatrix(true, false), new Box3().setFromObject(mesh));
/** How large it is drawn after so many frames of 0.05 seconds, 0 when it is gone. */
async function after(body: string, count = 200) {
  const page = await open(body);
  page.frames(count);
  const x = page.mesh().visible ? sizeOf(page.mesh()).getSize(new Vector3()).x : 0;
  await close!();
  close = undefined;
  return x;
}

describe('melting while an animation moves it', () => {
  it('melts as fast as when it stands still', async () => {
    const [still, slides] = [await after(ice()), await after(ice(SLIDES))];
    expect(still).toBeLessThan(0.09);
    expect(still).toBeGreaterThan(0.02);
    expect(slides).toBeCloseTo(still, 3);
  });
  it('is never seen whole again in between, and its foot stays as high as it was', async () => {
    const page = await open(ice(SLIDES).replace('clock: 600', 'clock: 3000')); // some melts before the first picture
    let [last, most] = [Infinity, 0];
    page.frames(40, (one) => {
      const box = sizeOf(one);
      const { x } = box.getSize(new Vector3());
      expect(x).toBeLessThan(last + 1e-6);
      expect(box.min.y).toBeCloseTo(0.95, 4);
      [last, most] = [x, Math.max(most, one.position.x)];
    });
    expect(most).toBeGreaterThan(1.9); // it did go all the way
  });
  it('one that swells and shrinks melts too, and still swells', async () => {
    const page = await open(ice(SWELLS));
    const seen: number[] = [];
    page.frames(200, (one) => seen.push(sizeOf(one).getSize(new Vector3()).x));
    expect(Math.max(...seen.slice(0, 40))).toBeGreaterThan(0.18); // twice as wide, less what melted on the way
    expect(Math.max(...seen.slice(160))).toBeLessThan(0.17);
    expect(Math.max(...seen.slice(160))).toBeGreaterThan(1.8 * Math.min(...seen.slice(160)));
  });
  it('one that grows from nothing on a hot stove is not melted before it is there', async () => {
    const stove = 'object "Stove" { geometry: "box" scale: [1, 0.1, 1] position: [0, 0.9, 0] material: "steel" temperature: 200 stays_at: true }';
    const grows = (first: number, clock: number, lasts: number) =>
      `${ice(`animation "go" { property: "scale" from: 0 to: 0.1 duration: ${lasts} autoplay: true }`, '[0, 0.952, 0]')} ${stove}`.replace('clock: 600', `clock: ${clock}`).replace('scale: 0.1 position', `scale: ${first} position`);
    expect(await after(grows(0.1, 60, 5000).replace('temperature: 0', 'temperature: -20'), 100)).toBeGreaterThan(0.09);
    expect(await after(grows(0, 1, 600), 30)).toBeGreaterThan(0.095);
  });
  it('put elsewhere by the scene it is whole again, there', async () => {
    const page = await open(ice(SLIDES));
    page.frames(200);
    expect(sizeOf(page.mesh()).getSize(new Vector3()).x).toBeLessThan(0.09);
    await page.show(ice(SLIDES, '[0, 3, 0]'));
    page.frames(1);
    const box = sizeOf(page.mesh());
    expect(box.getSize(new Vector3()).x).toBeGreaterThan(0.099); // it begins to melt again at once
    expect(box.min.y).toBeCloseTo(2.95, 4);
  });
});

describe('wind from the words of a scene', () => {
  it('blows in the window', async () => {
    const dryer = (wind: string) => `environment { temperature: 20 clock: 20 } object "Dryer" { geometry: "cube" scale: 0.1 position: [-0.15, 1, 0] temperature: 100 stays_at: true ${wind} } object "Ice" { geometry: "cube" scale: 0.1 position: [0, 1, 0] material: "ice" temperature: 0 }`;
    const [still, windy] = [await after(dryer(''), 400), await after(dryer('@wind(direction: [1, 0, 0], strength: 20)'), 400)];
    expect(0.1 - windy).toBeGreaterThan(3 * (0.1 - still));
  });
  it.each(['', '@wind(direction: [1, 0, 0], strength: 1)'])('leaves the works of a clock on a part %s', async (wind) => {
    const works = { train: 0 };
    const page = await open(ice(wind), { works });
    const hung: Record<string, unknown>[] = [];
    page.scene().traverse(({ userData }) => void (userData.works && hung.push(userData)));
    expect(hung).toEqual([expect.objectContaining({ works, key: page.mesh().userData.sceneKey, moves: true, ...(wind && { wind: expect.anything() }) })]);
  });
});
