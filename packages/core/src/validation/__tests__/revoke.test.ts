/** HS1019: what a `revoke` has to say, and that no key is used after it (src/validation/BorrowCheck.ts). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';

const PLANTED = 'planted';
const NEED = 'object "S" { @needs_key { ref: "vault:A" } }';
const loan = (after: string, name = 'key') =>
  `borrow ${name} from "vault:A" for ask until "5m" {\nask(${name})\n${after}\n}`;
const program = (body: string, need = NEED) =>
  `composition "T" {\n${need}\nlogic {\naction go(question) {\n${body}\n}\n}\n}`;
const check = (source: string, surface: 'holo' | 'hsplus' = 'holo') =>
  validateCanonicalSource({ source, surface });
const revokes = (list: { code?: string }[]) =>
  list.filter((d) => d.code === 'HS1019') as { line: number; column: number; message: string }[];

it.each([
  ['the key by its name', loan('revoke key\nemit("done", question)')],
  ['the key by its pointer, with nothing lent', 'revoke "vault:A"'],
  ['the same key, spelled another way', 'revoke "infra://mcp/A"'],
  ['the pointer, inside the loan', loan('revoke "vault:A"')],
  ['a new loan after it', `${loan('revoke key')}\n${loan('revoke key')}`],
  ['one way of an if', loan('if (question) {\nrevoke key\n} else {\nask(key)\n}')],
  ['an if that also returns', loan('if (question) {\nrevoke key\nreturn 1\n}\nask(key)')],
  ['the outer of two loans', loan(`${loan('ask(two)\nrevoke key', 'two')}`)],
])('%s passes, with no warning', (_, body) => {
  const result = check(program(body));
  expect([...result.errors, ...result.warnings]).toEqual([]);
});

const after = /after it was taken back/;
it.each([
  ['a use after it', loan('revoke key\nask(key)'), after],
  ['a use after it, deeper', loan('revoke key\nif (question) {\nlet r = ask(key)\n}'), after],
  ['a use after its pointer', loan('revoke "infra://A"\nask(key)'), after],
  ['a use after it, in an if', loan('if (question) {\nrevoke key\nask(key)\n}'), after],
  ['taking it back twice', loan('revoke key\nrevoke key'), after],
  ['a name that is not lent', 'revoke planted', /not borrowed here/],
  ['a name after its block', `${loan('revoke key')}\nrevoke key`, /not borrowed here/],
  [
    'a name after its block, deeper',
    `${loan('revoke key')}\nif (question) {\nrevoke key\n}`,
    /not borrowed here/,
  ],
  ['a pasted value', 'revoke "planted-value"', /does not say which key/],
  ['a joined pointer', 'revoke "vault:" + "planted"', /does not say which key/],
  ['a looked-up name', 'revoke planted.key', /does not say which key/],
  ['a key nothing needs', 'revoke "vault:PLANTED"', /nothing in the program says/],
])('%s is refused, and not repeated', (_, body, says) => {
  const result = check(program(body));
  expect(result.valid).toBe(false);
  expect(revokes(result.errors).map((d) => d.message)).toEqual([expect.stringMatching(says)]);
  expect(JSON.stringify(revokes(result.errors)).toLowerCase()).not.toContain(PLANTED);
});

it('points at the use after it, or at the revoke', () => {
  expect(revokes(check(program(loan('revoke key\nask(key)'))).errors)).toMatchObject([
    { line: 8, column: 5 },
  ]);
  expect(revokes(check(program('question()\n  revoke other')).errors)).toMatchObject([
    { line: 6, column: 3 },
  ]);
});

it('.hsplus does not read it, so it is refused there', () => {
  const source = 'composition "T" {\nlogic {\naction go(q) {\n  revoke "vault:A"\n}\n}\n}';
  expect(revokes(check(source, 'hsplus').errors)).toMatchObject([
    { line: 4, column: 3, message: expect.stringMatching(/stay lent/) },
  ]);
});

it('parseHolo refuses it too', () => {
  expect(revokes(parseHolo(program('revoke other')).errors)).toHaveLength(1);
  expect(parseHolo(program('revoke "vault:A"')).success).toBe(true);
});

it('the word still works as a name, in a comment and in a text', () => {
  const body =
    'let revoke = 1\nrevoke = revoke + 1\nrevoke(question)\nshop.revoke(question)\n// revoke key\nlet t = "\n revoke key"';
  expect(check(program(body)).errors).toEqual([]);
  expect(check('composition "T" {\nrevoke: "x"\nobject "revoke" { revoke: "y" }\n}').valid).toBe(
    true
  );
});

it('the example in the document passes', () => {
  const text = readFileSync(join(__dirname, '../../../../../docs/proposals/revoke.md'), 'utf8');
  const source = /```holo\n([\s\S]*?)```/.exec(text)?.[1] ?? '';
  expect(source).toContain('revoke key');
  expect(check(source)).toMatchObject({ valid: true, warnings: [] });
});
