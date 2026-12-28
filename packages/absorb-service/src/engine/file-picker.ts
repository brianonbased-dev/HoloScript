/**
 * Picks the files worth reading for a question: those that hold most of its subject,
 * rare words counting most. Each word counts once per file, so a long file gains
 * nothing by repeating itself, and it is held back a little for its length.
 */
import { distinctWords, QUESTION_FILLER, splitCase, wordRoots } from './HybridRetrieval';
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
}

/** What a word in the path adds, next to one in the file. */
const PATH_SHARE = 0.5;
/** BM25's two settings, at their usual values. */
const K1 = 1.2;
const B = 0.6;
const BEST_WORD = 1 + K1;

export class FilePicker {
  private readonly files: Known[] = [];
  private readonly holders = new Map<string, number[]>();
  private readonly usual: number;

  constructor(symbols: ExternalSymbolDefinition[]) {
    const byPath = new Map<string, Known>();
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
        };
        byPath.set(symbol.filePath, known);
        this.files.push(known);
      }
      if (symbol.words) {
        known.entry = entry;
        known.hasWords = true;
      }
      if (symbol.text) {
        known.text += `${symbol.text}\n`;
        known.passages++;
      }
      for (const root of wordRoots(symbol.words ?? symbol.text ?? symbol.name))
        known.roots.add(root);
    });
    this.files.forEach(({ roots, inPath }, at) => {
      for (const root of new Set([...roots, ...inPath])) {
        const holders = this.holders.get(root);
        if (holders) holders.push(at);
        else this.holders.set(root, [at]);
      }
    });
    const words = this.files.reduce((sum, { roots }) => sum + roots.size, 0);
    this.usual = words / Math.max(1, this.files.length) || 1;
  }

  /** How many files there are, and how many of them hold a word. */
  words(): ProjectWords {
    return {
      files: this.files.length,
      holding: (word) => this.holders.get(word)?.length ?? 0,
      filesNaming: (name) => this.naming(name),
    };
  }

  private naming(name: string): string[] {
    // Words of code are kept without their plural s, words of text as they are.
    const at = (word: string): number[] =>
      [...new Set([...wordRoots(word), ...wordRoots(distinctWords(word))])].flatMap(
        (root) => this.holders.get(root) ?? []
      );
    const words = splitCase(name).split(/[^a-z\d]+/);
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
    for (const word of subjectWords(query)) {
      const holders = this.holders.get(word) ?? [];
      const rare = Math.log(1 + this.files.length / (1 + holders.length));
      most += rare * (BEST_WORD + PATH_SHARE);
      for (const at of holders) {
        const { roots, inPath } = this.files[at];
        const long = 1 - B + (B * roots.size) / this.usual;
        const inside = roots.has(word) ? BEST_WORD / (1 + K1 * long) : 0;
        const gain = rare * (inside + (inPath.has(word) ? PATH_SHARE : 0));
        scores.set(at, (scores.get(at) ?? 0) + gain);
      }
    }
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
      const same = text || fingerprint?.(file);
      const first = same ? byText.get(same) : undefined;
      if (first) first.alsoIn = [...(first.alsoIn ?? []), file];
      if (first || picked.length === max) continue;
      const one: PickedFile = { entry, score: score / most };
      picked.push(one);
      if (same) byText.set(same, one);
    }
    return picked;
  }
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
