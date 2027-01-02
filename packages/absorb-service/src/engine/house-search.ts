/**
 * Finds the lines that answer a question, without any language model.
 *
 * Four things carry it: lines that set a value or raise an error are compared one by
 * one, words the project itself uses together count for each other, the place that defines
 * what is asked for counts for more, and a question about things the project does not speak
 * of gets no answer (see is-it-here).
 */
import { readProjectLines } from './code-lines';
import { askedNames, FILLER, isCodeName, spelledOut, subjectWords } from './file-picker';
import {
  asksTwo,
  carrying,
  isJoinedFrom,
  type Language,
  languageOf,
  partsOf,
  rootsIn,
  wordRoots,
} from './HybridRetrieval';
import {
  askedWords,
  ENOUGH_PASSAGES,
  exactNames,
  isItHere,
  nameFinder,
  type ProjectWords,
  pathEnd,
} from './is-it-here';
import type { CodeFunction } from './functions';
import type { Closeness } from './meaning';
import {
  cutBlocks,
  definedName,
  areTexts,
  isTest,
  tellingLines,
  type Place,
} from './telling-lines';

/** A function that fits the question, whether or not a line of it is shown. */
export type FittingFunction = CodeFunction & { file: string };

interface Unit {
  file: string;
  line: number;
  lines: string[];
  /** Word roots with their counts, from the lines, their scope and the file's path. */
  words: Map<string, number>;
  size: number;
  defines: Array<{ name: string; roots: string[]; line: number }>;
}

/** Telling lines a reply may add to its passages. */
const TELLING_SHOWN = 8;
/** The best passage is shown whole; later ones only in part. Smaller sizes lost right answers. */
const LATER_LINES = 8;
const REPLY_CHARS = 2400;

