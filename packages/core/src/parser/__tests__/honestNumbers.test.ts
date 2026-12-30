/**
 * A number in a `.holo` scene is read whole, or refused where it stands.
 *
 * `1e9` was read as 1 and `5kg` as 5, with a stray `e9: true` or `kg: true`
 * beside it, and nobody was told.
 */
import { describe, expect, it } from 'vitest';
import { HoloCompositionParser, parseHolo } from '../HoloCompositionParser';

const scene = (value: string) => `composition "S" {
  object "Box" {
    geometry: "cube"
    reading: ${value}
  }
}`;

const read = (source: string) => {
  const { ast, errors, warnings } = parseHolo(source);
  return { ast: ast as any, errors, warnings };
};

/** The properties of the box, but for its geometry. */
const said = (value: string) => {
  const { ast, errors } = read(scene(value));
  const all = ast.objects[0].properties.slice(1);
  return { all: all.map(({ key, value: v }: any) => [key, v]), errors };
};

describe('a number with an exponent is read whole', () => {
  it.each([
    ['1e9', 1e9],
    ['6.67430e-11', 6.6743e-11],
    ['2.5E3', 2500],
    ['1e+3', 1000],
    ['2E-2', 0.02],
    ['-1.5e2', -150],
  ])('%s', (text, value) => {
    expect(said(text)).toEqual({ all: [['reading', value]], errors: [] });
  });

  it('in a list, a trait, a step and a text with a value in it', () => {
    const { ast, errors } = read(`composition "S" {
  object "Box" @physics(mass: 2e1) {
    position: [1e1, -2e-1, 3]
    on_click() { this.scale = 5e-1 this.label = \`\${1e3} up\` }
  }
}`);
    expect(errors).toEqual([]);
    const text = JSON.stringify(ast);
    expect(text).toContain('"mass":20');
    expect(text).toContain('[10,-0.2,3]');
    expect(text).toContain('"value":1000');
    expect(text).toContain('"value":0.5');
  });

  it('refuses one too large to hold', () => {
    const { errors } = said('1e999');
    expect(errors.map(({ message }) => message)).toEqual(['1e999 is too large a number']);
  });
});

