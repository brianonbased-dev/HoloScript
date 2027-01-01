/**
 * Decides whether a project speaks of what a question asks, or only shares words with it.
 *
 * Any large project holds nearly every everyday word somewhere, so finding the words proves
 * little. What tells the two apart is whether they stand together, and whether they keep
 * pointing at the same place. Rare words count most, by how many files of the whole project
 * hold them, not by the few files read for this question.
 */
import { isCodeName, subjectWords } from './file-picker';
import { capitalMeansName, carrying, languageOf, splitCase } from './HybridRetrieval';

/** In how many files of the whole project a word stands. */
export interface ProjectWords {
  files: number;
  holding(word: string): number;
  /** The files that may use a name: words of theirs hold all its words, or the name as one. */
  filesNaming?(name: string): string[];
  /** Whether any word of the project holds this part: `kafka` is in `aiokafka`. */
  hasPart?(part: string): boolean;
}

export interface Passage {
  file: string;
  words: { has(word: string): boolean };
}

/** `--last-failed`, `asyncio_mode`, `src/app/main.py`: a name only code or its settings would use. */
const CODE_NAME =
  /(?<![\w-])--[a-z][\w-]*[a-z\d]|(?<![\w/.-])(?:[\w.-]+\/)+[\w-]+\.[a-z]{1,5}(?![\w/])|(?<![\w-])[a-z][a-z\d]*(?:_+[a-z\d]+)+(?![\w*])/gi;
/** Written like code, but a project may well use or run on these without a word about it. */
const EVERYDAY = /^(?:Git(?:Hub|Lab)|(?:Java|Type)Script|PowerShell|macOS)$/i;
/** Stands for a name of the reader's own: `my_app`, `your_table`. */
const STAND_IN = /^(?:--)?(?:my|your|our|foo|bar|some|example)[_-]/i;
/** Of a path, this much has to match: the question may start it higher or lower. */
const PATH_ENDS = 2;
export const pathEnd = (name: string): string => name.split('/').slice(-PATH_ENDS).join('/');

/** The exact names a question asks about; about a name the project never uses, it says nothing. */
export function exactNames(query: string): string[] {
  const words = query.match(/(?<![\w./-])[a-z][a-z\d]*(?![\w-])/gi) ?? [];
  const mixed = words.filter((word) => isCodeName(word) && !EVERYDAY.test(word));
  return [...new Set([...(query.match(CODE_NAME) ?? []), ...mixed])].filter(
    (name) => !STAND_IN.test(name)
  );
}

/** The words of a question that carry it, as written; a capital inside the sentence makes a name. */
export function askedWords(query: string): Array<{ word: string; root: string; isName: boolean }> {
  const language = languageOf(query);
  const subject = (word: string): string[] =>
    language ? carrying(language, word) : subjectWords(word);
  return [
    ...query.matchAll(/(?<![\p{L}\d_./-])\p{L}[\p{L}\p{M}\d]{2,}(?![\p{L}\d_-]|[./]\w)/gu),
  ].flatMap(({ 0: word, index }) => {
    const [root, ...others] = subject(word);
    if (!root || others.length > 0) return [];
    const isFirst = /(?:^|[.?!:]\s)\W*$/.test(query.slice(0, index));
    const isName =
      (capitalMeansName(language) && /^\p{Lu}\p{Ll}/u.test(word) && !isFirst) ||
      /^\p{Lu}[\p{Lu}\d]+$/u.test(word);
    return [{ word, root, isName: isName && !EVERYDAY.test(word) }];
  });
}

/**
 * Finds a name however it is written: `last_failed`, `last-failed` and `lastFailed` are one.
 * Inside a longer name counts too: a project with `useKafkaBridge` does speak of KafkaBridge.
 */
export function nameFinder(name: string): (text: string) => boolean {
  const parts = splitCase(name)
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean);
  const written = new RegExp(parts.join('[^a-z\\d]{0,3}'), 'i');
  return (text) => written.test(text);
}

