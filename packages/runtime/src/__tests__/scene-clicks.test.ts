/**
 * A real press on the canvas, down to the steps it sets off: in the browser runner, with the camera
 * at [0, 0, 10] looking at the middle of a page of 200 by 200.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { eventBus } from '../events';

let runtime: BrowserRuntime;
let canvas: EventTarget;
let camera: THREE.PerspectiveCamera;

beforeEach(() => void vi.stubGlobal('window', new EventTarget()));
afterEach(() => {
  runtime.dispose();
  eventBus.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const world = async (text: string) => {
  canvas = Object.assign(new EventTarget(), {
    remove() {},
    style: {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }),
  });
  camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 10);
  runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera,
    renderer: { domElement: canvas, dispose() {} } as never,
  }) as BrowserRuntime;
  await runtime.load(`composition "T" {\nstate { n: 0, heard: [] }\n${text}\n}`);
};
const thing = (id: string) =>
  (runtime as unknown as { objectMap: Map<string, THREE.Object3D> }).objectMap.get(
    id
  ) as THREE.Mesh;
const heard = () => runtime.getState().heard;

/** Where a place in the world is on the page. */
const onPage = (x: number, y: number, z = 0.5) => {
  camera.updateMatrixWorld();
  const at = new THREE.Vector3(x, y, z).project(camera);
  return { clientX: (at.x + 1) * 100, clientY: (1 - at.y) * 100 };
};
type Where = { clientX: number; clientY: number };
const send = (type: string, where: Where, more = {}) =>
  void canvas.dispatchEvent(
    Object.assign(new Event(type), { isPrimary: true, button: 0, ...where, ...more })
  );
const click = (x: number, y: number) => {
  send('pointerdown', onPage(x, y));
  send('pointerup', onPage(x, y));
};

const BALL = 'object "Ball" { geometry: "cube"\nposition: [2, 0, 0] }';
const PANEL = `object "Panel" { geometry: "cube"
  position: [-2, 0, 0]
  object "Yes" { geometry: "cube"
    position: [0, 2, 0] }
}`;

it('a click on a thing reaches what waits for it, with its name and the place', async () => {
  await world(`${BALL}\non(Ball, "click") { state.heard = [event.target, event.point[2]] }`);
  click(2, 0);
  expect(heard()).toEqual(['Ball', expect.closeTo(0.5)]);
});

it('a click beside it reaches nothing', async () => {
  await world(`${BALL}\non(Ball, "click") { state.n += 1 }`);
  click(0, 0);
  expect(runtime.getState().n).toBe(0);
});

it('a click on a part is told to the part, and then to what it is inside', async () => {
  await world(`${PANEL}\n${BALL}
    on(Yes, "click") { state.heard = ["part", event.target] }
    on(Panel, "click") { state.heard = [state.heard[0], event.target, "panel"] }
    on(Ball, "click") { state.n += 1 }`);
  click(-2, 2);
  expect(heard()).toEqual(['part', 'Yes', 'panel']);
  expect(runtime.getState().n).toBe(0);
  click(-2, 0);
  expect(heard()).toEqual(['part', 'Panel', 'panel']);
});

it.each([
  ['a drag', () => (send('pointerdown', onPage(2, 0)), send('pointerup', onPage(1.6, 0)))],
  [
    'let go on another thing',
    () => (send('pointerdown', onPage(0, 0)), send('pointerup', onPage(2, 0))),
  ],
  [
    'the other button',
    () => (
      send('pointerdown', onPage(2, 0), { button: 2 }),
      send('pointerup', onPage(2, 0), { button: 2 })
    ),
  ],
  [
    'a second finger',
    () => (
      send('pointerdown', onPage(2, 0)),
      send('pointerdown', onPage(0, 0), { isPrimary: false }),
      send('pointerup', onPage(2, 0))
    ),
  ],
  [
    'one the page took away',
    () => (
      send('pointerdown', onPage(2, 0)),
      send('pointercancel', onPage(2, 0)),
      send('pointerup', onPage(2, 0))
    ),
  ],
  ['only letting go', () => send('pointerup', onPage(2, 0))],
])('%s is no click', async (_, act) => {
  await world(`${BALL}\non(Ball, "click") { state.n += 1 }`);
  act();
  expect(runtime.getState().n).toBe(0);
  click(2, 0);
  expect(runtime.getState().n).toBe(1);
});

