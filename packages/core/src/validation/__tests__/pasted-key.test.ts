/**
 * HS1016: a program that holds a real key is refused (src/validation/PastedKeyCheck.ts).
 * Every key here is made up and put together as the test runs, so this file holds none.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';
import { findPastedKeys } from '../PastedKeyCheck';

const body = (length: number) => 'q7Rt2Wm9Zk4Lx8Vb3Nc6'.repeat(8).slice(0, length);
const caps = (length: number) => body(length).toUpperCase();
const hex = (length: number) => '9f8e7d6c5b4a3210'.repeat(8).slice(0, length);
const join = (...parts: string[]) => parts.join('');

const keys: [string, string][] = [
  ['a private key', join('-----BEGIN ', 'PRIVATE KEY-----', '\\n', body(64))],
  ['a private key', join('-----BEGIN RSA ', 'PRIVATE KEY-----', '\\nProc-Type: 4\\n', body(64))],
  ['a GitHub token', join('gh', 'p_', body(36))],
  ['a GitHub token', join('github', '_pat_', body(40))],
  ['a GitLab token', join('glp', 'at-', body(20))],
  ['an npm token', join('np', 'm_', body(36))],
  ['a Hugging Face token', join('h', 'f_', body(34))],
  ['an AWS access key', join('AK', 'IA', caps(16))],
  ['a Stripe key', join('sk', '_live_', body(24))],
  ['a Stripe key', join('wh', 'sec_', body(24))],
  ['an AI service key', join('s', 'k-', body(40))],
  ['an AI service key', join('s', 'k-', 'proj-', body(12), '_', body(12), '-', body(12))],
  ['an AI service key', join('s', 'k-', hex(32))],
  ['an AI service key', join('s', 'k-', 'ant-api03-', body(40))],
  ['an AI service key', join('s', 'k-', 'or-v1-', 'q7Rt2', hex(59))],
  ['an AI service key', join('s', 'k-', 'newmaker-', body(40))],
  ['a Telegram bot token', join('123456789', ':AA', body(33))],
  ['a Telegram bot token', join('bot1234567890', ':AA', body(33))],
  ['a Twilio key', join('S', 'K', hex(32))],
  ['a SendGrid key', join('S', 'G.', body(22), '.', body(43))],
  ['a Slack token', join('xo', 'xb-', body(24))],
  ['a Google key', join('AI', 'za', body(35))],
  ['a HoloScript key', join('holomesh', '_sk_', body(24))],
  ['a HoloScript key', join('holoscript', '_sk_', body(24))],
  ['a sign-in token', join('ey', 'J', body(20), '.ey', 'J', body(30), '.', body(30))],
];
const KEY = keys[2][1];

const programs = {
  holo: (text: string) => `composition "T" {\n  object "B" {\n    note: "${text}"\n  }\n}`,
  hsplus: (text: string) => `object "B" {\n  note: "${text}"\n}`,
  hs: (text: string) => `object B {\n  note: "${text}"\n}`,
};
const validateHsDetailed = () => ({ valid: true, errors: [], warnings: [] });
const check = (source: string, surface: 'holo' | 'hsplus' | 'hs') =>
  validateCanonicalSource({ source, surface }, { validateHsDetailed });
const found = (list: { code?: string }[]) => list.filter((d) => d.code === 'HS1016');

describe.each(['holo', 'hsplus', 'hs'] as const)('.%s', (surface) => {
  it.each(keys)('%s is refused, named, and not repeated', (name, key) => {
    const result = check(programs[surface](key), surface);
    expect(result.valid).toBe(false);
    expect(found(result.errors)).toMatchObject([{ message: expect.stringContaining(`${name},`) }]);
    expect(JSON.stringify([result.errors, result.warnings])).not.toMatch(/q7Rt2|Q7RT2|9f8e7d/);
  });

  it('the same program without the key passes', () => {
    expect(check(programs[surface]('hello'), surface).valid).toBe(true);
  });
});

describe('where it looks', () => {
  it('a comment counts, and the place is right', () => {
    const source = `composition "T" {\n  // old key: ${KEY}\n  object "B" { }\n}`;
    expect(found(check(source, 'holo').errors)).toMatchObject([{ line: 2, column: 15 }]);
  });

  it('every key is reported, in order', () => {
    const lines = findPastedKeys(`${keys[4][1]}\n\n${KEY} ${keys[7][1]}`).map((one) => one.line);
    expect(lines).toEqual([1, 3, 3]);
  });

  it('parseHolo refuses it, so a scene that holds a key does not open', () => {
    const result = parseHolo(programs.holo(KEY));
    expect(result.success).toBe(false);
    expect(found(result.errors)).toMatchObject([{ loc: { line: 3, column: 12 } }]);
  });

  it('closes the gap HS1015 names: a real key in capitals written after the pointer word', () => {
    const source = `object "B" @needs_key { ref: "vault:${keys[7][1]}" } {\n  geometry: "cube"\n}`;
    expect(found(check(source, 'hsplus').errors)).toHaveLength(1);
  });
});

describe('what is not a key', () => {
  it.each([
    ['a pointer', 'vault:OPENAI_API_KEY'],
    ['a lookup', '${env.OPENAI_API_KEY}'],
    ['a file hash', '4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945'],
    ['a name of words', join('s', 'k-', 'learn-about-the-solar-system-in-school')],
    ['the id of an item', join('s', 'k-', 'item-', hex(32))],
    ['the id of an item, with a longer name', join('s', 'k-', 'shop-item-', hex(64))],
    ['a time and a long name', '12:30:a-long-name-with-0123456789-in-it-abc'],
    ['a number and a longer text', join('123456789', ':', body(36))],
    ['a Twilio account, which is a name', join('A', 'C', hex(32))],
    ['a stand-in of one letter', join('gh', 'p_', 'x'.repeat(36))],
    ['a stand-in of zeros', join('gh', 'p_', '0'.repeat(36))],
    ['a stand-in in words', join('s', 'k-', 'your-key-goes-here-0123456789-abcdefgh')],
    ['the example key in the AWS manual', join('AK', 'IA', 'IOSFODNN7', 'EXAMPLE')],
    ['a mention of the header', join('-----BEGIN ', 'PRIVATE KEY-----', ' is how one starts')],
    ['a word that ends like a prefix', join('des', 'k-', body(40))],
  ])('%s passes', (_, text) => {
    expect(findPastedKeys(text)).toEqual([]);
  });
});

it('a long text made to slow it down is read at once', () => {
  const texts = [
    'sk-' + 'a'.repeat(2e5),
    'sk-' + 'a-'.repeat(1e5),
    'sk-'.repeat(7e4),
    '1'.repeat(2e5),
  ];
  const start = performance.now();
  for (const text of texts) expect(findPastedKeys(text)).toEqual([]);
  expect(performance.now() - start).toBeLessThan(2000);
});
