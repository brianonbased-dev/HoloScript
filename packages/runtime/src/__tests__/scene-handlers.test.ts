/**
 * What a scene does when something happens: `on(Door, "open") { ... }`, in the browser runner.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { eventBus } from '../events';

let runtime: BrowserRuntime;
let printed: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  printed = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  runtime.dispose();
  eventBus.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const load = async (text: string) => {
  runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: {
      domElement: Object.assign(new EventTarget(), { remove() {} }),
      dispose() {},
    } as never,
  }) as BrowserRuntime;
  await runtime.load(text);
  return runtime;
};
const world = (text: string) => load(`composition "T" {\nstate { n: 0 }\n${text}\n}`);
const n = () => runtime.getState().n;

it.each([
  ['on(Door, "open") { state.n = event.by }', 'Door.open'],
  ['on Door.hinge.turned -> (e) { state.n = e.by }', 'Door.hinge.turned'],
  ['on "open" (e) { state.n = e.by }', 'open'],
  ["on('open', (e) => { state.n = e.by })", 'open'],
])('%s hears %s and gets what came with it', async (text, event) => {
  await world(text);
  expect(n()).toBe(0);
  runtime.emit(event, { by: 7 });
  expect(n()).toBe(7);
});

it('every handler of an event runs, in the order they are written', async () => {
  await world('on(Door, "open") { state.n += 1 }\non(Door, "open") { state.n *= 10 }');
  runtime.emit('Door.open');
  expect(n()).toBe(10);
});

it('emit to a thing reaches that thing and no other', async () => {
  await world(`
    on(Door, "open") { state.n += 1 }
    on(Gate, "open") { state.n += 100 }
    on "open" { state.n += 1000 }
    logic { action go() { emit(Door, "open") } }`);
  runtime.executeAction('go');
  expect(n()).toBe(1);
});

it('one handler can set off another, and hand something on', async () => {
  await world(`
    on(Button, "press") { emit(Door, "open", { by: event.by + 1 }) }
    on(Door, "open") { state.n = event.by }`);
  runtime.emit('Button.press', { by: 1 });
  expect(n()).toBe(2);
});

it('handlers that set each other off without end are stopped, and the next event still works', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await world(
    'on(A, "go") {\nstate.n += 1\nemit(A, "go")\nemit(A, "go")\n}\non(B, "go") { state.n = -1 }'
  );
  runtime.emit('A.go');
  expect(n()).toBe(100);
  expect(
    said.mock.calls.flat().filter((text) => /set each other off/.test(String(text)))
  ).toHaveLength(1);
  runtime.emit('B.go');
  expect(n()).toBe(-1);
});

it('loading again leaves the old handlers behind', async () => {
  await world('on(Door, "open") { state.n += 1 }');
  await runtime.load('composition "T" {\nstate { n: 0 }\non(Door, "open") { state.n += 1 }\n}');
  runtime.emit('Door.open');
  expect(n()).toBe(1);
});

it('log and console.log print, also a text with values in it', async () => {
  await world('on(Door, "open") {\nlog(`by ${event.by}`)\nconsole.log("b", 2)\n}');
  runtime.emit('Door.open', { by: 7 });
  expect(printed.mock.calls).toEqual([['by 7'], ['b', 2]]);
});

it('what a scene block holds is in the world: its things and its handlers', async () => {
  await load(`scene "Hall" {
    environment { theme: "night" }
    object "Door" { geometry: "cube"
      position: [1, 0, 0] }
    on(Door, "open") { Door.position.x += 2 }
  }`);
  runtime.emit('Door.open');
  const { objectMap, composition } = runtime as unknown as {
    objectMap: Map<string, THREE.Object3D>;
    composition: { environment: { theme?: string } };
  };
  expect(objectMap.get('Door')?.position.x).toBe(3);
  expect(composition.environment.theme).toBe('night');
});

it('a name that is taken stays with the thing that came first, and that is said', async () => {
  const said = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await load(`composition "T" {
    environment { theme: "day" }
    object "Door" { geometry: "cube"
      position: [1, 0, 0] }
    scene "Hall" {
      environment { theme: "night" }
      object "Door" { geometry: "cube"
        position: [5, 0, 0] }
    }
  }`);
  const { objectMap, composition } = runtime as unknown as {
    objectMap: Map<string, THREE.Object3D>;
    composition: { environment: { theme?: string } };
  };
  expect(objectMap.get('Door')?.position.x).toBe(1);
  expect(composition.environment.theme).toBe('day');
  expect(said.mock.calls.flat().join()).toMatch(/"Door" in scene "Hall" is left out/);
});