it('a press on one thing let go on the next, a hair away, clicks neither', async () => {
  await world(`object "Left" { geometry: "cube"\nposition: [-0.5, 0, 0] }
    object "Right" { geometry: "cube"\nposition: [0.5, 0, 0] }
    on(Left, "click") { state.n += 1 }
    on(Right, "click") { state.n += 1 }`);
  send('pointerdown', onPage(-0.05, 0));
  send('pointerup', onPage(0.05, 0));
  expect(runtime.getState().n).toBe(0);
  click(0.05, 0);
  expect(runtime.getState().n).toBe(1);
});

it('both the press and the letting go are of the first button', async () => {
  await world(`${BALL}\non(Ball, "click") { state.n += 1 }`);
  send('pointerdown', onPage(2, 0), { button: 2 });
  send('pointerup', onPage(2, 0));
  expect(runtime.getState().n).toBe(0);
  send('pointerdown', onPage(2, 0));
  send('pointerup', onPage(2, 0), { button: 2 });
  expect(runtime.getState().n).toBe(0);
});

it('a colour reads as it was written', async () => {
  await world(`object "Ball" { geometry: "cube"
    color: "red"
    on_click() { state.heard = [this.color]
      this.color = this.color == "red" ? "blue" : "red" } }`);
  click(0, 0);
  expect(heard()).toEqual(['red']);
  click(0, 0);
  expect(heard()).toEqual(['blue']);
});

it('a finger that shakes a little still taps', async () => {
  await world(`${BALL}\non(Ball, "click") { state.n += 1 }`);
  const at = onPage(2, 0);
  send('pointerdown', at);
  send('pointerup', { clientX: at.clientX + 4, clientY: at.clientY });
  expect(runtime.getState().n).toBe(1);
});

it('the nearest thing gets it, and one that is hidden does not', async () => {
  await world(`
    object "Near" { geometry: "cube"
      position: [0, 0, 3]
      on_click() { this.visible = false } }
    object "Far" { geometry: "cube"
      on_click() { state.n += 1 } }`);
  click(0, 0);
  expect(runtime.getState().n).toBe(0);
  expect(thing('Near').visible).toBe(false);
  click(0, 0);
  expect(runtime.getState().n).toBe(1);
});

it('on_click inside a thing changes that thing, and back', async () => {
  await world(`object "Ball" { geometry: "cube"
    color: "#cc3333"
    on_click() { this.color = this.color == "#cc3333" ? "#2255cc" : "#cc3333"
      this.scale *= 2 } }`);
  const colour = () => (thing('Ball').material as THREE.MeshStandardMaterial).color.getHexString();
  expect(colour()).toBe('cc3333');
  click(0, 0);
  expect([colour(), thing('Ball').scale.x]).toEqual(['2255cc', 2]);
  click(0, 0);
  expect([colour(), thing('Ball').scale.x]).toEqual(['cc3333', 4]);
});

it('a thing remembers for itself, from its own state', async () => {
  const lamp = (name: string, x: number, steps: string, state = 'state { on: false }') =>
    `object "${name}" { geometry: "cube"\nposition: [${x}, 0, 0]\n${state}\non_click() { ${steps} } }`;
  const flip = 'state.on = !state.on\nif (state.on) { this.scale = 2 } else { this.scale = 1 }';
  await world(`${lamp('A', -3, flip)}\n${lamp('B', 0, flip)}
    ${lamp('C', 3, 'A.state.on = true\nstate.n = 7\nthis.scale = A.state.on ? 3 : 4', '')}`);
  const sizes = () => ['A', 'B', 'C'].map((name) => thing(name).scale.x);
  click(-3, 0);
  expect(sizes()).toEqual([2, 1, 1]);
  click(0, 0);
  expect(sizes()).toEqual([2, 2, 1]);
  click(-3, 0);
  expect(sizes()).toEqual([1, 2, 1]);
  click(3, 0);
  expect(sizes()).toEqual([1, 2, 3]);
  // Its own state is on now, so the next click is off.
  click(-3, 0);
  expect(sizes()).toEqual([1, 2, 3]);
  // `n` is no thing's, so it is the scene's.
  expect(runtime.getState()).toMatchObject({ n: 7 });
  expect(runtime.getState()).not.toHaveProperty('on');
});

