import type { ExternalSymbolDefinition } from './types';

export type HybridMatchKind = 'exact-name' | 'lexical' | 'semantic';

export interface LexicalMatchScore {
  score: number;
  exactMatch: boolean;
  matchKind: HybridMatchKind;
}

export interface LexicalQuery {
  tokens: string[];
  tokenSet: Set<string>;
}

export interface LexicalDocument {
  nameTokens: string[];
  nameTokenSet: Set<string>;
  fileStemTokens: string[];
  pathTokenSet: Set<string>;
  textTokenSet: Set<string>;
}

export interface HybridLexicalEntry {
  symbol: ExternalSymbolDefinition;
  text?: string;
}

/**
 * Compact inverted lexical index.
 *
 * Query-time tokenization must not walk every symbol: production graphs can
 * contain hundreds of thousands of entries. Postings keep lookup proportional
 * to the query terms and matching candidates while the vector side remains the
 * only full-index pass.
 */
export class HybridLexicalIndex {
  private readonly namePostings = new Map<string, number[]>();
  private readonly stemPostings = new Map<string, number[]>();
  private readonly pathPostings = new Map<string, number[]>();
  private readonly exactPhrases = new Map<string, number[]>();
  /** Words inside text passages and code files, by entry. */
  private readonly bodyPostings = new Map<string, number[]>();
  private passageCount = 0;
  /** How many distinct words each code file holds, by entry. */
  private readonly wordCounts = new Map<number, number>();
  private readonly wordsByFile = new Map<string, string>();
  /** How many entries hold each word in their own text: name, path, signature, comment, passage. */
  private readonly entriesWithWord = new Map<string, number>();
  private readonly entryCount: number;
  private readonly nameTokenCounts: Uint16Array;
  private readonly stemTokenCounts: Uint16Array;

  constructor(entries: HybridLexicalEntry[]) {
    this.entryCount = entries.length;
    this.nameTokenCounts = new Uint16Array(entries.length);
    this.stemTokenCounts = new Uint16Array(entries.length);

    const table = new WordTable(bodyTokens);
    const holding: number[][] = [];
    const counts: number[] = [];
    const post = (words: number[], index: number): void => {
      for (const word of words) (holding[word] ??= []).push(index);
    };
    // A long document is many entries with one path, so each path is taken apart once.
    const pathWords = new Map<string, { stem: string[]; path: string[] }>();
    for (let index = 0; index < entries.length; index++) {
      const { symbol } = entries[index];
      const { owner, name, filePath, signature, docComment, text, words } = symbol;
      let file = pathWords.get(filePath);
      if (!file) {
        file = {
          stem: uniqueTokens(tokenize(fileStem(filePath))),
          path: uniqueTokens(tokenize(filePath)),
        };
        pathWords.set(filePath, file);
      }
      const nameTokens = uniqueTokens(tokenize(owner ? `${owner} ${name}` : name));

      this.nameTokenCounts[index] = Math.min(nameTokens.length, 0xffff);
      this.stemTokenCounts[index] = Math.min(file.stem.length, 0xffff);
      addPostings(this.namePostings, nameTokens, index);
      addPostings(this.stemPostings, file.stem, index);
      addPostings(this.pathPostings, file.path, index);
      addPhrase(this.exactPhrases, nameTokens, index);
      addPhrase(this.exactPhrases, file.stem, index);

      // The same words as `ownWords`, and on the way the ones inside the passage.
      table.startOver();
      const own: number[] = [];
      if (text) {
        this.passageCount += 1;
        post(table.read(text, own), index);
      }
      for (const part of [owner, name, filePath, signature, docComment])
        if (part) table.read(part, own);
      if (words) {
        const list = words.split(' ');
        this.passageCount += 1;
        this.wordCounts.set(index, list.length);
        this.wordsByFile.set(filePath, words);
        post(
          list.map((word) => table.numberOf(word, own)),
          index
        );
      }
      for (const word of own) counts[word] = (counts[word] ?? 0) + 1;
    }
    table.words.forEach((word, at) => {
      if (holding[at]) this.bodyPostings.set(word, holding[at]);
      if (counts[at]) this.entriesWithWord.set(word, counts[at]);
    });
  }

  /** How well a text covers the question's words, 0 to 1; rare words count for more. */
  passageScorer(queryText: string): (text: string) => number {
    return coverageScorer(this.bodyWeights(queryText));
  }