/** What each sign adds; a perfect match reaches 2.7. Set on practice questions about 13 projects. */
const IN_ONE_PASSAGE = 1;
const MISSING_WORDS_NEARBY = 0.5;
const OTHER_SIGN = 0.3;
/** The larger the project, the more it matches by chance, so the more it has to show. */
const BAR = 0.8;
const BAR_PER_TENFOLD_FILES = 0.15;
const BAR_MAX = 1.3;
/** With fewer passages than this, a missing word says less, so less has to be shown. */
export const ENOUGH_PASSAGES = 200;

/**
 * `files` are the files read, best match by words first; `bestFile` is where the search
 * found its best place.
 */
export function isItHere(
  query: string,
  passages: Passage[],
  files: string[],
  bestFile: string | undefined,
  project: ProjectWords,
  subject = subjectWords
): boolean {
  const size = Math.max(1, project.files);
  const bar =
    Math.min(BAR_MAX, BAR + BAR_PER_TENFOLD_FILES * Math.log10(size)) *
    Math.min(1, passages.length / ENOUGH_PASSAGES);
  return signs(query, passages, files, bestFile, project, subject) >= bar;
}

function signs(
  query: string,
  passages: Passage[],
  files: string[],
  bestFile: string | undefined,
  project: ProjectWords,
  subject: (text: string) => string[]
): number {
  const asked = subject(query);
  const rarity = new Map(
    asked.map((word) => [word, Math.log(1 + project.files / (1 + project.holding(word)))])
  );
  const weigh = (words: string[]): number =>
    words.reduce((sum, word) => sum + (rarity.get(word) ?? 0), 0);
  const total = weigh(asked);
  if (total === 0 || passages.length === 0) return 0;
  const held = passages.map(({ words }) => asked.filter((word) => words.has(word)));

  let top = 0;
  held.forEach((words, i) => {
    if (weigh(words) > weigh(held[top])) top = i;
  });
  const inTop = held[top];

  const byFile = new Map<string, Set<string>>();
  passages.forEach(({ file }, i) => {
    const words = byFile.get(file) ?? new Set();
    held[i].forEach((word) => words.add(word));
    byFile.set(file, words);
  });
  const inOneFile = Math.max(...[...byFile.values()].map((words) => weigh([...words])));

  // Words the best passage lacks: do they stand next to the ones it has, somewhere else?
  const lacking = asked.filter((word) => !inTop.includes(word));
  const nearby = lacking.map((word) => {
    const beside = held
      .filter((words) => words.includes(word))
      .map((words) => weigh(words.filter((other) => inTop.includes(other))));
    return (weigh([word]) * Math.max(0, ...beside)) / (weigh(inTop) || 1);
  });
  const bridged = lacking.length
    ? nearby.reduce((sum, value) => sum + value, 0) / (weigh(lacking) || 1)
    : 1;

  // Leave out one word at a time: a real answer stays in the same file.
  const fileWithout = (left: string): string => {
    let best = 0;
    let most = -1;
    held.forEach((words, i) => {
      const value = weigh(words.filter((word) => word !== left));
      if (value > most) [best, most] = [i, value];
    });
    return passages[best].file;
  };
  const stays =
    asked.length === 1
      ? 1
      : asked.filter((word) => fileWithout(word) === passages[top].file).length / asked.length;

  // The place found and the file with most of the words should be the same.
  const rank = bestFile === undefined ? -1 : files.indexOf(bestFile);
  const agrees = rank < 0 ? 0 : 1 / (1 + rank);

  // Words side by side in the question belong together: "soft delete", not "soft" and "delete".
  const pairs = neighbours(query, subject);
  const together = pairs.filter((pair) =>
    held.some((words) => pair.every((word) => words.includes(word)))
  );
  const paired = pairs.length ? weigh(together.flat()) / (weigh(pairs.flat()) || 1) : 0;

  return (
    IN_ONE_PASSAGE * (weigh(inTop) / total) +
    MISSING_WORDS_NEARBY * bridged +
    OTHER_SIGN * (inOneFile / total + stays + agrees + paired)
  );
}

function neighbours(query: string, subject: (text: string) => string[]): [string, string][] {
  const words = query
    .split(/[^\p{L}\p{M}\p{N}_'-]+/u)
    .filter(Boolean)
    .map((word) => subject(word));
  return words
    .slice(1)
    .flatMap((next, i) =>
      words[i].flatMap((one) =>
        next.filter((other) => other !== one).map((other): [string, string] => [one, other])
      )
    );
}
