/**
 * The scene renderer plays animate / animSpeed. Runs the real renderer frame by frame with a
 * stand-in for the graphics card, and reads where the objects are.
 */
import { afterEach, describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { Vector3, type Mesh, type Object3D, type Scene } from 'three';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function open() {
  const canvas = Object.assign(new EventTarget(), { style: {}, width: 100, height: 100 });
  const gl = {
    render() {},
    setSize() {},
    setPixelRatio() {},
    dispose() {},
    shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  await root.configure({
    gl: () => gl as never,
    frameloop: 'never',
    size: { width: 100, height: 100, top: 0, left: 0 },
  });
  let state!: RootState;
  close = async () => {
    await act(async () => root.unmount());
  };
  return {
    async show(...nodes: R3FNode[]) {
      const scene: R3FNode = { type: 'group', id: 'root', props: {}, children: nodes };
      await act(async () => {
        state = root.render(createElement(HoloSceneIRRenderer, { node: scene })).getState();
      });
    },
    /** Let `seconds` pass in frames of a fiftieth of a second. */
    run(seconds: number) {
      const frames = Math.round(seconds * 50);
      for (let i = 0; i < frames; i++) state.internal.subscribers.forEach((s) => s.ref.current(state, 0.02));
    },
    sleep(seconds: number) {
      state.internal.subscribers.forEach((s) => s.ref.current(state, seconds));
    },
    where(id: string) {
      let found: Object3D | undefined;
      (state.scene as Scene).traverse((o) => {
        if ((o as Mesh).isMesh && o.userData.nodeId === id) found = o;
      });
      if (!found) throw new Error(`no ${id}`);
      state.scene.updateMatrixWorld(true);
      return {
        at: found.getWorldPosition(new Vector3()).toArray(),
        up: new Vector3(0, 1, 0).transformDirection(found.matrixWorld).toArray(),
        front: new Vector3(0, 0, 1).transformDirection(found.matrixWorld).toArray(),
      };
    },
  };
}

const thing = (id: string, props: Record<string, unknown>, children: R3FNode[] = []): R3FNode => ({
  type: 'mesh',
  id,
  props: { hsType: 'sphere', args: [0.5, 8, 8], position: [2, 1, 3], ...props },
  children,
});

function near(actual: number[], expected: number[]) {
  actual.forEach((n, i) => expect(n).toBeCloseTo(expected[i], 5));
}

describe('scene renderer motions', () => {
  it('an object with no motion, or a word that is not one, stays put', async () => {
    const page = await open();
    await page.show(thing('A', {}), thing('B', { animate: 'jiggle' }));
    page.run(0.3);
    near(page.where('A').at, [2, 1, 3]);
    near(page.where('B').at, [2, 1, 3]);
  });

  it('bounce: up one unit in half a second and back down', async () => {
    const page = await open();
    await page.show(thing('Ball', { animate: 'bounce' }));
    near(page.where('Ball').at, [2, 1, 3]);
    page.run(0.5);
    near(page.where('Ball').at, [2, 2, 3]);
    page.run(0.48);
    expect(page.where('Ball').at[1]).toBeLessThan(1.1);
  });

  it('spin: turns on the spot, wherever the object is', async () => {
    const page = await open();
    await page.show(thing('Top', { animate: 'spin' }));
    page.run(0.5);
    const { at, front } = page.where('Top');
    near(at, [2, 1, 3]);
    near(front, [Math.sin(1), 0, Math.cos(1)]);
  });

  it('sway: leans and drifts, first one way and then the other', async () => {
    const page = await open();
    await page.show(thing('Reed', { animate: 'sway' }));
    page.run(0.78);
    expect(page.where('Reed').at[0]).toBeCloseTo(1.7, 2);
    expect(page.where('Reed').up[0]).toBeLessThan(-0.25);
    page.run(1.58);
    expect(page.where('Reed').at[0]).toBeCloseTo(2.3, 2);
    expect(page.where('Reed').up[0]).toBeGreaterThan(0.25);
  });

  it('slower: the same motion at half the speed gets half as far', async () => {
    const page = await open();
    await page.show(
      thing('Fast', { animate: 'spin', animSpeed: 1 }),
      thing('Slow', { animate: 'spin', animSpeed: 0.5 }),
      thing('High', { animate: 'bounce', animSpeed: 0.5 })
    );
    page.run(0.5);
    near(page.where('Fast').front, [Math.sin(1), 0, Math.cos(1)]);
    near(page.where('Slow').front, [Math.sin(0.5), 0, Math.cos(0.5)]);
    near(page.where('High').at, [2, 1.75, 3]);
    page.run(0.5);
    near(page.where('High').at, [2, 2, 3]);
  });

  it('changing the speed while it moves carries on from where it is', async () => {
    const page = await open();
    await page.show(thing('Ball', { animate: 'bounce', animSpeed: 1 }));
    page.run(5.24);
    const before = page.where('Ball').at[1];
    await page.show(thing('Ball', { animate: 'bounce', animSpeed: 0.5 }));
    page.run(0.02);
    expect(Math.abs(page.where('Ball').at[1] - before)).toBeLessThan(0.05);
  });

  it('taking the motion away puts the object back', async () => {
    const page = await open();
    await page.show(thing('Ball', { animate: 'sway' }));
    page.run(0.5);
    await page.show(thing('Ball', {}));
    page.run(0.1);
    near(page.where('Ball').at, [2, 1, 3]);
    near(page.where('Ball').up, [0, 1, 0]);
  });

  it('things inside a moving object go with it', async () => {
    const page = await open();
    await page.show(thing('P', { animate: 'bounce' }, [thing('C', { position: [2, 3, 3] })]));
    page.run(0.5);
    near(page.where('C').at, [2, 4, 3]);
  });

  it('a whole group moves about its own place', async () => {
    const page = await open();
    const group = (animate?: string): R3FNode => ({
      type: 'group',
      id: 'G',
      props: { position: [5, 0, 0], ...(animate ? { animate } : {}) },
      children: [thing('In', { position: [1, 0, 0] })],
    });
    await page.show(group());
    page.run(0.5);
    near(page.where('In').at, [6, 0, 0]);
    await page.show(group('spin'));
    page.run(0.5);
    near(page.where('In').at, [5 + Math.cos(1), 0, -Math.sin(1)]);
  });

  it('a tab that slept does not throw the object about', async () => {
    const page = await open();
    await page.show(thing('Top', { animate: 'spin' }));
    page.sleep(600);
    near(page.where('Top').front, [Math.sin(0.2), 0, Math.cos(0.2)]);
  });
});