  /**
   * How much of the question a result really speaks to, 0 to 1. Rare words count
   * for more, and a word found nowhere in the project counts most: it is the
   * sign that the project does not hold the answer.
   *
   * Null for a question that cannot be judged this way: in a long one even the
   * right result shares only a word or two.
   */
  relevanceScorer(queryText: string): ((symbol: ExternalSymbolDefinition) => number) | null {
    const weights = weighWords(
      queryText,
      (word) => this.entriesWithWord.get(word) ?? 0,
      this.entryCount
    );
    if (weights.size === 0 || weights.size > MAX_JUDGED_WORDS) return null;
    return (symbol) => {
      const own = ownWords(symbol);
      // A result in a code file shows lines of that file, so its words count too.
      const file = symbol.text ? undefined : this.wordsByFile.get(symbol.filePath);
      for (const word of file?.split(' ') ?? []) own.add(word);
      let score = 0;
      for (const [word, weight] of weights) if (own.has(word)) score += weight;
      return score;
    };
  }

  private bodyWeights(queryText: string): Map<string, number> {
    return weighWords(
      queryText,
      (word) => this.bodyPostings.get(word)?.length ?? 0,
      this.passageCount
    );
  }

  private collectBodyScores(queryText: string): Map<number, number> {
    const scores = new Map<number, number>();
    if (this.passageCount === 0) return scores;
    for (const [word, weight] of this.bodyWeights(queryText))
      for (const index of this.bodyPostings.get(word) ?? [])
        scores.set(index, (scores.get(index) ?? 0) + weight);
    return scores;
  }

  score(queryText: string): Map<number, LexicalMatchScore> {
    const query = createLexicalQuery(queryText);
    if (query.tokens.length === 0) return new Map();

    const uniqueQueryTokens = Array.from(query.tokenSet);
    const nameMatches = collectMatches(uniqueQueryTokens, this.namePostings);
    const stemMatches = collectMatches(uniqueQueryTokens, this.stemPostings);
    const pathMatches = collectMatches(uniqueQueryTokens, this.pathPostings);
    const exactMatches = this.collectExactMatches(query.tokens);
    const bodyScores = this.collectBodyScores(queryText);
    const candidates = new Set<number>([
      ...bodyScores.keys(),
      ...nameMatches.keys(),
      ...stemMatches.keys(),
      ...pathMatches.keys(),
      ...exactMatches.keys(),
    ]);
    const scores = new Map<number, LexicalMatchScore>();

    for (const index of candidates) {
      const nameMatched = nameMatches.get(index) ?? 0;
      const stemMatched = stemMatches.get(index) ?? 0;
      const pathMatched = pathMatches.get(index) ?? 0;
      const exactEvidence = exactMatches.get(index);
      const exactMatch = Boolean(exactEvidence);
      const nameCount = this.nameTokenCounts[index] || 1;
      const stemCount = this.stemTokenCounts[index] || 1;
      const queryCount = uniqueQueryTokens.length;
      const exactIntent = exactEvidence
        ? 1 - (exactEvidence.start / Math.max(1, query.tokens.length - 1)) * 0.5
        : 0;
      const nameScore =
        0.65 * (nameMatched / nameCount) + 0.25 * (nameMatched / queryCount) + 0.1 * exactIntent;
      const fileScore =
        0.65 * (stemMatched / stemCount) + 0.25 * (pathMatched / queryCount) + 0.1 * exactIntent;
      const titleScore = Math.min(1, Math.max(nameScore, fileScore));
      // Either kind of evidence is enough, and both together beat one alone.
      // A long file holds many words by chance, so the same match there says less.
      const longFile = 1 + (this.wordCounts.get(index) ?? 0) / LONG_FILE_WORDS;
      const bodyScore = (bodyScores.get(index) ?? 0) / longFile;
      const score = roundScore(titleScore + (1 - titleScore) * bodyScore);
      scores.set(index, {
        score,
        exactMatch,
        matchKind: exactMatch ? 'exact-name' : score > 0 ? 'lexical' : 'semantic',
      });
    }

    return scores;
  }

