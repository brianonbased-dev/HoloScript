/**
 * The opening view in the renderer itself: when it is chosen, when it is kept, and what it leaves
 * alone. Runs the real renderer with a stand-in for the graphics card, as sceneMotion.test.ts does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { Vector3 } from 'three';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';

// The words along the bottom need a whole page, and have no say in where the scene is seen from.
vi.mock('../components/SceneControls', () => ({ SceneControls: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

const PAGE = [0, 2.5, 6];

async function open() {
  const canvas = Object.assign(new EventTarget(), {
    style: {}, width: 600, height: 400, clientHeight: 400, tabIndex: -1, focus() {}, blur() {}, removeAttribute() {}, setAttribute() {}, setPointerCapture() {}, ownerDocument: new EventTarget(),
  });
  const gl = {
    domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  const sized = (width: number, height: number) =>
    root.configure({ gl: () => gl as never, frameloop: 'never', camera: { position: PAGE as never, fov: 50 }, size: { width, height, top: 0, left: 0 } });
  await sized(600, 400);
  let state!: RootState;
  close = async () => {
    await act(async () => root.unmount());
  };
  return {
    async show(nodes: R3FNode[], { id = 'Mine', ...more }: { id?: string; walk?: boolean; lookAround?: boolean } = {}) {
      const node: R3FNode = { type: 'group', id, props: {}, children: nodes };
      await act(async () => {
        state = root.render(createElement(HoloSceneIRRenderer, { lookAround: true, ...more, node })).getState();
      });
    },
    async turnPhone(width: number, height: number) {
      await act(async () => state.setSize(width, height));
    },
    run(seconds: number) {
      for (let i = 0; i < seconds * 50; i++) state.internal.subscribers.forEach((s) => s.ref.current(state, 0.02));
    },
    key(key: string) {
      canvas.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key }));
    },
    eye: () => state.camera.position.toArray().map((n) => Math.round(n * 1000) / 1000 + 0),
    sees(at: number[]) {
      state.camera.updateMatrixWorld();
      const p = new Vector3(...at).project(state.camera);
      return Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) <= 1;
    },
  };
}

const ball = (id: string, position: number[], more: Record<string, unknown> = {}): R3FNode => ({
  type: 'mesh', id, props: { hsType: 'sphere', position, ...more }, children: [],
});
const FAR = [ball('Sun', [0, 0, 0]), ball('Moon', [15, 0, 0])];

describe('the opening view, in the window', () => {
  it('fits what would be out of sight, and leaves the rest where it was', async () => {
    const page = await open();
    await page.show([ball('Ball', [0, 0.5, 0])]);
    expect(page.eye()).toEqual(PAGE);
    await page.show(FAR, { id: 'Another' });
    expect(page.sees([15.4, 0, 0])).toBe(true);
    await page.show([ball('Ball', [0, 0.5, 0])], { id: 'Third' });
    expect(page.eye(), 'another scene starts afresh').toEqual(PAGE);
  });
  it('is for looking round by hand only: old viewers, and a camera the scene places, are as before', async () => {
    const page = await open();
    await page.show(FAR, { lookAround: false });
    expect(page.eye()).toEqual(PAGE);
    await page.show([...FAR, { type: 'Camera', id: '__camera', props: { fov: 40 }, children: [] }], { lookAround: false });
    expect(page.eye()).toEqual(PAGE);
    await page.show([...FAR, { type: 'Camera', id: '__camera', props: { position: [1, 2, 3] }, children: [] }]);
    expect(page.eye()).toEqual([1, 2, 3]);
  });
  it('stays through a change, with the visitor\u2019s own turn of it', async () => {
    const page = await open();
    await page.show(FAR);
    page.key('ArrowRight');
    const turned = page.eye();
    await page.show([ball('Sun', [0, 0, 0], { color: '#0000ff' }), ball('Moon', [15, 0, 0])]);
    expect(page.eye()).toEqual(turned);
    await page.show([ball('Sun', [0, 0, 0])]);
    expect(page.eye(), 'taking something out does not move it').toEqual(turned);
  });
  it('goes back when a change puts something out of sight', async () => {
    const page = await open();
    await page.show([ball('Sun', [0, 0, 0])]);
    await page.show(FAR);
    expect(page.sees([15.4, 0, 0])).toBe(true);
  });
  it('is the same whenever a change comes, in the middle of a bounce too', async () => {
    const page = await open();
    const bouncing = (color: string) => [ball('Ball', [0, 3, 0], { animate: 'bounce', color })];
    await page.show(bouncing('#ff0000'));
    const first = page.eye();
    expect(first).not.toEqual(PAGE);
    expect(page.sees([0, 4.5, 0]), 'the top of the bounce').toBe(true);
    page.run(0.5);
    await page.show(bouncing('#0000ff'));
    expect(page.eye()).toEqual(first);
  });
  it('0 comes back to it', async () => {
    const page = await open();
    await page.show(FAR);
    const first = page.eye();
    page.key('ArrowRight');
    page.key('-');
    expect(page.eye()).not.toEqual(first);
    page.key('0');
    expect(page.eye()).toEqual(first);
  });
  it('fits again when a phone is turned', async () => {
    const page = await open();
    await page.show([ball('A', [-2.4, 0, 0]), ball('B', [2.4, 0, 0])]);
    expect(page.eye()).toEqual(PAGE);
    await page.turnPhone(300, 400);
    expect(page.eye()).not.toEqual(PAGE);
    expect(page.sees([2.9, 0, 0])).toBe(true);
  });
  it('walking starts where it always did, and looking comes back to the opening view', async () => {
    const page = await open();
    await page.show(FAR);
    const first = page.eye();
    await page.show(FAR, { walk: true });
    expect(page.eye()[2], 'not where the opening view was').toBeCloseTo(6, 1);
    await page.show(FAR);
    expect(page.eye()).toEqual(first);
  });
});