it('two made with one template each remember for themselves, from where they say', async () => {
  await world(`template "Lamp" { geometry: "cube"\nstate { on: false }
      on_click() { this.state.on = !this.state.on\nthis.scale = this.state.on ? 2 : 1 } }
    object "A" using "Lamp" { position: [-2, 0, 0] }
    object "B" using "Lamp" { position: [2, 0, 0]\nstate { on: true } }`);
  click(-2, 0);
  expect([thing('A').scale.x, thing('B').scale.x]).toEqual([2, 1]);
  click(2, 0);
  expect([thing('A').scale.x, thing('B').scale.x]).toEqual([2, 1]);
  click(2, 0);
  expect([thing('A').scale.x, thing('B').scale.x]).toEqual([2, 2]);
});

it('on_click can change another thing, and its shine and how much it lets through', async () => {
  await world(`${BALL}\nobject "Button" { geometry: "cube"
    onClick() { Ball.emissive = "#ffee88"
      Ball.opacity = 0.5
      state.heard = [Ball.emissive, Ball.opacity] } }`);
  click(0, 0);
  const material = thing('Ball').material as THREE.MeshStandardMaterial;
  expect([material.emissive.getHexString(), material.opacity, material.transparent]).toEqual([
    'ffee88',
    0.5,
    true,
  ]);
  expect(heard()).toEqual(['#ffee88', 0.5]);
});

it('a thing does what it is made with does on a click, unless it says so itself', async () => {
  await world(`
    template "Key" { geometry: "cube"
      on_click() { this.scale = 2 } }
    object "A" using "Key" { position: [-2, 0, 0] }
    object "B" using "Key" { position: [2, 0, 0]
      on_click() { this.scale = 3 } }`);
  click(-2, 0);
  click(2, 0);
  expect([thing('A').scale.x, thing('B').scale.x]).toEqual([2, 3]);
});

it('this is no thing in steps that belong to none', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  await world(`${BALL}\non(Ball, "click") { this.scale = 5 }`);
  click(2, 0);
  expect(thing('Ball').scale.x).toBe(1);
  expect(said).toHaveBeenCalledTimes(1);
});

/** Right inside it: in the holder its parts are in. */
const isIn = (part: string, whole: string) => thing(part).parent?.parent === thing(whole);

it.each([
  ['', [2, 1, 0]],
  ['scale_parts: true', [3, 2, 0]],
])('a thing inside another moves and turns with it, however deep. %s', async (words, where) => {
  await world(`object "A" { geometry: "cube"
    position: [1, 0, 0]
    scale: 2
    ${words}
    object "B" { geometry: "cube"
      position: [1, 0, 0]
      object "C" { geometry: "cube"
        position: [0, 1, 0] } } }`);
  const at = thing('C').getWorldPosition(new THREE.Vector3());
  expect(at.toArray()).toEqual(where);
  expect(isIn('C', 'B')).toBe(true);
});

it('two parts with one name are two things, and each does its own steps', async () => {
  const lamp = (name: string, x: number) => `object "${name}" { geometry: "cube"
    position: [${x}, 0, 0]
    object "Bulb" { geometry: "cube"
      position: [0, 2, 0]
      on_click() { this.scale = 3
        state.heard = [event.target] } } }`;
  await world(`${lamp('Left', -2)}\n${lamp('Right', 2)}
    on Right.Bulb.click -> (e) { state.n += 1 }`);
  click(2, 2);
  expect([thing('Bulb').scale.x, thing('Right.Bulb').scale.x]).toEqual([1, 3]);
  expect(heard()).toEqual(['Bulb']);
  expect(runtime.getState().n).toBe(1);
  click(-2, 2);
  expect([thing('Bulb').scale.x, runtime.getState().n]).toEqual([3, 1]);
});

it('a name belongs to the outermost thing that has it', async () => {
  await world(`object "Box" { geometry: "cube"
    object "Ball" { geometry: "cube" } }\n${BALL}`);
  expect(isIn('Ball', 'Box')).toBe(false);
  expect(isIn('Box.Ball', 'Box')).toBe(true);
});

it('what is inside a model waits in its place while the model loads', async () => {
  vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation(() => {});
  await world(`object "Car" { model: "none.glb"
    position: [1, 0, 0]
    object "Horn" { geometry: "cube"
      position: [0, 2, 0] } }
    on(Car, "click") { state.heard = [event.target] }`);
  expect(thing('Horn').getWorldPosition(new THREE.Vector3()).toArray()).toEqual([1, 2, 0]);
  click(1, 2);
  expect(heard()).toEqual(['Horn']);
});

