/**
 * Every setting that is written is read. What can not be read is named, and takes nothing else
 * along with it.
 */
import { describe, expect, it } from 'vitest';
import { HoloCompositionParser } from '../HoloCompositionParser';

const read = (body: string) => {
  const { ast, success, errors, warnings } = new HoloCompositionParser({ tolerant: true }).parse(
    `composition "S" {\n${body}\nobject "Next" { geometry: "box" }\n}`
  );
  return {
    ast: ast!,
    success,
    errors: errors.map(({ message, suggestion, loc }) => ({ message, suggestion, loc })),
    warnings: (warnings ?? []).map(({ message, loc }) => `${loc?.line}:${loc?.column} ${message}`),
  };
};

const thing = (settings: string) => {
  const { ast, ...rest } = read(`object "A" { geometry: "sphere"\n${settings}\n}`);
  const [{ properties, traits, children }, next] = ast.objects;
  const kept = Object.fromEntries(properties.slice(1).map(({ key, value }) => [key, value]));
  return { kept, traits, children, next: next?.name, ...rest };
};

describe('a group keeps all its settings', () => {
  it.each(
    'default export node emit execute scene theme achievement return composition switch if for'.split(
      ' '
    )
  )('also one that is called %s, first or later', (name) => {
    const { kept, success, warnings } = thing(
      `a: { ${name}: 1, b: 2 }\nc: { d: 3, ${name}: 4, e: 5 }`
    );
    expect(kept).toEqual({ a: { [name]: 1, b: 2 }, c: { d: 3, [name]: 4, e: 5 } });
    expect({ success, warnings }).toEqual({ success: true, warnings: [] });
  });

  it('also one whose name is a number or a text', () => {
    const { kept } = thing(
      'fingers: { 0: "Idle", 1: "Fist" }\nrules: { "F": "F[+F]", "+": "left" }'
    );
    expect(kept).toEqual({
      fingers: { 0: 'Idle', 1: 'Fist' },
      rules: { F: 'F[+F]', '+': 'left' },
    });
  });

  it('and the groups in it, named or not', () => {
    const { kept, warnings } = thing(
      'physics {\ncollider sphere { radius: 2 }\nrigidbody { mass: 5 }\nfriction: 0.7\n}'
    );
    expect(kept.physics).toEqual({
      collider: { name: 'sphere', radius: 2 },
      rigidbody: { mass: 5 },
      friction: 0.7,
    });
    expect(warnings).toEqual([]);
  });

  it('after a list of a kind, with what it starts as', () => {
    const { ast } = read('object "A" { props: { ids: string[] = ["x"], last: 1 } }');
    expect(ast.objects[0].properties[0].value).toEqual({ ids: 'string[]', last: 1 });
  });

  it('after a word it can not read, which is named', () => {
    const { kept, success, warnings } = thing(
      'physics: { mass: 520 pounds, friction: 0.1 }\nb: { units: "c" | "f"\nlast: 1 }'
    );
    expect(kept).toEqual({ physics: { mass: 520, friction: 0.1 }, b: { units: 'c', last: 1 } });
    expect({ success, warnings }).toEqual({
      success: true,
      warnings: ['3:22 "pounds" is not read', '4:19 "f" is not read'],
    });
  });

  it('but the steps of a handler are not settings', () => {
    for (const steps of [
      'set grabbed true\nplay "x"',
      'open_panel detail { title: "T" }',
      'open { a: 1 }',
    ]) {
      const { kept, warnings, next } = thing(`onClick: { ${steps} }\nlast: 1`);
      expect(kept).toEqual({ onClick: [], last: 1 });
      expect({ warnings, next }).toEqual({ warnings: [], next: 'Next' });
      const template = read(`template "T" { onClick: { ${steps} }\nlast: 1 }`);
      const { properties } = template.ast.templates[0];
      expect(properties.map(({ key, value }) => [key, value])).toEqual([
        ['onClick', {}],
        ['last', 1],
      ]);
      expect(template.warnings).toEqual([]);
    }
  });
});

describe('after a mistake', () => {
  it('in a group, what follows it is still read, and what follows the thing', () => {
    const { ast, success, warnings } = read(
      'object "A" { g: { a: -> "b" go(x)\nc: () => { d += 1; }\ne: 1 }\n@physics\nlast: 1 }'
    );
    const [{ properties, traits }, next] = ast.objects;
    expect(success).toBe(false);
    expect(properties[0].value).toMatchObject({ e: 1 });
    expect(warnings).toEqual([]); // the mistake is named already
    expect([traits[0].name, properties.at(-1)!.key, next.name]).toEqual([
      'physics',
      'last',
      'Next',
    ]);
  });

  it('in a thing, the next word is looked at', () => {
    const { errors } = read('object object {\ncolor = "red"\n}');
    expect(errors.some(({ suggestion }) => suggestion?.includes("'color: value'"))).toBe(true);
  });
});