describe('what would be lost after a number is refused, with its line', () => {
  it.each([
    ['5kg', 5, 'kg'],
    ['5 kg', 5, 'kg'],
    ['195°F', 195, '°F'],
    ['195 °F', 195, '°F'],
    ['9.8m/s^2', 9.8, 'm/s^2'],
    ['9.8 m/s²', 9.8, 'm/s²'],
    ['200ms', 200, 'ms'],
    ['0.5m, // up', 0.5, 'm'],
    ['1e3kg', 1000, 'kg'],
    ['1e', 1, 'e'],
    ['1e+', 1, 'e'],
    ['5 ± 0.1', 5, '± 0.1'],
    ['5±0.1', 5, '±0.1'],
    ['5 +/- 0.1', 5, '+/- 0.1'],
    ['4..6', 4, '..6'],
    ['4 .. 6', 4, '.. 6'],
    ['4...6', 4, '...6'],
    ['4–6', 4, '–6'],
    ['50%', 50, '%'],
    ['50 %', 50, '%'],
    ['50%, // half', 50, '%'],
    ['50% // half', 50, '%'],
    ['0xFF', 0, 'xFF'],
    ['0b101', 0, 'b101'],
    ['86_400_000', 86, '_400_000'],
    ['2^19', 2, '^19'],
  ])('%s', (text, number, lost) => {
    const { all, errors } = said(text);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toContain(`"${lost}" would be lost`);
    expect(errors[0].loc).toEqual({ line: 4, column: 14 });
    expect(errors[0].severity).toBe('error');
    // Nothing is made of what was refused.
    expect(all).toEqual([['reading', number]]);
  });

  it('one below nothing', () => {
    const { all, errors } = said('-5kg');
    expect(all).toEqual([['reading', -5]]);
    expect(errors.map(({ message }) => message)).toEqual([
      '"5kg" is not a number: "kg" would be lost',
    ]);
  });

  it.each([
    ['0xFF', 'Write it as 255.'],
    ['86_400_000', 'Write 86400000.'],
    ['50%', 'Write 50, or 0.5 if a whole is 1.'],
    ['5kg', 'Write 5. A unit can go in the name, as in mass_kg, or in a comment.'],
  ])('%s: says what to write', (text, suggestion) => {
    expect(said(text).errors[0].suggestion).toBe(suggestion);
  });

  it('a percent before the next word on the same line', () => {
    const { errors } = read('composition "S" { object "A" { width: 50% height: 3 } }');
    expect(errors.map(({ message }) => message)).toEqual([
      '"50%" is not a number: "%" would be lost',
    ]);
  });

  it('each of several, in a list, a trait, a step and a text with a value in it', () => {
    const { errors } = read(`composition "S" {
  object "Box" @physics(mass: 5kg) {
    position: [1m, 2, 3]
    on_click() {
      this.label = \`up
      \${5s}\`
      this.scale = 50%
    }
  }
}`);
    const lost = errors.filter(({ message }) => message.includes('would be lost'));
    expect(lost.map(({ loc }) => loc?.line).sort()).toEqual([2, 3, 6, 7]);
    expect(errors).toHaveLength(4);
  });

  it.each([
    ['a text of several lines', '"one\ntwo\nthree"', 7],
    ['one in single quotes', "'one\ntwo'", 6],
    ['one with Windows line ends', '"one\r\ntwo"', 6],
    ['one whose line end has a \\ before it', '"one\\\ntwo"', 6],
  ])('on its own line after %s', (_what, text, line) => {
    const { errors } = read(scene(text).replace('\n  }', '\n    mass: 5kg\n  }'));
    expect(errors.map(({ loc }) => loc)).toEqual([{ line, column: 11 }]);
  });

  it('a text of several lines keeps its line ends', () => {
    expect(said('"one\r\ntwo\nthree"').all).toEqual([['reading', 'one\r\ntwo\nthree']]);
  });

  it('stops at the first, where the reader is asked to', () => {
    const { success, errors } = new HoloCompositionParser({ tolerant: false }).parse(
      scene('5kg').replace('\n  }', '\n    mass: 6kg\n  }')
    );
    expect(success).toBe(false);
    expect(errors.some(({ message }) => message.includes('6kg'))).toBe(false);
    expect(errors[0].loc).toEqual({ line: 4, column: 14 });
  });
});

describe('what was read right is read as before', () => {
  it.each([
    ['5', 5],
    ['0', 0],
    ['-3', -3],
    ['0.5', 0.5],
    ['-1.25', -1.25],
    ['007', 7],
    ['5 // kg', 5],
    ['5 /* kg */', 5],
    ['"5kg"', '5kg'],
    ['"50%"', '50%'],
    ['#00e5ff', '#00e5ff'],
    ['#8b4513', '#8b4513'],
    ['#1e3', '#1e3'],
    ['[1, 2.5, -3]', [1, 2.5, -3]],
  ])('%s', (text, value) => {
    expect(said(text)).toEqual({ all: [['reading', value]], errors: [] });
  });

  it('a word after a number, on the same line', () => {
    expect(said('5 loop').all).toEqual([
      ['reading', 5],
      ['loop', true],
    ]);
    // `s`, `m` and `g` are units, and names too.
    const { errors, all } = said('5 s: 3 m: { g: 1 }');
    expect(errors).toEqual([]);
    expect(all).toEqual([
      ['reading', 5],
      ['s', 3],
      ['m', { g: 1 }],
    ]);
  });

  it('a trait whose name begins with a digit', () => {
    const { ast, errors } = read('composition "S" { object "A" @2d_canvas { mass: 1 } }');
    expect(errors).toEqual([]);
    expect(ast.objects[0].traits.map(({ name }: any) => name)).toEqual(['2d_canvas']);
  });

  it('sums and remainders in a step', () => {
    const steps = ['5 % 2', '5%2', '5 % n', '5%n', '5 % (2)', '5 - 3', '5-3', '5 + -3', '5/2'];
    for (const step of steps) {
      const { ast, errors } = read(
        `composition "S" { object "A" { on_click() { this.scale = ${step} } } }`
      );
      expect(errors, step).toEqual([]);
      expect(JSON.stringify(ast), step).toContain('"type":"BinaryExpression"');
    }
  });
});
