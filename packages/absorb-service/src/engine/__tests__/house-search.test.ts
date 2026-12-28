/** The house search: each thing it relies on, on small projects made for it. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, expect, it } from 'vitest';
import { placesByHouse } from '../house-search';
import type { ProjectWords } from '../is-it-here';

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** Lines about nothing in particular, each with its own words. */
const walks = (count: number, name = 'path'): string[] =>
  Array.from({ length: count }, (_, i) => `${name}${i}(hill${i});`);

function project(files: Record<string, string[]>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-house-'));
  made.push(root);
  for (const [name, lines] of Object.entries(files))
    fs.writeFileSync(path.join(root, name), lines.join('\n'));
  return (query: string, max = 10, includeWeak = false, words?: ProjectWords) =>
    placesByHouse(root, Object.keys(files), query, max, includeWeak, words);
}

it('shows a setting by itself, though its passage is about other things', async () => {
  const ask = project({
    'mail.ts': [...walks(40), 'const RETRY_LIMIT = 4;', ...walks(40, 'lane')],
    'notes.md': ['A retry is a second try.', '', ...walks(60, 'road')],
  });
  const found = await ask('how many times does it retry');
  expect(found).toContainEqual(
    expect.objectContaining({ file: 'mail.ts', line: 41, text: 'const RETRY_LIMIT = 4;' })
  );
});

it('follows words the project uses together', async () => {
  const pair = 'A badge is a token you carry.';
  const ask = project({
    'notes.md': [pair, ...walks(20), pair, ...walks(20, 'lane'), pair, ...walks(1200, 'road')],
    'keys.ts': [...walks(30, 'track'), 'const TOKEN_HOURS = 8;', ...walks(30, 'trail')],
  });
  const texts = (await ask('when does my badge expire')).map(({ text }) => text);
  expect(texts).toContain('const TOKEN_HOURS = 8;');
});

it('gives no answer about things the project never mentions, unless asked for weak ones', async () => {
  const files = { 'shop.ts': ['// the parcel desk', ...walks(3000)] };
  const ask = project(files);
  const question = 'which parcel elephant symphony';
  expect(await ask(question)).toEqual([]);
  expect((await ask(question, 10, true))[0].text).toContain('parcel desk');
  expect(await ask('elephant symphony quartet', 10, true)).toEqual([]);
  // In a small project a missing word says little.
  const small = project({ 'shop.ts': files['shop.ts'].slice(0, 40) });
  expect((await small(question))[0].text).toContain('parcel desk');
});

it('gives no answer when only stray words from many files match', async () => {
  const words = ['parcel', 'courier', 'stamp', 'ledger', 'warehouse'];
  const files = Object.fromEntries(
    words.map((word, i) => [`${word[0]}${i}.ts`, [...walks(600, `lane${i}n`), `the ${word}`]])
  );
  const question = 'parcel courier stamp ledger warehouse';
  expect(await project(files)(question)).toEqual([]);
  const together = { ...files, 'desk.ts': ['parcel courier', 'stamp ledger'] };
  expect((await project(together)(question))[0].file).toBe('desk.ts');
});

it('keeps replies short, and keys and tests out of them', async () => {
  const secret = 'sk' + '-ant-' + 'qz7k'.repeat(10);
  const long = (i: number) => `// parcel ${i} ${'waits quietly '.repeat(10)}`;
  const ask = project({
    'post.ts': [
      `const parcelKey = '${secret}';`,
      ...Array.from({ length: 200 }, (_, i) => long(i)),
    ],
    'post.test.ts': [...walks(40), 'const parcelLimit = 99;', ...walks(40, 'lane')],
  });
  const found = await ask('where does a parcel wait');
  const texts = found.map(({ text }) => text);
  expect(texts.join('')).not.toContain(secret);
  expect(texts.join('')).toContain('REDACTED');
  expect(texts).not.toContain('const parcelLimit = 99;');
  expect(texts[0].split('\n').length).toBeLessThanOrEqual(16);
  expect(texts.slice(1).every((text) => text.split('\n').length <= 8)).toBe(true);
  expect(texts.join('').length).toBeLessThanOrEqual(2400);
  expect(found.length).toBeGreaterThan(1);
});

it('shows the best passage whole and only the fitting part of the others', async () => {
  const ask = project({
    'post.md': ['The parcel desk opens for a parcel at nine.', ...walks(15)],
    'yard.md': [...walks(5, 'lane'), 'A parcel desk.', ...walks(10, 'road')],
  });
  const [first, second] = await ask('where is the parcel desk');
  expect(first).toMatchObject({ file: 'post.md', line: 1 });
  expect(first.text.split('\n')).toHaveLength(16);
  expect(second.file).toBe('yard.md');
  expect(second.text).toContain('A parcel desk.');
  expect(second.text.split('\n')).toHaveLength(8);
});

it('of two equal lines, puts the one whose file fits the question first', async () => {
  const line = 'const PARCEL_LIMIT = 4;';
  const ask = project({
    'aa.ts': [...walks(40), line, ...walks(40, 'lane')],
    'bb.ts': ['// The courier weighs every parcel.', ...walks(39), line, ...walks(40, 'lane')],
  });
  const found = await ask('parcel limit for the courier');
  expect(found.filter(({ text }) => text === line).map(({ file }) => file)).toEqual([
    'bb.ts',
    'aa.ts',
  ]);
});

it('gives no answer when words match by chance, judged by the whole project if known', async () => {
  const ask = project({
    'desk.ts': [...walks(1600), '// parcel courier', ...walks(1600, 'lane')],
    'yard.ts': [...walks(20, 'road'), '// ledger stamp'],
  });
  const question = 'parcel courier ledger stamp';
  const words = (rare: string[]): ProjectWords => ({
    files: 5000,
    holding: (word) => (rare.includes(word) ? 2 : 4000),
  });
  expect(await ask(question, 10, false, words(['parcel', 'courier']))).not.toEqual([]);
  expect(await ask(question, 10, false, words(['parcel', 'stamp']))).toEqual([]);
  expect(await ask(question, 10, true, words(['parcel', 'stamp']))).not.toEqual([]);
  // Unknown: the files at hand stand in for the project.
  expect(await ask(question)).not.toEqual([]);
});
