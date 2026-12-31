import { describe, expect, it } from 'vitest';
import {
  UNIT_SIGNS,
  readAmount,
  readAmountFor,
  showAmount,
  showAmountFor,
  signForWord,
  type AmountSetting,
} from '../index';

const forSetting = (setting: AmountSetting, text: string) => {
  const read = readAmountFor(setting, text);
  if (!read.ok) return `${read.refused.why}: ${read.refused.message}`;
  expect(read.end).toBe(text.length);
  return read;
};
const value = (setting: AmountSetting, text: string) => {
  const read = forSetting(setting, text);
  return typeof read === 'string' ? read : read.value;
};
const kept = (text: string) => {
  const read = readAmount(text);
  if (!read.ok) return read.refused.why;
  expect(read.end).toBe(text.length);
  const { type, written, ...rest } = read.amount;
  expect([type, written]).toEqual(['Amount', text]);
  return rest;
};

describe('a number with a unit, for a setting that has one of its own', () => {
  it.each([
    ['mass', '5 lb', 2.26796185],
    ['mass', '5lb', 2.26796185],
    ['mass', '12 oz', 0.3401942775],
    ['mass', '2 lb', 0.90718474],
    ['mass', '520 lb', 235.8680324],
    ['temperature', '212 °F', 100],
    ['temperature', '68 °F', 20],
    ['temperature', '68 degF', 20],
    ['temperature', '300 K', 26.85],
    ['temperature', '20 degC', 20],
    ['temperature', '-459.67 °F', -273.15],
    ['temperature', '57 °F ± 2', 13.88888888888889],
    ['mass', '-5 lb', -2.26796185],
    ['mass', '- 5 kg', -5],
  ] as const)('%s: %s is handed on as %d', (setting, text, expected) => {
    expect(value(setting, text)).toBe(expected);
  });

  it('hands a plain number on as written, and claims nothing about it', () => {
    expect(forSetting('mass', '5')).toEqual({
      ok: true,
      amount: { type: 'Amount', written: '5', value: 5 },
      end: 1,
      value: 5,
    });
  });

  it('converts both limits of a temperature, each with its zero', () => {
    const read = forSetting('temperature', '57 °F ± 2');
    expect(read).toMatchObject({
      amount: { value: 57, lo: 55, hi: 59, how: 'plus-minus', unit: '°F' },
      readAs: { value: 13.88888888888889, lo: 12.777777777777779, hi: 15, unit: '°C' },
    });
  });

  it('takes the unit of the setting when only how far off is stated', () => {
    expect(forSetting('mass', '5 ± 0.1')).toMatchObject({
      readAs: { value: 5, lo: 4.9, hi: 5.1, unit: 'kg' },
    });
  });

  it.each([
    ['mass', '5 m', 'wrong-kind: mass takes a mass, and "5 m" is a length'],
    ['temperature', '5 kg', 'wrong-kind: temperature takes a temperature, and "5 kg" is a mass'],
    ['mass', '15 min', 'wrong-kind: mass takes a mass, and "15 min" is a time'],
    ['mass', '15 m', 'wrong-kind: mass takes a mass, and "15 m" is a length'],
    ['mass', '5 L', 'wrong-kind: mass takes a mass, and "5 L" is a volume'],
    ['mass', '4 to 6 kg', 'range-not-allowed: mass needs one number, and "4 to 6 kg" is a range'],
    ['mass', '5 kg ± 10', 'impossible: "5 kg ± 10" allows a mass below 0 kg'],
    ['temperature', '-500 °F', 'impossible: "-500 °F" is a temperature below -273.15 °C'],
    [
      'temperature',
      '-459 °F ± 1',
      'impossible: "-459 °F ± 1" allows a temperature below -273.15 °C',
    ],
    ['temperature', '-300', 'impossible: "-300" is a temperature below -273.15 °C'],
    ['temperature', '5 ± 300', 'impossible: "5 ± 300" allows a temperature below -273.15 °C'],
    ['mass', '1e-320 mg', 'too-large-or-small: "1e-320 mg" is too small a number to keep'],
  ] as const)('%s: %s is refused', (setting, text, expected) => {
    expect(forSetting(setting, text)).toBe(expected);
  });
});

