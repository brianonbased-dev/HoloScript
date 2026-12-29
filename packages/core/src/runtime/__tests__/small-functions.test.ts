/** `xs.map(x => x + 1)`: a small function is read, runs, and is exported or refused by name. */
import { beforeEach, expect, it, vi } from 'vitest';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { validateHoloBehaviorTypes } from '../../compiler/HoloBehaviorTypeValidator';
import { NodeServiceCompiler } from '../../compiler/NodeServiceCompiler';
import { UaalBehaviorCompiler } from '../../compiler/UaalBehaviorCompiler';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloStatement } from '../../parser/HoloCompositionTypes';
import type { HoloScriptValue } from '../../types';

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

const read = (body: string) =>
  parseHolo(
    `composition "T" {\nstate { n: 0 }\nlogic {\naction go(k) {\n${body}\n}\naction start() {\ngo(0)\n}\n}\n}`
  );
const START = 'let xs = [3, 1, 2]\nlet n = 0\nlet x = 9\nlet out = 0\n';

async function run(body: string, given: Record<string, unknown> = {}) {
  const parsed = read(START + body);
  expect(parsed.errors).toEqual([]);
  const runtime = new HoloScriptRuntime();
  for (const name in given) runtime.setVariable(name, given[name] as HoloScriptValue);
  const results = await runtime.executeHoloProgram(parsed.ast!.logic!.actions[0].body);
  const get = (name: string) => runtime.getVariable(name);
  return {
    out: get('out'),
    xs: get('xs'),
    n: get('n'),
    x: get('x'),
    last: results.at(-1)!,
    runtime,
  };
}

it.each<[string, unknown]>([
  ['xs.map(a => a * 2)', [6, 2, 4]],
  ['xs.map((a, i) => a * i)', [0, 1, 4]],
  ['xs.map(() => 1)', [1, 1, 1]],
  ['xs.map(\na =>\na + 1\n)', [4, 2, 3]],
  ['xs.map(a => ({ v: a }))', [{ v: 3 }, { v: 1 }, { v: 2 }]],
  ['xs.map(a => a > 1 ? "big" : "small")', ['big', 'small', 'big']],
  ['xs.map(state => state + 1)', [4, 2, 3]],
  ['xs.filter(a => a > 1)', [3, 2]],
  ['xs.filter((a, i) => i > 0)', [1, 2]],
  ['xs.find(a => a < 3)', 1],
  ['xs.find(a => a > 9)', undefined],
  ['xs.findIndex(a => a == 2)', 2],
  ['xs.findIndex(a => a == 7)', -1],
  ['xs.some(a => a == 2)', true],
  ['xs.some(a => a == 7)', false],
  ['xs.every(a => a > 0)', true],
  ['xs.every(a => a > 1)', false],
  ['[].every(a => false)', true],
  ['xs.reduce((sum, a) => sum + a, 10)', 16],
  ['xs.reduce((sum, a) => sum - a)', 0],
  ['[].reduce((sum, a) => sum + a, 5)', 5],
  ['xs.forEach(a => a)', undefined],
  ['xs.filter(a => a > 1).map(a => a * 2).join(",")', '6,4'],
  ['xs.map(a => xs.map(b => a * b))[1]', [3, 1, 2]],
  ['xs.map(x => xs.map(y => xs.map(z => x + y + z)[0])[0])', [9, 7, 8]],
  ['(() => 5)()', 5],
])('%s', async (call, value) => {
  const { out, xs, last } = await run(`out = ${call}`);
  expect(last).toMatchObject({ success: true });
  expect(out).toEqual(value);
  expect(xs).toEqual([3, 1, 2]);
});

it('a function has a name, and sees what is around it as it is when it runs', async () => {
  const { out } = await run('let k = 1\nlet f = a => a + k\nk = 10\nout = [f(1), xs.map(f)]');
  expect(out).toEqual([11, [13, 11, 12]]);
});

it('its own names are its own, and other names are changed where they are', async () => {
  const { x, n } = await run('xs.forEach(x => x++)\nxs.forEach(a => n++)');
  expect([x, n]).toEqual([9, 3]);
});

it('an item that is given is the item itself', async () => {
  const { out } = await run('out = [{ v: 1 }, { v: 5 }]\nout.forEach(a => a.v++)');
  expect(out).toEqual([{ v: 2 }, { v: 6 }]);
});