  private collectExactMatches(
    queryTokens: string[]
  ): Map<number, { start: number; length: number }> {
    const matches = new Map<number, { start: number; length: number }>();
    const minimumLength = queryTokens.length === 1 ? 1 : 2;
    for (let start = 0; start < queryTokens.length; start++) {
      for (let end = start + minimumLength; end <= queryTokens.length; end++) {
        const postings = this.exactPhrases.get(queryTokens.slice(start, end).join(' '));
        if (!postings) continue;
        const evidence = { start, length: end - start };
        for (const index of postings) {
          const previous = matches.get(index);
          if (
            !previous ||
            evidence.start < previous.start ||
            (evidence.start === previous.start && evidence.length > previous.length)
          ) {
            matches.set(index, evidence);
          }
        }
      }
    }
    return matches;
  }
}

const MAX_JUDGED_WORDS = 8;
/** With this many distinct words, a match in a code file counts half. */
const LONG_FILE_WORDS = 1000;
/** Longer ones are hashes and encoded data. */
const MAX_WORD_CHARS = 40;

/** How far matching words can lift a result above its vector score. */
const NAME_LIFT = 0.45;
/** Higher: in a passage the words are the content, not only a label. */
const PASSAGE_LIFT = 0.7;

/** Words that shape a question but say nothing about its subject. */
const QUESTION_WORDS = new Set(
  (
    'how what when where which who why do does did is are was were be been can could should ' +
    'will would may must has have had if it its we you they there these those any about not no'
  ).split(' ')
);

/** Body words match across a plain plural: "refund" finds "refunds". */
function bodyTokens(text: string): string[] {
  return tokenize(text).map(withoutPlural);
}

function withoutPlural(word: string): string {
  return word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
}

/**
 * The distinct words of very many texts, as numbers. Texts share most of their words, so each
 * written form is taken apart once and looked up by its letters after that, without making a
 * string of it. That is what makes the first search in a big collection quick.
 */
export class WordTable {
  /** Each word by its number. */
  readonly words: string[] = [];
  private readonly numbers = new Map<string, number>();
  /** The words of the few pieces that hold more or less than one. */
  private readonly several: number[][] = [];
  /**
   * What each piece holds, found by two hashes of its letters: both hashes, then its word plus
   * one, or its place in `several` as minus that plus one. The letters themselves are not kept:
   * the hashes are 64 bits together, far more than the words of any collection can fill.
   */
  private slots = new Int32Array(1 << 14);
  private filled = 0;
  private readonly lastSeenIn: number[] = [];
  private group = 0;

  /** `split` takes one text apart. No word of it may reach across an ASCII sign or a space. */
  constructor(private readonly split: (text: string) => string[]) {}

  /** From here on, every word counts as new again. */
  startOver(): void {
    this.group++;
  }

  /** The words of a text that were not read since `startOver`, in order. */
  read(text: string, found: number[] = []): number[] {
    let from = -1;
    let one = 0;
    let two = 0;
    const end = text.length;
    for (let at = 0; at <= end; at++) {
      const code = at < end ? text.charCodeAt(at) : 32;
      const inWord =
        code > 127 ||
        (code > 96 && code < 123) ||
        (code > 64 && code < 91) ||
        (code > 47 && code < 58);
      if (inWord) {
        if (from < 0) {
          from = at;
          one = 0;
          two = 0;
        }
        one = (Math.imul(one, 31) + code) | 0;
        two = Math.imul(two ^ code, 0x01000193);
      } else if (from >= 0) {
        const held = this.heldBy(text, from, at, one, two);
        if (held > 0) this.note(held - 1, found);
        else for (const word of this.several[-held - 1]) this.note(word, found);
        from = -1;
      }
    }
    return found;
  }

  /** The number of one word, taken as it is. */
  numberOf(word: string, found: number[]): number {
    const number = this.keep(word);
    this.note(number, found);
    return number;
  }

  private note(word: number, found: number[]): void {
    if (this.lastSeenIn[word] === this.group) return;
    this.lastSeenIn[word] = this.group;
    found.push(word);
  }

  private heldBy(text: string, from: number, to: number, one: number, two: number): number {
    const { slots } = this;
    let slot = this.slotFor(one, two);
    for (; slots[slot + 2] !== 0; slot = (slot + 4) & (slots.length - 1))
      if (slots[slot] === one && slots[slot + 1] === two) return slots[slot + 2];
    const words = this.number(text.slice(from, to));
    const held = words.length === 1 ? words[0] + 1 : -this.several.push(words);
    slots[slot] = one;
    slots[slot + 1] = two;
    slots[slot + 2] = held;
    if (++this.filled * 8 > slots.length) this.grow();
    return held;
  }

