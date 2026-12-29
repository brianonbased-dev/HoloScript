/** One item of a list, `list[0]`, read in the real browser runtime. */
import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';

afterEach(() => vi.unstubAllGlobals());

/** Runs one action `go(list, i, k)` in the real browser runtime. */
async function go(body: string, ...args: unknown[]): Promise<Record<string, unknown>> {
  vi.stubGlobal('window', new EventTarget());
  const runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: { domElement: new EventTarget() } as never,
  }) as BrowserRuntime;
  await runtime.load(
    `composition "T" {\nstate { got: 0 }\nlogic {\naction go(list, i, k) {\n${body}\n}\n}\n}`
  );
  runtime.executeAction('go', ...args);
  return runtime.getState();
}

it.each([
  ['by number', 'list[0]', 10],
  ['by a name that holds the number', 'list[i]', 20],
  ['by a sum', 'list[i + 1]', 30],
  ['past the end', 'list[9]', undefined],
  ['by a name every object shares', 'list["__proto__"]', undefined],
  ['by another such name', 'list["constructor"]', undefined],
  ['by what every object can do', 'list["__defineGetter__"]', undefined],
])('an item %s is read', async (_, item, value) => {
  expect((await go(`state.got = ${item}`, [10, 20, 30], 1)).got).toBe(value);
});

it.each([
  ['by number', 'state.xs[0] = 5', [5, 20]],
  ['by a name that holds the number', 'state.xs[i] = 5', [10, 5]],
  ['by adding to it', 'state.xs[i] += 5', [10, 25]],
])('an item of the state is changed %s', async (_, step, xs) => {
  expect((await go(`state.xs = list\n${step}`, [10, 20], 1)).xs).toEqual(xs);
});

it.each([
  ['by number', 'list[0] = 5', [5, 20]],
  ['by a name that holds the number', 'list[i] += 5', [10, 25]],
])('an item of a local list is changed %s', async (_, step, xs) => {
  const list = [10, 20];
  await go(step, list, 1);
  expect(list).toEqual(xs);
});

it.each([
  'state["__proto__"]["leaked"] = 1',
  'state["__proto__"].leaked = 1',
  'state.o["__proto__"]["leaked"] = 1',
  'state.o["constructor"]["leaked"] = 1',
  'state[k]["leaked"] = 1',
  'state.o[k].leaked = 1',
  'state.p = state.o[k]\nstate.p.leaked = 1',
  'list[k].leaked = 1',
  'list[k]["leaked"]++',
  'let o = { a: 1 }\no[k].leaked = 1',
  'let o = { a: 1 }\no[k] = 1\nlet p = o[k]\np.leaked = 1',
])('a scene cannot change what the page shares: %s', async (step) => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const key of ['__proto__', 'constructor']) {
    await go(`state.o = { a: 1 }\n${step}`, [], 0, key);
    const shared = [Object.prototype, Object] as { leaked?: unknown }[];
    const leaked = shared.some((o) => Object.prototype.hasOwnProperty.call(o, 'leaked'));
    shared.forEach((o) => delete o.leaked);
    expect(leaked).toBe(false);
  }
  said.mockRestore();
});

it('no path from outside leads the state to what the page shares', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('window', new EventTarget());
  const runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: { domElement: new EventTarget() } as never,
  });
  runtime.setState('__proto__.leaked', 1);
  const leaked = 'leaked' in {};
  delete (Object.prototype as { leaked?: unknown }).leaked;
  expect(leaked).toBe(false);
  expect(said).toHaveBeenCalledWith(expect.stringContaining('not a name'));
  said.mockRestore();
});