it('goes through the items in turn, as they stood at the start', async () => {
  const { xs, out } = await run(
    'out = []\nxs.forEach(a => out.push(xs.length < 9 ? xs.push(a) : 0))'
  );
  expect(xs).toEqual([3, 1, 2, 3, 1, 2]);
  expect(out).toEqual([4, 5, 6]);
});

it('stops at the first item that settles it', async () => {
  expect((await run('out = xs.find(a => n++ >= 0)')).n).toBe(1);
  expect((await run('out = xs.some(a => n++ >= 0)')).n).toBe(1);
  expect((await run('out = xs.every(a => n++ < 0)')).n).toBe(1);
});

it('waits for a call that takes its time', async () => {
  const slow = async (a: number) => {
    await new Promise((done) => setTimeout(done, 5 - a));
    return a > 1;
  };
  expect((await run('out = xs.filter(a => slow(a))', { slow })).out).toEqual([3, 2]);
});

it('a failure inside fails the step', async () => {
  const { out, last } = await run('out = xs.map(a => nosuch(a))');
  expect(last).toMatchObject({ success: false, error: expect.stringMatching(/nosuch/) });
  expect(out).toBe(0);
});

it.each([
  ['xs.map(3)', /'map' needs a function/],
  ['xs.map()', /'map' needs a function/],
  ['[].map()', /'map' needs a function/],
  ['[].reduce((a, b) => a)', /nothing to 'reduce'/],
  ['xs.sort((a, b) => a - b)', /no 'xs.sort' to call/],
  ['"abc".map(a => a)', /to call/],
])('%s is refused', async (call, error) => {
  expect((await run(call)).last).toMatchObject({
    success: false,
    error: expect.stringMatching(error),
  });
});

it('one that calls itself without an end is stopped, and the next still runs', async () => {
  const { last, n, runtime } = await run('let f = a => f(n++)\nout = f(1)');
  expect(last).toMatchObject({ success: false, error: expect.stringMatching(/without an end/) });
  expect(n).toBe(1000);
  const again = read('let g = a => a + 1\nlet y = g(1)').ast!.logic!.actions[0].body;
  await runtime.executeHoloProgram(again);
  expect(runtime.getVariable('y')).toBe(2);
});

it('steps in one are refused in plain words, and the rest is still read', () => {
  const { errors, ast } = read('xs.forEach(a => { if (a) { log(a) } })\nlet after = 1');
  expect(errors.map((error) => error.message)).toEqual([
    expect.stringMatching(/gives one expression/),
  ]);
  expect(ast!.logic!.actions[0].body.at(-1)).toMatchObject({ name: 'after' });
  expect(ast!.logic!.actions).toHaveLength(2);
});

it('brackets and `->` that start no function are read as before', async () => {
  expect(read('let f = a -> a').errors).not.toEqual([]);
  expect((await run('out = (n)')).out).toBe(0);
  expect((await run('out = (n + 1) * 2')).out).toBe(2);
});

it.each([
  ['out = xs.map(a => a + 1)', 'out = xs.map(((a) => ((a + 1))));'],
  ['out = xs.map((a, i) => ({ v: i }))', 'out = xs.map(((a, i) => ({ "v": i })));'],
])('a Node service writes %s so that it does the same', (step, code) => {
  const compiler = new NodeServiceCompiler() as unknown as {
    emitHoloStatement(statement: HoloStatement): string;
  };
  const written = compiler.emitHoloStatement(read(step).ast!.logic!.actions[0].body[0]);
  expect(written).toBe(code);
  expect(() => new Function('xs', `let out; ${written}`)([1])).not.toThrow();
});

it('UAAL refuses one, and says so', () => {
  expect(() =>
    new UaalBehaviorCompiler().compile(read('k = [k].map(a => a + 1)').ast!, {
      entryPoints: ['start'],
    })
  ).toThrow(/no UAAL form/);
});

it('the type check looks into one, and its own names hide the state of an action', () => {
  const evidence = (step: string) =>
    [...validateHoloBehaviorTypes(read(step).ast!).values()].map((one) => one.status);
  expect(evidence('let f = a => state.nosuch')).toContain('rejected');
  expect(evidence('let f = a => state.n')).not.toContain('rejected');
  expect(evidence('let t = "text"\nlet f = t => t * 2')).not.toContain('rejected');
});
