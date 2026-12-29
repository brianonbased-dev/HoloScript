/** What every operator that the parser reads gives in the main runner, from the text of an action. */
import { expect, it, vi } from 'vitest';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { parseHolo } from '../../parser/HoloCompositionParser';

async function run(body: string) {
  const parsed = parseHolo(`composition "T" {\nlogic {\naction go() {\n${body}\n}\n}\n}`);
  expect(parsed.errors).toEqual([]);
  const runtime = new HoloScriptRuntime();
  const asked = vi.fn(() => 'asked');
  runtime.registerFunction('ask', asked);
  await runtime.executeHoloProgram(parsed.ast!.logic!.actions[0].body);
  return { x: runtime.getVariable('x'), asked: asked.mock.calls.length };
}

it.each([
  ['-5', -5],
  ['2 - -3', 5],
  ['-(1 + 2)', -3],
  ['!true', false],
  ['!0', true],
  ['!!"a"', true],
  ['7 % 4', 3],
  ['1 + 2 * 3', 7],
  ['"a" + "b"', 'ab'],
  ['"Score: " + 5', 'Score: 5'],
  ['5 + " points"', '5 points'],
  ['"4" + 2', '42'],
  ['null ?? 3', 3],
  ['0 ?? 3', 0],
  ['nothing ?? 3', 3],
  ['true && !false', true],
  ['0 || "b"', 'b'],
  ['!true ? 1 : 2', 2],
])('%s is worked out', async (text, value) => {
  expect((await run(`let x = ${text}`)).x).toBe(value);
});

it('an if can ask for "not"', async () => {
  expect((await run('let x = 0\nif (!x) {\nx = 1\n}')).x).toBe(1);
});

it('+= joins a text and adds a number', async () => {
  expect((await run('let x = "a"\nx += "b"\nx += 1')).x).toBe('ab1');
  expect((await run('let x = 1\nx += 2')).x).toBe(3);
});

it.each([
  ['false && ask()', false, 0],
  ['true && ask()', 'asked', 1],
  ['1 || ask()', 1, 0],
  ['0 || ask()', 'asked', 1],
  ['0 ?? ask()', 0, 0],
  ['null ?? ask()', 'asked', 1],
])('%s asks only when it must', async (text, value, times) => {
  expect(await run(`let x = ${text}`)).toEqual({ x: value, asked: times });
});