it.each([
  [
    'arrives',
    (done: (model: { scene: THREE.Group; animations: [] }) => void) =>
      done({ scene: new THREE.Group(), animations: [] }),
  ],
  ['cannot be loaded', (_: unknown, fail: (why: Error) => void) => fail(new Error('gone'))],
])('when a model %s, what is inside it goes along with it from then on', async (_, end) => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let finish = () => {};
  vi.spyOn(GLTFLoader.prototype, 'load').mockImplementation((path, done, _progress, fail) => {
    if (path === 'car.glb') finish = () => end(done as never, fail as never);
  });
  await world(`object "Car" { model: "car.glb"
    position: [1, 0, 0]
    object "Door" { model: "door.glb"
      object "Horn" { geometry: "cube"
        position: [0, 2, 0] } } }
    on(Car, "click") { state.heard = [event.target] }`);
  finish();
  const place = () => thing('Horn').getWorldPosition(new THREE.Vector3()).toArray();
  expect(place()).toEqual([1, 2, 0]);
  thing('Car').position.x = -1;
  expect(place()).toEqual([-1, 2, 0]);
  click(-1, 2);
  expect(heard()).toEqual(['Horn']);
  const scene = (runtime as unknown as { scene: THREE.Scene }).scene;
  const cars: THREE.Object3D[] = [];
  scene.traverse((at) => void (at.userData.holoObject?.id === 'Car' && cars.push(at)));
  expect(cars).toEqual([thing('Car')]);
});

it('steps that could not be read are named', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await world('object "Ball" { geometry: "cube"\non_click() { const x = new Map() } }');
  expect(said.mock.calls.flat().join()).toMatch(/What "Ball" does on a click could not be read/);
});

it('a runner that is put away hears no more clicks', async () => {
  await world(BALL);
  const told = vi.fn();
  eventBus.on('Ball.click', told);
  runtime.dispose();
  click(2, 0);
  expect(told).not.toHaveBeenCalled();
});

/** Enough of a page to draw writing on. */
const paper = () => {
  const pen = new Proxy(
    {},
    { get: (_, key) => (key === 'measureText' ? () => ({ width: 1 }) : () => {}), set: () => true }
  );
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) });
};

it('writing on a thing is on its front, as large as it says, and a click on it is a click on the thing', async () => {
  paper();
  await world(`object "Key" {
      @ui_panel(text: "Press", width: 200, height: 100, worldScale: 1)
      geometry: "cube"
      scale: [4, 2, 0.5] }
    on(Key, "click") { state.heard = [event.target, event.point[2]] }`);
  const panel = thing('Key').children[0] as THREE.Mesh;
  thing('Key').updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(panel);
  expect(box.getSize(new THREE.Vector3()).toArray()).toEqual([
    expect.closeTo(2),
    expect.closeTo(1),
    expect.closeTo(0),
  ]);
  expect(box.max.z).toBeCloseTo(0.26);
  click(0, 0);
  expect(heard()).toEqual(['Key', expect.closeTo(0.26)]);
});

it.each([
  ['{ type: "solid", color: "#112233" }', '112233'],
  ['{ type: "gradient", top: "#ffffff", bottom: "#000000" }', [0, 0, 0, 255, 255, 255, 255, 255]],
  [
    '{ type: "gradient", topColor: "#ffffff", bottomColor: "#000000" }',
    [0, 0, 0, 255, 255, 255, 255, 255],
  ],
  ['{ type: "stars" }', '1a1a2e'],
])('a sky written as %s is drawn', async (sky, seen) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await world(BALL);
  const own = runtime as unknown as { scene: THREE.Scene; loadSkybox(sky: unknown): void };
  const { parseHolo } = await import('@holoscript/core');
  const read = parseHolo(`composition "T" { environment { skybox: ${sky} } }`);
  own.loadSkybox(read.ast!.environment!.properties[0].value);
  const { background } = own.scene;
  expect(
    background instanceof THREE.Color
      ? background.getHexString()
      : [...((background as THREE.DataTexture).image.data as Uint8Array)]
  ).toEqual(seen);
});
