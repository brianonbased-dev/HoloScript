/**
 * Embedding Worker
 *
 * Parallel worker for generating embeddings via the native HoloEmbed/Structural
 * providers. `embedding-worker-online.ts` adds OpenAI, Ollama and Xenova.
 * Processes batches of symbol texts and returns embedding vectors.
 *
 * Phase 9 Extension: Speeds up embedding generation 4-8x by parallelizing
 * API calls across multiple worker threads.
 */

import { parentPort } from 'worker_threads';
import type { EmbeddingProvider, EmbeddingProviderName } from '../providers/EmbeddingProvider';
import { createEmbeddingProvider } from '../providers/EmbeddingProviderFactory';

interface EmbeddingJob {
  jobId: string;
  texts: string[];
  provider: {
    name: EmbeddingProviderName;
    config: {
      apiKey?: string;
      model?: string;
      ollamaUrl?: string;
      ollamaModel?: string;
      xenovaModel?: string;
    };
  };
}

interface EmbeddingResult {
  jobId: string;
  embeddings?: number[][];
  error?: { message: string };
}

function createProvider({ name, config }: EmbeddingJob['provider']): Promise<EmbeddingProvider> {
  return createEmbeddingProvider({
    provider: name,
    openaiApiKey: config.apiKey,
    openaiModel: config.model,
    ollamaUrl: config.ollamaUrl,
    ollamaModel: config.ollamaModel,
    xenovaModel: config.xenovaModel,
  }).catch((err: unknown) => {
    throw new Error(
      `Failed to create ${name} provider: ${err instanceof Error ? err.message : String(err)}`
    );
  });
}

/**
 * Process embedding job (called from worker pool).
 */
parentPort?.on('message', async (job: EmbeddingJob) => {
  const { jobId, texts, provider: providerConfig } = job;

  try {
    const provider = await createProvider(providerConfig);
    const embeddings = await provider.getEmbeddings(texts);

    parentPort?.postMessage({
      jobId,
      embeddings,
    } as EmbeddingResult);
  } catch (err) {
    parentPort?.postMessage({
      jobId,
      error: {
        message: err instanceof Error ? err.message : String(err),
      },
    } as EmbeddingResult);
  }
});

// Send ready signal
parentPort?.postMessage({ type: 'ready' });
