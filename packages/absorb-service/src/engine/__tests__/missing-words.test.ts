/** A word is called missing only when no file, read or unread, can hold it. */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { missingWords } from '../house-search';
import { askedWords, type ProjectWords } from '../is-it-here';

let root = '';
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'holoabsorb-missing-'));
  fs.writeFileSync(path.join(root, 'long.txt'), 'first\n\nsent on to KAFKA later\n');
  fs.writeFileSync(path.join(root, 'other.txt'), 'nothing of it\n');
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

/** `unread` stands for files whose words are not all known. */
const project = (unread: string[] = [], known: string[] = []): ProjectWords => ({
  files: 10,
  holding: (word) => (known.includes(word) ? 1 : 0),
  hasPart: (part) => known.some((word) => word.includes(part)),
  filesNaming: () => unread,
});
const names = async (words: ProjectWords, query = 'does it write to Kafka') =>
  (await missingWords(root, query, words)).names;

it('opens the files whose words are not all known before it says a word is missing', async () => {
  expect(await names(project())).toEqual(['Kafka']);
  expect(await names(project(['other.txt']))).toEqual(['Kafka']);
  expect(await names(project(['other.txt', 'long.txt']))).toEqual([]);
});

it('claims nothing about a file it cannot read, or about too many to open', async () => {
  expect(await names(project(['gone.txt']))).toEqual([]);
  expect(await names(project(Array.from({ length: 201 }, () => 'other.txt')))).toEqual([]);
});

it('leaves out words the project holds, also inside another word', async () => {
  expect(await names(project([], ['kafka']))).toEqual([]);
  expect(await names(project([], ['aiokafka']))).toEqual([]);
});

it('keeps names apart from everyday words', () => {
  const named = (query: string) =>
    askedWords(query)
      .filter(({ isName }) => isName)
      .map(({ word }) => word);
  expect(named('Kafka is used where? Redis too, says AWS')).toEqual(['AWS']);
  expect(named('can it talk to Redis or to YAML files on Github')).toEqual(['Redis', 'YAML']);
  // Written like code: looked up as a whole elsewhere.
  expect(named('does set_Kafka or src/Kafka.py exist')).toEqual([]);
});
