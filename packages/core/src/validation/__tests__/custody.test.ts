/** HS1015: a `@needs_key` names a key and never holds one (src/validation/CustodyCheck.ts). */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';

// Every planted value holds this word, so a message that repeats one is caught.
const PLANTED = 'planted';
const holo = (use: string) => `composition "T" {\n  object "B" {\n    ${use}\n  }\n}`;
const hsplus = (use: string) => `object "B" ${use} {\n  geometry: "cube"\n}`;
const surfaces = [
  ['holo', holo],
  ['hsplus', hsplus],
] as const;

const custody = (list: { code?: string }[]) => list.filter((d) => d.code === 'HS1015');

const pointers: [string, string][] = [
  [
    'a vault pointer and a purpose',
    '@needs_key { ref: "vault:OPENAI_API_KEY", purpose: "llm-call" }',
  ],
  ['a pointer in round brackets', '@needs_key(ref: "vault:OPENAI_API_KEY")'],
  ['an infra pointer', '@needs_key { ref: "infra://OPENAI_API_KEY" }'],
  ['a grouped infra pointer', '@needs_key { ref: "infra://mcp/OPENAI_API_KEY" }'],
  ['two keys on one object', '@needs_key { ref: "vault:A" } @needs_key { ref: "vault:B" }'],
];

const refused: [string, string][] = [
  ['a pasted value', '@needs_key { ref: "sk-planted-000" }'],
  ['a pasted value in round brackets', '@needs_key(ref: "sk-planted-000")'],
  ['an encoded value', '@needs_key { ref: "cGxhbnRlZA==" }'],
  ['a value joined from pieces', '@needs_key { ref: "sk-" + "planted" }'],
  ['a pointer joined from pieces', '@needs_key { ref: "vault:" + "A" }'],
  ['a lookup with a value to fall back on', '@needs_key { ref: process.env.K || "planted" }'],
  ['a lookup call with a default', '@needs_key { ref: env("K", "planted") }'],
  ['a lookup in text with a default', '@needs_key { ref: "${env.K:-planted}" }'],
  ['a name that says nothing here', '@needs_key { ref: planted_ref }'],
  ['a number', '@needs_key { ref: 12345 }'],
  ['a value inside a block', '@needs_key { ref: { a: "planted" } }'],
  ['a value after a pointer', '@needs_key { ref: "vault:A planted" }'],
  ['a value on the line after a pointer', '@needs_key { ref: "vault:A\nplanted" }'],
  ['a value behind the pointer word', '@needs_key { ref: "vault:sk-planted" }'],
  ['no ref', '@needs_key { purpose: "llm-call" }'],
  ['a value left in another setting', '@needs_key { ref: "vault:A", value: "planted" }'],
  ['a key used as the name of a setting', '@needs_key { ref: "vault:A", sk_planted: true }'],
  ['a value given without a name', '@needs_key("planted")'],
  ['an owner written in the source', '@needs_key { ref: "vault:A", owner_id: "planted" }'],
  ['a first ref hidden by a second', '@needs_key { ref: "planted", ref: "vault:A" }'],
  [
    'a bad second key after a good one',
    '@needs_key { ref: "vault:A" } @needs_key { ref: "planted" }',
  ],
];

describe.each(surfaces)('.%s', (surface, wrap) => {
  const check = (use: string) => validateCanonicalSource({ source: wrap(use), surface });

  it.each(pointers)('%s passes, with no warning', (_, use) => {
    const result = check(use);
    expect([...result.errors, ...result.warnings]).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it.each(refused)('%s is refused, and not repeated', (_, use) => {
    const result = check(use);
    expect(result.valid).toBe(false);
    const found = custody(result.errors);
    expect(found.length).toBeGreaterThan(0);
    expect(JSON.stringify(found)).not.toContain(PLANTED);
    expect(JSON.stringify(found)).not.toContain('cGxhbnRlZA');
  });
});

describe('where and what', () => {
  it('parseHolo refuses it too, so a scene that holds a key does not open', () => {
    const result = parseHolo(holo('@needs_key { ref: "sk-planted-000" }'));
    expect(result.success).toBe(false);
    expect(custody(result.errors)).toMatchObject([{ loc: { line: 3, column: 18 } }]);
    expect(parseHolo(holo('@needs_key { ref: "vault:A" }')).success).toBe(true);
  });

  it('points at the declaration, not at a comment or text that mentions one', () => {
    const source = `// @needs_key { ref: "vault:A" }\ncomposition "T" {\n  object "@needs_key" {\n    @needs_key { ref: "sk-planted-000" }\n  }\n}`;
    const [found] = custody(validateCanonicalSource({ source, surface: 'holo' }).errors);
    expect(found).toMatchObject({ line: 4, column: 18 });
  });

  it('reaches a declaration inside a scene block', () => {
    const source = `composition "T" {\n  scene "S" {\n    object "B" {\n      @needs_key { ref: "sk-planted-000" }\n    }\n  }\n}`;
    expect(custody(validateCanonicalSource({ source, surface: 'holo' }).errors)).toHaveLength(1);
  });

  it('says what is wrong: no ref, an owner, a purpose that is not plain text', () => {
    const message = (use: string) =>
      custody(validateCanonicalSource({ source: hsplus(use), surface: 'hsplus' }).errors)
        .map((d) => (d as { message: string }).message)
        .join();
    expect(message('@needs_key { purpose: "llm-call" }')).toMatch(/`ref` is missing/);
    expect(message('@needs_key { ref: "vault:A", owner: "x" }')).toMatch(/whoever is signed in/);
    expect(message('@needs_key { ref: "vault:A", purpose: process.env.K }')).toMatch(/plain text/);
  });

  it('leaves the same settings on another trait alone', () => {
    const source = holo('@clickable { ref: "button-one", value: 2 }');
    expect(custody(validateCanonicalSource({ source, surface: 'holo' }).errors)).toEqual([]);
  });
});
