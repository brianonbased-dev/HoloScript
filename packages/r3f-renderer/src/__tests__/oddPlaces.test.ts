/**
 * A place, turn or size the window cannot use must not take the page down. three.js throws when
 * one that is not three numbers is set, and nothing on the page catches it. Runs the real renderer
 * with a stand-in for the graphics card, as openingViewLive.test.ts does.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import type { R3FNode } from '@holoscript/core';
import { sceneForWindow } from '../utils/sceneForWindow';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';

vi.mock('../components/SceneControls', () => ({ SceneControls: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

async function show(nodes: R3FNode[]) {
  const canvas = Object.assign(new EventTarget(), {
    style: {}, width: 600, height: 400, clientHeight: 400, tabIndex: -1, focus() {}, blur() {}, removeAttribute() {}, setAttribute() {}, setPointerCapture() {}, ownerDocument: new EventTarget(),
  });
  const gl = {
    domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 600, height: 400, top: 0, left: 0 } });
  close = async () => {
    await act(async () => root.unmount());
  };
  let state!: RootState;
  await act(async () => {
    state = root.render(createElement(HoloSceneIRRenderer, { lookAround: true, falls: true, node: { type: 'group', id: 'S', props: {}, children: nodes } })).getState();
  });
  const drawn: THREE.Mesh[] = [];
  state.scene.traverse((o) => void (o.userData.nodeId && drawn.push(o as THREE.Mesh)));
  return (id: string) => drawn.find((o) => o.userData.nodeId === id);
}
const ball = (id: string, more: Record<string, unknown> = {}): R3FNode => ({ type: 'mesh', id, props: { hsType: 'sphere', size: 1, ...more }, children: [] });

const ODD: [string, unknown][] = [
  ['words', 'top-left'], ['yes', true], ['named numbers', { x: 1, y: 2, z: 3 }], ['a name to look up', { __ref: 'state.at' }],
  ['two numbers', [1, 2]], ['a list with a gap', [1, null, 3]], ['nothing', null],
];

describe.each(ODD)('%s', (_, odd) => {
  it.each(['position', 'rotation', 'scale'])('as the %s of a thing leaves only that out', async (word) => {
    const find = await show([ball('Odd', { position: [1, 2, 3], rotation: [0, 90, 0], scale: [2, 2, 2], [word]: odd }), ball('Next', { position: [4, 5, 6] })]);
    const { position, rotation, scale } = find('Odd')!;
    expect(position.toArray()).toEqual(word === 'position' ? [0, 0, 0] : [1, 2, 3]);
    expect(rotation.y).toBeCloseTo(word === 'rotation' ? 0 : Math.PI / 2);
    expect(scale.toArray()).toEqual(word === 'scale' ? [1, 1, 1] : [2, 2, 2]);
    expect(find('Next')!.position.toArray()).toEqual([4, 5, 6]);
  });
  it('on a group, a light, a sign or a camera keeps the scene up', async () => {
    const at = { position: odd, rotation: odd, scale: odd };
    const find = await show([
      { type: 'group', id: 'G', props: at, children: [ball('In', { position: [1, 0, 0] })] },
      { type: 'pointLight', id: 'L', props: at, children: [] },
      { type: 'directionalLight', id: 'D', props: at, children: [] },
      { type: 'Camera', id: 'C', props: { ...at, lookAt: odd }, children: [] },
      ball('Out'),
    ]);
    expect(find('In')!.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([1, 0, 0]);
    expect(find('Out')).toBeDefined();
  });
});

it('one number is still a size', async () => {
  expect((await show([ball('A', { scale: 0.5 })]))('A')!.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
});

describe('words three.js has its own use for', () => {
  it("a material's own `type` is left out, and the rest of it stays", async () => {
    const said = ball('A', { materialProps: { type: 'shader', roughness: 0.2 } });
    const material = (await show([said]))('A')!.material as THREE.MeshStandardMaterial;
    expect([material.type, material.roughness]).toEqual(['MeshPhysicalMaterial', 0.2]);
    expect(said.props.materialProps).toMatchObject({ type: 'shader' });
  });
  it.each(['hemisphereLight', 'ambientLight', 'rectAreaLight'])('a %s casts no shadow, whatever the scene says', (type) => {
    expect(sceneForWindow({ type, id: 'L', props: { castShadow: true }, children: [] }).props).toEqual({ castShadow: false });
  });
  it.each(['directionalLight', 'pointLight', 'spotLight'])('a %s still does', (type) => {
    expect(sceneForWindow({ type, id: 'L', props: { castShadow: true }, children: [] }).props).toEqual({ castShadow: true, 'shadow-normalBias': 0.03 });
  });
});
