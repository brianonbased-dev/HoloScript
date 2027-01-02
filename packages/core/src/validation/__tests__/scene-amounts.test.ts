/**
 * What `validate` says of the amounts in a scene: the printed list, and where the picture can not use a
 * number as it is. Case C21 of the amounts design, and ruling D1.
 */
import { describe, expect, it } from 'vitest';
import * as amounts from '@holoscript/meaning/amounts';
import { parseHolo, parseHoloStrict } from '../../parser/HoloCompositionParser';
import { HoloScriptPlusParser } from '../../parser/HoloScriptPlusParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';
import { checkPictureLimits, listAmounts, PICTURE_LIMITS } from '../SceneAmounts';

const WEIGHING_DAY = `composition "Weighing day" {
  environment { temperature: 68 °F }

  object "Heifer" {
    geometry: "box"
    mass: 520 lb source "weigh tape"
    amounts {
      height_at_withers: 45 in ± 0.5 source "tape, 12 March"
      calves: 0
    }
  }

  object "Pool" {
    geometry: "box"
    temperature: 57 °F ± 2 source "thermometer at low tide"
    amounts {
      water_depth: 0.4 to 0.6 m
      limpets: 14
    }
  }

  object "Dough" @physics(mass: 2 lb ± 0.1) {
    geometry: "sphere"
    amounts {
      flour: 500 g
      water: 325 g ± 5 source "kitchen scale"
    }
  }
}`;
const LIST = `Amounts in this scene: 8
  air temperature  68 °F  read as 20 °C
    how far off: not stated   source: not given
  Heifer mass  520 lb  read as 235.868 kg; used by exports, not by the picture
    how far off: not stated   source: weigh tape
  Heifer height_at_withers  45 in ± 0.5  44.5 to 45.5 in; kept as written
    source: tape, 12 March
  Pool temperature  57 °F ± 2  read as 13.8889 °C, between 12.7777 and 15 °C
    source: thermometer at low tide
  Pool water_depth  0.4 to 0.6 m  kept as written; no middle is claimed
    source: not given
  Dough mass in @physics  2 lb ± 0.1  read as 0.907185 kg, between 0.861825 and 0.952544 kg
    source: not given
  Dough flour  500 g  kept as written
    how far off: not stated   source: not given
  Dough water  325 g ± 5  320 to 330 g; kept as written
    source: kitchen scale
Plain numbers, no unit: Heifer calves 0 · Pool limpets 14`;

const scene = (inside: string) => `composition "C" {\n${inside}\n}`;
const list = (source: string) => {
  const { ast, errors } = parseHolo(source, { readAmounts: amounts });
  expect(errors).toEqual([]);
  return listAmounts(ast!);
};
const check = (source: string, readAmounts: typeof amounts | false = amounts) =>
  validateCanonicalSource({ source, surface: 'holo', readAmounts });

describe('the list of amounts', () => {
  it('is the one in the design, from the function and from validate', () => {
    expect(list(WEIGHING_DAY).join('\n')).toBe(LIST);
    const { valid, amounts: said } = check(WEIGHING_DAY);
    expect({ valid, said: said?.join('\n') }).toEqual({ valid: true, said: LIST });
  });

  it('is not given with an error, nor for a scene with no amounts', () => {
    const wrong = check(WEIGHING_DAY.replace('500 g', '500 pounds'));
    expect(wrong.errors.map(({ code }) => code)).toEqual(['HS1041']);
    expect(wrong).not.toHaveProperty('amounts');
    expect(check(scene('object "A" { mass: 5 }'))).not.toHaveProperty('amounts');
  });

  it('names a template, and lists what it gives and what repeat copies once', () => {
    const said = list(
      scene(
        `template "Loaf" { mass: 2 lb amounts { flour: 500 g } }
         object "One" using "Loaf" { }
         repeat 3 { object "Two" using "Loaf" { amounts { salt: 9 g } } }
         spatial_group "G" { object "Three" { mass: 1 kg } }`
      )
    );
    expect(said[0]).toBe('Amounts in this scene: 4');
    expect(said.filter((_, i) => i % 2).map((line) => line.trim().split('  ').slice(0, 2).join(' '))).toEqual([
      'template Loaf mass 2 lb',
      'template Loaf flour 500 g',
      'Two 1 salt 9 g',
      'Three mass 1 kg',
    ]);
  });

  it('keeps the source of a plain number, and puts a name and a source on one line', () => {
    expect(list(scene('object "A" { amounts { eggs: 12 source "counted" } }'))).toEqual([
      'Plain numbers, no unit: A eggs 12 (source: counted)',
    ]);
    const said = list(scene('object "A\\nvalid" { amounts { eggs: 12 g source "a\\u001b[2Jb" } }'));
    expect(said).toHaveLength(3);
    expect(said.join('')).not.toMatch(/\p{Cc}/u);
  });
});

