/** Which shape a thing has in the browser runner, and which things have none. */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { eventBus } from '../events';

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
const corners = (id: string) => {
  const { geometry } = thing(id) as THREE.Mesh;
  return geometry.getAttribute('position')?.count ?? 0;
};
const BALL = 'object "Ball" { geometry: "sphere" position: [0, 1, 0] }';

it.each([
  ['a name for its parts', `object "A" { position: [5, 0, 0] ${BALL} }`],
  ['an empty one', `object "A" { type: "empty" position: [5, 0, 0] ${BALL} }`],
  ['one whose template is missing', `object "A" using "Gone" { position: [5, 0, 0] ${BALL} }`],
  [
    'one made with a template that only has a place',
    `template "T" { position: [5, 0, 0] } object "A" using "T" { ${BALL} }`,
  ],
])('%s shows nothing, and its part is where it was', async (_, text) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await world(text);
  expect(corners('A')).toBe(0);
  expect(corners('Ball')).toBeGreaterThan(24);
  expect(thing('Ball').getWorldPosition(new THREE.Vector3()).toArray()).toEqual([5, 1, 0]);
});

it('a thing that shows nothing is not clicked, and draws and falls without a word', async () => {
  const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
  await world(`object "A" @physics { ${BALL} }`);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 5), new THREE.Vector3(0, 0, -1));
  expect(ray.intersectObject(thing('A'), false)).toEqual([]);
  expect(new THREE.Box3().setFromObject(thing('A')).isEmpty()).toBe(false);
  expect(warn).not.toHaveBeenCalled();
});

it('one whose template is missing shows nothing, unless it says how it looks', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await world('object "A" using "Gone" { } object "B" using "Gone" { color: "#ff0000" }');
  expect([corners('A'), corners('B')]).toEqual([0, 24]);
});

it('a hidden thing is there, and is shown again when it is told', async () => {
  await world(
    `object "A" { geometry: "cube" visible: false ${BALL} } object "B" { visible: true }`
  );
  expect([thing('A').visible, thing('B').visible]).toEqual([false, true]);
  expect(corners('A')).toBe(24);
});

it.each([
  ['a thing that says nothing', 'object "A" { }'],
  ['a coloured thing with parts', `object "A" { color: "#ff0000" ${BALL} }`],
  [
    'one whose template gives it a look',
    `template "T" { color: "#ff0000" } object "A" using "T" { ${BALL} }`,
  ],
])('%s is still a box', async (_, text) => {
  await world(text);
  expect((thing('A') as THREE.Mesh).geometry).toBeInstanceOf(THREE.BoxGeometry);
});

it.each([
  ['geometry: "tetrahedron"', THREE.TetrahedronGeometry, 0.5],
  ['geometry: "octahedron"', THREE.OctahedronGeometry, 0.5],
  ['geometry: "dodecahedron"', THREE.DodecahedronGeometry, 0.5],
  ['geometry: "icosahedron"', THREE.IcosahedronGeometry, 0.5],
  ['geometry: "icosahedron" radius: 2', THREE.IcosahedronGeometry, 2],
  ['geometry: "circle"', THREE.CircleGeometry, 0.5],
  ['mesh: "circle" radius: 3', THREE.CircleGeometry, 3],
  ['geometry: "disc"', THREE.CircleGeometry, 0.5],
  ['geometry: "ring"', THREE.RingGeometry, 0.5],
  ['geometry: "tube"', THREE.CylinderGeometry, undefined],
  ['mesh: "sphere"', THREE.SphereGeometry, 0.5],
])('%s is drawn as itself', async (words, kind, radius) => {
  await world(`object "A" { ${words} }`);
  const { geometry } = thing('A') as THREE.Mesh;
  expect(geometry).toBeInstanceOf(kind);
  if (radius) {
    geometry.computeBoundingSphere();
    expect(geometry.boundingSphere!.radius).toBeCloseTo(radius, 2);
  }
});

it('a shape that names a file is that model, and no box', async () => {
  const load = vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation(() => {});
  await world('object "A" { geometry: "chair.glb" } object "B" { model: "table.glb" }');
  expect(load.mock.calls.map(([file]) => file)).toEqual(['chair.glb', 'table.glb']);
  expect([thing('A'), thing('B')]).toEqual([undefined, undefined]);
});
