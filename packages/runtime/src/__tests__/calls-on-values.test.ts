/** `n.toFixed(1)`, `xs.map(x => x * 2)`: the browser runner gives what the main one gives. */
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

const STATE = 'state { xs: [3, 1, 2], n: 1234.567, t: " a-b ", o: { tags: ["p"] }, seen: 0 }';

/** Runs `body` in the action `go` in the browser runner, and gives what `x` came to. */
async function browser(body: string, more = ''): Promise<unknown> {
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
    `composition "T" {\n${STATE}\n${more}\nlogic {\naction go() {\nlet x = 0\n${body}\nreturn x\n}\n}\n}`
  );
  return runtime.executeAction('go');
}

const START =
  'let xs = [3, 1, 2]\nlet n = 1234.567\nlet t = " a-b "\nlet f = v => v * 2\nlet x = 0';

async function main(body: string): Promise<unknown> {
  const { ast } = parseHolo(
    `composition "T" {\nlogic {\naction go() {\n${START}\n${body}\n}\n}\n}`
  );
  const other = new HoloScriptRuntime() as unknown as {
    executeHoloProgram(steps: unknown): Promise<unknown>;
    getVariable(name: string): unknown;
  };
  await other.executeHoloProgram(ast!.logic!.actions[0].body);
  return other.getVariable('x');
}

it.each([
  ['n.toFixed(1)', '1234.6'],
  ['n.toLocaleString("en-US")', '1,234.567'],
  ['n.toString()', '1234.567'],
  ['(n * 2).toFixed(0)', '2469'],
  ['"Angle: " + n.toFixed(1) + " deg"', 'Angle: 1234.6 deg'],
  ['`Angle: ${n.toFixed(1)} deg`', 'Angle: 1234.6 deg'],
  ['t.trim().toUpperCase()', 'A-B'],
  ['t.trim().split("-").join("+")', 'a+b'],
  ['t.length', 5],
  ['t[1]', 'a'],
  ['t[9]', undefined],
  ['t.trim', undefined],
  ['xs.join(", ")', '3, 1, 2'],
  ['xs.map(v => v.toFixed(1)).join(" ")', '3.0 1.0 2.0'],
  ['xs.map(f)', [6, 2, 4]],
  ['xs.map((v, i) => v * i)', [0, 1, 4]],
  ['xs.filter(v => v > 1)', [3, 2]],
  ['xs.find(v => v < 3)', 1],
  ['xs.findIndex(v => v == 2)', 2],
  ['xs.some(v => v > 2)', true],
  ['xs.every(v => v > 2)', false],
  ['xs.reduce((a, v) => a + v, 10)', 16],
  ['xs.reduce((a, v) => a + v)', 6],
  ['xs.reduce((a, v, i) => a + v * i, 0)', 5],
  ['f(4)', 8],
  ['xs.slice(1).concat([9]).includes(9)', true],
  // A name inside a function is its own, and the names around it stay as they were.
  ['xs.map(n => n + 1).length + n', 1237.567],
  [
    '[1, 2].map(a => [10, 20].map(b => a * b))',
    [
      [10, 20],
      [20, 40],
    ],
  ],
])('both runners give the same for %s', async (part, x) => {
  expect(await main(`x = ${part}`)).toEqual(x);
  expect(
    await browser(
      `let xs = [3, 1, 2]\nlet n = 1234.567\nlet t = " a-b "\nlet f = v => v * 2\nx = ${part}`
    )
  ).toEqual(x);
  expect(said).not.toHaveBeenCalled();
});

it.each([
  [
    'a function made in a function keeps the names it was made with',
    'let add = a => b => a + b\nlet one = add(1)\nlet ten = add(10)\nx = one(5) + ten(5)',
    21,
  ],
  ['a function can count in a name around it', 'let c = 0\nxs.forEach(v => c++)\nx = c', 3],
  [
    'a list a function changes is gone through as it stood',
    '[1, 2].forEach(v => xs.push(v))\nx = xs.join("")',
    '31212',
  ],
  [
    'a function that empties the list still gets every item',
    'let sum = 0\nxs.forEach(v => [xs.pop(), sum++])\nx = sum',
    3,
  ],
])('%s, in both', async (_, body, x) => {
  expect(await main(body)).toEqual(x);
  expect(await browser(`let xs = [3, 1, 2]\n${body}`)).toEqual(x);
});