describe('a number that would be read as another one is refused', () => {
  const sum = (text: string, read: string) => ({
    message: `"${text}" is not worked out here: only ${read} would be read (in composition)`,
    suggestion: 'Write the number it comes to.',
  });
  const comma = (read: string, whole: string) => ({
    message: `A number with a comma in it is not read whole: only ${read} would be read (in composition)`,
    suggestion: `Write ${whole}.`,
  });

  it.each([
    ['mass: 5 + 2', sum('5 + 2', '5')],
    ['mass: 5 - 2', sum('5 - 2', '5')],
    ['mass: 5 * 2 * 3', sum('5 * 2 * 3', '5')],
    ['mass: 6 / 2', sum('6 / 2', '6')],
    ['mass: 1,200', comma('1', '1200')],
    ['mass: 1,200,300.5', comma('1', '1200300.5')],
  ])('%s', (setting, error) => {
    const places: [string, number][] = [
      [`object "A" { ${setting}\nb: 1 }`, 20],
      [`object "A" { p: { ${setting}\nb: 1 } }`, 25],
      [`object "A" { @physics(${setting}, b: 1) }`, 29],
      [`template "A" { ${setting}\nb: 1 }`, 22],
      [`audio "A" { ${setting}\nb: 1 }`, 19],
    ];
    for (const [body, column] of places) {
      const { success, errors, ast } = read(body);
      expect(success, body).toBe(false);
      expect(errors, body).toEqual([
        { ...error, loc: expect.objectContaining({ line: 2, column }) },
      ]);
      expect(ast.objects.at(-1)!.name, body).toBe('Next');
    }
  });

  it('but numbers in a list, or before another setting, are what they say', () => {
    const { kept, success, warnings } = thing(
      'a: [1,200]\nb: { x: 1,200: "y" }\nc: { x: 1, y: 200 }\nd: -5'
    );
    expect(kept).toEqual({ a: [1, 200], b: { x: 1, 200: 'y' }, c: { x: 1, y: 200 }, d: -5 });
    expect({ success, warnings }).toEqual({ success: true, warnings: [] });
  });
});

describe('a template keeps the groups a thing keeps', () => {
  it('named or not, but not the steps of a handler', () => {
    const { ast } = read(
      'template "T" {\npoint_light { intensity: 2 }\ncollider "box" { size: 3 }\nonClick { go }\n}'
    );
    const [{ properties, directives }] = ast.templates;
    expect(properties).toEqual([
      expect.objectContaining({ key: 'point_light', value: { intensity: 2 } }),
    ]);
    expect(directives).toMatchObject([
      { type: 'point_light' },
      { type: 'collider', name: 'box', body: { size: 3 } },
      { type: 'onClick', body: [] },
    ]);
  });
});

describe('a spatial_group in a thing', () => {
  it.each(['spatial_group', 'spatial_group "G"'])(
    '%s holds its things, and ends where it ends',
    (is) => {
      const { children, kept, next, success } = thing(
        `${is} {\nposition: [1, 0, 0]\nobject "In" { geometry: "box" }\n}\nlast: 1`
      );
      expect(children).toMatchObject([
        {
          name: is.includes('G') ? 'G' : 'spatial_group',
          properties: [{ key: 'position', value: [1, 0, 0] }],
          children: [{ name: 'In' }],
        },
      ]);
      expect({ kept, next, success }).toEqual({ kept: { last: 1 }, next: 'Next', success: true });
    }
  );
});

describe('what stands in a thing or a sound and is not read', () => {
  it('is named', () => {
    expect(thing('( what ) is\nlast: 1')).toMatchObject({
      kept: { last: 1 },
      warnings: ['3:0 "( what ) is" is not read'],
    });
  });

  it('when it compares, and a kind is not taken for that', () => {
    const { kept, success, warnings, next } = thing(
      'a: score < 60\nb: { c: x.y < 60, d: 1 }\ne: Map<string, number>\nf: array<{ g: string\nh: number }>\nlast: 1'
    );
    expect(kept).toEqual({
      a: 'score',
      b: { c: 'x.y', d: 1 },
      e: 'Map<string,number>',
      f: 'array<{g:string\nh:number}>',
      last: 1,
    });
    expect({ success, next, warnings }).toEqual({
      success: true,
      next: 'Next',
      warnings: ['3:9 "< 60" is not read', '4:12 "< 60" is not read'],
    });
  });

  it('takes no setting of a sound along', () => {
    const { ast, warnings } = read(
      'audio "A" { volume: 0.5, loop: true, when: a.b < 60\nsrc: "x" }'
    );
    expect(ast.audio![0].properties.map(({ key, value }) => [key, value])).toEqual([
      ['volume', 0.5],
      ['loop', true],
      ['when', expect.anything()],
      ['src', 'x'],
    ]);
    expect(warnings).toEqual(['2:47 "< 60" is not read']);
  });
});
