import { describe, expect, it } from 'vitest';
import { EmbeddingIndex } from '../EmbeddingIndex';

describe('a passage that stands in very many files', () => {
  it('names every other file once, and quickly', () => {
    const files = 40_000;
    const index = Object.create(EmbeddingIndex.prototype);
    index.entries = Array.from({ length: files * 2 }, (_, i) => ({
      symbol: { text: 'This law takes effect tomorrow.', filePath: `laws/${i % files}.md` },
    }));
    const ranked = index.entries.map((_: unknown, idx: number) => ({ idx }));
    const start = performance.now();
    const { kept, copies } = index.foldCopies(ranked);
    expect(performance.now() - start).toBeLessThan(2_000);
    expect(kept).toEqual([{ idx: 0 }]);
    expect([...copies.get(0)]).toEqual(
      Array.from({ length: files - 1 }, (_, i) => `laws/${i + 1}.md`)
    );
  });
});
