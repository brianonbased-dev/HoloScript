/**
 * Picks the files worth reading for a question: those that hold most of its subject,
 * rare words counting most. Each word counts once per file, so a long file gains
 * nothing by repeating itself, and it is held back a little for its length. A file that
 * defines what the question names counts for more, and a page in several languages is one page.
 */
import { distinctWords, QUESTION_FILLER, splitCase, wordRoots, WordTable } from './HybridRetrieval';
import type { ProjectWords } from './is-it-here';
import type { FileFingerprint } from './SearchIndex';
import { mayBeCutShort } from './text-chunks';
import type { ExternalSymbolDefinition } from './types';

export interface PickedFile {
  /** Position of the entry that stands for the file */
  entry: number;
  /** Share of the best possible match, 0 to 1 */
  score: number;
  /** Files that hold exactly the same */
  alsoIn?: string[];
}

interface Known {
  entry: number;
  file: string;
  language: string;
  roots: Set<string>;
  inPath: Set<string>;
  /** Of a text file, to tell copies; a code file needs its fingerprint for that. */
  text: string;
  /** How much of it is known: its words, so many passages, or only its path. */
  hasWords: boolean;
  passages: number;
  /** What it defines. */
  names: Set<string>;
  /** The same for a page and its translations; otherwise its own path. */
  page: string;
}

/** What a word in the path adds, next to one in the file. */
const PATH_SHARE = 0.5;
/** What a definition adds whose name is made of words of the question. */
const NAME_SHARE = 0.5;
/** BM25's two settings, at their usual values. */
const K1 = 1.2;
const B = 0.6;
const BEST_WORD = 1 + K1;

export class FilePicker {
  private readonly files: Known[] = [];
  private readonly holders = new Map<string, number[]>();
  private readonly definers = new Map<string, number[]>();
  private readonly pagesHolding = new Map<string, number>();
  /** The names of two words or more, by each of their words. */
  private readonly namesWith = new Map<string, Array<{ roots: string[]; files: number[] }>>();
  private readonly usual: number;

  constructor(symbols: ExternalSymbolDefinition[]) {
    const byPath = new Map<string, Known>();
    const table = new WordTable(wordRoots);
    let last: Known | undefined;
    symbols.forEach((symbol, entry) => {
      let known = byPath.get(symbol.filePath);
      if (!known) {
        known = {
          entry,
          file: symbol.filePath,
          language: symbol.language,
          roots: new Set(),
          inPath: new Set(wordRoots(symbol.filePath)),
          text: '',
          hasWords: false,
          passages: 0,
          names: new Set(),
          page: symbol.filePath,
        };
        byPath.set(symbol.filePath, known);
        this.files.push(known);
      }
      if (!symbol.words && !symbol.text) known.names.add(symbol.name);
      if (symbol.words) {
        known.entry = entry;
        known.hasWords = true;
      }
      if (symbol.text) {
        known.text += `${symbol.text}\n`;
        known.passages++;
      }
      // The passages of a file follow each other, so a word is only new to it once.
      if (known !== last) table.startOver();
      last = known;
      for (const root of table.read(symbol.words ?? symbol.text ?? symbol.name))
        known.roots.add(table.words[root]);
    });
    joinTranslations(this.files);
    const addTo = <T>(all: Map<string, T[]>, key: string, one: T): void => {
      const known = all.get(key);
      if (known) known.push(one);
      else all.set(key, [one]);
    };
    this.files.forEach(({ roots, inPath, names }, at) => {
      for (const root of new Set([...roots, ...inPath])) addTo(this.holders, root, at);
      for (const name of names) addTo(this.definers, name, at);
    });
    for (const [name, files] of this.definers) {
      const roots = [...new Set(wordRoots(name))];
      if (roots.length > 1) for (const root of roots) addTo(this.namesWith, root, { roots, files });
    }
    const words = this.files.reduce((sum, { roots }) => sum + roots.size, 0);
    this.usual = words / Math.max(1, this.files.length) || 1;
  }

  /** How many files there are, and how many of them hold a word. */
  words(): ProjectWords {
    return {
      files: this.files.length,
      holding: (word) => this.holding(word),
      filesNaming: (name) => this.naming(name),
      hasPart: (part) => [...this.holders.keys()].some((word) => word.includes(part)),
    };
  }

  /** Pages that hold a word: a translated page says nothing about how rare the word is. */
  private holding(word: string): number {
    let pages = this.pagesHolding.get(word);
    if (pages === undefined) {
      pages = new Set(this.holders.get(word)?.map((at) => this.files[at].page)).size;
      this.pagesHolding.set(word, pages);
    }
    return pages;
  }

  private rarity(holding: number): number {
    return Math.log(1 + this.files.length / (1 + holding));
  }

  private naming(name: string): string[] {
    // Words of code are kept without their plural s, words of text as they are.
    const at = (word: string): number[] =>
      [...new Set([...wordRoots(word), ...wordRoots(distinctWords(word))])].flatMap((root) =>
        [...this.holders].flatMap(([known, files]) => (known.includes(root) ? files : []))
      );
    const words = splitCase(name).split(/[^\p{L}\p{M}\p{N}]+/u);
    // Numbers, single letters and very long words are not kept, so they rule no file out.
    const [first, ...others] = words.filter(distinctWords).map((word) => new Set(at(word)));
    const inAll = [...(first ?? this.files.keys())].filter((file) =>
      others.every((files) => files.has(file))
    );
    const unread = this.files.flatMap((known, file) =>
      known.hasWords || (known.passages > 0 && !mayBeCutShort(known.file, known.passages))
        ? []
        : [file]
    );
    return [...new Set([...inAll, ...at(words.join('')), ...unread])].map(
      (file) => this.files[file].file
    );
  }