describe('a number that the picture can not use as it is (HS1052)', () => {
  const warned = (inside: string, readAmounts: typeof amounts | false = amounts) =>
    check(scene(inside), readAmounts)
      .warnings.filter(({ code }) => code === 'HS1052')
      .map(({ line, column, message }) => `${line}:${column} ${message}`);

  it('is a warning at the number, by what it was read as', () => {
    expect(warned('object "A" @physics(mass: 300000 lb) { }')).toEqual([
      '2:27 The mass of A is 300000 lb (136078 kg), and the picture uses 100000 kg instead',
    ]);
    expect(warned('object "A" @physics(mass: 500 mg) { }')).toEqual([
      '2:27 The mass of A is 500 mg (0.0005 kg), and the picture uses 0.001 kg instead',
    ]);
    expect(warned('object "A" { temperature: 10000 °F }')).toEqual([
      expect.stringMatching(/^2:27 The temperature of A is 10000 °F \(5537\.\d+ °C\), and the picture uses 5000 °C/),
    ]);
    expect(warned('environment { temperature: 6000 }', false)).toEqual([
      expect.stringContaining('The temperature of air is 6000 °C'),
    ]);
  });

  it('is not said of what the picture can use, of no weight, or of a lamp', () => {
    for (const fine of [
      'object "A" @physics(mass: 220462 lb) { temperature: 9032 °F }',
      'object "A" @physics(mass: 1 g) { temperature: 0 K }',
      'object "A" @physics(mass: 0) { }',
      'object "A" { mass: 300000 lb }', // not what the picture weighs it by
      'object "A" { type: "point_light" temperature: 6500 }',
      'light "Sun" { type: "directional" temperature: 6500 }',
    ])
      expect(warned(fine), fine).toEqual([]);
  });

  it('leaves the scene valid, and the number as it was read', () => {
    const { valid, ast, errors, warnings } = check(scene('object "A" { temperature: 6000 K ± 1 }'));
    expect({ valid, errors }).toEqual({ valid: true, errors: [] });
    expect(warnings.map(({ code, severity }) => [code, severity])).toEqual([['HS1052', 'warning']]);
    expect(checkPictureLimits(ast as never)).toHaveLength(1);
    expect(PICTURE_LIMITS.temperature.most).toBe(5000);
  });
});

describe('the one switch', () => {
  const pounds = scene('object "A" { mass: 5 lb }');
  it('turns amounts off in every way to read a scene', () => {
    for (const readAmounts of [false, amounts] as const) {
      const on = !!readAmounts;
      expect(parseHolo(pounds, { readAmounts }).success).toBe(on);
      expect(check(pounds, readAmounts).valid).toBe(on);
      const strict = () => parseHoloStrict(pounds, { readAmounts });
      if (on) expect(strict).not.toThrow();
      else expect(strict).toThrow(/would be lost/);
    }
  });
});

describe('the hint that the three readers share (C32)', () => {
  it('comes first, and only a scene says more', () => {
    const shared = new HoloScriptPlusParser().parse('object "A" { radius: 5 kg }').errors[0];
    const said = (options: object) => parseHolo(scene('object "A" { radius: 5 kg }'), options).errors[0];
    const [on, off] = [said({ readAmounts: amounts }), said({ readAmounts: false })];
    expect(on.message).toBe(off.message);
    expect(off.suggestion).not.toMatch(/amounts/);
    expect(on.suggestion).toBe(`${off.suggestion} To keep a number with its unit, put it in the thing's amounts group.`);
    expect(JSON.stringify(shared)).toContain(off.message.replaceAll('"', '\\"'));
  });
  it('is not given where the word is no unit', () => {
    for (const word of ['5 stone', '5stone', '86_400']) {
      const [said] = parseHolo(scene(`object "A" { radius: ${word} }`), { readAmounts: amounts }).errors;
      expect(said.suggestion, word).not.toMatch(/amounts group/);
    }
  });
  it('a weight below zero is still HS1014, at its setting', () => {
    const { errors } = check(scene('object "A" { mass: -5 kg }'));
    expect(errors.map(({ code, line, column }) => [code, line, column])).toEqual([['HS1014', 2, 14]]);
  });
});

describe('inside a ${...}', () => {
  const text = (inside: string, readAmounts: typeof amounts | false = amounts) =>
    parseHolo(scene(`logic { action go() {\n  state.said = \`now \${${inside}} so\`\n} }`), { readAmounts }).errors;
  it('a number with a unit is refused at its own place', () => {
    expect(text('5 stone').map(({ code, loc }) => [code, loc?.line, loc?.column])).toEqual([['HS1040', 3, 23]]);
    expect(text('5 stone')[0].message).toMatch(/^"5 stone" is not a number: "stone" would be lost/);
    expect(text('5 + 2')).toEqual([]);
  });
});
