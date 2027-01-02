/**
 * Amounts in a scene, with `readAmounts` on: a number with its unit, how far off it may be and where
 * it came from; and what stands after a number and would be lost. Off, nothing here is read.
 */
import { describe, expect, it } from 'vitest';
import * as amounts from '@holoscript/meaning/amounts';
import { HoloCompositionParser, parseHolo } from '../HoloCompositionParser';
import { generateHoloSource } from '../HoloCompositionGenerator';
import { fillTemplates } from '../../compiler/fillTemplates';
import { lowerCompositionToHSIIR } from '../../compiler/HSIIRCompiler';
import type { HoloObjectDecl } from '../HoloCompositionTypes';

const read = (source: string, options = {}) =>
  new HoloCompositionParser({
    tolerant: true,
    locations: true,
    readAmounts: amounts,
    ...options,
  }).parse(source);
const scene = (inside: string) => `composition "C" {\n${inside}\n}`;
const thing = (inside: string) => scene(`object "A" {\n${inside}\n}`);
const told = (source: string, options = {}) => {
  const { errors = [] } = read(source, options);
  return errors.map(({ code, loc, message, suggestion }) => ({
    code,
    at: `${loc?.line}:${loc?.column}`,
    message,
    suggestion,
  }));
};
const codes = (source: string) => told(source).map(({ code }) => code);
/** The first thing of a scene that reads. */
const first = (source: string): HoloObjectDecl => {
  expect(told(source)).toEqual([]);
  return read(source).ast!.objects[0];
};
const settings = (inside: string) =>
  Object.fromEntries(first(thing(inside)).properties.map(({ key, value }) => [key, value]));
const note = (inside: string, key = 'mass') => {
  const { properties, traits } = first(thing(inside));
  return [...properties, ...traits].map(({ amounts }) => amounts?.[key]).find(Boolean);
};
const group = (inside: string) =>
  settings(`amounts { ${inside} }`).amounts as Record<string, unknown>;