  pick(
    query: string,
    max: number,
    filters: { language?: string; file?: string } = {},
    fingerprint?: FileFingerprint
  ): PickedFile[] {
    const scores = new Map<number, number>();
    let most = 0;
    const asked = subjectWords(query);
    for (const word of asked) {
      const holders = this.holders.get(word) ?? [];
      const rare = this.rarity(this.holding(word));
      most += rare * (BEST_WORD + PATH_SHARE);
      for (const at of holders) {
        const { roots, inPath } = this.files[at];
        const long = 1 - B + (B * roots.size) / this.usual;
        const inside = roots.has(word) ? BEST_WORD / (1 + K1 * long) : 0;
        const gain = rare * (inside + (inPath.has(word) ? PATH_SHARE : 0));
        scores.set(at, (scores.get(at) ?? 0) + gain);
      }
    }
    this.addDefinitions(scores, query, asked);
    const pages = this.bestOfPages(scores, asked);
    const picked: PickedFile[] = [];
    const byText = new Map<string, PickedFile>();
    // Of equal files, such as copies, the one nearest the top folder comes first.
    const ranked = [...scores].sort(
      ([a, x], [b, y]) => y - x || this.files[a].file.length - this.files[b].file.length || a - b
    );
    for (const [at, score] of ranked) {
      const { entry, file, language, text } = this.files[at];
      if (filters.language && language !== filters.language) continue;
      if (filters.file && !file.includes(filters.file)) continue;
      if ((pages.get(this.files[at].page) ?? at) !== at) continue;
      const same = text || fingerprint?.(file);
      const first = same ? byText.get(same) : undefined;
      if (first) (first.alsoIn ??= []).push(file);
      if (first || picked.length === max) continue;
      const one: PickedFile = { entry, score: score / most };
      picked.push(one);
      if (same) byText.set(same, one);
    }
    return picked;
  }

  private addDefinitions(scores: Map<number, number>, query: string, asked: string[]): void {
    for (const name of askedNames(query)) {
      const files = this.definers.get(name) ?? [];
      const gain = BEST_WORD * this.rarity(files.length);
      for (const at of files) scores.set(at, (scores.get(at) ?? 0) + gain);
    }
    const rare = new Map(asked.map((word) => [word, this.rarity(this.holding(word))]));
    const tops = new Map<number, number>();
    for (const name of new Set(asked.flatMap((word) => this.namesWith.get(word) ?? []))) {
      const value = spelledOut(name.roots, rare);
      if (value > 0) for (const at of name.files) tops.set(at, Math.max(tops.get(at) ?? 0, value));
    }
    for (const [at, top] of tops) {
      const score = scores.get(at);
      if (score !== undefined) scores.set(at, score + NAME_SHARE * BEST_WORD * top);
    }
  }

  /** Of a page and its translations, the one that holds most of the question; the English one if equal. */
  private bestOfPages(scores: Map<number, number>, asked: string[]): Map<string, number> {
    const pages = new Map<string, number>();
    const fits = (at: number): number =>
      asked.filter((word) => this.files[at].roots.has(word)).length +
      (ENGLISH.test(this.files[at].file) ? 0.5 : 0);
    for (const at of scores.keys()) {
      const { page, file } = this.files[at];
      const first = pages.get(page);
      if (page !== file && (first === undefined || fits(at) > fits(first))) pages.set(page, at);
    }
    return pages;
  }
}

/** How much of the question a name spells out: at least two words, less for every other one in it. */
export function spelledOut(roots: string[], worth: ReadonlyMap<string, number>): number {
  let shared = 0;
  let sum = 0;
  for (const root of roots) {
    const value = worth.get(root);
    if (value === undefined) continue;
    shared++;
    sum += value;
  }
  return shared < 2 ? 0 : (sum * shared) / roots.length;
}

/** `UploadFile`, `auto_error`: written as only code writes a word. */
export const isCodeName = (word: string): boolean =>
  /[a-z\d][A-Z]|[a-zA-Z]_|[A-Z]{2,}[a-z]/.test(word) && !/^[A-Z]{2,}s$/.test(word);

/** The words of a question that may be names in the code; a capital inside a sentence is enough. */
export function askedNames(query: string): string[] {
  const words = query.match(/[A-Za-z_$][\w$]*/g) ?? [];
  return [
    ...new Set(
      words.filter((word, i) => isCodeName(word) || (i > 0 && /^[A-Z][a-z]{2}/.test(word)))
    ),
  ];
}

const LANGUAGE = /^[a-z]{2}(?:[-_][a-z]{2,4})?$/i;
const ENGLISH = /(?:^|\/)en(?:[-_][a-z]{2})?\//i;
/** Paths that differ in nothing but one folder named after a language hold one page. */
function joinTranslations(files: Known[]): void {
  const byShape = new Map<string, Known[]>();
  for (const known of files) {
    const folders = known.file.split('/');
    const at = folders.findIndex((name, i) => i < folders.length - 1 && LANGUAGE.test(name));
    // Two code files in folders like `db` and `ui` are not one page.
    if (at < 0 || known.names.size > 0) continue;
    folders[at] = '*';
    const shape = folders.join('/');
    byShape.set(shape, [...(byShape.get(shape) ?? []), known]);
  }
  for (const [shape, pages] of byShape)
    if (pages.length > 1) for (const known of pages) known.page = shape;
}

/** The question without the words that say what kind of answer is wanted, or carry nothing at all. */
export function subjectWords(query: string): string[] {
  return [...new Set(wordRoots(query))].filter((word) => !FILLER.has(word));
}

export const FILLER = new Set(
  [
    ...QUESTION_FILLER,
    'your their them i me my get gets use used happen library project',
    'long many much big often take',
  ].flatMap(wordRoots)
);
