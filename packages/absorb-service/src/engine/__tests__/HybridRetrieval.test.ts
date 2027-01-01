import { describe, expect, it } from 'vitest';
import {
  distinctWords,
  fuseHybridScore,
  HybridLexicalIndex,
  scoreLexicalMatch,
  wordRoots,
} from '../HybridRetrieval';
import type { ExternalSymbolDefinition } from '../types';

function symbol(overrides: Partial<ExternalSymbolDefinition> = {}): ExternalSymbolDefinition {
  return {
    name: 'safe-commit.ps1',
    type: 'file',
    language: 'plaintext',
    visibility: 'internal',
    filePath: 'scripts/safe-commit.ps1',
    line: 1,
    column: 0,
    ...overrides,
  };
}

describe('HoloAbsorb hybrid retrieval scoring', () => {
  it('recognizes a named kebab-case file inside a longer agent query', () => {
    const match = scoreLexicalMatch(
      'safe-commit atomic wrapper that uses git commit --only with explicit paths',
      symbol(),
      'plaintext file safe-commit.ps1 in scripts/safe-commit.ps1'
    );

    expect(match.exactMatch).toBe(true);
    expect(match.matchKind).toBe('exact-name');
    expect(match.score).toBeGreaterThan(0.75);
    expect(fuseHybridScore(0.1, match.score, match.exactMatch)).toBeGreaterThan(0.99);
  });

  it('matches camel-case symbols without requiring the caller to know casing', () => {
    const match = scoreLexicalMatch(
      'graph rag engine',
      symbol({
        name: 'GraphRAGEngine',
        type: 'class',
        language: 'typescript',
        filePath: 'src/engine/GraphRAGEngine.ts',
      })
    );

    expect(match).toMatchObject({
      exactMatch: true,
      matchKind: 'exact-name',
    });
  });

  it('does not label a generic one-token path stem exact inside prose', () => {
    const match = scoreLexicalMatch(
      'semantic search index for code',
      symbol({
        name: 'index.ts',
        language: 'typescript',
        filePath: 'src/index.ts',
      })
    );

    expect(match.exactMatch).toBe(false);
    expect(match.matchKind).toBe('lexical');
  });

  it('prioritizes the earliest named phrase and does not inflate repeated query tokens', () => {
    const index = new HybridLexicalIndex([
      { symbol: symbol() },
      {
        symbol: symbol({
          name: 'gitCommit',
          type: 'function',
          language: 'typescript',
          filePath: 'src/git-commit.ts',
        }),
      },
    ]);
    const scores = index.score(
      'safe-commit atomic wrapper that uses git commit --only with explicit paths'
    );

    expect(scores.get(0)?.exactMatch).toBe(true);
    expect(scores.get(1)?.exactMatch).toBe(true);
    expect(scores.get(0)?.score).toBeGreaterThan(scores.get(1)?.score ?? 0);
    expect(scores.get(0)?.score).toBeLessThanOrEqual(1);
    expect(scores.get(1)?.score).toBeLessThanOrEqual(1);
  });
});

it('reads words of every script, with or without their accents', () => {
  expect(wordRoots('Kündigungsfrist')).toEqual(['kundigungsfrist']);
  expect(wordRoots('soufflé')).toEqual(wordRoots('souffle'));
  expect(wordRoots('łazienka')).toEqual(['lazienka']);
  expect(wordRoots('срок аренды')).toEqual(['срок', 'аренды']);
  // No spaces between words: pairs of signs.
  expect(wordRoots('家賃は')).toEqual(['家賃', '賃は']);
});

it('counts the same words when it builds the index as when it judges a result', () => {
  const texts = [
    "Refunds for the soufflé-maker's guests (since 2021): readHTMLFile, HTMLParser2",
    '家賃は毎月1日に、支払う。Überweisungen/Kündigung—Straße',
    'refund_policy.class e\u0301te\u0301 ½ ﬁnal \u0301 ABCDef9G срок.аренды',
  ];
  const entries = texts.map((text, i) => ({
    symbol: symbol({ name: `Class notes ${i}`, filePath: `docs/myGuests/été-${i}.md`, text }),
  }));
  const index = new HybridLexicalIndex(entries) as unknown as {
    bodyPostings: Map<string, number[]>;
    entriesWithWord: Map<string, number>;
  };
  // `distinctWords` takes a text apart in one go; it leaves out plain numbers.
  const expected = new Map<string, number[]>();
  texts.forEach((text, i) => {
    for (const word of distinctWords(text).split(' '))
      expected.set(word, [...(expected.get(word) ?? []), i]);
  });
  const found = [...index.bodyPostings].filter(([word]) => !/^\d+$/.test(word));
  expect(new Map(found)).toEqual(expected);
  // In one text, and in the path of all three.
  expect(index.bodyPostings.get('guest')).toEqual([0]);
  expect(index.entriesWithWord.get('guest')).toBe(3);
});
