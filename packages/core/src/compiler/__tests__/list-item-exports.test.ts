/** What the exporters make of one item of a list, `list[i]`: the item, or a refusal, never another. */
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHolo, parseHoloStrict } from '../../parser/HoloCompositionParser';
import type { HoloStatement } from '../../parser/HoloCompositionTypes';
import { validateHoloBehaviorTypes } from '../HoloBehaviorTypeValidator';
import { lowerCompositionToHSIIR } from '../HSIIRCompiler';
import { NodeServiceCompiler } from '../NodeServiceCompiler';
import { UaalBehaviorCompiler } from '../UaalBehaviorCompiler';

const program = (step: string) =>
  parseHolo(
    `composition "T" {\nstate { i: 0 }\nlogic {\naction main(xs, i) {\n${step}\n}\naction start() {\nmain([], 0)\n}\n}\n}`
  ).ast!;

it.each([
  ['out = xs[0]', 'out = xs[0];'],
  ['out = xs[i]', 'out = xs[i];'],
  ['out = xs["i"]', 'out = xs["i"];'],
  ['out = xs[i + 1].name', 'out = xs[(i + 1)].name;'],
  ['xs[i] += 1', 'xs[i] += 1;'],
  ['xs[0].name = 1', 'xs[0].name = 1;'],
])('a Node service writes %s as it stands', (step, code) => {
  const compiler = new NodeServiceCompiler() as unknown as {
    emitHoloStatement(statement: HoloStatement): string;
  };
  expect(compiler.emitHoloStatement(program(step).logic!.actions[0].body[0])).toBe(code);
});

it('UAAL is told which item is read, and which is changed', () => {
  const { bytecode } = new UaalBehaviorCompiler().compile(program('xs[i + 1] = xs[2]'), {
    entryPoints: ['start'],
  });
  const [, , value, place] = bytecode.instructions
    .map((instruction) => instruction.operands ?? [])
    .find((operands) => String(operands[0]).startsWith('assign:'))! as Record<string, unknown>[];
  expect(value).toMatchObject({ prop: '2', computed: true, index: 2 });
  expect(place).toMatchObject({ computed: true, index: { op: '+', r: 1 } });
});

it('the type check does not take state[i] for state.i', () => {
  const evidence = (step: string) => {
    const all = [...validateHoloBehaviorTypes(program(step)).values()];
    return all.map((one) => one.status);
  };
  expect(evidence('state.i = "text"')).toContain('rejected');
  expect(evidence('state[i] = "text"')).not.toContain('rejected');
  expect(evidence('state[i] = "text"')).toContain('deferred');
});

it('HSI refuses state[key] instead of changing the state named key', () => {
  const fixture = readFileSync(
    join(__dirname, '../../__tests__/fixtures/hs-core-barrier-world.holo'),
    'utf8'
  );
  const indexed = fixture.replace('goalReached = true', 'state[goalReached] = true');
  expect(indexed).not.toBe(fixture);
  expect(() => lowerCompositionToHSIIR(parseHoloStrict(fixture))).not.toThrow();
  expect(() => lowerCompositionToHSIIR(parseHoloStrict(indexed))).toThrow(/computed member/);
});
