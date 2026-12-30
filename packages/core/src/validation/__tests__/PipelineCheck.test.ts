import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateCanonicalSource } from '../CanonicalSourceValidator';

const root = new URL('../../../../../', import.meta.url);
const { validate_detailed: validateHsDetailed } = createRequire(import.meta.url)(
  fileURLToPath(new URL('packages/compiler-wasm/pkg-node/holoscript_wasm.js', root))
);

const check = (source: string, surface: 'hs' | 'hsplus' | 'holo') =>
  validateCanonicalSource({ source, surface }, { validateHsDetailed });
const said = (source: string, surface: 'hs' | 'hsplus' | 'holo' = 'hsplus') =>
  check(source, surface).errors.map(
    ({ line, message, suggestion }) => `${line}: ${message}${suggestion ? ` | ${suggestion}` : ''}`
  );

const STAGES = 'source A {\n  type: "list"\n}\nsink B {\n  type: "stdout"\n}\n';
const pipeline = (more = '') => `pipeline "X" {\n${STAGES}${more}}\n`;

describe('a pipeline of which a part would be lost', () => {
  it.each(['hsplus', 'holo'] as const)('is refused in .%s, and a whole one is not', (surface) => {
    expect(said(pipeline(), surface)).toEqual([]);
    expect(said(pipeline('transfrom C {\n  a: 1\n}\n'), surface)).toEqual([
      '8: "transfrom" is not read | Did you mean "transform"?',
    ]);
  });

  it.each([
    ['a stage in quotes', 'source "Q" {\n  type: "list"\n}\n', '8: This source is not read'],
    [
      'a mapping it cannot read',
      'transform T {\n  a -> b\n  a[x].c -> d\n}\n',
      '10: "a[x].c -> d" is not read',
    ],
    [
      'a rule for no name',
      'validate V {\n  a + b : required\n}\n',
      '9: "a + b : required" is not read',
    ],
    [
      'a route without an arrow',
      'branch R {\n  default sink B\n}\n',
      '9: "default sink B" is not read',
    ],
    ['a route to no sink', 'branch R {\n  default -> sink Nope\n}\n', '9: There is no sink "Nope"'],
    ['a time in no unit it has', 'timeout: 30 parsecs\n', '8: 30 parsecs is not a time'],
    ['a setting with no value', 'schedule:\n', '8: "schedule" has no value'],
    ['a value that touches its colon', 'schedule:"x"\n', '8: "schedule:" needs a space'],
    ['a text that does not end', 'schedule: "abc\n', '8: This text is not closed'],
    [
      'a brace in a text',
      'transform T {\n  type: "http"\n  url: "a } b"\n}\n',
      '8: A "{" or "}" in a text',
    ],
  ])('names %s at its line', (_, more, expected) => {
    expect(said(pipeline(more)).some((text) => text.startsWith(expected))).toBe(true);
  });

  it('names a line of nothing in a .holo file, where the reader passes over it', () => {
    expect(said(pipeline('!!! what\n'), 'holo')).toEqual([
      '8: "!!! what" is not read | Write a setting as name: value, or take it out.',
    ]);
  });

  it('names a bracket that is not closed, and what stands after the pipeline', () => {
    expect(said(pipeline().replace(/\}\n$/, '')).join()).toContain('This "{" is not closed');
    expect(said(`${pipeline()}pipeline "Y" {\n}\n`)).toContain(
      '9: "pipeline "Y" {" is outside the pipeline, and is not read | Put it in a file of its own.'
    );
  });

  it('names a text at the line it opens on, though a later one closes it', () => {
    expect(said(`pipeline "X" {\n  schedule: "abc\n${STAGES}  a: "b"\n}\n`, 'holo')).toContain(
      '2: This text is not closed | Write " where it ends.'
    );
  });

  it('says where a stage is in the file, not in the pipeline', () => {
    const errors = said(`// one\n// two\n${pipeline('transform C {\n}\n')}`);
    expect(errors).toEqual(['10: Transform "C" missing type or field mappings']);
  });

  it('warns of a block that is only for people', () => {
    const { valid, warnings } = check(pipeline('receipt {\n  a: 1\n}\n'), 'hsplus');
    expect(valid).toBe(true);
    expect(warnings.map(({ message }) => message)).toEqual([
      '"receipt" is not read when the pipeline runs',
    ]);
  });

  it('does not take a scene in a text for one in the pipeline', () => {
    const template = 'template: |\n    object "A" {\n    }\n    zone "B" {\n    }\n';
    expect(said(pipeline(`sink H {\n  type: "holo"\n  ${template}}\n`))).toEqual([]);
    expect(said(pipeline('object A {\n}\n')).join()).toContain("'object' is not valid");
  });

  it('leaves a pipeline that draws alone', () => {
    const dir = new URL('examples/hololand/render-pipelines/', root);
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.holo')))
      expect(said(readFileSync(new URL(name, dir), 'utf8'), 'holo'), name).toEqual([]);
  });

  it('reads all of our example pipelines', () => {
    const dir = new URL('examples/pipelines/', root);
    const refused = readdirSync(dir).filter(
      (name) => name.endsWith('.hsplus') && said(readFileSync(new URL(name, dir), 'utf8')).length
    );
    expect(refused).toEqual([]);
  });
});

