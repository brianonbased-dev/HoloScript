import { describe, expect, it } from 'vitest';
import { highlightHoloScript } from '../highlightHoloScript';
import { MAGIC_MOMENT_DEFAULT_CODE } from '../hooks/useMagicMoment';

const join = (source: string) => highlightHoloScript(source).map((token) => token.text).join('');
const kindOf = (source: string, text: string) =>
  highlightHoloScript(source).find((token) => token.text === text)?.kind;

describe('the wizard colours code without changing it', () => {
  it.each([
    ['the starter code', MAGIC_MOMENT_DEFAULT_CODE],
    ['the starter code with traits', MAGIC_MOMENT_DEFAULT_CODE.replace('}', '\n  @physics\n\n  @glow\n}')],
    ['markup typed by the visitor', 'object A { text: "<b>&amp;</b>" } <img src=x onerror=1>'],
    ['a string still being typed', 'object A {\n  color: "#44\n}'],
    ['a comment with a string and a trait in it', '// a "quoted" @glow 12\nobject A {}'],
    ['a string with an escaped quote', 'label: "say \\"hi\\" 5"'],
    ['nothing', ''],
  ])('gives back every character of %s', (_what, source) => {
    expect(join(source)).toBe(source);
  });

  it('gives each part of the starter code its own kind', () => {
    const code = `${MAGIC_MOMENT_DEFAULT_CODE}\n@glow // done`;
    expect(kindOf(code, 'object')).toBe('keyword');
    expect(kindOf(code, 'position')).toBe('property');
    expect(kindOf(code, '"#4488ff"')).toBe('string');
    expect(kindOf(code, '1')).toBe('number');
    expect(kindOf(code, '@glow')).toBe('trait');
    expect(kindOf(code, '// done')).toBe('comment');
  });

  it('does not colour words inside strings and comments, or a keyword used as a property', () => {
    expect(kindOf('"a scene 5"', '"a scene 5"')).toBe('string');
    expect(kindOf('// scene 5', '// scene 5')).toBe('comment');
    expect(kindOf('scene: 5', 'scene')).toBe('property');
  });
});