  private slotFor(one: number, two: number): number {
    return (Math.imul(one ^ (two >>> 7), 0x9e3779b1) >>> 6) & (this.slots.length - 4);
  }

  /** Twice the room, so that it stays at most half full. */
  private grow(): void {
    const before = this.slots;
    this.slots = new Int32Array(before.length * 2);
    for (let old = 0; old < before.length; old += 4) {
      if (before[old + 2] === 0) continue;
      let slot = this.slotFor(before[old], before[old + 1]);
      while (this.slots[slot + 2] !== 0) slot = (slot + 4) & (this.slots.length - 1);
      this.slots.set(before.subarray(old, old + 4), slot);
    }
  }

  private number(piece: string): number[] {
    return this.split(piece).map((word) => this.keep(word));
  }

  private keep(word: string): number {
    let number = this.numbers.get(word);
    if (number === undefined) {
      number = this.words.push(word) - 1;
      this.numbers.set(word, number);
      this.lastSeenIn.push(-1);
    }
    return number;
  }
}

/** The question's words, each with its share of the question's meaning; shares add up to 1. */
function weighWords(
  queryText: string,
  countWith: (word: string) => number,
  total: number
): Map<string, number> {
  const words = uniqueTokens(
    bodyTokens(queryText).filter((word) => !QUERY_STOP_WORDS.has(word) && !QUESTION_WORDS.has(word))
  );
  const rarity = words.map((word) => Math.log(1 + total / (1 + countWith(word))));
  const sum = rarity.reduce((all, value) => all + value, 0);
  return new Map(words.map((word, i) => [word, sum > 0 ? rarity[i] / sum : 0]));
}

/**
 * Scores the lines of one file. Rarity is counted among those lines, so a word the
 * file repeats everywhere does not decide which lines show; words of its own path
 * count for nothing, because the result already names it.
 */
export function scoreLines(queryText: string, lines: readonly string[], known: string): number[] {
  const wanted = weighWords(queryText, () => 0, 1);
  const skip = new Set(bodyTokens(known).map(wordRoot));
  const roots = new Set([...wanted.keys()].map(wordRoot).filter((root) => !skip.has(root)));
  const found = lines.map((line) => {
    // Splitting a line into words is the slow part, and most lines hold none of them.
    const lower = line.toLowerCase();
    if (![...roots].some((root) => lower.includes(root))) return [];
    const words = new Set(bodyTokens(line).map(wordRoot));
    return [...roots].filter((root) => words.has(root));
  });
  const counts = new Map<string, number>();
  for (const words of found)
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return found.map((words) =>
    words.reduce((sum, word) => sum + Math.log(1 + lines.length / (counts.get(word) ?? 1)), 0)
  );
}

/** How much of the question's meaning each block's words cover, 0 to 1. Rare words weigh most. */
export function scoreBlocks(queryText: string, blocks: string[]): number[] {
  const roots = new Set([...weighWords(queryText, () => 0, 1).keys()].map(wordRoot));
  const found = blocks.map((text) => {
    const words = new Set(bodyTokens(text).map(wordRoot));
    return [...roots].filter((root) => words.has(root));
  });
  const counts = new Map<string, number>();
  for (const words of found)
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  const weight = (root: string): number =>
    Math.log(1 + blocks.length / (1 + (counts.get(root) ?? 0)));
  const all = [...roots].reduce((sum, root) => sum + weight(root), 0);
  return found.map((words) =>
    all > 0 ? words.reduce((sum, root) => sum + weight(root), 0) / all : 0
  );
}

/** "minting" and "mint", "retries" and "retry": enough to match, not a dictionary. */
function wordRoot(word: string): string {
  if (word.length < 5) return word;
  const root = word.replace(/(?:ations?|ings?|ies|ied|ed|er|es|s|e|y)$/, '');
  return root.length < 3 ? word : root.replace(/([b-df-hj-np-tv-z])\1$/, '$1');
}

/** A text's words as roots, in order and with repeats. */
export function wordRoots(text: string): string[] {
  return tokenize(text).map(wordRoot);
}

/** What a code file is about, kept small: each word once, without its place. */
export function distinctWords(text: string): string {
  return uniqueTokens(bodyTokens(text))
    .filter((word) => word.length <= MAX_WORD_CHARS && !/^\d+$/.test(word))
    .join(' ');
}

