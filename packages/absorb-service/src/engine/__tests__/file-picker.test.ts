/** Which files are worth reading for a question. */
import { expect, it } from 'vitest';
import { EmbeddingIndex } from '../EmbeddingIndex';
import { FilePicker } from '../file-picker';
import { HoloEmbedProvider } from '../providers/HoloEmbedProvider';
import type { ExternalSymbolDefinition } from '../types';

const entry = (filePath: string, more: Partial<ExternalSymbolDefinition>) =>
  ({
    name: filePath,
    type: 'file',
    language: 'typescript',
    visibility: 'public',
    filePath,
    line: 1,
    column: 0,
    ...more,
  }) as ExternalSymbolDefinition;
const code = (file: string, words: string) => entry(file, { words });
const text = (file: string, body: string) => entry(file, { text: body, language: 'plaintext' });
const pick = (entries: ExternalSymbolDefinition[], query: string, max = 10, filters = {}) =>
  new FilePicker(entries).pick(query, max, filters).map((one) => entries[one.entry].filePath);

it('counts rare words most, and the kind of question not at all', () => {
  const crowd = Array.from({ length: 20 }, (_, i) => code(`c${i}.ts`, 'parcel happens long'));
  const entries = [...crowd, code('desk.ts', 'courier shelf door wall floor')];
  expect(pick(entries, 'what happens when a parcel courier is long gone')[0]).toBe('desk.ts');
  expect(pick(entries, 'what happens and how long')).toEqual([]);
});

it('holds long files back, and lets the path speak too', () => {
  const many = Array.from({ length: 300 }, (_, i) => `word${i}x`).join(' ');
  const long = code('all.ts', `parcel courier ${many}`);
  expect(pick([long, code('desk.ts', 'parcel courier')], 'parcel courier')[0]).toBe('desk.ts');
  const byPath = [code('aa.ts', 'parcel shelf'), code('courier/bb.ts', 'parcel shelf')];
  expect(pick(byPath, 'parcel for the courier')[0]).toBe('courier/bb.ts');
});

it('names copies of a text once, by the shortest path, and folds code only when told', () => {
  const body = 'The parcel desk opens at nine.';
  const entries = [
    text('old/desk.md', body),
    text('desk.md', body),
    text('other.md', `${body} Yes.`),
  ];
  const [first, second, ...rest] = new FilePicker(entries).pick('parcel desk', 10);
  expect(entries[first.entry].filePath).toBe('desk.md');
  expect(first.alsoIn).toEqual(['old/desk.md']);
  expect(entries[second.entry].filePath).toBe('other.md');
  expect(rest).toEqual([]);
  const twins = [code('a.ts', 'parcel desk'), code('b.ts', 'parcel desk')];
  // The same words can be another program, so code needs a fingerprint of the whole file.
  expect(pick(twins, 'parcel desk')).toEqual(['a.ts', 'b.ts']);
  const told = new FilePicker(twins).pick('parcel desk', 10, {}, () => 'same bytes');
  expect(told).toMatchObject([{ entry: 0, alsoIn: ['b.ts'] }]);
});

it('joins the parts of a file, and keeps to the limit and the filters', () => {
  const parts = [
    text('one.md', 'A parcel is here.'),
    text('one.md', 'A courier is there.'),
    text('two.md', 'A parcel, and a parcel.'),
    code('three.ts', 'parcel'),
  ];
  expect(pick(parts, 'parcel courier')).toEqual(['one.md', 'three.ts', 'two.md']);
  expect(pick(parts, 'parcel courier', 1)).toEqual(['one.md']);
  expect(pick(parts, 'parcel courier', 10, { language: 'typescript' })).toEqual(['three.ts']);
  expect(pick(parts, 'parcel courier', 10, { file: 'two' })).toEqual(['two.md']);
});

it('knows of files added to and removed from an index since the last question', async () => {
  const index = new EmbeddingIndex({ provider: new HoloEmbedProvider(), useWorkers: false });
  const files = () => index.pickFiles('parcel courier', 10).map(({ file }) => file);
  await index.addSymbols([code('one.ts', 'parcel')]);
  expect(files()).toEqual(['one.ts']);
  await index.addSymbols([code('two.ts', 'parcel courier')]);
  expect(files()).toEqual(['two.ts', 'one.ts']);
  index.removeSymbols('two.ts');
  expect(files()).toEqual(['one.ts']);
});

it('tells in how many files a word stands, by text or by path', () => {
  const words = new FilePicker([
    text('one.md', 'A parcel, and a parcel.'),
    text('one.md', 'One more parcel.'),
    code('parcel/two.ts', 'shelf'),
    code('three.ts', 'door'),
  ]).words();
  expect(words.files).toBe(3);
  expect(['parcel', 'shelf', 'elephant'].map(words.holding)).toEqual([2, 1, 0]);
});
