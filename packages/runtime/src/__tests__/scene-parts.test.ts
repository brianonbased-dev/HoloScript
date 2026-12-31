/** How large the parts of a thing are in the browser runner, as docs/guides/objects.md has it. */
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { emit, eventBus } from '../events';

let runtime: BrowserRuntime;
beforeEach(() => void vi.stubGlobal('window', new EventTarget()));
afterEach(() => {
  runtime?.dispose();
  eventBus.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const world = async (text: string) => {
  const canvas = Object.assign(new EventTarget(), {
    remove() {},
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
  });
  runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(50, 1, 0.1, 100),
    renderer: { domElement: canvas, dispose() {}, render() {} } as never,
  }) as BrowserRuntime;
  await runtime.load(`composition "T" {\n${text}\n}`);
};
const thing = (id: string) =>
  (runtime as unknown as { objectMap: Map<string, THREE.Object3D> }).objectMap.get(id)!;
const round = (v: THREE.Vector3) => v.toArray().map((n) => Math.round(n * 1000) / 1000 + 0);
const seen = (id = 'Clock') => {
  const one = thing(id);
  one.updateWorldMatrix(true, false);
  return {
    at: round(one.getWorldPosition(new THREE.Vector3())),
    size: round(one.getWorldScale(new THREE.Vector3())),
  };
};
const CLOCK = 'object "Clock" { geometry: "sphere" position: [0, 1, 0] scale: 0.5 }';
const tower = (words: string, name = 'Tower') =>
  `object "${name}" { geometry: "cube" position: [5, 0, 0] ${words} ${CLOCK} }`;
const KEPT = { at: [5, 1, 0], size: [0.5, 0.5, 0.5] };
const SHARED = { at: [5, 4, 0], size: [1, 2, 0.5] };

it.each([
  ['scale: [2, 4, 1]', KEPT],
  ['scale: [2, 4, 1] scale_parts: false', KEPT],
  ['scale: [2, 4, 1] scale_parts: true', SHARED],
])('a part of a thing with %s', async (words, where) => {
  await world(tower(words));
  expect(seen()).toEqual(where);
  expect(seen('Tower').size).toEqual([2, 4, 1]);
});

it('a part is turned with its thing, and keeps its shape', async () => {
  await world(tower('scale: [2, 4, 1] rotation: [0, 0, 90]'));
  expect(seen()).toEqual({ at: [4, 0, 0], size: [0.5, 0.5, 0.5] });
});

it('a template can say it', async () => {
  await world(`template "T" { geometry: "cube" scale: [2, 4, 1] scale_parts: true }
    object "Tower" using "T" { position: [5, 0, 0] ${CLOCK} }`);
  expect(seen()).toEqual(SHARED);
});

it('a group sizes what is in it, parts too', async () => {
  await world(`spatial_group "G" { scale: 2 ${tower('scale: [2, 4, 1]')} }`);
  expect(seen()).toEqual({ at: [10, 2, 0], size: [1, 1, 1] });
});

it('a part of a part keeps its own size', async () => {
  await world(`object "House" { geometry: "cube" scale: 3 ${tower('scale: [2, 4, 1]')} }`);
  expect(seen()).toEqual(KEPT);
});

it('a size that a click sets is of the thing alone', async () => {
  const click = 'on_click() { this.scale = 3 }';
  await world(tower(`scale: [2, 4, 1] ${click}`));
  emit('Tower.click');
  expect(seen('Tower').size).toEqual([3, 3, 3]);
  expect(seen()).toEqual(KEPT);
});

it('of the thing alone however many parts there are', async () => {
  const hand = 'object "Hand" { geometry: "cube" position: [0, 2, 0] }';
  await world(tower(`scale: [2, 4, 1] ${hand} on_click() { this.scale = 3 }`));
  emit('Tower.click');
  expect(seen('Hand')).toEqual({ at: [5, 2, 0], size: [1, 1, 1] });
  expect(seen()).toEqual(KEPT);
});

it('or of its parts too, when they are to have it', async () => {
  await world(tower('scale: [2, 4, 1] scale_parts: true on_click() { this.scale = 3 }'));
  emit('Tower.click');
  expect(seen()).toEqual({ at: [5, 3, 0], size: [1.5, 1.5, 1.5] });
});

it.each([
  ['', { at: [5, 1.5, 0], size: [0.75, 0.75, 0.75] }],
  ['scale_parts: true', { at: [5, 3, 0], size: [1.5, 1.5, 1.5] }],
])('parts grow as much as an animation makes the thing grow. %s', async (words, where) => {
  const grow = 'animation "g" { property: "scale" from: 2 to: 4 duration: 2 loop: infinite }';
  await world(tower(`scale: 2 ${grow} ${words}`));
  const { animations } = runtime as unknown as { animations: { update(seconds: number): void } };
  for (let i = 0; i < 10; i++) animations.update(0.1);
  expect(seen()).toEqual(where);
});

it('so it is while the thing is loading, and after', async () => {
  let loaded!: (file: { scene: THREE.Group; animations: [] }) => void;
  vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation(
    (_url, done) => void (loaded = done as never)
  );
  await world(tower('model: "tower.glb" scale: [2, 4, 1]').replace('geometry: "cube"', ''));
  expect(seen()).toEqual(KEPT);
  loaded({ scene: new THREE.Group(), animations: [] });
  expect(seen('Tower').size).toEqual([2, 4, 1]);
  expect(seen()).toEqual(KEPT);
});
