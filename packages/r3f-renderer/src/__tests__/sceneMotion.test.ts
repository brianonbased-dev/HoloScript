/**
 * The scene renderer plays animate / animSpeed. Runs the real renderer frame by frame with a
 * stand-in for the graphics card, and reads where the objects are.
 */
import { afterEach, describe, it, expect } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { Vector3, type Material, type Mesh, type Object3D, type Scene } from 'three';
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
        size: found.getWorldScale(new Vector3()).x,
        material: (found as Mesh).material as Material,
        mesh: found as Mesh,
        page: state,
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
    // C is placed from P, which is at [2, 1, 3] and one up by now.
    near(page.where('C').at, [4, 5, 6]);
  });

  it('parts turn with what they belong to', async () => {
    const page = await open();
    await page.show(thing('P', { rotation: [0, 90, 0] }, [thing('C', { position: [1, 0, 0] })]));
    near(page.where('C').at, [2, 1, 2]);
  });

  it('a name for its parts is not drawn, and they are', async () => {
    const page = await open();
    await page.show(thing('Lamp', { holds: true }, [thing('Post', { position: [0, 1, 0] })]));
    expect(() => page.where('Lamp')).toThrow('no Lamp');
    near(page.where('Post').at, [2, 2, 3]);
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

  it('float, back and forth, pulse: each from its own place and size', async () => {
    const page = await open();
    await page.show(
      thing('Cloud', { animate: 'float' }),
      thing('Saw', { animate: 'oscillate' }),
      thing('Heart', { animate: 'pulse', scale: 2 }),
      thing('Slow', { animate: 'grow-shrink' })
    );
    page.run(0.5);
    near(page.where('Cloud').at, [2, 1 + Math.sin(1) * 0.3, 3]);
    near(page.where('Saw').at, [2 + Math.sin(1), 1, 3]);
    near(page.where('Heart').at, [2, 1, 3]);
    expect(page.where('Heart').size).toBeCloseTo(2 * (1 + Math.sin(1.5) * 0.15), 5);
    expect(page.where('Slow').size).toBeCloseTo(1 + Math.sin(0.5) * 0.4, 5);
  });

  it('flicker: fainter for a moment, and put back when it stops', async () => {
    const page = await open();
    await page.show(thing('Bulb', { animate: 'flicker' }));
    page.run(0.3);
    const lit = 1 - Math.abs(Math.sin(1.5) * Math.sin(0.93)) * 0.7;
    expect(page.where('Bulb').material.opacity).toBeCloseTo(lit, 5);
    await page.show(thing('Bulb', {}));
    page.run(0.02);
    expect(page.where('Bulb').material).toMatchObject({ opacity: 1, transparent: false });
  });
});

describe('what is around a scene', () => {
  const plain = (type: string, props: Record<string, unknown>, id?: string): R3FNode => ({ type, id, props, children: [] });

  it('sky, fog and camera are set, changed and put back', async () => {
    const page = await open();
    await page.show(thing('A', {}));
    const { page: state } = page.where('A');
    const start = state.camera.position.toArray();
    expect(state.scene.background).toBeNull();
    await page.show(
      thing('A', {}),
      plain('Environment', { preset: 'night' }),
      plain('fog', { color: '#ffffff', near: 2, far: 9 }),
      plain('Camera', { position: [0, 9, 0.1], lookAt: [0, 9, -5], fov: 30 }, '__camera')
    );
    const night = state.scene.background as unknown as { isTexture: boolean; uuid: string };
    expect(night.isTexture).toBe(true);
    expect(state.scene.fog).toMatchObject({ near: 2, far: 9 });
    near(state.camera.position.toArray(), [0, 9, 0.1]);
    expect(state.camera.getWorldDirection(new Vector3()).z).toBeLessThan(-0.99);
    expect((state.camera as unknown as { fov: number }).fov).toBe(30);
    await page.show(thing('A', {}), plain('Environment', { preset: 'sunset' }));
    expect((state.scene.background as unknown as { uuid: string }).uuid).not.toBe(night.uuid);
    expect(state.scene.fog).toBeNull();
    await page.show(thing('A', {}));
    expect(state.scene.background).toBeNull();
    near(state.camera.position.toArray(), start);
  });

  it('only shiny things reflect', async () => {
    const page = await open();
    await page.show(thing('Metal', { materialProps: { metalness: 1 } }), thing('Clay', {}));
    const map = (id: string) => (page.where(id).material as unknown as { envMap: unknown }).envMap;
    expect(map('Metal')).toBeTruthy();
    expect(map('Clay')).toBeNull();
    // In a sunset it reflects the sunset; at night it reflects a lit room, not the dark.
    const metal = thing('Metal', { materialProps: { metalness: 1 } });
    await page.show(metal, plain('Environment', { preset: 'sunset' }));
    expect(map('Metal')).toBe(page.where('Metal').page.scene.background);
    await page.show(metal, plain('Environment', { preset: 'night' }));
    expect(map('Metal')).toBeTruthy();
    expect(map('Metal')).not.toBe(page.where('Metal').page.scene.background);
  });

  it('shadows are drawn only when asked for', async () => {
    const page = await open();
    await page.show(thing('A', {}), thing('B', {}));
    expect(page.where('A').page.gl.shadowMap.enabled).toBeFalsy();
    expect(page.where('B').mesh.receiveShadow).toBe(false);
    await page.show(thing('A', { cast_shadows: true }), thing('B', {}));
    expect(page.where('A').page.gl.shadowMap.enabled).toBe(true);
    expect(page.where('A').mesh.castShadow).toBe(true);
    expect(page.where('B').mesh).toMatchObject({ castShadow: false, receiveShadow: true });
  });

  it('shadows come back when the page redraws, which switches them off', async () => {
    const page = await open();
    await page.show(thing('A', { cast_shadows: true }));
    const { gl } = page.where('A').page;
    const made = page.where('A').material.version;
    gl.shadowMap.enabled = false; // what <Canvas> does each time
    page.run(0.02);
    expect(gl.shadowMap.enabled).toBe(true);
    expect(page.where('A').material.version).toBeGreaterThan(made);
    await page.show(thing('A', {}));
    page.run(0.02);
    expect(gl.shadowMap.enabled).toBe(false);
  });
});