describe('what stands in a setting of a pipeline', () => {
  const withIn = (stage: string, setting: string) =>
    pipeline().replace(`${stage} {\n`, `${stage} {\n${setting}\n`);

  it.each(['hsplus', 'holo'] as const)('is named in .%s if it is not read', (surface) => {
    const takes = '8: "timeout" is not read in "retry" | It takes max, backoff.';
    for (const time of ['15kg', '30 parsecs', '15s'])
      expect(said(pipeline(`retry: { timeout: ${time} }\n`), surface)).toEqual([takes]);
    expect(said(pipeline('retry {\n  max: 1\n  mx: 2\n}\n'), surface)).toEqual([
      '10: "mx" is not read | Did you mean "max"?',
    ]);
  });

  it.each([
    ['retry: { max: three }', '"three" is no number', 'three is not read as "max"'],
    ['retry: { max: 3 backoff: "none" }', 'no comma', '3 backoff: "none" is not read as "max"'],
    ['retry: { backoff: "fixed" }', 'no such way', '"fixed" is not read as "backoff"'],
    ['retry: 3', 'no block', '"retry" is not read: it is a block'],
    ['shedule: "x"', 'a letter is missing', '"shedule" is not read | Did you mean "schedule"?'],
    ['retry: { constructor: 1 }', 'a word of JavaScript', '"constructor" is not read in "retry"'],
  ])('names `%s`: %s', (setting, _, expected) => {
    expect(said(pipeline(`${setting}\n`)).join()).toMatch(/^8: [^\n]*$/);
    expect(said(pipeline(`${setting}\n`)).join()).toContain(expected);
  });

  it.each([
    ['source A', 'auth: { type: "berer" }', '"berer" is not read as "type"'],
    ['source A', 'auth: { tokn: "x" }', 'Did you mean "token"?'],
    ['source A', 'pagination: { type: "page" }', '"page" is not read as "type"'],
    ['source A', 'pagination: { limit: many }', 'many is not read as "limit"'],
    ['sink B', 'batch: { size: ten }', 'ten is not read as "size"'],
    ['sink B', 'batch: { paralel: 2 }', 'Did you mean "parallel"?'],
    ['sink B', 'on_error: { action: "panic" }', '"panic" is not read as "action"'],
    ['sink B', 'on_error: { continue: maybe }', 'maybe is not read as "continue"'],
  ])('names it in a stage too: %s, `%s`', (stage, setting, expected) => {
    expect(said(withIn(stage, setting)).join()).toContain(expected);
  });

  it('names a time that is none in a merge', () => {
    const merge = (window: string) =>
      pipeline(`merge M {\n  from: [A]\n  dedup: { key: "id", window: ${window} }\n}\n`);
    expect(said(merge('"24h"'))).toEqual([]);
    expect(said(merge('"a while"')).join()).toContain('"a while" is not read as "window"');
  });

  it.each([
    'retry: { max: 0, backoff: "none" }',
    'description: "for people"',
    'retry: {max:3,backoff:"none"}',
    'retry: { "max": 3 }',
    'retry: {\n    max: 3,\n    backoff: "none"\n  }',
    'retry {\n  max: 3\n  backoff: "linear"\n}',
    'params: { timeout: 30, "any": "b" }',
    'params {\n  timeout: "${env.T:-30}"\n  any: "b"\n}',
  ])('is let by if it is read: `%s`', (setting) => {
    const { errors, warnings } = check(pipeline(`${setting}\n`), 'hsplus');
    expect([...errors, ...warnings]).toEqual([]);
  });

  it('warns of a setting of the pipeline that is only for people', () => {
    const { errors, warnings } = check(pipeline('owner: "me"\n'), 'hsplus');
    expect(errors).toEqual([]);
    expect(warnings.map(({ message }) => message)).toEqual([
      '"owner" is not read when the pipeline runs',
    ]);
  });
});

