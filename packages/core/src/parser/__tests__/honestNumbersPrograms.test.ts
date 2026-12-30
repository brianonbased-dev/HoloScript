/**
 * A number in a `.hs` or `.hsplus` program is read whole, or refused where it stands, as in a
 * `.holo` scene (honestNumbers.test.ts). `.hsplus` keeps a unit that touches its number: `30s`.
 */
import { describe, expect, it } from 'vitest';
import { HoloScriptCodeParser } from '../../HoloScriptCodeParser';
import { HoloScriptPlusParser } from '../HoloScriptPlusParser';
import { parseHolo } from '../HoloCompositionParser';

type Problem = { message: string; line: number; column: number; suggestion?: string };

const hs = (source: string) => {
  const { ast, errors } = new HoloScriptCodeParser().parse(source);
  return { ast: ast as any[], errors: errors as Problem[] };
};
const plus = (source: string) => {
  const { ast, errors } = new HoloScriptPlusParser().parse(source);
  return { ast: ast as any, errors: errors as Problem[] };
};

const inHs = (value: string) => {
  const { ast, errors } = hs(`orb a {\n  mass: ${value}\n}`);
  return { all: ast[0].properties, errors };
};
const inPlus = (value: string) => {
  const { ast, errors } = plus(`cube#a {\n  mass: ${value}\n}`);
  return { all: (ast.root ?? ast).properties, errors };
};

const LOST: [text: string, number: number, lost: string][] = [
  ['5 kg', 5, 'kg'],
  ['195°F', 195, '°F'],
  ['5 ± 0.1', 5, '± 0.1'],
  ['4..6', 4, '..6'],
  ['50 %', 50, '%'],
  ['0xFF', 0, 'xFF'],
  ['86_400_000', 86, '_400_000'],
  ['2^19', 2, '^19'],
];
const LOST_IN_HS: typeof LOST = [
  ...LOST,
  ['5kg', 5, 'kg'],
  ['30s', 30, 's'],
  ['1e3kg', 1000, 'kg'],
  ['1e', 1, 'e'],
  ['50%', 50, '%'],
  ['-5kg', -5, 'kg'],
];

const READ: [text: string, value: unknown][] = [
  ['1e9', 1e9],
  ['6.67430e-11', 6.6743e-11],
  ['2.5E3', 2500],
  ['1e+3', 1000],
  ['-1.5e2', -150],
  ['5', 5],
  ['-3', -3],
  ['0.5', 0.5],
  ['-1.25', -1.25],
  ['5 // kg', 5],
  ['"5kg"', '5kg'],
];

describe.each([
  ['.hs', inHs, LOST_IN_HS, 'orb a {\n  note: "one\ntwo"\n  mass: 5 kg\n}'],
  ['.hsplus', inPlus, LOST, 'cube#a {\n  note: "one\ntwo"\n  mass: 5 kg\n}'],
] as const)('in %s', (surface, read, lost, afterAText) => {
  it.each(READ)('%s is read whole', (text, value) => {
    expect(read(text)).toEqual({ all: { mass: value }, errors: [] });
  });

  it.each(lost)('%s is refused, with its line', (text, number, after) => {
    const { all, errors } = read(text);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain(`"${after}" would be lost`);
    expect([errors[0].line, errors[0].column]).toEqual([2, 9]);
    expect(errors[0].suggestion).toMatch(/^Write/);
    // Nothing is made of what was refused.
    expect(all).toEqual({ mass: number });
  });

  it('one too large to hold is refused', () => {
    expect(read('1e999').errors.map(({ message }) => message)).toEqual([
      expect.stringContaining('1e999 is too large a number'),
    ]);
  });

  it('what comes after a refused one is read', () => {
    const { all, errors } = read('5 kg\n  drag: 2');
    expect(errors).toHaveLength(1);
    expect(all).toEqual({ mass: 5, drag: 2 });
  });

  it('the line is right after a text of several lines', () => {
    const { errors } = surface === '.hs' ? hs(afterAText) : plus(afterAText);
    expect(errors.map(({ line }) => line)).toEqual([4]);
  });

  it('each in a list is looked at', () => {
    const { all, errors } = read('[1e1, 2 kg, 3]');
    expect(all).toEqual({ mass: [10, 2, 3] });
    expect(errors).toHaveLength(1);
  });

  it('the digits of a colour are no number', () => {
    for (const colour of ['#00e5ff', '#1e5f00', '#8b5cf6', '#3a3a3a', '#112233']) {
      const { all, errors } = read(colour);
      expect(JSON.stringify(errors)).not.toContain('would be lost');
      // `.hs` has no colours without quotes, and says so.
      if (surface === '.hsplus')
        expect({ all, errors }).toEqual({ all: { mass: colour }, errors: [] });
      else expect(errors).toHaveLength(1);
    }
  });
});

describe('a unit that touches its number', () => {
  it.each(['30s', '500ms', '5kg', '50%', '2.5rem'])('%s is kept whole in .hsplus', (text) => {
    expect(inPlus(text)).toEqual({ all: { mass: text }, errors: [] });
  });

  it('is refused in .hsplus where only a number can stand', () => {
    const { errors } = plus('cube#a {\n  @flee_threshold 5m\n}');
    expect(
      errors.map(({ message, line }) => [message.includes('"m" would be lost'), line])
    ).toEqual([[true, 2]]);
    expect(plus('cube#a {\n  @flee_threshold 0.15\n}').errors).toEqual([]);
  });

  it('is kept whole on a line of `.hs` that takes one', () => {
    const { ast, errors } = hs('orb a {\n  @cooldown 5s\n}');
    expect(errors).toEqual([]);
    expect(JSON.stringify(ast)).toContain('5s');
  });
});

it('the three readers name the same thing in the same words', () => {
  const holo = parseHolo('composition "S" {\n object "A" {\n mass: 5 kg\n }\n}').errors[0];
  for (const { errors } of [inHs('5 kg'), inPlus('5 kg')]) {
    expect(errors[0].message).toContain('"5 kg" is not a number: "kg" would be lost');
    expect(holo.message).toBe('"5 kg" is not a number: "kg" would be lost');
    expect(errors[0].suggestion).toBe(holo.suggestion);
  }
});
