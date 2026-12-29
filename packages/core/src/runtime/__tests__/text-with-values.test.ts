/** `Score: ${n}` in backticks: a text with values in it is read, filled in, and exported. */
import { expect, it } from 'vitest';
import { HoloScriptRuntime } from '../../HoloScriptRuntime';
import { validateHoloBehaviorTypes } from '../../compiler/HoloBehaviorTypeValidator';
import { NodeServiceCompiler } from '../../compiler/NodeServiceCompiler';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloStatement } from '../../parser/HoloCompositionTypes';

const read = (body: string) =>
  parseHolo(`composition "T" {\nstate { n: 0 }\nlogic {\naction go(k) {\n${body}\n}\n}\n}`);
const steps = (body: string) => read(body).ast!.logic!.actions[0].body;
const messages = (body: string) => read(body).errors.map((error) => error.message);

async function run(body: string) {
  const parsed = read(`let n = 2\nlet name = "Ada"\nlet xs = [1, 2]\nlet out = 0\n${body}`);
  expect(parsed.errors).toEqual([]);
  const runtime = new HoloScriptRuntime();
  const results = await runtime.executeHoloProgram(parsed.ast!.logic!.actions[0].body);
  return { out: runtime.getVariable('out'), last: results.at(-1)! };
}

it.each([
  ['`plain`', 'plain'],
  ['``', ''],
  ['`Hi ${name}, you have ${n} points`', 'Hi Ada, you have 2 points'],
  ['`${name}`', 'Ada'],
  ['`${n}${n}`', '22'],
  ['`${n}`', '2'],
  ['`${ n + 1 }`', '3'],
  ['`a${n + 1}b`', 'a3b'],
  ['`${n}` + 1', '21'],
  ['`${n > 1 ? "many" : "one"}`', 'many'],
  ['`${n > 1 ? `${n} many` : "one"}!`', '2 many!'],
  ['`${n.toFixed(1)}s`', '2.0s'],
  ['`${xs.map(x => `<${x}>`).join("")}`', '<1><2>'],
  ['`${({ a: n }).a}`', '2'],
  ['`${`}"${n}`}`', '}"2'],
  ['`${"}"}${\'`\'}`', '}`'],
  ['`${"\\"}"}`', '"}'],
  ['`a ${name}`.toUpperCase()', 'A ADA'],
  ['`say "hi" and \'bye\' // no note`', 'say "hi" and \'bye\' // no note'],
  ['`{ $5 } $`', '{ $5 } $'],
  ['`\\`\\${n}\\n\\t\\\\`', '`${n}\n\t\\'],
  ['`one\ntwo ${n}\n  three`', 'one\ntwo 2\n  three'],
  ['`one\r\ntwo`', 'one\ntwo'],
  ['`one \\\ntwo`', 'one two'],
  ['`${\nn\n}`', '2'],
  ['`${n /* } */}`', '2'],
  ['`${n // }\n}`', '2'],
])('%s', async (text, value) => {
  const { out, last } = await run(`out = ${text}`);
  expect(last).toMatchObject({ success: true });
  expect(out).toBe(value);
});

it('values are taken in turn, once each', async () => {
  expect((await run('out = `${n++},${n++},${n}`')).out).toBe('2,3,4');
});

it('a failure in a value fails the step', async () => {
  const { out, last } = await run('out = `${nosuch(1)}`');
  expect(last).toMatchObject({ success: false, error: expect.stringMatching(/nosuch/) });
  expect(out).toBe(0);
});

it('text in plain quotes stays as it is written', async () => {
  expect((await run('out = "Hi ${name}"')).out).toBe('Hi ${name}');
});

it.each(['`${n m}`', '`${}`', '`${n, k}`'])('%s is refused, and the rest is read', (text) => {
  const { errors, ast } = read(`let a = ${text}\nlet after = 1`);
  expect(errors).toHaveLength(1);
  expect(ast!.logic!.actions[0].body.at(-1)).toMatchObject({ name: 'after' });
});

it('a mistake in a value is told where it is', () => {
  const [error] = read('let a = `one\ntwo ${n m}`').errors;
  expect(error.loc).toMatchObject({ line: 6, column: 9 });
  const [first] = read('let a = `${n m}`').errors;
  expect(first.loc).toMatchObject({ line: 5, column: 14 });
});

it('what comes after a text of several lines keeps its place', () => {
  const [, after] = steps('let a = `one\n${n}\nthree`\nlet after = 1');
  expect(after.loc?.start).toMatchObject({ line: 8, column: 1 });
});

it('a name with a value in it is refused, for it would not be filled in', () => {
  expect(messages('emit `hit_${n}`')).toEqual([expect.stringMatching(/A name is a plain text/)]);
  expect(messages('emit(`hit_${n}`)')).toEqual([expect.stringMatching(/A name is a plain text/)]);
  expect(messages('emit `hit`')).toEqual([]);
});

it('a property keeps its text as written, as it does in plain quotes', () => {
  const property = (quote: string) =>
    parseHolo(
      `composition "T" {\nobject "O" { text: ${quote}Score: \${state.n}${quote} }\n}`
    ).ast!.objects[0].properties.find(({ key }) => key === 'text')!.value;
  expect(property('`')).toBe('Score: ${state.n}');
  expect(property('`')).toBe(property('"'));
});

it.each(['`Hi ${name}', '`Hi ${name', '`Hi ${"}', '`${n /* }', '`Hi \r', '`'])(
  '%j never ends, which is refused, and the next line is read',
  (text) => {
    const { errors, ast } = read(`let a = ${text}\nlet after = 1`);
    expect(errors.map((error) => error.message)).toEqual([
      expect.stringMatching(/This text never ends/),
    ]);
    expect(ast!.logic!.actions[0].body.at(-1)).toMatchObject({ name: 'after' });
  }
);

it('a Node service writes one so that it does the same', () => {
  const compiler = new NodeServiceCompiler() as unknown as {
    emitHoloStatement(statement: HoloStatement): string;
  };
  const written = compiler.emitHoloStatement(steps('out = `a "${n + 1}"\\n${n}`')[0]);
  expect(new Function('n', `let out; ${written}; return out`)(2)).toBe('a "3"\n2');
});

it('the type check takes one as a text, whatever is in it, and looks into its values', () => {
  const evidence = (body: string) =>
    [...validateHoloBehaviorTypes(read(body).ast!).values()].map((one) => one.status);
  expect(evidence('let t = `${state.n} ${true}`')).not.toContain('rejected');
  expect(evidence('let t = `${state.nosuch}`')).toContain('rejected');
  expect(evidence('let t = `${state.n}` * 2')).toContain('rejected');
  expect(evidence('let t = "a" + state.n')).toContain('rejected');
});