describe('a setting that has a unit of its own', () => {
  it.each([
    ['mass: 5 lb', 'mass', 2.26796185],
    ['mass: 12 oz', 'mass', 0.3401942775],
    ['mass: 5e3 g', 'mass', 5],
    ['mass: 5kg', 'mass', 5],
    ['temperature: 212 °F', 'temperature', 100],
    ['temperature: 300 K', 'temperature', 26.85],
    ['temperature: 68 degF', 'temperature', 20],
    ['temperature: -5 °C', 'temperature', -5],
    ['temperature: - 5 °C', 'temperature', -5],
    ['temperature: 57 °F ± 2', 'temperature', 13.88888888888889],
    ['mass: 5\u00a0lb', 'mass', 2.26796185],
    ['mass:\t5\tlb', 'mass', 2.26796185],
  ])('%s', (inside, key, value) => {
    expect(settings(inside)[key]).toBe(value);
    expect(note(inside, key)?.readAs?.value).toBe(value);
  });

  it.each(['@physics(mass: 2 lb, friction: 0.4)', '@physics { mass: 2 lb\n friction: 0.4 }'])(
    '%s',
    (inside) => {
      const [trait] = first(thing(inside)).traits;
      expect(trait.config).toEqual({ mass: 0.90718474, friction: 0.4 });
      expect(trait.amounts!.mass.amount).toMatchObject({ written: '2 lb', value: 2, unit: 'lb' });
    }
  );

  it('keeps what was written beside it, and where', () => {
    expect(note('mass: 520 lb ± 5 source "weigh tape"')).toEqual({
      amount: {
        type: 'Amount',
        written: '520 lb ± 5',
        value: 520,
        lo: 515,
        hi: 525,
        how: 'plus-minus',
        unit: 'lb',
        source: 'weigh tape',
      },
      readAs: { value: 235.8680324, unit: 'kg', lo: 233.60007055, hi: 238.13599425 },
      loc: { line: 3, column: 7 },
    });
  });

  it('gives a plain number nothing', () => {
    const [mass] = first(thing('mass: 5')).properties;
    expect(mass).toEqual({ type: 'ObjectProperty', key: 'mass', value: 5 });
    expect(note('mass: 5 source "x"')).toEqual({
      amount: { type: 'Amount', written: '5', value: 5, source: 'x' },
      loc: { line: 3, column: 7 },
    });
  });

  it.each([
    ['temperature: true', { temperature: true }],
    ['mass: load', { mass: 'load' }],
    ['temperature: { unit: "°C", live: true }', { temperature: { unit: '°C', live: true } }],
  ])('leaves what is no number alone: %s', (inside, expected) =>
    expect(settings(inside)).toEqual(expected)
  );

  it('is read on every kind of thing, and in the air', () => {
    for (const inside of [
      'orb "A" { mass: 5 lb\n amounts { a: 5 g } }',
      'entity "A" { mass: 5 lb\n amounts { a: 5 g } }',
      'cube#a { mass: 5 lb\n amounts { a: 5 g } }',
      'object "A" { mass: 5 lb\n amounts: { a: 5 g } }',
    ]) {
      const own = first(scene(inside)).properties;
      expect(own.find(({ key }) => key === 'mass')).toMatchObject({
        value: 2.26796185,
        amounts: { mass: { amount: { written: '5 lb' } } },
      });
      expect(own.find(({ key }) => key === 'amounts')).toMatchObject({
        value: { a: { written: '5 g' } },
      });
    }
    for (const inside of [
      'object "A" @physics(mass: 5 lb) { }',
      'orb "A" @physics(mass: 5 lb) { }',
      'orb "A" { @physics(mass: 5 lb) }',
      'cube#a { @physics(mass: 5 lb) }',
    ])
      expect(first(scene(inside)).traits[0]).toMatchObject({
        config: { mass: 2.26796185 },
        amounts: { mass: {} },
      });
    const orb = read('orb "A" { mass: 5 lb\n amounts { a: 5 g } }');
    expect(orb.errors).toEqual([]);
    expect(orb.ast!.objects[0].properties).toMatchObject([
      { value: 2.26796185, amounts: { mass: {} } },
      { value: { a: { written: '5 g' } } },
    ]);
    for (const air of [
      'environment { temperature: 68 °F }',
      '@environment { temperature: 68 °F }',
    ]) {
      expect(told(scene(air))).toEqual([]);
      expect(read(scene(air)).ast!.environment!.properties[0]).toMatchObject({
        value: 20,
        amounts: { temperature: {} },
      });
    }
    const [template] = read(
      scene('template "T" { mass: 5 lb\n @physics(mass: 2 lb)\n amounts { a: 5 g } }')
    ).ast!.templates;
    expect(template.properties.map(({ value }) => value)).toMatchObject([
      2.26796185,
      { a: { written: '5 g' } },
    ]);
    expect(template.traits[0]).toMatchObject({
      config: { mass: 0.90718474 },
      amounts: { mass: {} },
    });
    expect((template.directives ?? []).map(({ type }) => type)).toEqual(['trait']);
  });

  it.each([
    ['mass: 520 pounds', 'HS1041', /lb/],
    ['mass: 5 KG', 'HS1041', /kg/],
    ['temperature: 212 fahrenheit', 'HS1041', /°F/],
    ['@physics(mass: 5 pounds)', 'HS1041', /lb/],
    ['mass: "520 lb"', 'HS1041', /quote marks/],
    ['mass: 5 m', 'HS1042', /kg/],
    ['temperature: 5 kg', 'HS1042', /°C/],
    ['mass: 15 min', 'HS1042', /kg/],
    ['mass: 4 to 6 kg', 'HS1043', /amounts/],
    ['mass: 45 lb ± 1 kg', 'HS1044', /./],
    ['mass: 5 kg ± 10', 'HS1045', /./],
    ['temperature: -500 °F', 'HS1045', /-273.15/],
    ['mass: 1e400 kg', 'HS1046', /./],
    ['mass: 1e-999999999 kg', 'HS1046', /./],
    ['mass: 520 lb source: "weigh tape"', 'HS1051', /source "\.\.\."/],
    ['mass: 520 lb source ""', 'HS1051', /source "/],
    ['mass: 520 lb source `tape`', 'HS1051', /source "/],
    ['mass: 5 lb\n source: "weigh tape"', 'HS1051', /no colon/],
    ['mass: 3\n mass: 5 lb', 'HS1047', /Keep one/],
    ['mass: 5 lb\n mass: 3', 'HS1047', /Keep one/],
    ['@physics(mass: 3, mass: 5 lb)', 'HS1047', /Keep one/],
  ])('refuses %s', (inside, code, hint) => {
    const errors = told(thing(inside));
    expect(errors.map((error) => error.code)).toEqual([code]);
    expect(errors[0].suggestion).toMatch(hint);
    const { objects } = read(thing(inside)).ast!;
    if (/^mass/.test(inside) && !inside.includes('\n'))
      expect(objects[0].properties[0].value).toBeNull();
  });

  it('refuses a weight below nothing in a template too', () => {
    expect(codes(scene('template "T" { mass: -5 lb }'))).toEqual(['HS1045']);
    const whole = parseHolo(thing('mass: -5 lb'), { tolerant: true, readAmounts: amounts });
    expect(whole.errors!.map(({ code }) => code)).toEqual(['HS1014']);
  });

  it('leaves the model file of a thing alone', () => {
    expect(told(thing('mass: 5 lb\n source: "cow.glb"'))).toEqual([]);
    expect(told(thing('source: "weigh tape"'))).toEqual([]);
    expect(told(thing('amounts { a: 5 }\n source: "weigh tape"'))).toEqual([]);
    expect(codes(thing('amounts { a: 5 g }\n source: "weigh tape"'))).toEqual(['HS1051']);
  });
});

describe('the amounts of a thing', () => {
  it('are kept as written', () => {
    expect(
      group(`flour: 500 g ± 5 source "the \\"old\\" scale", eggs: 12
      proof: 45 to 60 min; ratio: 0.5 to 0.7\n span: 45 in +/- 0.5\n sure: 0.62 ± 0.01`)
    ).toEqual({
      flour: {
        type: 'Amount',
        written: '500 g ± 5',
        value: 500,
        lo: 495,
        hi: 505,
        how: 'plus-minus',
        unit: 'g',
        source: 'the "old" scale',
      },
      eggs: 12,
      proof: { type: 'Amount', written: '45 to 60 min', lo: 45, hi: 60, how: 'range', unit: 'min' },
      ratio: { type: 'Amount', written: '0.5 to 0.7', lo: 0.5, hi: 0.7, how: 'range' },
      span: {
        type: 'Amount',
        written: expect.any(String),
        value: 45,
        lo: 44.5,
        hi: 45.5,
        how: 'plus-minus',
        unit: 'in',
      },
      sure: {
        type: 'Amount',
        written: '0.62 ± 0.01',
        value: 0.62,
        lo: 0.61,
        hi: 0.63,
        how: 'plus-minus',
      },
    });
    expect(group('')).toEqual({});
  });

  it.each([
    ['amounts { flour: 500 grams }', 'HS1041'],
    ['amounts { gear: 24 teeth }', 'HS1040'],
    ['amounts { a: 45 in ± 1 cm }', 'HS1044'],
    ['amounts { a: 6 to 4 kg }', 'HS1044'],
    ['amounts { a: 5 kg ± 0 }', 'HS1044'],
    ['amounts { a: 5 g, a: 6 g }', 'HS1047'],
    ['amounts { a: 5 g }\n amounts { b: 5 g }', 'HS1047'],
    ['amounts { flour 500 g }', 'HS1048'],
    ['amounts { flour: { type: "Amount", written: "9 kg" } }', 'HS1048'],
    ['amounts { note: "by hand" }', 'HS1048'],
    ['amounts { ok: true }', 'HS1048'],
    ['amounts { a: [5, 3] }', 'HS1048'],
    ['amounts { type: 5 }', 'HS1048'],
    ['amounts { "bread flour": 3 }', 'HS1048'],
    ['amounts: 5', 'HS1048'],
    ['amounts', 'HS1048'],
    ['amounts "x" { a: 1 }', 'HS1048'],
    ['amounts { a: 5 g source: "scale" }', 'HS1051'],
  ])('refuses %s', (inside, code) => expect(codes(thing(inside))).toEqual([code]));

  it('are the same kind of number as in the template', () => {
    const made = (inside: string) =>
      scene(
        `template "T" { amounts { water: 325 g } object "P" { amounts { a: 5 m } } }\n object "A" using "T" { ${inside} }`
      );
    expect(told(made('amounts { water: 0.7 lb }'))).toEqual([]);
    expect(codes(made('amounts { water: 300 }'))).toEqual(['HS1049']);
    expect(told(made('amounts { water: 300 mL }'))[0].message).toBe(
      '"water" is a volume here and a mass in the template "T", which says 325 g'
    );
    expect(codes(made('object "P" { amounts { a: 5 g } }'))).toEqual(['HS1049']);
    expect(told(made('object "P" { amounts { a: 5 ft } }'))).toEqual([]);
  });
});

describe('what stands after a number', () => {
  const PLACES: [string, (value: string) => string][] = [
    ['a thing', (v) => thing(`width: ${v}`)],
    ['a group in a thing', (v) => thing(`physics: { friction: ${v} }`)],
    ['the settings of a trait', (v) => thing(`@glow(power: ${v})`)],
    ['the same in braces', (v) => thing(`@glow { power: ${v} }`)],
    ['a value of a trait with no name', (v) => thing(`@glow(${v})`)],
    ['a list', (v) => thing(`position: [${v}, 2, 3]`)],
    ['a part', (v) => thing(`object "B" { width: ${v} }`)],
    ['a shape', (v) => scene(`cube#a { width: ${v} }`)],
    ['an orb', (v) => scene(`orb "A" { width: ${v} }`)],
    ['a template', (v) => scene(`template "T" { width: ${v} }`)],
    ['the air', (v) => scene(`environment { fog: ${v} }`)],
    ['a light', (v) => scene(`light "L" { intensity: ${v} }`)],
    ['a camera', (v) => scene(`camera "K" { fov: ${v} }`)],
    ['the scene', (v) => scene(`gravity: ${v}`)],
    ['the state', (v) => scene(`state { score: ${v} }`)],
    ['a channel', (v) => scene(`channel "c" { capacity: ${v} }`)],
    ['a step', (v) => scene(`logic { on_start() { score = ${v} } }`)],
    ['a handler of a thing', (v) => thing(`on_click: { this.scale = ${v} }`)],
  ];
  it.each(PLACES)('is refused in %s', (_, at) => {
    expect(told(at('5'))).toEqual([]);
    const errors = told(at('5 stone'));
    expect(errors.map(({ code }) => code)).toEqual(['HS1040']);
    expect(errors[0].message).toContain('"5 stone" is not a number: "stone" would be lost');
    expect(told(at('5 stone'), { tolerant: false })[0]).toMatchObject({ code: 'HS1040' });
  });

  it.each([
    '5 (lb)',
    '5 "lb"',
    '5 ~',
    '5 |',
    '5, lb',
    '5, 200',
    '5 200',
    '-5 stone',
    '5 /* x */ lb',
    '5 stone physics { a: 1 }',
    '5 loop',
    '5 @',
    '5 .5',
  ])('width: %s', (value) => expect(told(thing(`width: ${value}`))).toHaveLength(1));
  it.each([
    'mass: 520-lb',
    'mass: 1/2',
    'mass: 5 + 2',
    'mass: 5 lb + 2',
    '@physics { mass: 5 lb * 2 }',
    'mass: 5 lb heavy',
    'mass: 5 lb /* x */ + 2',
    'mass: 5 lb 3',
    'mass: 5 lb, kg',
    'radius: 5 cm',
    'physics: { mass: 5 lb }',
    '@rigid(mass: 5 lb)',
    'flour: 500 g',
    'position: [1 m, 2, 3]',
    'mass: 5 lb.',
  ])('%s', (inside) => expect(told(thing(inside))).toHaveLength(1));

  it('takes no next setting in a list', () =>
    expect(codes(thing('position: [1 x: 2, 3]'))[0]).toBe('HS1040'));

  it('leaves the time limit of a pipeline alone', () => {
    const errors = told(scene('pipeline "P" { timeout: 15m }\n object "A" { timeout: 15m }'));
    expect(errors.map(({ at }) => at)).toEqual(['3:24']);
  });

  it.each([
    ['friction: 0.4', { friction: 0.4 }],
    [', friction: 0.4', { friction: 0.4 }],
    ['; friction: 0.4', { friction: 0.4 }],
    ['// weighed', {}],
    ['/* weighed */', {}],
    [', visible', { visible: true }],
    ['@grabbable', {}],
    ['state { a: 1 }', {}],
    ['on click { }', {}],
    ['object "Leg" { }', {}],
    ['animation "spin" { }', {}],
    ['on_click() { }', { on_click: expect.anything() }],
    ['d: 3', { d: 3 }],
    ['amounts { a: 5 }', { amounts: { a: 5 } }],
    ['source "x" { url: "u" }', {}],
  ])('reads the next member as before: %s', (next, others) => {
    for (const [number, mass] of [
      ['5', 5],
      ['5 lb', 2.26796185],
    ])
      expect(settings(`mass: ${number} ${next}`)).toEqual({ mass, ...others });
  });
  it('reads what may follow a number in other places', () => {
    for (const inside of [
      'state { a: 1, b: 2 }',
      'environment { temperature: 68 °F fog { density: 1 } }',
      'object "A" { scale: { 10: 1, 20: 2 } position: [1, 2, 3] }',
      'logic { on_start() { a = 1 b = 2 if (a > 1) { b = 3 } } }',
    ])
      expect(told(scene(inside))).toEqual([]);
  });

  it('is told where the number starts', () => {
    const at = (before: string, value: string) => told(thing(`${before}width: ${value}`))[0].at;
    expect(at('', '5 stone')).toBe('3:8');
    expect(at('\t', '- 5 stone')).toBe('3:9');
    expect(at('text: "a\nb"\n', '5 stone')).toBe('5:8');
    expect(told(thing('width: 5 stone').replace(/\n/g, '\r\n'))[0].at).toBe('3:8');
    expect(
      note('text: "a\nb"\n\tmass:\t- 5 lb', 'mass')?.loc ??
        told(thing('text: "a\nb"\n\tmass:\t- 5 lb'))[0].at
    ).toBeTruthy();
  });

  it('is told in the order of the text, and once', () => {
    const both = thing('color = "red"\n radius: 5 cm');
    expect(told(both).map(({ message }) => message.slice(0, 8))).toEqual(['"5 cm" i', "Use ':' "]);
    expect(told(thing('color = "red"\n mass: 5 lb'))).toHaveLength(1);
    expect(told(thing('color = "red"\n mass: 5 lb'), { tolerant: false })[0].message).toContain(
      "Use ':'"
    );
    expect(told(thing('mass: 5 lb\n radius: 5 cm'), { tolerant: false })[0].message).toContain(
      '"5 cm"'
    );
    const after = told(`${thing('')}\n}\nobject "B" { mass: 5 lb }`);
    expect(after.filter(({ code }) => code === 'HS1050')).toHaveLength(1);
    expect(after[0].message).toBe('"5 lb" is not read: the composition ends before it');
  });
});

describe('off', () => {
  it('reads as it always did', () => {
    const off = (source: string) => told(source, { readAmounts: undefined });
    expect(off(thing('mass: 5 lb'))[0].message).toBe('"5 lb" is not a number: "lb" would be lost');
    expect(off(thing('mass: 5 loop'))).toEqual([]);
    const { ast } = read(thing('amounts { a: 5 }'), { readAmounts: undefined });
    expect(ast!.objects[0].properties).toEqual([
      { type: 'ObjectProperty', key: 'amounts', value: { a: 5 } },
    ]);
  });
});

describe('an amount on its way to a target', () => {
  const TEMPLATE = `template "T" { mass: 520 lb ± 5 source "tape"
    temperature: 68 °F
    @physics(mass: 2 lb, friction: 1)
    amounts { water: 325 g ± 5 source "scale"\n salt: 5 g }
    object "P" { mass: 1 lb } }`;
  const filled = (inside: string) =>
    fillTemplates(read(scene(`${TEMPLATE}\n object "A" using "T" { ${inside} }`)).ast!).objects[0];
  const own = (obj: HoloObjectDecl, key: string) => obj.properties.find((one) => one.key === key)!;

  it('comes from the template, and gives way whole', () => {
    const same = filled('');
    expect(own(same, 'mass')).toMatchObject({
      value: 235.8680324,
      amounts: { mass: { amount: { written: '520 lb ± 5', source: 'tape' } } },
    });
    expect(same.children![0].properties[0]).toMatchObject({
      amounts: { mass: { amount: { written: '1 lb' } } },
    });
    const changed = filled('mass: 300\n @physics(friction: 2)\n amounts { water: 300 g }');
    expect(own(changed, 'mass')).toEqual({ type: 'ObjectProperty', key: 'mass', value: 300 });
    expect(changed.traits[0]).toMatchObject({
      config: { mass: 0.90718474, friction: 2 },
      amounts: { mass: { amount: { written: '2 lb' } } },
    });
    const { value, amounts } = own(changed, 'amounts');
    expect(value).toEqual({
      water: { type: 'Amount', written: '300 g', value: 300, unit: 'g' },
      salt: { type: 'Amount', written: '5 g', value: 5, unit: 'g' },
    });
    expect(Object.keys(amounts!).sort()).toEqual(['salt', 'water']);
    expect(filled('@physics(mass: 3)').traits[0].amounts).toBeUndefined();
  });

  it('is on every copy that is repeated', () => {
    const { objects } = read(scene('repeat 3 { object "A" { mass: 5 lb } }')).ast!;
    expect(objects.map(({ properties }) => properties[0].amounts?.mass.amount?.written)).toEqual([
      '5 lb',
      '5 lb',
      '5 lb',
    ]);
  });

  it('is written back as its author wrote it', () => {
    const source = thing(
      '@physics(mass: 2 lb)\n mass: 520 lb ± 5 source "the \\"old\\" \\\\ tape"\n amounts { water: 325 g source "scale", eggs: 3 }\n text: "a\\"b"'
    );
    const { ast } = read(source);
    const again = generateHoloSource(ast!);
    expect(again).toContain('mass: 520 lb ± 5 source "the \\"old\\" \\\\ tape"');
    const values = (from: typeof ast) => from!.objects[0].properties.map(({ value }) => value);
    expect(told(again)).toEqual([]);
    expect(values(read(again).ast)).toEqual(values(ast));
    expect(read(again).ast!.objects[0].traits[0].amounts!.mass.amount!.written).toBe('2 lb');
    ast!.objects[0].properties[0].value = 7;
    expect(generateHoloSource(ast!)).toContain('mass: 7');
  });

  it('reaches the headless target, and nothing is there when none is written', () => {
    const lower = (inside: string) => lowerCompositionToHSIIR(read(scene(inside)).ast!).entities[0];
    expect(lower('object "A" { mass: 2 lb\n amounts { water: 325 g, eggs: 3 } }')).toMatchObject({
      components: { mass: 0.90718474 },
      written: { mass: { written: '2 lb' } },
      amounts: { water: { written: '325 g' }, eggs: 3 },
    });
    const plain = lower('object "A" { mass: 2 }');
    expect(Object.keys(plain)).not.toContain('amounts');
    expect(Object.keys(plain)).not.toContain('written');
    expect(
      lower('template "T" { mass: 2 lb }\n object "A" using "T" { mass: 3 }').written
    ).toBeUndefined();
    expect(() => lower('object "A" { other: { a: 5 } }')).toThrow(/scalar values only/);
  });
});

describe('a source with more after it on its line', () => {
  it.each([
    ['mass: 5 lb source "a" amounts { eggs: 12 }', ['mass', 'amounts']],
    ['mass: 5 lb source "a" physics { b: 1 }', ['mass', 'physics']],
    ['mass: 5 lb source "a" @grabbable { snap: true }', ['mass']],
    ['mass: 5 lb source "a" @grabbable', ['mass']],
    ['mass: 5 lb source "a", color: "red"', ['mass', 'color']],
  ])('%s', (text, keys) => {
    const { ast, errors } = read(thing(text));
    expect(errors).toEqual([]);
    const [{ properties, traits = [] }] = ast!.objects;
    expect(properties.filter(({ key }) => key !== 'physics' || keys.includes(key)).map(({ key }) => key)).toEqual(keys);
    expect(properties[0].amounts?.mass.amount?.source).toBe('a');
    expect(traits.map(({ name }) => name)).toEqual(text.includes('@') ? ['grabbable'] : []);
  });
});

describe('the condition of an arrow', () => {
  const read = (arrow: string) =>
    parseHolo(
      `composition "A" {
  @state_machine L { initial: "Idle"
    input speed: number = 0
    state "Idle" {}
    state "Walk" {}
    Idle -> Walk when ${arrow}
  }
  logic { action go() { speed = 5 over 2 } }
}`,
      { readAmounts: amounts }
    ).errors.map(({ loc, message }) => `${loc?.line} ${message.split(' (in')[0]}`);
  // A step, which has no such words, still refuses them.
  const inTheStep = '8 "5 over" is not a number: "over" would be lost';

  it.each([
    'over 0.2 easing spring',
    'duration 0.2',
    'easing bounce',
    'exitTime 0.5',
    'priority 10 pauseWhenExiting',
    'canTransitionToSelf',
  ])('can be followed by %s', (rest) => {
    expect(read(`speed > 0.15 ${rest}`).filter((error) => error[0] === '6')).toEqual([]);
    expect(read(`speed > 0.15 ${rest}`)[0]).toBe(inTheStep);
  });

  it('can not be followed by another word', () => {
    expect(read('speed > 5 stone over 0.2')[0]).toBe(
      '6 "5 stone" is not a number: "stone" would be lost'
    );
  });
});
