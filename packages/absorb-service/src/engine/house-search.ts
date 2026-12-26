/**
 * Finds the lines that answer a question, without any language model.
 *
 * Three things carry it: lines that set a value or raise an error are compared one by
 * one, words the project itself uses together count for each other, and a question
 * about things the project does not speak of gets no answer (see is-it-here).
 */
import { readProjectLines } from './code-lines';
import { FILLER, subjectWords } from './file-picker';
import { wordRoots } from './HybridRetrieval';
import { ENOUGH_PASSAGES, isItHere, type ProjectWords } from './is-it-here';
import { cutBlocks, tellingLines, type Place } from './telling-lines';

interface Unit {
  file: string;
  line: number;
  lines: string[];
  /** Word roots with their counts, from the lines, their scope and the file's path. */
  words: Map<string, number>;
  size: number;
}

/** Telling lines a reply may add to its passages. */
const TELLING_SHOWN = 8;
/** The best passage is shown whole; later ones only in part. */
const LATER_LINES = 8;
const REPLY_CHARS = 2400;
/** The project must know this share of the question, rare words counting most. */
const MIN_KNOWN = 0.6;
/** What a word linked by the project counts next to the question's own words. */
const LINK_SHARE = 0.5;
const LINKS = 6;
/** Usual size of a telling line, in words. */
const TELLING_WORDS = 14;
const FILE_SHARE = 0.3;

export async function placesByHouse(
  rootDir: string,
  files: string[],
  query: string,
  max: number,
  includeWeak = false,
  project?: ProjectWords
): Promise<Place[]> {
  const asked = subjectWords(query);
  if (asked.length === 0) return [];
  const read = await Promise.all(files.map((file) => readProjectLines(rootDir, file)));
  const blocks = files.flatMap((file, i) =>
    cutBlocks(file, read[i]).map(({ line, text }) => unit(file, line, text, ''))
  );
  const telling = files.flatMap((file, i) =>
    tellingLines(file, read[i]).map(({ line, text, says }) => unit(file, line, text, says))
  );
  const inBlocks = countUnits(blocks);
  const rarity = (word: string): number =>
    Math.log(1 + blocks.length / (1 + (inBlocks.get(word) ?? 0)));
  const weigh = (words: string[]): number => words.reduce((sum, word) => sum + rarity(word), 0);
  const total = weigh(asked);
  const known = asked.filter((word) => inBlocks.has(word));
  if (known.length === 0) return [];
  const enough = total * Math.min(1, blocks.length / ENOUGH_PASSAGES);
  if (!includeWeak && weigh(known) < MIN_KNOWN * enough) return [];

  const wanted = withLinks(asked, blocks, inBlocks);
  const usual = blocks.reduce((sum, { size }) => sum + size, 0) / Math.max(1, blocks.length);
  const passages = blocks
    .map((one) => ({ one, value: fit(one, wanted, inBlocks, blocks.length, usual) / total }))
    .filter(({ value }) => value > 0);
  const bestInFile = new Map<string, number>();
  for (const { one, value } of passages)
    bestInFile.set(one.file, Math.max(bestInFile.get(one.file) ?? 0, value));
  const inTelling = countUnits(telling);
  const lines = telling
    .map((one) => ({
      one,
      value:
        fit(one, wanted, inTelling, telling.length, TELLING_WORDS) / total +
        FILE_SHARE * (bestInFile.get(one.file) ?? 0),
    }))
    .filter(({ value }) => value > 0);

  const lineValue = (text: string): number =>
    [...new Set(wordRoots(text))].reduce(
      (sum, word) => sum + (wanted.get(word) ?? 0) * rarity(word),
      0
    );
  const places = [
    ...best(passages, max).map(({ one, value }, rank) =>
      place(one, value, rank === 0 ? one.lines.length : LATER_LINES, lineValue)
    ),
    ...best(lines, TELLING_SHOWN).map(({ one, value }) =>
      place(one, value, one.lines.length, lineValue)
    ),
  ].sort((a, b) => b.value - a.value);
  const all = project ?? wordsOf(files, blocks);
  if (!includeWeak && !isItHere(query, blocks, files, places[0]?.file, all)) return [];
  let room = REPLY_CHARS;
  return places.filter((one, i) => {
    if (i > 0 && one.text.length > room) return false;
    room -= one.text.length;
    return true;
  });
}

