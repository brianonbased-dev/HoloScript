/** Each sign that tells an answer from a chance match, decisive on its own in one pair of projects. */
import { expect, it } from 'vitest';
import { wordRoots } from '../HybridRetrieval';
import { askedWords, isItHere } from '../is-it-here';

const QUESTION = 'amber basil cedar delta ember frost';

interface Setup {
  query?: string;
  /** Passages as `file: words`, in the order the files were picked. */
  text: string[];
  /** The file the search found best; the first one if left out. */
  best?: string;
  files?: number;
  /** Files of the whole project that hold a word; 10 if left out. */
  holding?: Record<string, number>;
  passages?: number;
}

function here({ query = QUESTION, text, best, files = 1000, holding = {}, passages = 300 }: Setup) {
  const said = text.map((line) => {
    const [file, words] = line.split(': ');
    return { file, words: new Set(wordRoots(words)) };
  });
  const rest = Array.from({ length: passages - said.length }, (_, i) => ({
    file: `rest${i}.ts`,
    words: new Set(['hill']),
  }));
  const all = [...said, ...rest];
  const names = [...new Set(all.map(({ file }) => file))];
  return isItHere(query, all, names, best ?? names[0], {
    files,
    holding: (word) => holding[word] ?? 10,
  });
}

it('wants the words together, not each somewhere', () => {
  expect(here({ text: ['a: amber basil cedar delta'] })).toBe(true);
  expect(here({ text: ['a: amber', 'b: basil', 'c: cedar', 'd: delta'] })).toBe(false);
  expect(here({ text: ['a: hill'] })).toBe(false);
  expect(here({ query: 'what is it for', text: ['a: amber'] })).toBe(false);
});

it('counts missing words that stand beside the found ones elsewhere', () => {
  const found = 'a: amber basil';
  expect(here({ text: [found, 'c: cedar amber', 'd: delta basil'], files: 100 })).toBe(true);
  expect(here({ text: [found, 'c: cedar', 'd: delta'], files: 100 })).toBe(false);
});

it('counts words in other passages of the same file', () => {
  const found = 'a: amber basil';
  expect(here({ text: [found, 'a: cedar', 'a: delta'], files: 200 })).toBe(true);
  expect(here({ text: [found, 'b: cedar', 'c: delta'], files: 200 })).toBe(false);
});

it('wants the same file to stay best when a word is left out', () => {
  const text = ['a: amber basil', 'a: ember', 'a: frost'];
  expect(here({ text, files: 300 })).toBe(true);
  expect(here({ text: [...text, 'b: ember frost'], files: 300 })).toBe(false);
});

it('wants the search to land in a file that was picked early', () => {
  const text = ['a: amber basil', 'b: hill', 'c: hill', 'd: hill'];
  expect(here({ text, best: 'a', files: 10 })).toBe(true);
  expect(here({ text, best: 'd', files: 10 })).toBe(false);
});

it('wants words that stand side by side in the question to do so in the project', () => {
  expect(here({ text: ['a: amber basil'], files: 60 })).toBe(true);
  expect(here({ text: ['a: amber cedar'], files: 60 })).toBe(false);
});

it('weighs words by the whole project, not by the files read', () => {
  const text = ['a: amber basil'];
  const common = { cedar: 900, delta: 900, ember: 900, frost: 900 };
  expect(here({ text, holding: common })).toBe(true);
  expect(here({ text, holding: { amber: 900, basil: 900 } })).toBe(false);
  expect(here({ text })).toBe(false);
});

it('asks more of a large project, and little where there is little text', () => {
  const text = ['a: amber basil'];
  expect(here({ text, files: 10 })).toBe(true);
  expect(here({ text, files: 5000 })).toBe(false);
  expect(here({ text, files: 5000, passages: 100 })).toBe(true);
});

it('takes in words with accents and in other scripts', () => {
  const words = (query: string) => askedWords(query).map(({ word, isName }) => [word, isName]);
  expect(words('how is the soufflé of Łódź baked')).toEqual([
    ['soufflé', false],
    ['Łódź', true],
    ['baked', false],
  ]);
  expect(words('срок аренды')).toEqual([
    ['срок', false],
    ['аренды', false],
  ]);
});