describe('a time in a pipeline in a .holo file', () => {
  it('is read as one, there and only there', () => {
    expect(said(pipeline('timeout: 15s\n'), 'holo')).toEqual([]);
    expect(said(pipeline('timeout: 15kg\n'), 'holo')[0]).toContain('15kg is not a time');
    expect(said(pipeline('delay: 15s\n'), 'holo')[0]).toContain('"15s" is not a number');
    expect(
      said('composition "C" {\n  object "O" {\n    timeout: 15s\n  }\n}\n', 'holo')[0]
    ).toContain('"15s" is not a number');
  });
});

describe('a .hs file that is refused', () => {
  it('says where a pipeline goes, and nothing after it', () => {
    expect(said(pipeline('on_error: { action: "log" }\n'), 'hs')).toEqual([
      '1: A pipeline does not go in a .hs file | Give the file a name that ends in .hsplus: a pipeline is read there.',
    ]);
  });

  it('keeps what a program may not reach', () => {
    expect(said(pipeline('a: exec\n'), 'hs').join()).toContain('HS010');
  });

  it.each([
    ['5kg', '5kg', 'kg'],
    ['5 kg // of it', '5 kg', 'kg'],
    ['195°F', '195°F', '°F'],
    ['50%', '50%', '%'],
    ['0xFF', '0xFF', 'xFF'],
  ])('names the number in mass: %s, at its own line', (value, number, lost) => {
    const { valid, errors } = check(`orb a {\n  mass: ${value}\n  size: 2\n}\n`, 'hs');
    expect(valid).toBe(false);
    expect(errors[0]).toMatchObject({
      line: 2,
      column: 9,
      message: `"${number}" is not a number: "${lost}" would be lost`,
    });
    expect(errors[0].suggestion).toBeTruthy();
  });

  it('does not blame a number for another fault, or in a text', () => {
    expect(said('orb a {\n  size: 5kg\n}\norb b {\n  c: : 3\n}\n', 'hs')[1]).toBe(
      '5: Unexpected token: Colon'
    );
    expect(said('orb a {\n  size: 5kg\n  b: 2\n  c: : 3\n}\n', 'hs')[0]).toContain('"5kg"');
    expect(said('orb a {\n  note: "5kg"\n  c: : 3\n}\n', 'hs').join()).not.toContain('5kg');
    expect(said('orb a {\n  size: 4..6\n  : 3\n}\n', 'hs').join()).not.toContain('4');
    expect(said('orb a {\n  c: : 3\n  size: 5kg\n}\n', 'hs')[0]).not.toContain('5kg');
  });

  it('accepts what it did: a range and a power', () => {
    expect(said('orb a {\n  b: 4..6\n  c: 2^19\n}\n', 'hs')).toEqual([]);
  });
});
