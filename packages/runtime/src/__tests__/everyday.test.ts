/** `Math.floor(x)`, `Date.now()`, `round(x)`: the browser runner gives what the main one gives. */
import * as THREE from 'three';
import { afterEach, beforeEach, expect, it, vi, type MockInstance } from 'vitest';
import { parseHolo } from '@holoscript/core';
import { HoloScriptRuntime } from '@holoscript/core/runtime';
import { createRuntime, type BrowserRuntime } from '../browser/BrowserRuntime';
import { eventBus } from '../events';

let runtime: BrowserRuntime;
let said: MockInstance;
let warned: MockInstance;

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  said = vi.spyOn(console, 'error').mockImplementation(() => {});
  warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  runtime?.dispose();
  eventBus.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Runs `body` in the action `go` in the browser runner, and gives what `x` came to. */
async function browser(body: string, more = '', actions = ''): Promise<unknown> {
  runtime = createRuntime({
    mode: 'manual',
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    renderer: {
      domElement: Object.assign(new EventTarget(), { remove() {} }),
      dispose() {},
    } as never,
  }) as BrowserRuntime;
  await runtime.load(
    `composition "T" {\n${more}\nlogic {\n${actions}\naction go() {\nlet x = 0\n${body}\nreturn x\n}\n}\n}`
  );
  return runtime.executeAction('go');
}
async function main(body: string): Promise<unknown> {
  const { ast } = parseHolo(
    `composition "T" {\nlogic {\naction go() {\nlet x = 0\n${body}\n}\n}\n}`
  );
  const other = new HoloScriptRuntime() as unknown as {
    executeHoloProgram(steps: unknown): Promise<unknown>;
    getVariable(name: string): unknown;
  };
  await other.executeHoloProgram(ast!.logic!.actions[0].body);
  return other.getVariable('x');
}
const START = 'let n = -2.5\nlet xs = [3, 1.4, 2]\nlet o = { a: 1, b: [2] }\n';

it.each([
  ['Math.floor(n)', -3],
  ['Math.round(7 / 2) + Math.abs(n)', 6.5],
  ['Math.max(1, 5, 3) - Math.min(4, 2)', 3],
  ['Math.sqrt(16) + Math.pow(2, 3) + Math.sign(n)', 11],
  ['(Math.PI * 2).toFixed(2)', '6.28'],
  ['round(2.6) + floor(2.6) + ceil(2.1) + abs(n) + min(1, 2) + max(1, 2)', 13.5],
  ['xs.map(Math.round)', [3, 1, 2]],
  ['xs.map(round)', [3, 1, 2]],
  ['xs.reduce((a, b) => max(a, b))', 3],
  ['["10", "11", "12"].map(Number)', [10, 11, 12]],
  [
    'Number("3.5") + parseInt("4px") + parseInt("0x1f") + parseFloat("0.5m") + parseInt("ff", 16)',
    263,
  ],
  ['String(n) + "!"', '-2.5!'],
  ['Object.keys(o).join()', 'a,b'],
  ['Object.values(o).length', 2],
  ['Object.entries(o).map(e => e[0]).join("")', 'ab'],
  ['Array.isArray(xs) && !Array.isArray(o)', true],
  ['JSON.stringify(o)', '{"a":1,"b":[2]}'],
  ['JSON.parse("[1, 2]")', [1, 2]],
])('both runners give the same for %s', async (part, x) => {
  expect(await main(`${START}x = ${part}`)).toEqual(x);
  expect(await browser(`${START}x = ${part}`)).toEqual(x);
  expect(said).not.toHaveBeenCalled();
  expect(warned).not.toHaveBeenCalled();
});

it('chance and time, in both', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(Date, 'now').mockReturnValue(1234);
  // A clock or a chance that a page or a test puts in place is the one that is asked.
  for (const run of [main, browser]) {
    expect(await run('x = [Math.random(), random(), Date.now()]')).toEqual([0.5, 0.5, 1234]);
  }
});

it('a name of the program comes before a helper of that name', async () => {
  const own = 'action round(v) { return "mine " + v }';
  expect(await browser('x = round(1)', '', own)).toBe('mine 1');
  expect(await browser('x = max + 1', 'state { max: 10 }')).toBe(11);
  expect(await browser('let floor = v => v * 2\nx = floor(4)')).toBe(8);
  const door = 'object "Math" { geometry: "cube" floor: 7 }';
  expect(await browser('x = Math.floor', door)).toBe(7);
  expect(await browser('x = Math.floor(2.5)', door)).toBeUndefined();
  expect(await main('let floor = v => v * 2\nx = floor(4)')).toBe(8);
});

it.each([
  'Math.constructor("return 1")',
  'Math["constructor"]("return 1")',
  'Object.assign({}, {})',
  'Object.getPrototypeOf({})',
  'Object.constructor("return 1")',
  'Date.constructor("return 1")',
  'JSON.toString()',
  'round.constructor("return 1")',
  'String.fromCharCode(65)',
])('nothing else of the page is reached: %s', async (part) => {
  expect(await browser(`x = ${part}`)).toBeUndefined();
  expect(warned).toHaveBeenCalled();
  await expect(main(`x = ${part}`).then((x) => x === 0 || x === undefined || x)).resolves.toBe(
    true
  );
});

it.each(['constructor', 'toString', 'hasOwnProperty', 'globalThis', 'window'])(
  '%s is no name of a helper',
  async (name) => {
    // `constructor` is a word of the language, and is read as null.
    expect((await browser(`x = ${name}`)) ?? null).toBeNull();
    expect((await main(`x = ${name}`)) ?? null).toBeNull();
  }
);

it('a program can not change a helper', async () => {
  await browser('let m = Math\nm.floor = 3\nx = 1').catch(() => {});
  expect(await browser('x = Math.floor(2.5)')).toBe(2);
});

it('a text that is no JSON is said, and the steps after it run', async () => {
  expect(await browser('x = JSON.parse("{")\nstate.seen = 1', 'state { seen: 0 }')).toBeUndefined();
  expect(said.mock.calls.flat().join(' ')).toContain('parse');
  expect(runtime.getState().seen).toBe(1);
});
