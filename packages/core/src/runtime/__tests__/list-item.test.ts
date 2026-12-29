/** One item of a list, `list[0]`: read, changed and exported as it is written. */
import { expect, it } from 'vitest';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloExpression, HoloStatement } from '../../parser/HoloCompositionTypes';
import { evaluateHoloExpression, placeToWrite } from '../holo-expression';

function steps(body: string): HoloStatement[] {
  const result = parseHolo(`composition "T" {\nlogic {\naction go() {\n${body}\n}\n}\n}`);
  expect(result.errors).toEqual([]);
  return result.ast!.logic!.actions[0].body;
}

async function run(body: string) {
  const runtime = new HoloScriptRuntime();
  const results = await runtime.executeHoloProgram(
    steps(`let xs = [10, 20, 30]\nlet i = 1\nlet by = { i: "wrong", red: 7 }\nlet out = 0\n${body}`)
  );
  const get = (name: string) => runtime.getVariable(name);
  return {
    out: get('out'),
    xs: get('xs'),
    by: get('by'),
    i: get('i'),
    last: results.at(-1),
    x: get('x'),
  };
}

it.each([
  ['by number', 'xs[0]', 10],
  ['by a name that holds the number', 'xs[i]', 20],
  ['by a sum', 'xs[i + 1]', 30],
  ['by an item of another list', 'xs[[2, 1][0]]', 30],
  ['of a list written there', '[4, 5][1]', 5],
  ['of a list in a list', '[[1, 2], [3, 4]][1][0]', 3],
  ['by a text', 'by["red"]', 7],
  ['by the text "i", not by what i holds', 'by["i"]', 'wrong'],
  ['past the end', 'xs[9]', undefined],
  ['and more after it', '[{ a: 6 }][0].a', 6],
])('an item %s is read', async (_, item, value) => {
  expect((await run(`out = ${item}`)).out).toEqual(value);
});

it.each([
  ['by number', 'xs[0] = 1', [1, 20, 30]],
  ['by a name', 'xs[i] = 1', [10, 1, 30]],
  ['by a sum', 'xs[i + 1] = 1', [10, 20, 1]],
  ['with +=', 'xs[i] += 5', [10, 25, 30]],
  ['with ++', 'xs[i]++', [10, 21, 30]],
  ['with --', 'xs[2]--', [10, 20, 29]],
  ['at the end', 'xs[3] = 40', [10, 20, 30, 40]],
])('an item %s is changed, and no other', async (_, step, xs) => {
  const result = await run(step);
  expect(result.xs).toEqual(xs);
  expect(result.last).toMatchObject({ success: true });
});

it('an item by a text is changed', async () => {
  expect((await run('let k = "red"\nby[k] = 8')).by).toEqual({ i: 'wrong', red: 8 });
});

it('what stands in the brackets is worked out once', async () => {
  const { xs, i } = await run('xs[i++] += 1\nxs[i++]++');
  expect([xs, i]).toEqual([[10, 21, 31], 3]);
});

it.each(['0 - 1', '0.5', '"__proto__"', '"constructor"', '"a.b"', '""', 'nothing', 'xs'])(
  'a change of item %s is refused',
  async (index) => {
    for (const step of [`xs[${index}] = 1`, `xs[${index}]++`]) {
      const result = await run(step);
      expect(result.last).toMatchObject({ success: false, error: expect.stringMatching(/item/) });
      expect(result.xs).toEqual([10, 20, 30]);
    }
  }
);

it('a change of an item of no name is refused', async () => {
  expect((await run('[1, 2][0] = 3')).last).toMatchObject({
    success: false,
    error: expect.stringMatching(/not a place/),
  });
});

it('keeps the plain form as it was, without a place or an index', () => {
  const [step] = steps('a.b = c.d') as [Record<string, unknown>];
  expect(step).not.toHaveProperty('place');
  expect(step.value).not.toHaveProperty('index');
});

it('items are changed inside a loop, until a return', async () => {
  const { xs } = await run(
    'for n in [0, 1, 2] {\nif (n == 2) { return n }\nxs[n] += n + 1\n}\nxs[2] = 0'
  );
  expect(xs).toEqual([11, 22, 30]);
});

it.each(['__proto__', 'constructor', 'prototype'])(
  'what every object shares, %s, cannot be read or changed through',
  async (key) => {
    const { x } = await run(`let k = "${key}"\nlet x = xs[k]\nlet p = xs["${key}"]\np.leaked = 1`);
    const leaked = 'leaked' in {};
    delete (Object.prototype as { leaked?: unknown }).leaked;
    expect([x, leaked]).toEqual([undefined, false]);
  }
);

it('an item that has such a name of its own is read', async () => {
  const own = JSON.parse('{ "constructor": 5 }');
  const ctx = { getVariable: () => own, setVariable: () => {}, callFunction: undefined as never };
  const read = steps('let x = o["constructor"]')[0] as unknown as { value: never };
  expect(await evaluateHoloExpression(read.value, undefined, ctx)).toBe(5);
});

/** Runs `act`, then says whether it changed what every object shares, and puts that right. */
async function leaks(act: () => unknown): Promise<boolean> {
  try {
    await act();
  } catch {
    // Refused, as it should be.
  }
  const shared = [Object.prototype, Object, Array.prototype] as { leaked?: unknown }[];
  const leaked = shared.some((o) => Object.prototype.hasOwnProperty.call(o, 'leaked'));
  shared.forEach((o) => delete o.leaked);
  return leaked;
}

const member = (object: HoloExpression, property: string): HoloExpression =>
  ({ type: 'MemberExpression', object, property }) as HoloExpression;

it.each(['__proto__', 'constructor', 'prototype'])(
  'a place that is written with a dot, x.%s, is refused before anything is changed',
  async (key) => {
    const place = member(member({ type: 'Identifier', name: 'xs' }, key), 'leaked');
    await expect(placeToWrite(place, async () => null)).rejects.toThrow(/not a name/);
  }
);

it('no path leads the runtime to what every object shares', async () => {
  const runtime = new HoloScriptRuntime();
  runtime.setVariable('o', { a: { b: 1 } });
  for (const path of ['o.__proto__.leaked', 'o.a.constructor.leaked', 'o.a.__proto__.leaked']) {
    expect(await leaks(() => runtime.setVariable(path, 1))).toBe(false);
    expect(() => runtime.setVariable(path, 1)).toThrow(/not a name/);
    expect(runtime.getVariable(path.replace('.leaked', ''))).toBeUndefined();
  }
  expect(runtime.getVariable('o')).toEqual({ a: { b: 1 } });
  expect(runtime.getVariable('o.a.b')).toBe(1);
});

it.each(['__defineGetter__', '__lookupGetter__', 'hasOwnProperty', 'toString', 'valueOf'])(
  'what every object can do, %s, is not an item',
  async (key) => {
    expect((await run(`let x = by["${key}"]`)).x).toBeUndefined();
    const runtime = new HoloScriptRuntime();
    runtime.setVariable('o', {});
    expect(runtime.getVariable(`o.${key}`)).toBeUndefined();
  }
);