/** Whether these files hold too little text for missing words to mean anything. */
export async function tooLittleToJudge(rootDir: string, files: string[]): Promise<boolean> {
  const read = await Promise.all(files.map((file) => readProjectLines(rootDir, file)));
  return files.flatMap((file, i) => cutBlocks(file, read[i])).length < ENOUGH_PASSAGES;
}

function unit(file: string, line: number, text: string, more: string): Unit {
  const all = wordRoots(`${text} ${more} ${file}`);
  const words = new Map<string, number>();
  for (const word of all) words.set(word, (words.get(word) ?? 0) + 1);
  return { file, line, lines: text.split('\n'), words, size: all.length };
}

function countUnits(units: Unit[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { words } of units)
    for (const word of words.keys()) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}

/** Stands in for the whole project when only these files are known. */
function wordsOf(files: string[], blocks: Unit[]): ProjectWords {
  return {
    files: files.length,
    holding: (word) =>
      new Set(blocks.filter(({ words }) => words.has(word)).map(({ file }) => file)).size,
  };
}

/** The question's words, plus the words this project most often uses near them. */
function withLinks(
  asked: string[],
  blocks: Unit[],
  counts: Map<string, number>
): Map<string, number> {
  const wanted = new Map(asked.map((word) => [word, 1]));
  for (const word of asked) {
    const own = counts.get(word) ?? 0;
    if (own === 0 || own > blocks.length * 0.2) continue;
    const near = new Map<string, number>();
    for (const { words } of blocks)
      if (words.has(word))
        for (const other of words.keys()) near.set(other, (near.get(other) ?? 0) + 1);
    [...near]
      .filter(([other, n]) => other !== word && n >= 2 && !FILLER.has(other))
      .filter(([other]) => (counts.get(other) ?? 0) < blocks.length * 0.1)
      .map(([other, n]) => ({ other, link: n / Math.sqrt(own * (counts.get(other) ?? 1)) }))
      .sort((a, b) => b.link - a.link)
      .slice(0, LINKS)
      .forEach(({ other, link }) =>
        wanted.set(other, Math.max(wanted.get(other) ?? 0, LINK_SHARE * link))
      );
  }
  return wanted;
}

/** BM25: rare words count most, repeats count less and less, long passages a little less. */
function fit(
  { words, size }: Unit,
  wanted: Map<string, number>,
  counts: Map<string, number>,
  units: number,
  usual: number
): number {
  let sum = 0;
  for (const [word, weight] of wanted) {
    const n = words.get(word);
    if (!n) continue;
    const rare = Math.log(1 + units / (1 + (counts.get(word) ?? 0)));
    sum += (weight * rare * n * 2.2) / (n + 1.2 * (0.4 + (0.6 * size) / usual)) / 1.4;
  }
  return sum;
}

function best<T extends { value: number }>(all: T[], max: number): T[] {
  return [...all].sort((a, b) => b.value - a.value).slice(0, max);
}

/** The run of at most `size` lines that fits the question best. */
function place(one: Unit, value: number, size: number, lineValue: (text: string) => number): Place {
  const values = one.lines.length > size ? one.lines.map(lineValue) : [];
  const sum = (at: number): number => values.slice(at, at + size).reduce((a, b) => a + b, 0);
  let from = 0;
  for (let at = 1; at + size <= values.length; at++) if (sum(at) > sum(from)) from = at;
  const text = one.lines.slice(from, from + size).map((line) => line.trim());
  return { file: one.file, line: one.line + from, text: text.join('\n'), value };
}