it.each(['sort()', 'at(0)', 'hasOwnProperty("x")', 'toFixed(1)'])(
  'a list has no %s, and it is said by name',
  async (call) => {
    expect(await browser(`x = state.xs.${call}`)).toBeUndefined();
    expect(warned.mock.calls.flat().join(' ')).toContain(call.split('(')[0]);
  }
);

it.each([
  'f["constructor"]("return 1")',
  'state.t["constructor"]',
  'state.xs["constructor"](3)',
  'n["constructor"](3)',
  'state.o["constructor"](3)',
])('the way to the page through %s is shut', async (part) => {
  expect(await browser(`let f = v => v\nlet n = 1\nx = ${part}\nstate.seen = 1`)).toBeUndefined();
  expect(runtime.getState().seen).toBe(1);
});

it('a call that is not there is not half done: the page gives no host function away', async () => {
  expect(await browser('let f = v => v.toString\nx = f(1)\nstate.seen = 1')).toBeUndefined();
  expect(runtime.getState().seen).toBe(1);
});

it.each([
  ['n.toFixed(500)', 'toFixed'],
  ['state.xs.map(4)', 'needs a function'],
  ['[].reduce((a, v) => a)', 'reduce'],
])('%s is named and gives nothing, and the steps after it run', async (part, why) => {
  expect(await browser(`let n = 1\nx = ${part}\nstate.seen = 1`)).toBeUndefined();
  expect(said.mock.calls.flat().join(' ')).toContain(why);
  expect(runtime.getState().seen).toBe(1);
});

it('a function that calls itself without an end is stopped, once, and the next one works', async () => {
  expect(await browser('let f = v => f(v) + f(v)\nf(1)\nlet g = v => v + 1\nx = g(1)')).toBe(2);
  expect(said).toHaveBeenCalledTimes(1);
  expect(said.mock.calls[0].join(' ')).toContain('without an end');
});

it.each([
  ['state.xs.push(4)', 'xs', [3, 1, 2, 4]],
  ['xs.push(4)', 'xs', [3, 1, 2, 4]],
  ['state.o.tags.pop()', 'o.tags', []],
])('%s changes the state, and the scene is told', async (call, key, value) => {
  const told: unknown[] = [];
  eventBus.on('state:changed', (change) => void told.push(change));
  await browser(call);
  expect(told).toEqual([{ key, value }]);
  told.length = 0;
  await browser('x = state.xs.join("")');
  expect(told).toEqual([]);
});

it('what changes the list is worked out once', async () => {
  expect(
    await browser('let i = 0\nlet ls = [[1], [2]]\nls[i++].push(5)\nstate.o.tags.push(i)\nx = ls')
  ).toEqual([[1, 5], [2]]);
  expect(runtime.getState().o).toEqual({ tags: ['p', 1] });
});

it('an item of the state is found once, too', async () => {
  await browser('let i = 0\nstate.o = [[1], [2]]\nstate.o[i++].push(i)\nstate.o[i].push(i)');
  expect(runtime.getState().o).toEqual([
    [1, 1],
    [2, 1],
  ]);
});

it('a value of its own called state leaves the real one alone', async () => {
  expect(await browser('let state = { xs: [1] }\nstate.xs.push(2)\nx = state.xs')).toEqual([1, 2]);
  expect(runtime.getState().xs).toEqual([3, 1, 2]);
});

it('a list of its own with the name of one in the state leaves that one alone', async () => {
  expect(await browser('let xs = [1]\nxs.push(2)\nx = xs')).toEqual([1, 2]);
  expect(runtime.getState().xs).toEqual([3, 1, 2]);
});

it('a function kept in the state runs, also after its action has ended', async () => {
  await browser('let by = 3\nstate.o = { times: v => v * by }');
  runtime.executeAction('go');
  expect(
    await (async () => (runtime.getState().o as { times: (v: number) => number }).times(5))()
  ).toBe(15);
});