function coverageScorer(weights: Map<string, number>): (text: string) => number {
  return (text) => {
    const words = new Set(bodyTokens(text));
    let score = 0;
    for (const [word, weight] of weights) if (words.has(word)) score += weight;
    return score;
  };
}

function ownWords(symbol: ExternalSymbolDefinition): Set<string> {
  const { owner, name, filePath, signature, docComment, text, words } = symbol;
  const own = [owner, name, filePath, signature, docComment, text].filter(Boolean).join(' ');
  return new Set([...bodyTokens(own), ...(words?.split(' ') ?? [])]);
}

const QUERY_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'from',
  'in',
  'into',
  'is',
  'of',
  'on',
  'or',
  'that',
  'the',
  'this',
  'to',
  'uses',
  'using',
  'with',
]);

/** Words that carry nothing of a question's subject. */
export const QUESTION_FILLER = [...QUERY_STOP_WORDS, ...QUESTION_WORDS];

/**
 * Score the lexical side of HoloAbsorb hybrid retrieval.
 *
 * File stems and symbol names are deliberately stronger than body text. This
 * lets an agent asking for `safe-commit` retrieve a parser-light
 * `scripts/safe-commit.ps1` file node without turning every prose overlap into
 * an exact match.
 */
export function scoreLexicalMatch(
  query: string,
  symbol: ExternalSymbolDefinition,
  indexedText = ''
): LexicalMatchScore {
  return scoreLexicalDocument(
    createLexicalQuery(query),
    createLexicalDocument(symbol, indexedText)
  );
}

export function createLexicalQuery(query: string): LexicalQuery {
  const tokens = tokenize(query, true);
  return { tokens, tokenSet: new Set(tokens) };
}

export function createLexicalDocument(
  symbol: ExternalSymbolDefinition,
  indexedText = ''
): LexicalDocument {
  const nameTokens = tokenize(symbol.owner ? `${symbol.owner} ${symbol.name}` : symbol.name);
  const fileStemTokens = tokenize(fileStem(symbol.filePath));
  return {
    nameTokens,
    nameTokenSet: new Set(nameTokens),
    fileStemTokens,
    pathTokenSet: new Set(tokenize(symbol.filePath)),
    textTokenSet: new Set(tokenize(indexedText)),
  };
}

export function scoreLexicalDocument(
  query: LexicalQuery,
  document: LexicalDocument
): LexicalMatchScore {
  const queryTokens = query.tokens;
  if (queryTokens.length === 0) {
    return { score: 0, exactMatch: false, matchKind: 'semantic' };
  }

  const nameCoverage = candidateCoverage(document.nameTokens, query.tokenSet);
  const fileCoverage = candidateCoverage(document.fileStemTokens, query.tokenSet);
  const nameQueryCoverage = queryCoverage(queryTokens, document.nameTokenSet);
  const pathQueryCoverage = queryCoverage(queryTokens, document.pathTokenSet);
  const textQueryCoverage = queryCoverage(queryTokens, document.textTokenSet);

  const exactName = isExactCandidate(queryTokens, document.nameTokens);
  const exactFile = isExactCandidate(queryTokens, document.fileStemTokens);
  const exactMatch = exactName || exactFile;

  const nameScore =
    0.65 * nameCoverage +
    0.25 * nameQueryCoverage +
    0.1 * (containsSequence(queryTokens, document.nameTokens) ? 1 : 0);
  const fileScore =
    0.65 * fileCoverage +
    0.25 * pathQueryCoverage +
    0.1 * (containsSequence(queryTokens, document.fileStemTokens) ? 1 : 0);
  const contextScore = 0.55 * textQueryCoverage;
  const score = roundScore(Math.max(nameScore, fileScore, contextScore));

  return {
    score,
    exactMatch,
    matchKind: exactMatch ? 'exact-name' : score > 0 ? 'lexical' : 'semantic',
  };
}

/**
 * Probabilistic-OR-style fusion: lexical evidence can lift a vector result but
 * never lowers a good semantic match. Exact symbol/file names receive a stable
 * floor so downstream graph centrality cannot bury the user's named target.
 */
export function fuseHybridScore(
  vectorScore: number,
  lexicalScore: number,
  exactMatch: boolean,
  isPassage = false
): number {
  const boundedVector = clamp(vectorScore, 0, 1);
  const boundedLexical = clamp(lexicalScore, 0, 1);
  const lift = isPassage ? PASSAGE_LIFT : NAME_LIFT;
  let fused =
    boundedLexical > 0 ? boundedVector + (1 - boundedVector) * lift * boundedLexical : vectorScore;

  if (exactMatch) {
    fused = Math.max(fused, 0.99 + 0.01 * boundedLexical);
  }

  return roundScore(clamp(fused, -1, 1));
}

