/**
 * Xenova / @huggingface/transformers Embedding Provider
 *
 * Provides real semantic embeddings locally via WASM — no API key, no Ollama,
 * no server. The model (~25 MB) is downloaded once from HuggingFace Hub and
 * cached.
 *
 * Requires the optional dependency to be installed first:
 *   pnpm add @huggingface/transformers --filter @holoscript/absorb-service
 *
 * Default model: 'Xenova/all-MiniLM-L6-v2'  (384-dim, fast, high quality)
 * Alternative:   'Xenova/all-mpnet-base-v2'  (768-dim, higher quality, slower)
 */

import fs from 'node:fs';
import path from 'node:path';
import type { EmbeddingProvider } from './EmbeddingProvider';

export const XENOVA_DEFAULT_MODEL = 'Xenova/all-MiniLM-L6-v2';

/** About 25 MB for the quantized default MiniLM weights. */
export const XENOVA_DEFAULT_WEIGHT_NOTE = 'about 25 MB';

export function xenovaFirstRunNotice(modelName: string, cacheDir: string): string {
  const size =
    modelName === XENOVA_DEFAULT_MODEL
      ? XENOVA_DEFAULT_WEIGHT_NOTE
      : `model weights (the default MiniLM model is ${XENOVA_DEFAULT_WEIGHT_NOTE})`;
  return `[holoabsorb] First-run download: Xenova model ${modelName} is ${size}. Weights will be saved in ${cacheDir}.`;
}

export function xenovaWeightsCached(cacheDir: string, modelName: string): boolean {
  const marker = modelName.replace(/[\\/]/g, '--');
  const candidates = [
    path.join(cacheDir, modelName),
    path.join(cacheDir, marker),
    path.join(cacheDir, `models--${marker}`),
  ];
  return candidates.some((dir) => {
    try {
      return fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
    } catch {
      return false;
    }
  });
}

export class XenovaEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'xenova';

  private readonly modelName: string;
  // Lazily initialised so the (possibly slow) model load only happens on first use.
  private pipelinePromise: Promise<any> | null = null;

  /**
   * @param modelName - HuggingFace model identifier to use for feature
   *                    extraction. Defaults to `'Xenova/all-MiniLM-L6-v2'`
   *                    (384-dim, ~25 MB, fast). Alternative:
   *                    `'Xenova/all-mpnet-base-v2'` (768-dim, higher quality).
   *                    The model is downloaded on first use and cached locally.
   */
  constructor(modelName = 'Xenova/all-MiniLM-L6-v2') {
    this.modelName = modelName;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Embed texts using the WASM Sentence-Transformers pipeline.
   *
   * Mean-pools and L2-normalises the token embeddings so the output vectors
   * are suitable for cosine-similarity search. The model is loaded lazily on
   * the first call; subsequent calls reuse the cached pipeline.
   *
   * @param texts - One or more strings to embed.
   * @returns A `Promise` resolving to one embedding vector per input text.
   *          Vector length depends on the model (384 for the default model).
   * @throws If `@huggingface/transformers` is not installed. Install with:
   *         `pnpm add @huggingface/transformers --filter @holoscript/absorb-service`
   *         or rerun self-run with `--embed holoembed` for offline embeddings.
   */
  async getEmbeddings(texts: string[]): Promise<number[][]> {
    const pipe = await this.loadPipeline();
    const results: number[][] = [];

    for (const text of texts) {
      // mean pooling + normalise → unit vector suitable for cosine similarity
      // @ts-ignore - Automatic remediation for TS18046
      const output = await pipe(text, { pooling: 'mean', normalize: true });
      // output.data is a Float32Array; convert to plain number[]
      results.push(Array.from(output.data) as number[]);
    }

    return results;
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private loadPipeline(): Promise<any> {
    if (!this.pipelinePromise) {
      this.pipelinePromise = this.initPipeline();
    }
    return this.pipelinePromise;
  }

  private async initPipeline(): Promise<any> {
    let transformers: any;

    try {
      // Try the current package name first (@huggingface/transformers v3+)
      // @ts-ignore - Automatic remediation for TS2322
      transformers = await import('@huggingface/transformers');
    } catch {
      throw new Error(
        'Xenova provider requires @huggingface/transformers. ' +
          'Install it with:\n' +
          '  pnpm add @huggingface/transformers --filter @holoscript/absorb-service\n' +
          'Rerun with --embed holoembed for offline embeddings.'
      );
    }

    const envRecord = transformers.env as { cacheDir?: string } | undefined;
    const cacheDir = path.resolve(
      process.env.HOLOABSORB_XENOVA_CACHE?.trim() || envRecord?.cacheDir || path.join(process.cwd(), '.cache')
    );
    if (envRecord) envRecord.cacheDir = cacheDir;
    if (!xenovaWeightsCached(cacheDir, this.modelName)) {
      console.error(xenovaFirstRunNotice(this.modelName, cacheDir));
    }

    const { pipeline } = transformers;
    return pipeline('feature-extraction', this.modelName, { quantized: true });
  }
}