/** A short reply picks single lines out of this many of the best passages and telling lines. */
const PICK_PASSAGES = 12;
const PICK_TELLING = 4;
/** Characters of a short reply, file names included, and what each place and each file adds. */
const SHORT_CHARS = 850;
const PLACE_CHARS = 8;
const FILE_CHARS = 30;
const LONGEST_LINE = 200;
/** The same for a text, and the least that is worth adding to it. */
const PROSE_CHARS = 2500;
/** And this much more when it asks for two things, which often stand in two places. */
const SECOND_QUESTION_CHARS = 1000;
const LEAST_CHARS = 150;
/** How many sections a language model looks at, and what it adds for one that is closer than usual. */
const MEANING_SECTIONS = 30;
const MEANING_SHARE = 0.3;
const LEAST_VALUE = 0.001;
/** What the shared words count beside the closeness of the best section, to say whether it is here. */
const WORDS_BESIDE_MEANING = 0.1;
/** Every one of the best files is named with at least this much of a line, before one shows it all. */
const NAMED_FILES = 4;
const NAMED_CHARS = 40;
/** What a definition counts: named exactly as in the question, or made of its words. */
const NAMED_EXACTLY = 0.5;
const SPELLED_OUT = 0.25;
/** A line this far below the best one is left out, even if there is room. */
const WORTH_SHOWING = 0.45;
/** What counts for a line beside its own words and its passage. Tuned on 14 projects; small changes matter little. */
const TELLING_WORTH = 1.3;
const SAYS_SOMETHING = 0.12;
const NEXT_TO_SHOWN = 0.15;
const SAME_FILE = 0.15;
/** A value, a quoted text, or a word that settles something. */
const SETTLES =
  /[=:]\s*["'[({\d]|\d|["'`].+["'`]|\b(?:raise|throw|return|default|must|only|never|always|not)\b/i;
/** The project must know this share of the question, rare words counting most. */
const MIN_KNOWN = 0.6;
/** What a word linked by the project counts next to the question's own words. */
const LINK_SHARE = 0.5;
const LINKS = 6;
/** A question may ask where something is done: then the function is the answer. */
const FUNCTIONS_SHOWN = 5;
const FUNCTION_LINES = 80;
const FUNCTION_NAME_SHARE = 0.5;
/** "How is it done", not "how many". */
const ASKS_WHERE = new RegExp(
  [
    'where|locate|(?:show|point) me',
    'how (?:do|does|did|is|are|can|could|should|would)',
    '(?:which|what) (?!(?:is|are|was|were)\\b)(?:\\w+ ){0,2}(?:functions?|methods?|class(?:es)?|parts?|code|places?|files?|modules?|packages?|scripts?|folders?|director(?:y|ies)|components?|handlers?|helpers?|lines?)',
    '(?:which|what|who) (?!(?:is|was|has|does)\\b)[a-z]+s(?= (?:the|a|an|it|if|how|when|whether|that|this|each|every|all|my|its)\\b)',
  ]
    .map((words) => `\\b(?:${words})\\b`)
    .join('|'),
  'i'
);
/** Usual size of a telling line, in words. */
const TELLING_WORDS = 14;
const FILE_SHARE = 0.3;
/** What the rest of a document counts for each of its sections. */
const DOCUMENT_SHARE = 0.5;
/** How much a long document is held back: it holds more words of any question by chance. */
const LONG_DOCUMENT = 0.25;
/**
 * In a text, the share of the question its best section holds, less the share that is nowhere.
 * Below this the reply says that it may not be the answer. Set on 150 practice questions.
 */
const SURE_TEXT = 0.2;

export async function placesByHouse(
  rootDir: string,
  files: string[],
  query: string,
  max: number,
  includeWeak = false,
  project?: ProjectWords,
  /** Told what is held back, when the project does not seem to speak of the question. */
  onHeld?: (places: Place[]) => void,
  /** Whole passages; otherwise only the lines that fit best. */
  whole = false,
  /** Told which functions fit best, when places are shown and the question asks for them. */
  functions?: {
    of(file: string, lines: readonly string[]): CodeFunction[];
    onFound(found: FittingFunction[]): void;
  },
  /** Told when a text is shown that holds little of the question, or what a model thinks of it. */
  onDoubt?: (isDoubtful: boolean, isCertain?: boolean) => void,
  /** How close each section of a text is in meaning, when a language model is set up. */
  closeness?: (query: string, sections: Unit[]) => Promise<Closeness | undefined>
): Promise<Place[]> {
  const texts = areTexts(files);
  const language = texts ? languageOf(query) : undefined;
  const plain = await Promise.all(
    files.map(async (file) => cutFile(rootDir, file, texts, language))
  );
  const subject = subjectIn(language, plain);
  const asked = subject(query);
  if (asked.length === 0) return [];
  const read = language ? plain.map((file) => withJoined(language, file, asked)) : plain;
  const blocks = read.flatMap((file) => file.blocks);
  const inBlocks = counter(read.map((file) => file.inBlocks));
  const rarity = (word: string): number => Math.log(1 + blocks.length / (1 + inBlocks(word)));
  const weigh = (words: string[]): number => words.reduce((sum, word) => sum + rarity(word), 0);
  const total = weigh(asked);
  const known = asked.filter((word) => inBlocks(word) > 0);
  if (known.length === 0) return [];
  const enough = total * Math.min(1, blocks.length / ENOUGH_PASSAGES);
  const isKnown = weigh(known) >= MIN_KNOWN * enough;
  if (!isKnown && !includeWeak && !onHeld) return [];

  const wanted = withLinks(asked, read, blocks.length, inBlocks);
  const usual = blocks.reduce((sum, { size }) => sum + size, 0) / Math.max(1, blocks.length);
  const names = new Set(askedNames(query));
  const usualFile =
    (usual * blocks.length) / Math.max(1, read.filter(({ blocks }) => blocks.length).length);
  const worth = new Map(asked.map((word) => [word, rarity(word) / total]));
  const defining = new Map<string, number>();
  const definition = ({ file, defines }: Unit): number => {
    let top = 0;
    for (const { name, roots, line } of defines) {
      const named = names.has(name) ? NAMED_EXACTLY : 0;
      const value = Math.max(named, SPELLED_OUT * spelledOut(roots, worth));
      if (value > 0) defining.set(`${line} ${file}`, value);
      top = Math.max(top, value);
    }
    return top;
  };
  const fitBlock = fitter(wanted, inBlocks, blocks.length, usual);
  const byWords = read
    .flatMap((file) => {
      const fit = fitBlock(file.inBlocks);
      const defines =
        [...names].some((name) => file.defines.has(name)) ||
        asked.filter((word) => file.definesOf.has(word)).length > 1;
      // A question often names the document and asks for something deep inside it.
      const long = Math.max(1, file.blocks.reduce((n, { size }) => n + size, 0) / (2 * usualFile));
      const ofFile = texts
        ? (long ** -LONG_DOCUMENT *
            DOCUMENT_SHARE *
            weigh(asked.filter((word) => file.inBlocks.has(word)))) /
          total
        : 0;
      const fits = file.blocks.map((one) => fit(one) / total);
      return file.blocks.map((one, i) => {
        const own = fits[i];
        return { one, value: own > 0 ? own + ofFile + (defines ? definition(one) : 0) : 0 };
      });
    })
    .filter(({ value }) => value > 0);
  const short = best(byWords, MEANING_SECTIONS);
  const close =
    texts && closeness && short.length > 0
      ? await closeness(
          query,
          short.map(({ one }) => one)
        )
      : undefined;
  const passages = close ? byMeaning(short, close.values) : byWords;
  const bestInFile = new Map<string, Ranked>();
  for (const ranked of passages)
    if (ranked.value > (bestInFile.get(ranked.one.file)?.value ?? 0))
      bestInFile.set(ranked.one.file, ranked);
  const inTelling = counter(read.map((file) => file.inTelling));
  const fitLine = fitter(
    wanted,
    inTelling,
    read.reduce((sum, file) => sum + file.telling.length, 0),
    TELLING_WORDS
  );
  const lines = read
    .flatMap(({ file, telling, inTelling }) => {
      const fit = fitLine(inTelling);
      const share = FILE_SHARE * (bestInFile.get(file)?.value ?? 0);
      return telling.map((one) => ({ one, value: fit(one) / total + share }));
    })
    .filter(({ value }) => value > 0);

  const lineValue = (text: string): number =>
    [...new Set(withParts(language, rootsIn(language, text), [...wanted.keys()]))].reduce(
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
  const lineWorth = (text: string): number => lineValue(text) / total;
  const named = best([...bestInFile.values()], Math.min(max, NAMED_FILES));
  const show = (): Place[] => {
    if (functions && ASKS_WHERE.test(query))
      functions.onFound(fittingFunctions(read, functions.of, wanted, worth, total, bestInFile));
    if (whole) return shorten(places);
    return texts
      ? sections(
          best(passages, PICK_PASSAGES),
          named,
          max,
          lineValue,
          PROSE_CHARS + (asksTwo(query) ? SECOND_QUESTION_CHARS : 0)
        )
      : bestLines(
          [...new Set([...best(passages, PICK_PASSAGES), ...named])],
          best(lines, PICK_TELLING),
          { max, named: named.map(({ one }) => one.file) },
          lineWorth,
          defining
        );
  };
  if (includeWeak) return show();
  // The project's own count knows only English endings.
  const all = language || !project ? wordsOf(files, blocks) : project;
  const [top] = short;
  const inTop = top ? weigh(known.filter((word) => top.one.words.has(word))) : 0;
  const shared = (inTop - (total - weigh(known))) / total;
  if (close?.bars) {
    // The words alone take "in other words" for "not here".
    const here = Math.max(...close.values) + WORDS_BESIDE_MEANING * shared;
    if (here >= close.bars.here) {
      onDoubt?.(here < close.bars.sure, here >= close.bars.certain);
      return show();
    }
    onHeld?.(show());
    return [];
  }
  const isSure = !texts || shared >= SURE_TEXT;
  if (texts && isSure) return show();
  if (definesAsked(names, asked, blocks, inBlocks)) return show();
  if (isKnown && isItHere(query, blocks, files, places[0]?.file, all, subject)) {
    if (!isSure) onDoubt?.(true);
    return show();
  }
  onHeld?.(show());
  return [];
}

/**
 * In a text an answer is a paragraph, not a line: the sections that fit best are shown whole,
 * and the other files that fit are named with a part of their best line.
 */
function sections(
  passages: Ranked[],
  named: Ranked[],
  max: number,
  lineValue: (text: string) => number,
  room: number
): Place[] {
  const places: Place[] = [];
  for (const { one, value } of passages) {
    if (value < passages[0].value * WORTH_SHOWING || room < LEAST_CHARS) break;
    const shown = fillRoom(one, value, room, lineValue);
    if (new Set([...places, shown].map(({ file }) => file)).size > max) continue;
    room -= shown.text.length;
    places.push(shown);
  }
  const shown = new Set(places.map(({ file }) => file));
  for (const { one, value } of named)
    if (!shown.has(one.file) && shown.size < max) {
      const values = one.lines.map(lineValue);
      const at = values.indexOf(Math.max(...values));
      const text = fitting(one.lines[at].trim(), lineValue, NAMED_CHARS * 2);
      places.push({ file: one.file, line: one.line + at, text, value });
      shown.add(one.file);
    }
  return places;
}

/** The section, or the run of its lines that fits best when there is no room for all of it. */
function fillRoom(
  one: Unit,
  value: number,
  room: number,
  lineValue: (text: string) => number
): Place {
  const values = one.lines.map(lineValue);
  let [from, to] = [0, one.lines.length];
  const size = (): number => one.lines.slice(from, to).join('\n').length;
  while (to - from > 1 && size() > room) {
    if (values[from] < values[to - 1]) from++;
    else to--;
  }
  const text = one.lines.slice(from, to).join('\n');
  return { file: one.file, line: one.line + from, text: fitting(text, lineValue, room), value };
}

/** What each function holds itself, without the functions inside it. */
function withOwnLines(
  file: string,
  lines: readonly string[],
  functions: CodeFunction[]
): Array<CodeFunction & { body: Unit }> {
  return functions.map((one) => {
    const inside = functions.filter(
      ({ from, to }) => from >= one.from && to <= one.to && to - from < one.to - one.from
    );
    const own = lines
      .slice(one.from - 1, one.to)
      .filter((_, i) => !inside.some(({ from, to }) => from <= one.from + i && one.from + i <= to));
    const text = own.slice(0, FUNCTION_LINES).join('\n');
    return { ...one, body: unit(file, one.from, text, '') };
  });
}

/** The functions that fit best by what they hold, what they are called and the file they are in. */
function fittingFunctions(
  read: CutFile[],
  functionsOf: (file: string, lines: readonly string[]) => CodeFunction[],
  wanted: Map<string, number>,
  worth: ReadonlyMap<string, number>,
  total: number,
  bestInFile: ReadonlyMap<string, Ranked>
): FittingFunction[] {
  const files = read
    .filter(({ file }) => !isTest(file))
    .map(({ file, lines }) => {
      const functions = withOwnLines(file, lines, functionsOf(file, lines));
      return { file, functions, inFunctions: countUnits(functions.map(({ body }) => body)) };
    });
  const all = files.flatMap(({ functions }) => functions);
  const usual = all.reduce((sum, { body }) => sum + body.size, 0) / Math.max(1, all.length);
  const fitIn = fitter(wanted, counter(files.map((file) => file.inFunctions)), all.length, usual);
  const ranked = files.flatMap(({ file, functions, inFunctions }) => {
    const fit = fitIn(inFunctions);
    const ofFile = FILE_SHARE * (bestInFile.get(file)?.value ?? 0);
    return functions.map(({ name, from, to, body }) => {
      const named = [...new Set(wordRoots(name))].reduce(
        (sum, word) => sum + (worth.get(word) ?? 0),
        0
      );
      const held = fit(body) / total;
      const value = held > 0 ? held + FUNCTION_NAME_SHARE * named + ofFile : 0;
      return { file, name, from, to, value };
    });
  });
  return best(
    ranked.filter(({ value }) => value > 0),
    FUNCTIONS_SHOWN
  ).map(({ file, name, from, to }) => ({ file, name, from, to }));
}

/** A name written as code writes it is defined here, and nothing else in the question is unknown. */
function definesAsked(
  names: Set<string>,
  asked: string[],
  blocks: Unit[],
  inBlocks: (word: string) => number
): boolean {
  const code = new Set([...names].filter(isCodeName));
  return (
    code.size > 0 &&
    asked.every((word) => inBlocks(word) > 0) &&
    blocks.some(({ defines }) => defines.some(({ name }) => code.has(name)))
  );
}

interface Ranked {
  one: Unit;
  value: number;
}

interface Line {
  file: string;
  at: number;
  text: string;
  /** Holds a word of the question, or one linked to it. */
  speaks: boolean;
  /** Empty lines right above it. */
  gap: number;
  worth: number;
}

/** The single lines that fit best, wherever they stand, until a short reply is full. */
function bestLines(
  passages: Ranked[],
  telling: Ranked[],
  files: { max: number; named: string[] },
  lineWorth: (text: string) => number,
  defining: ReadonlyMap<string, number>
): Place[] {
  const lines = new Map<string, Line & { passage: number; telling: number }>();
  const add = (kind: 'passage' | 'telling', { one, value }: Ranked): void => {
    let gap = 0;
    one.lines.forEach((raw, i) => {
      const text = raw.trim();
      const above = gap;
      gap = text ? 0 : gap + 1;
      if (!/[\p{L}\d]/u.test(text)) return;
      const at = one.line + i;
      const key = `${at} ${one.file}`;
      const line = lines.get(key) ?? {
        ...{ file: one.file, at, text: fitting(text, lineWorth), passage: 0, telling: 0 },
        speaks: lineWorth(text) > 0,
        gap: above,
        worth:
          lineWorth(text) + (SETTLES.test(text) ? SAYS_SOMETHING : 0) + (defining.get(key) ?? 0),
      };
      line[kind] = Math.max(line[kind], value);
      line.gap = Math.max(line.gap, above);
      lines.set(key, line);
    });
  };
  passages.forEach((one) => add('passage', one));
  telling.forEach((one) => add('telling', one));

  const left = new Set<Line>(
    [...lines.values()].map((line) => ({
      ...line,
      worth: line.worth + line.passage + TELLING_WORTH * line.telling,
    }))
  );
  const byWorth = [...left].sort((a, b) => b.worth - a.worth);
  const picked: Line[] = [];
  const texts = new Set<string>();
  const perFile = new Map<string, Set<number>>();
  // Lines that speak of the question; one already shown for another file is not repeated, but
  // what differs beside it still counts.
  const anchors = new Map<string, Set<number>>();
  let room = SHORT_CHARS;
  // Files still to be named: a few long answers must not push out where else to look.
  const owed = new Set(files.named);
  const owedBut = (shown: string): number =>
    [...owed].reduce(
      (sum, file) => sum + (file === shown ? 0 : file.length + FILE_CHARS + NAMED_CHARS),
      0
    );
  let top = 0;
  while (left.size > 0) {
    let next: Line | undefined;
    let nextWorth = -1;
    for (const line of left) {
      const beside = perFile.get(line.file);
      const joins = beside?.has(line.at - 1) || beside?.has(line.at + 1);
      const near = [-2, -1, 1, 2].some((step) => anchors.get(line.file)?.has(line.at + step));
      // The words around a line that answers may complete it; further off they are filler.
      if (!line.speaks && !near && picked.length > 0) continue;
      const worth = line.worth + (joins ? NEXT_TO_SHOWN : 0) + (beside ? SAME_FILE : 0);
      if (worth > nextWorth) [next, nextWorth] = [line, worth];
    }
    if (!next) break;
    left.delete(next);
    top ||= nextWorth;
    if (nextWorth < top * WORTH_SHOWING) break;
    const { file, at, text, speaks } = next;
    const beside = perFile.get(file);
    if (!beside && perFile.size >= files.max) continue;
    const joins = beside?.has(at - 1) || beside?.has(at + 1);
    const around = joins ? 0 : beside ? PLACE_CHARS : file.length + FILE_CHARS;
    const size = JSON.stringify(text).length + around;
    const fits = size <= room - owedBut(file) || picked.length === 0;
    if (!fits && !texts.has(text)) continue;
    if (speaks) anchors.set(file, (anchors.get(file) ?? new Set()).add(at));
    if (texts.has(text)) continue;
    room -= size;
    owed.delete(file);
    picked.push({ ...next, worth: nextWorth });
    texts.add(text);
    perFile.set(file, (beside ?? new Set()).add(at));
  }
  for (const file of owed) {
    const line = byWorth.find((one) => one.file === file);
    if (line && perFile.size < files.max)
      picked.push({ ...line, text: fitting(line.text, lineWorth, NAMED_CHARS) });
  }
  return joined(picked);
}

/** Lines with nothing but empty ones between them become one place; places stand in the order of their best line. */
function joined(picked: Line[]): Place[] {
  const rank = new Map(picked.map((line, i) => [line, i]));
  const places: Array<Place & { rank: number; end: number }> = [];
  const inOrder = [...picked].sort((a, b) =>
    a.file < b.file ? -1 : a.file > b.file ? 1 : a.at - b.at
  );
  for (const line of inOrder) {
    const last = places[places.length - 1];
    const own = rank.get(line) as number;
    if (last?.file === line.file && last.end === line.at - line.gap) {
      last.text += '\n'.repeat(line.gap + 1) + line.text;
      last.end = line.at + 1;
      last.rank = Math.min(last.rank, own);
      last.value = Math.max(last.value, line.worth);
    } else {
      const { file, at, text, worth } = line;
      places.push({ file, line: at, text, value: worth, rank: own, end: at + 1 });
    }
  }
  return places
    .sort((a, b) => a.rank - b.rank)
    .map(({ file, line, text, value }) => ({ file, line, text, value }));
}

/** A very long line is cut to the part that fits the question best, on word borders. */
function fitting(
  text: string,
  lineWorth: (text: string) => number,
  longest = LONGEST_LINE
): string {
  if (text.length <= longest) return text;
  const parts: string[] = [];
  for (let at = 0; at < text.length; at += longest / 2) {
    const from = at === 0 ? 0 : text.indexOf(' ', at) + 1 || at;
    const end = from + longest;
    const to = end < text.length ? Math.max(text.lastIndexOf(' ', end), from + 1) : text.length;
    parts.push(text.slice(from, to));
  }
  const worth = parts.map(lineWorth);
  return parts[worth.indexOf(Math.max(...worth))];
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

/** The words of the question that stand in no file at all, not even inside another word. */
export async function missingWords(
  rootDir: string,
  query: string,
  project: ProjectWords
): Promise<{ names: string[]; words: string[] }> {
  const missing = { names: [] as string[], words: [] as string[] };
  for (const { word, root, isName } of askedWords(query)) {
    const part = word.toLowerCase();
    if (!project.hasPart || project.holding(root) > 0) continue;
    if (project.hasPart(root) || project.hasPart(part)) continue;
    // What is left are files whose words are not all known.
    const files = project.filesNaming?.(word);
    if (!files || files.length > MAX_NAME_FILES) continue;
    const holds = async (file: string): Promise<boolean> => {
      const lines = await readProjectLines(rootDir, file);
      return lines.length === 0 || lines.some((line) => line.toLowerCase().includes(part));
    };
    if ((await Promise.all(files.map(holds))).includes(true)) continue;
    const list = isName ? missing.names : missing.words;
    if (!list.includes(word)) list.push(word);
  }
  return missing;
}

/** Whether these files hold too little text for missing words to mean anything. */
export async function tooLittleToJudge(rootDir: string, files: string[]): Promise<boolean> {
  const texts = areTexts(files);
  const read = await Promise.all(files.map(async (file) => cutFile(rootDir, file, texts)));
  return read.flatMap(({ blocks }) => blocks).length < ENOUGH_PASSAGES;
}

interface CutFile {
  file: string;
  asText: boolean;
  /** Whose word endings its words were read with. */
  language: Language | undefined;
  blocks: Unit[];
  telling: Unit[];
  /** In how many of them each word stands. */
  inBlocks: Map<string, number>;
  inTelling: Map<string, number>;
  lines: readonly string[];
  /** The names it defines, and the words they are made of. */
  defines: Set<string>;
  definesOf: Set<string>;
}

/** Cutting files into words is most of the work of a question, and the same for every question. */
const cut = new WeakMap<readonly string[], CutFile>();

async function cutFile(
  rootDir: string,
  file: string,
  asText: boolean,
  language?: Language
): Promise<CutFile> {
  const lines = await readProjectLines(rootDir, file);
  const before = cut.get(lines);
  if (before?.file === file && before.asText === asText && before.language === language)
    return before;
  const blocks = cutBlocks(file, lines, asText).map(({ line, text, under = '' }) =>
    unit(file, line, text, under, language)
  );
  const telling = tellingLines(file, lines).map(({ line, text, says }) =>
    unit(file, line, text, says)
  );
  const inBlocks = countUnits(blocks);
  const defines = blocks.flatMap((one) => one.defines);
  const made = {
    ...{ file, asText, language, blocks, telling, inBlocks, inTelling: countUnits(telling) },
    lines,
    defines: new Set(defines.map(({ name }) => name)),
    definesOf: new Set(defines.flatMap(({ roots }) => roots)),
  };
  cut.set(lines, made);
  return made;
}

/** The question's subject as roots; a joined word these files do not hold counts by its parts. */
function subjectIn(language: Language | undefined, read: CutFile[]): (text: string) => string[] {
  if (!language) return subjectWords;
  const isKnown = (word: string): boolean => read.some(({ inBlocks }) => inBlocks.has(word));
  const all = new Set(read.flatMap(({ inBlocks }) => [...inBlocks.keys()]));
  const isPart = (part: string): boolean =>
    all.has(part) || [...all].some((word) => isJoinedFrom(language, word, part));
  return (text) => [
    ...new Set(
      carrying(language, text).flatMap((word) => {
        const parts = isKnown(word) ? [] : partsOf(language, word, isPart);
        // What no known word explains stays asked for, so it can be missed.
        return parts.join('').length + 1 >= word.length ? parts : [word, ...parts];
      })
    ),
  ];
}

/** These words, and the asked ones that the joined words among them are made of. */
function withParts(language: Language | undefined, words: string[], asked: string[]): string[] {
  if (!language) return words;
  return words.flatMap((word) => [
    word,
    ...asked.filter((part) => isJoinedFrom(language, word, part)),
  ]);
}

/** A file as this question reads it: a joined word holds the asked words it is made of. */
function withJoined(language: Language, file: CutFile, asked: string[]): CutFile {
  const joined = (one: Unit): Unit => {
    const parts = [...one.words.keys()].flatMap((word) =>
      asked.filter((part) => isJoinedFrom(language, word, part))
    );
    if (parts.length === 0) return one;
    const words = new Map(one.words);
    for (const part of parts) words.set(part, (words.get(part) ?? 0) + 1);
    return { ...one, words };
  };
  const blocks = file.blocks.map(joined);
  const telling = file.telling.map(joined);
  return { ...file, blocks, telling, inBlocks: countUnits(blocks), inTelling: countUnits(telling) };
}

function unit(file: string, line: number, text: string, more: string, language?: Language): Unit {
  const all = rootsIn(language, `${text} ${more} ${file}`);
  const words = new Map<string, number>();
  for (const word of all) words.set(word, (words.get(word) ?? 0) + 1);
  const lines = text.split('\n');
  const defines = lines.flatMap((one, i) => {
    const name = definedName(file, one);
    return name ? [{ name, roots: [...new Set(wordRoots(name))], line: line + i }] : [];
  });
  return { file, line, lines, words, size: all.length, defines };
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

/** The sections that fit best by words, in the order that words and meaning give together. */
function byMeaning(short: Ranked[], close: number[]): Ranked[] {
  const mean = close.reduce((sum, value) => sum + value, 0) / close.length;
  const spread = Math.sqrt(close.reduce((sum, v) => sum + (v - mean) ** 2, 0) / close.length);
  return short.map(({ one, value }, i) => ({
    one,
    value: Math.max(LEAST_VALUE, value + (MEANING_SHARE * (close[i] - mean)) / (spread || 1)),
  }));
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
  files: CutFile[],
  units: number,
  counts: (word: string) => number
): Map<string, number> {
  const wanted = new Map(asked.map((word) => [word, 1]));
  for (const word of asked) {
    const own = counts(word);
    if (own === 0 || own > units * 0.2) continue;
    const near = new Map<string, number>();
    for (const { blocks, inBlocks } of files) {
      if (!inBlocks.has(word)) continue;
      for (const { words } of blocks)
        if (words.has(word))
          for (const other of words.keys()) near.set(other, (near.get(other) ?? 0) + 1);
    }
    const strongest: Array<{ other: string; link: number }> = [];
    // Often seen together first. No later one can link closer than sqrt(n / own), because it
    // stands in at least n passages itself; so most words are never counted in every file.
    const closest = (n: number): boolean =>
      strongest.length === LINKS && Math.sqrt(n / own) <= strongest[LINKS - 1].link;
    const often: string[][] = [];
    for (const [other, n] of near) if (n >= 2) (often[n] ??= []).push(other);
    for (let n = often.length - 1; n >= 2; n--) {
      if (closest(n)) break;
      for (const other of often[n] ?? []) {
        if (other === word || FILLER.has(other)) continue;
        if (closest(n)) break;
        if (counts(other) >= units * 0.1) continue;
        strongest.push({ other, link: n / Math.sqrt(own * counts(other)) });
        strongest.sort((a, b) => b.link - a.link).splice(LINKS);
      }
    }
    for (const { other, link } of strongest)
      wanted.set(other, Math.max(wanted.get(other) ?? 0, LINK_SHARE * link));
  }
  return wanted;
}

/** BM25: rare words count most, repeats count less and less, long passages a little less. */
function fitter(
  wanted: Map<string, number>,
  counts: (word: string) => number,
  units: number,
  usual: number
): (inFile: Map<string, number>) => (unit: Unit) => number {
  const all = [...wanted].map(
    ([word, weight]) => [word, weight * Math.log(1 + units / (1 + counts(word)))] as const
  );
  // Words that a file never uses are not looked for in each of its passages.
  return (inFile) => {
    const worth = all.filter(([word]) => inFile.has(word));
    return ({ words, size }) => {
      let sum = 0;
      for (const [word, value] of worth) {
        const n = words.get(word);
        if (n) sum += (value * n * 2.2) / (n + 1.2 * (0.4 + (0.6 * size) / usual)) / 1.4;
      }
      return sum;
    };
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