/** Letters that do not come apart into a plain one and its accent. */
const PLAIN: Record<string, string> = {
  ...{ ł: 'l', Ł: 'L', ø: 'o', Ø: 'O', đ: 'd', Đ: 'D', ı: 'i' },
  ...{ ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE' },
};
/** Written without spaces between words, so every two signs next to each other count as one. */
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}ー]+/gu;

/** Accents left out, as many people type: `soufflé` and `souffle` are one word. */
function withoutAccents(value: string): string {
  // Plain English needs none of this, and it is most of what is read.
  if (!/[^\x00-\x7f]/.test(value)) return value;
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[łŁøØđĐıßæÆœŒ]/g, (one) => PLAIN[one])
    .normalize('NFC');
}

const inPairs = (run: string): string => {
  const signs = [...run];
  return ` ${
    signs.length < 3
      ? run
      : signs
          .slice(1)
          .map((sign, i) => signs[i] + sign)
          .join(' ')
  } `;
};

/** `readHTMLFile` as `read html file`. */
export function splitCase(value: string): string {
  return withoutAccents(value)
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
}

function tokenize(value: string, removeStopWords = false): string[] {
  const normalized = splitCase(value)
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .replace(UNSPACED, inPairs)
    .trim();
  if (!normalized) return [];

  const tokens = normalized.split(/\s+/).filter((token) => token.length > 1 || token > '\u2e80');
  return removeStopWords ? tokens.filter((token) => !QUERY_STOP_WORDS.has(token)) : tokens;
}

function uniqueTokens(tokens: string[]): string[] {
  return Array.from(new Set(tokens));
}

function addPostings(target: Map<string, number[]>, tokens: string[], index: number): void {
  for (const token of tokens) {
    const postings = target.get(token);
    if (postings) postings.push(index);
    else target.set(token, [index]);
  }
}

function addPhrase(target: Map<string, number[]>, tokens: string[], index: number): void {
  if (tokens.length === 0) return;
  const phrase = tokens.join(' ');
  const postings = target.get(phrase);
  if (postings) postings.push(index);
  else target.set(phrase, [index]);
}

function collectMatches(
  queryTokens: string[],
  postingsByToken: Map<string, number[]>
): Map<number, number> {
  const matches = new Map<number, number>();
  for (const token of queryTokens) {
    const postings = postingsByToken.get(token);
    if (!postings) continue;
    for (const index of postings) {
      matches.set(index, (matches.get(index) ?? 0) + 1);
    }
  }
  return matches;
}

function fileStem(filePath: string): string {
  const basename = filePath.replace(/\\/g, '/').split('/').pop() ?? filePath;
  return basename.replace(/\.[^.]+$/, '');
}

function candidateCoverage(candidateTokens: string[], queryTokens: Set<string>): number {
  if (candidateTokens.length === 0) return 0;
  const matched = candidateTokens.filter((token) => queryTokens.has(token)).length;
  return matched / candidateTokens.length;
}

function queryCoverage(queryTokens: string[], candidateTokens: Set<string>): number {
  if (queryTokens.length === 0) return 0;
  const matched = queryTokens.filter((token) => candidateTokens.has(token)).length;
  return matched / queryTokens.length;
}

function isExactCandidate(queryTokens: string[], candidateTokens: string[]): boolean {
  if (candidateTokens.length === 0 || !containsSequence(queryTokens, candidateTokens)) {
    return false;
  }

  return candidateTokens.length > 1 || queryTokens.length === 1;
}

function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  outer: for (let start = 0; start <= haystack.length - needle.length; start++) {
    for (let offset = 0; offset < needle.length; offset++) {
      if (haystack[start + offset] !== needle[offset]) continue outer;
    }
    return true;
  }
  return false;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
}

