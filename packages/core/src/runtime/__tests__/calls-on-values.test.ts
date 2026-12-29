/** `xs.push(2)`, `name.trim()`, `n.toFixed(1)`: a call on a value runs on that value. */
import { beforeEach, expect, it, vi } from 'vitest';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloScriptValue } from '../../types';

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

const START =
  'let xs = [3, 1, 2]\nlet t = " a-b "\nlet n = 2.345\nlet o = { xs: [7, 8] }\nlet x = 0';

async function run(body: string, given: Record<string, unknown> = {}) {
  const parsed = parseHolo(`composition "T" {\nlogic {\naction go() {\n${START}\n${body}\n}\n}\n}`);
  expect(parsed.errors).toEqual([]);
  const runtime = new HoloScriptRuntime();
  for (const name in given) runtime.setVariable(name, given[name] as HoloScriptValue);
  const results = await runtime.executeHoloProgram(parsed.ast!.logic!.actions[0].body);
  const get = (name: string) => runtime.getVariable(name);
  return { x: get('x'), xs: get('xs'), o: get('o'), last: results.at(-1)! };
}

it.each([
  ['xs.push(4)', 4, [3, 1, 2, 4]],
  ['xs.pop()', 2, [3, 1]],
  ['xs.shift()', 3, [1, 2]],
  ['xs.unshift(9)', 4, [9, 3, 1, 2]],
  ['xs.splice(1, 1)', [1], [3, 2]],
  ['xs.reverse()', [2, 1, 3], [2, 1, 3]],
  ['xs.slice(1)', [1, 2], [3, 1, 2]],
  ['xs.concat([5])', [3, 1, 2, 5], [3, 1, 2]],
  ['xs.includes(2)', true, [3, 1, 2]],
  ['xs.indexOf(1)', 1, [3, 1, 2]],
  ['xs.join("-")', '3-1-2', [3, 1, 2]],
])('a list does %s', async (call, x, xs) => {
  expect(await run(`x = ${call}`)).toMatchObject({ x, xs, last: { success: true } });
});

it.each([
  ['t.length', 5],
  ['t[1]', 'a'],
  ['t[9]', undefined],
  ['"abc"[n]', undefined],
  ['t.trim()', 'a-b'],
  ['t.trim().length', 3],
  ['t.toUpperCase()', ' A-B '],
  ['"AB".toLowerCase()', 'ab'],
  ['t.includes("-")', true],
  ['t.indexOf("-")', 2],
  ['t.startsWith(" a")', true],
  ['t.endsWith("a")', false],
  ['t.slice(1, 3)', 'a-'],
  ['t.substring(1, 2)', 'a'],
  ['"a-b".split("-")', ['a', 'b']],
  ['t.replace("-", "+")', ' a+b '],
  ['n.toFixed(1)', '2.3'],
  ['(n * 2).toFixed(0)', '5'],
  ['xs[0].toFixed(2)', '3.00'],
  ['n.toString()', '2.345'],
  ['(n * 1000).toLocaleString("en-US")', '2,345'],
  ['"" .length', 0],
])('a text or a number gives %s', async (part, x) => {
  const result = await run(`x = ${part}`);
  expect(result.last.success).toBe(true);
  expect(result.x).toEqual(x);
});

it.each([
  'xs.sort()',
  'xs.fill(0)',
  'xs["constructor"]()',
  'xs.toString()',
  't["constructor"]()',
  't.repeat(3)',
  't.normalize()',
  'n["constructor"]()',
  'n.valueOf()',
  'o.keys()',
  'o.hasOwnProperty("xs")',
  'nothing.push(1)',
  'true.push(1)',
])('%s is refused, and changes nothing', async (call) => {
  const { x, xs, last } = await run(`x = ${call}`);
  expect(last).toMatchObject({ success: false, error: expect.stringMatching(/to call/) });
  expect([x, xs]).toEqual([0, [3, 1, 2]]);
});

it('what a text shares with every text is not a part of it', async () => {
  for (const part of ['t.trim', 't["trim"]', 't["constructor"]', 't["__proto__"]']) {
    expect((await run(`x = ${part}`)).x).toBeUndefined();
  }
});

it('a list inside something else is changed there', async () => {
  expect((await run('o.xs.push(9)\no["xs"].push(10)')).o).toEqual({ xs: [7, 8, 9, 10] });
});

it('the value is worked out once, before what it is given', async () => {
  const said: string[] = [];
  const tell = (name: string, value: unknown) => () => (said.push(name), value);
  const { x } = await run('x = list().concat(more())', {
    list: tell('list', [1]),
    more: tell('more', [2]),
  });
  expect([x, said]).toEqual([
    [1, 2],
    ['list', 'more'],
  ]);
});

it('a call on something the host gave runs on that thing', async () => {
  const counter = {
    count: 1,
    add(by: number) {
      return (this.count += by);
    },
  };
  expect((await run('x = counter.add(4)', { counter })).x).toBe(5);
  expect(counter.count).toBe(5);
  expect((await run('x = seen.has("a")', { seen: new Set(['a']) })).x).toBe(true);
});

it('a call by a name worked out from data is held to the same names', async () => {
  expect((await run('let k = "push"\nxs[k](4)')).xs).toEqual([3, 1, 2, 4]);
  expect((await run('let k = "fill"\nxs[k](4)')).last.success).toBe(false);
});