describe('an amount that is kept as written', () => {
  const inches = { value: 45, lo: 44.5, hi: 45.5, how: 'plus-minus', unit: 'in' };
  it.each([
    ['45 in ± 0.5', inches],
    ['45 in ± 0.5 in', inches],
    ['45 ± 0.5 in', inches],
    ['45in±0.5', inches],
    ['45 in +/- 0.5', inches],
    ['0.62 ± 0.01', { value: 0.62, lo: 0.61, hi: 0.63, how: 'plus-minus' }],
    ['0.4 to 0.6 m', { lo: 0.4, hi: 0.6, how: 'range', unit: 'm' }],
    ['0.4 m to 0.6 m', { lo: 0.4, hi: 0.6, how: 'range', unit: 'm' }],
    ['0.5 to 0.7', { lo: 0.5, hi: 0.7, how: 'range' }],
    ['-5 to -3 °C', { lo: -5, hi: -3, how: 'range', unit: '°C' }],
    ['14', { value: 14 }],
    ['90 min', { value: 90, unit: 'min' }],
    ['20 degC', { value: 20, unit: '°C' }],
    ['5\u00a0lb', { value: 5, unit: 'lb' }],
    ['5\u2009lb', { value: 5, unit: 'lb' }],
    ['5\u202flb', { value: 5, unit: 'lb' }],
    ['5\tlb', { value: 5, unit: 'lb' }],
  ])('%s', (text, expected) => {
    expect(kept(text)).toEqual(expected);
  });

  it.each([
    ['45 in ± 1 cm', 'ill-formed'],
    ['5 lb ± 0', 'ill-formed'],
    ['5 lb ±', 'ill-formed'],
    ['5 lb ± -1', 'ill-formed'],
    ['6 to 4 kg', 'ill-formed'],
    ['4 to 4 kg', 'ill-formed'],
    ['4 kg to 6 lb', 'ill-formed'],
    ['4 kg to 6', 'ill-formed'],
    ['4 to 6 kg ± 1', 'ill-formed'],
    ['5 kg ± 1 to 6', 'ill-formed'],
    ['5 kg ± 1 ± 1', 'ill-formed'],
    ['4 to kg', 'ill-formed'],
    ['5 kg ± 2%', 'not-a-number'],
    ['50%', 'not-a-number'],
    ['4..6', 'not-a-number'],
    ['86_400 s', 'not-a-number'],
    ['0xFF kg', 'not-a-number'],
    ['2^19', 'not-a-number'],
    ['lb', 'not-a-number'],
    ['5 kg ± 1e-17', 'too-large-or-small'],
    ['1e400 kg', 'too-large-or-small'],
    ['1e-400 kg', 'too-large-or-small'],
    [`0.${'1'.repeat(399)}`, 'too-large-or-small'],
    ['5 pounds', 'not-a-unit'],
    ['5pounds', 'not-a-unit'],
    ['5 KG', 'not-a-unit'],
    ['212 fahrenheit', 'not-a-unit'],
    ['20 C', 'not-a-unit'],
    ['500zorks', 'not-a-unit'],
    ['5 m/s', 'not-a-unit'],
    ['5 m²', 'not-a-unit'],
  ])('%s is refused: %s', (text, why) => {
    expect(kept(text)).toBe(why);
  });

  it('reads a number of 400 characters, and refuses a huge exponent at once', () => {
    expect(kept(`0.${'1'.repeat(398)}`)).toEqual({ value: 1 / 9 });
    expect(kept('0e400')).toEqual({ value: 0 });
    expect(kept('0e401')).toBe('too-large-or-small');
    const start = performance.now();
    expect(kept('1e-999999999 kg')).toBe('too-large-or-small');
    expect(performance.now() - start).toBeLessThan(50);
  });

  it.each([
    ['5 pounds', 'For pounds write lb.'],
    ['5 KG', 'For KG write kg.'],
    ['212 fahrenheit', 'For fahrenheit write °F.'],
    ['20 C', 'For C write °C.'],
    ['5 ml', 'For ml write mL.'],
  ])('%s: %s', (text, suggestion) => {
    expect(readAmount(text)).toMatchObject({ ok: false, refused: { suggestion } });
  });
});