function roundScore(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

/*
 * Other languages than English: which words carry nothing, which endings a word may have, and
 * which words are joined from others. A language not listed is searched by its plain words.
 */
export type Language = 'de' | 'nl' | 'fr' | 'es' | 'it' | 'pt';

/** The words a sentence is built with, those that ask, and those that only say "I" or "much". */
const SMALL_WORDS: Record<Language | 'en', string> = {
  en:
    'the a an and or of to in on for with is are was do does did what which who how when where why ' +
    'can could should will would my your our i we you it this that be have has if from at by not',
  de:
    'der die das den dem des ein eine einen einem einer eines und oder aber auch als wie wer was ' +
    'wann wo warum wieso weshalb wohin welche welcher welches welchen welchem wieviel viel viele ' +
    'vielen ich du er sie es wir ihr mich mir dich dir uns euch ihn ihm ihnen mein meine meinen ' +
    'meinem meiner meines dein deine sein seine seinen seinem seiner unser unsere kein keine ' +
    'keinen ist sind war waren bin bist wird werden wurde wurden habe hat haben hatte hatten kann ' +
    'können könnte darf dürfen durfte muss müssen musste soll sollen sollte will wollen möchte ' +
    'bekomme bekommt bekommen gibt geben machen macht passiert nicht nur noch schon mehr sehr so ' +
    'zu zum zur von vom für mit ohne bei beim bis auf an am im in ins aus nach vor über unter ' +
    'zwischen durch gegen um ab seit während wenn ob dass weil damit dabei dafür davor danach dann ' +
    'da hier man sich selbst nehmen lange lang hoch gilt gelten eigentlich mal bitte innerhalb mitten',
  nl:
    'de het een en of maar ook als hoe wie wat wanneer waar waarom welke welk hoeveel veel ik jij je ' +
    'u hij zij ze wij we mij me ons mijn jouw uw zijn haar geen niet is was waren ben bent word ' +
    'wordt worden werd heb hebt heeft hebben had kan kunnen mag mogen moet moeten zal zullen wil ' +
    'krijg krijgt krijgen gebeurt doen doet naar van voor met zonder bij tot op aan in uit na over ' +
    'onder tussen door tegen om te er dat dit die deze dan nog al zo lang lange',
  fr:
    'le la les un une des du de et ou mais aussi comme comment qui que quoi quand où pourquoi quel ' +
    'quelle quels quelles combien je tu il elle on nous vous ils elles me moi mon ma mes ton ta tes ' +
    'son sa ses notre nos votre vos leur leurs ce cet cette ces ne pas est sont était suis être ai a ' +
    'as ont avoir peux peut puis pouvoir dois doit faut faire fait au aux en dans sur sous avec sans ' +
    'pour par chez entre depuis pendant si y se plus très',
  es:
    'el la los las un una unos unas y o pero también como cómo quién qué que cuándo cuando dónde ' +
    'donde cuál cuáles cuánto cuánta cuántos cuántas porqué yo tú él ella nosotros ustedes me mi mis ' +
    'tu tus su sus nuestro nuestra no es son era soy ser está están estar hay he ha han haber puedo ' +
    'puede pueden debo debe deben tengo tiene tienen tener hacer hace del de al a en con sin por ' +
    'para entre desde hasta sobre si se lo le más muy',
  it:
    'il lo la i gli le un uno una e o ma anche come chi che cosa quando dove perché quale quali ' +
    'quanto quanta quanti quante io tu lui lei noi voi loro mi mio mia miei mie tuo tua suo sua ' +
    'nostro nostra non è sono era essere ho ha hanno avere posso può possono devo deve devono fare ' +
    'fa del della dei delle di al alla ai da dal in nel nella su con senza per tra fra se si ci più',
  pt:
    'o a os as um uma uns umas e ou mas também como quem que quando onde qual quais quanto quanta ' +
    'quantos quantas porque eu tu ele ela nós vocês você me meu minha meus minhas seu sua seus suas ' +
    'nosso nossa não é são era ser está estão estar há tenho tem têm ter posso pode podem devo deve ' +
    'devem fazer faz do da dos das de ao à no na nos nas em com sem por para entre desde até sobre ' +
    'se mais muito',
};
const words = new Map(
  Object.entries(SMALL_WORDS).map(([language, list]) => [
    language as Language | 'en',
    new Set(tokenize(list)),
  ])
);
/** One shared word proves nothing: `die`, `a` and `on` are words in several of them. */
const ENOUGH = 2;

/** The language a text is written in, when it is one of those above and not English. */
export function languageOf(text: string): Language | undefined {
  const own = tokenize(text);
  let best: Language | undefined;
  let most = Math.max(ENOUGH - 1, own.filter((word) => words.get('en')?.has(word)).length);
  for (const [language, known] of words) {
    const count = own.filter((word) => known.has(word)).length;
    if (language !== 'en' && count > most) [best, most] = [language, count];
  }
  return best;
}

/** Nouns have a capital in German, so there it makes no name. */
export const capitalMeansName = (language: Language | undefined): boolean => language !== 'de';

const ENDINGS: Partial<Record<Language, RegExp>> = {
  de: /(?:ungen|ung|innen|en|em|ern|er|es|e|n|s)$/,
  nl: /(?:ingen|ing|en|e|s)$/,
  fr: /(?:ements?|ations?|ées?|és?|es|er|ez|ent|e|s)$/,
  es: /(?:aciones|ación|amientos?|os|as|es|ar|er|ir|o|a|e|s)$/,
  it: /(?:azioni|azione|amenti|amento|are|ere|ire|i|e|o|a)$/,
  pt: /(?:ações|ação|amentos?|os|as|es|ar|er|ir|o|a|e|s)$/,
};
const LEAST_STEM = 4;

/** A text's words as roots, in order and with repeats, in the language it is written in. */
export function rootsIn(language: Language | undefined, text: string): string[] {
  const endings = language && ENDINGS[language];
  if (!endings) return wordRoots(text);
  return tokenize(text).map((word) => {
    const stem = word.replace(endings, '');
    return stem.length >= LEAST_STEM ? stem : word;
  });
}

/** The words of a question that carry it, as roots, each once. */
export function carrying(language: Language, text: string): string[] {
  const small = words.get(language);
  const own = tokenize(text).filter((word) => !small?.has(word));
  return [...new Set(rootsIn(language, own.join(' ')))];
}

/** Languages that write two words as one: `Resturlaub`, `opzegtermijn`. */
const JOINS = new Set<Language>(['de', 'nl']);
const LEAST_PART = 4;

/** Whether a word is joined from this one and something else. */
export function isJoinedFrom(language: Language | undefined, word: string, part: string): boolean {
  if (!language || !JOINS.has(language) || part.length < LEAST_PART) return false;
  return word.length > part.length + 2 && (word.startsWith(part) || word.endsWith(part));
}

/** What a joined word is made of, by words that are known; the longest on each side. */
export function partsOf(
  language: Language | undefined,
  word: string,
  isKnown: (part: string) => boolean
): string[] {
  const parts = new Set<string>();
  for (const from of [
    (length: number) => word.slice(0, length),
    (length: number) => word.slice(-length),
  ])
    for (let length = word.length - 3; length >= LEAST_PART; length--) {
      const part = from(length);
      if (!isJoinedFrom(language, word, part)) break;
      if (!isKnown(part)) continue;
      parts.add(part);
      break;
    }
  return [...parts];
}

const AND = /\s*[,;]?\s+(?:and|versus|or|und|oder|en|of|et|ou|y|o|e)\s+/giu;
const ASKS =
  /^(?:(?:con|for|at|in|on|by|from|to|with|until|bis|ab|seit|innerhalb|unter|über|für|um|mit|om|tot|à|de|en|a|por|per|da)\s+)?(?:what|when|who|which|how|where|why|will|do|does|did|is|are|am|have|has|can|may|must|should|was|wer|wie|wo|wann|warum|welche[rsnm]?|muss|darf|dürfen|kann|können|hat(?= (?:ich|man|ein|der|die|das|mein))|habe|haben|ist|gilt|hoe|wat|wanneer|welke?|waar|mag|moet|comment|quand|combien|où|quel(?:le)?s?|cómo|cuándo|cuánt[oa]s?|dónde|qué|quién|puede|puedo|debe|debo|come|quando|quanto|dove|como|onde|qual)(?![\p{L}])/iu;
/** "the difference between A and B", "A compared with B": two things, in one question. */
const COMPARES =
  /(?<![\p{L}])(?:difference|unterschied|différence|differenz[ae]|diferencia|diferença|verschil|versus|vs\.?(?=\s)|compared (?:to|with)|have in common|unterscheiden sich|im vergleich zu|verglichen mit|comparad[oa] con|frente a|par rapport à|rispetto a|comparad[oa] com|vergeleken met)/iu;
/** Whether a question asks for two things: "how long is it, and who decides?" */
export function asksTwo(query: string): boolean {
  return (
    COMPARES.test(query) ||
    [...query.matchAll(AND)].some(({ 0: and, index }) => ASKS.test(query.slice(index + and.length)))
  );
}
