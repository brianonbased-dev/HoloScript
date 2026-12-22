/**
 * End-to-end seam tests: Absorb's real EmbeddingIndex output fed into the real
 * HoloEmbed encoder, and the saved-vector identity check. Each test was shown
 * RED against a planted fault before it was accepted (see the PR description).
 */
import { describe, expect, it } from 'vitest';
import { HoloEmbedEncoder } from '@holoscript/holoembed';
import { CodebaseGraph } from '../CodebaseGraph';
import { EmbeddingIndex, embeddingCacheMismatch } from '../EmbeddingIndex';
import { HoloEmbedProvider } from '../providers/HoloEmbedProvider';
import type { EmbeddingProvider } from '../providers/EmbeddingProvider';
import type { ExternalSymbolDefinition, ScannedFile, ScanResult } from '../types';

function detectorGraph(): CodebaseGraph {
  const sym: ExternalSymbolDefinition = {
    name: 'CommunityDetector',
    type: 'class',
    filePath: 'src/CommunityDetector.ts',
    line: 1,
    column: 1,
    language: 'typescript',
    visibility: 'public',
    signature: 'class CommunityDetector',
  };
  const file: ScannedFile = {
    path: 'src/CommunityDetector.ts',
    language: 'typescript',
    symbols: [sym],
    imports: [],
    calls: [],
    loc: 1,
    sizeBytes: 100,
    docComment: 'Detects module boundaries with Louvain communities.',
  };
  const scan = {
    rootDir: 'src',
    rootDirs: ['src'],
    files: [file],
    stats: {
      totalFiles: 1,
      filesByLanguage: { typescript: 1 },
      totalSymbols: 1,
      symbolsByType: { class: 1 },
      totalImports: 0,
      totalCalls: 0,
      totalLoc: 1,
      durationMs: 1,
      errors: [],
    },
  } as unknown as ScanResult;
  const graph = new CodebaseGraph();
  graph.buildFromScanResult(scan);
  return graph;
}

const cosine = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};

const header = (buf: Buffer) => {
  const n = buf.readUInt32LE(0);
  return JSON.parse(buf.subarray(4, 4 + n).toString('utf-8')) as Record<string, unknown>;
};

describe('Absorb -> HoloEmbed seam', () => {
  it('alias weighting fires on the text EmbeddingIndex really produces', async () => {
    const texts: string[] = [];
    const recorder: EmbeddingProvider = {
      name: 'recorder',
      getEmbeddings: async (t) => {
        texts.push(...t);
        return t.map(() => [1]);
      },
    };
    await new EmbeddingIndex({ provider: recorder, batchSize: 10, useWorkers: false }).buildIndex(
      detectorGraph()
    );
    expect(texts).toHaveLength(1);

    const on = new HoloEmbedEncoder({ structuralWeight: 0.12, weightSemanticAliases: true });
    const off = new HoloEmbedEncoder({ structuralWeight: 0.12, weightSemanticAliases: false });
    const query = on.encodeText('group related files clusters');
    expect(cosine(query, on.encodeText(texts[0]!))).toBeGreaterThan(
      cosine(query, off.encodeText(texts[0]!)) + 1e-4
    );
  });

  it('saved vectors record the encoder fingerprint, and a different encoder refuses them', async () => {
    const live = new HoloEmbedProvider(new HoloEmbedEncoder({ structuralWeight: 0.12 }));
    const changed = new HoloEmbedProvider(new HoloEmbedEncoder({ structuralWeight: 0.6 }));
    const index = new EmbeddingIndex({ provider: live, batchSize: 10, useWorkers: false });
    await index.buildIndex(detectorGraph());
    const meta = header(index.serializeBinary());

    expect(meta.encoderFingerprint).toBe(live.encoderFingerprint);
    expect(embeddingCacheMismatch(meta, live)).toBeNull();
    expect(embeddingCacheMismatch(meta, changed)).toMatch(/encoder fingerprint/);
    expect(embeddingCacheMismatch({ model: 'holoembed' }, live)).toMatch(/fingerprint 'none'/);
    expect(embeddingCacheMismatch({ model: 'openai' }, live)).toMatch(/provider 'openai'/);
  });
});