describe('where an amount ends', () => {
  it.each([
    ['5 d: 3', '5'],
    ['5 m { a: 1 }', '5'],
    ['5 min(3)', '5'],
    ['5 to: 3', '5'],
    ['5 source "x" { url: "u" }', '5'],
    ['5 lb source "x"', '5 lb'],
    ['5 lb state { a: 1 }', '5 lb'],
    ['5 lb friction: 0.4', '5 lb'],
    ['5 lb // weighed', '5 lb'],
    ['5 lb/* weighed */', '5 lb'],
    ['5 lb + 2', '5 lb'],
    ['5 heavy', '5'],
    ['5\nlb', '5'],
    ['5 ± 0.1 d: 3', '5 ± 0.1'],
    ['4 to 6 kg, b: 2', '4 to 6 kg'],
  ])('%j is %j, and the rest is the caller’s', (text, written) => {
    expect(readAmount(text)).toMatchObject({
      ok: true,
      end: written.length,
      amount: { written },
    });
  });

  it('starts where it is told', () => {
    expect(readAmount('mass: 5 lb', 6)).toMatchObject({
      ok: true,
      end: 10,
      amount: { unit: 'lb' },
    });
  });
});

describe('what is shown', () => {
  it.each([
    ['mass', '2 lb ± 0.1', '0.907185', '0.861825', '0.952544'],
    ['mass', '1234567 g ± 1', '1234.567', '1234.566', '1234.568'],
    ['temperature', '57 °F ± 2', '13.8889', '12.7777', '15'],
    ['temperature', '57 °F ± 1', '13.8889', '13.3333', '14.4445'],
    ['temperature', '-40 °F ± 1', '-40', '-40.5556', '-39.4444'],
    ['mass', '520 lb', '235.868', undefined, undefined],
    ['mass', '10000000 lb', '4535924', undefined, undefined],
    ['mass', '1 mg', '0.000001', undefined, undefined],
    ['mass', '0.1 mg', '1e-7', undefined, undefined],
    ['temperature', '32 °F', '0', undefined, undefined],
  ] as const)('%s: %s is shown as %s, from %s to %s', (setting, text, shown, lo, hi) => {
    expect(showAmountFor(setting, text)).toEqual({
      value: shown,
      ...(lo && { lo, hi }),
      unit: setting === 'mass' ? 'kg' : '°C',
    });
  });

  it('shows every digit of a limit that is kept as written', () => {
    expect(showAmount('1234567 mm ± 1')).toEqual({
      value: '1234567',
      lo: '1234566',
      hi: '1234568',
      unit: 'mm',
    });
    expect(showAmount('0.4 to 0.6 m')).toEqual({ lo: '0.4', hi: '0.6', unit: 'm' });
    expect(showAmount('0.62 ± 0.01')).toEqual({ value: '0.62', lo: '0.61', hi: '0.63' });
  });
});

describe('the table', () => {
  // Written by hand from the definitions, not from the table.
  const ONE_IN_BASE_UNITS: Record<string, [kind: string, one: number]> = {
    kg: ['mass', 1],
    g: ['mass', 0.001],
    mg: ['mass', 0.000001],
    lb: ['mass', 0.45359237],
    oz: ['mass', 0.028349523125],
    m: ['length', 1],
    cm: ['length', 0.01],
    mm: ['length', 0.001],
    km: ['length', 1000],
    in: ['length', 0.0254],
    ft: ['length', 0.3048],
    yd: ['length', 0.9144],
    mi: ['length', 1609.344],
    s: ['time', 1],
    ms: ['time', 0.001],
    min: ['time', 60],
    h: ['time', 3600],
    d: ['time', 86400],
    K: ['temperature', 1],
    '°C': ['temperature', 274.15],
    '°F': ['temperature', (1 + 459.67) / 1.8],
    L: ['volume', 0.001],
    mL: ['volume', 0.000001],
  };

  it('holds the 23 signs, and each is what its definition says', () => {
    expect(UNIT_SIGNS).toHaveLength(23);
    expect(
      Object.fromEntries(
        UNIT_SIGNS.map(({ sign, kind, times, over = '1', plus = '0' }) => [
          sign,
          [kind, ((1 + Number(plus)) * Number(times)) / Number(over)],
        ])
      )
    ).toEqual(ONE_IN_BASE_UNITS);
  });

  it('gives no word two signs, and never offers one for a sign', () => {
    const words = UNIT_SIGNS.flatMap((unit) => unit.words.map((word) => word.toLowerCase()));
    expect(new Set(words).size).toBe(words.length);
    for (const { sign, also = [], words: refused } of UNIT_SIGNS) {
      for (const good of [sign, ...also]) expect(signForWord(good)).toBeUndefined();
      for (const word of refused) {
        expect(signForWord(word)).toBe(sign);
        expect(kept(`5 ${word}`)).toBe('not-a-unit');
      }
    }
    expect(signForWord('constructor')).toBeUndefined();
  });
});
