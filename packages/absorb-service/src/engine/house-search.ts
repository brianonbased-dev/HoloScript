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
import {
  ENOUGH_PASSAGES,
  exactNames,
  isItHere,
  nameFinder,
  type ProjectWords,
  pathEnd,
} from './is-it-here';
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
/** The best passage is shown whole; later ones only in part. Smaller sizes lost right answers. */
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
  project?: ProjectWords,
  /** Told what is held back, when the project does not seem to speak of the question. */
  onHeld?: (places: Place[]) => void
): Promise<Place[]> {
  const asked = subjectWords(query);
  if (asked.length === 0) return [];
  const read = await Promise.all(files.map(async (file) => cutFile(rootDir, file)));
  const blocks = read.flatMap((file) => file.blocks);
  const telling = read.flatMap((file) => file.telling);
  const inBlocks = counter(read.map((file) => file.inBlocks));
  const rarity = (word: string): number => Math.log(1 + blocks.length / (1 + inBlocks(word)));
  const weigh = (words: string[]): number => words.reduce((sum, word) => sum + rarity(word), 0);
  const total = weigh(asked);
  const known = asked.filter((word) => inBlocks(word) > 0);
  if (known.length === 0) return [];
  const enough = total * Math.min(1, blocks.length / ENOUGH_PASSAGES);
  const isKnown = weigh(known) >= MIN_KNOWN * enough;
  if (!isKnown && !includeWeak && !onHeld) return [];

  const wanted = withLinks(asked, blocks, inBlocks);
  const usual = blocks.reduce((sum, { size }) => sum + size, 0) / Math.max(1, blocks.length);
  const fitBlock = fitter(wanted, inBlocks, blocks.length, usual);
  const passages = blocks
    .map((one) => ({ one, value: fitBlock(one) / total }))
    .filter(({ value }) => value > 0);
  const bestInFile = new Map<string, number>();
  for (const { one, value } of passages)
    bestInFile.set(one.file, Math.max(bestInFile.get(one.file) ?? 0, value));
  const inTelling = counter(read.map((file) => file.inTelling));
  const fitLine = fitter(wanted, inTelling, telling.length, TELLING_WORDS);
  const lines = telling
    .map((one) => ({
      one,
      value: fitLine(one) / total + FILE_SHARE * (bestInFile.get(one.file) ?? 0),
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
  if (includeWeak) return shorten(places);
  const all = project ?? wordsOf(files, blocks);
  if (isKnown && isItHere(query, blocks, files, places[0]?.file, all)) return shorten(places);
  onHeld?.(shorten(places));
  return [];
}

/** Leaves out what is shown already and what does not fit in a reply. */
function shorten(places: Place[]): Place[] {
  let room = REPLY_CHARS;
  const shown = new Map<string, Set<number>>();
  return places.flatMap((one, i) => {
    const seen = shown.get(one.file) ?? new Set();
    const rest = withoutSeen(one, seen);
    if (!rest || (i > 0 && rest.text.length > room)) return [];
    room -= rest.text.length;
    rest.text.split('\n').forEach((_, at) => seen.add(rest.line + at));
    shown.set(one.file, seen);
    return [rest];
  });
}

/** Passages overlap, so a line at either end may already be shown by a better one. */
function withoutSeen(one: Place, seen: Set<number>): Place | undefined {
  const lines = one.text.split('\n');
  const isNew = lines.map((text, at) => Boolean(text.trim()) && !seen.has(one.line + at));
  const from = isNew.indexOf(true);
  if (from < 0) return undefined;
  const text = lines.slice(from, isNew.lastIndexOf(true) + 1).join('\n');
  return { ...one, line: one.line + from, text };
}

/** Files opened to look for a name; one whose words stand in more than these is taken as known. */
const MAX_NAME_FILES = 200;
const NAME_FILES_AT_ONCE = 20;

/** The first exact name in the question that no file of the project uses. */
export async function unknownName(
  rootDir: string,
  query: string,
  project: ProjectWords
): Promise<string | undefined> {
  for (const name of exactNames(query)) {
    const files = project.filesNaming?.(pathEnd(name));
    if (!files || files.length > MAX_NAME_FILES) continue;
    const isNamed = nameFinder(pathEnd(name));
    const uses = async (file: string): Promise<boolean> => {
      if (isNamed(file)) return true;
      const lines = await readProjectLines(rootDir, file);
      // A file that cannot be read may well use it.
      return lines.length === 0 || lines.some((line) => isNamed(line));
    };
    let found = false;
    // A name in use turns up in the first few, so only an unknown one opens them all.
    for (let at = 0; at < files.length && !found; at += NAME_FILES_AT_ONCE)
      found = (await Promise.all(files.slice(at, at + NAME_FILES_AT_ONCE).map(uses))).includes(
        true
      );
    if (!found) return name;
  }
  return undefined;
}

/** Whether these files hold too little text for missing words to mean anything. */
export async function tooLittleToJudge(rootDir: string, files: string[]): Promise<boolean> {
  const read = await Promise.all(files.map(async (file) => cutFile(rootDir, file)));
  return read.flatMap(({ blocks }) => blocks).length < ENOUGH_PASSAGES;
}

interface CutFile {
  file: string;
  blocks: Unit[];
  telling: Unit[];
  /** In how many of them each word stands. */
  inBlocks: Map<string, number>;
  inTelling: Map<string, number>;
}

/** Cutting files into words is most of the work of a question, and the same for every question. */
const cut = new WeakMap<readonly string[], CutFile>();

async function cutFile(rootDir: string, file: string): Promise<CutFile> {
  const lines = await readProjectLines(rootDir, file);
  const before = cut.get(lines);
  if (before?.file === file) return before;
  const blocks = cutBlocks(file, lines).map(({ line, text }) => unit(file, line, text, ''));
  const telling = tellingLines(file, lines).map(({ line, text, says }) =>
    unit(file, line, text, says)
  );
  const inBlocks = countUnits(blocks);
  const made = { file, blocks, telling, inBlocks, inTelling: countUnits(telling) };
  cut.set(lines, made);
  return made;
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

/** Adds up the files' counts, for the words that are asked for. */
function counter(files: Map<string, number>[]): (word: string) => number {
  const known = new Map<string, number>();
  return (word) => {
    let count = known.get(word);
    if (count === undefined) {
      count = files.reduce((sum, file) => sum + (file.get(word) ?? 0), 0);
      known.set(word, count);
    }
    return count;
  };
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
  counts: (word: string) => number
): Map<string, number> {
  const wanted = new Map(asked.map((word) => [word, 1]));
  for (const word of asked) {
    const own = counts(word);
    if (own === 0 || own > blocks.length * 0.2) continue;
    const near = new Map<string, number>();
    for (const { words } of blocks)
      if (words.has(word))
        for (const other of words.keys()) near.set(other, (near.get(other) ?? 0) + 1);
    [...near]
      .filter(([other, n]) => other !== word && n >= 2 && !FILLER.has(other))
      .filter(([other]) => counts(other) < blocks.length * 0.1)
      .map(([other, n]) => ({ other, link: n / Math.sqrt(own * counts(other)) }))
      .sort((a, b) => b.link - a.link)
      .slice(0, LINKS)
      .forEach(({ other, link }) =>
        wanted.set(other, Math.max(wanted.get(other) ?? 0, LINK_SHARE * link))
      );
  }
  return wanted;
}

/** BM25: rare words count most, repeats count less and less, long passages a little less. */
function fitter(
  wanted: Map<string, number>,
  counts: (word: string) => number,
  units: number,
  usual: number
): (unit: Unit) => number {
  const worth = [...wanted].map(
    ([word, weight]) => [word, weight * Math.log(1 + units / (1 + counts(word)))] as const
  );
  return ({ words, size }) => {
    let sum = 0;
    for (const [word, value] of worth) {
      const n = words.get(word);
      if (n) sum += (value * n * 2.2) / (n + 1.2 * (0.4 + (0.6 * size) / usual)) / 1.4;
    }
    return sum;
  };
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
