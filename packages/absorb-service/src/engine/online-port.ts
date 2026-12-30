/**
 * Where online features plug in. Local search asks here for each of them and works without
 * any. Only the `online.ts` files connect them, and no file that the local door
 * (`src/local.ts`) reaches may import one.
 */
import type {
  EmbeddingProvider,
  EmbeddingProviderName,
  EmbeddingProviderOptions,
} from './providers/EmbeddingProvider';

export type OnlineProviderName = Extract<EmbeddingProviderName, 'xenova' | 'openai' | 'ollama'>;

export interface OnlineParts {
  /** Text encoders that call a server or download a model. */
  embeddingProviders?: Record<
    OnlineProviderName,
    (options: EmbeddingProviderOptions) => Promise<EmbeddingProvider>
  >;
  /** The worker file, without its extension, that has those encoders too. */
  embeddingWorker?: string;
  /** Writes an answer when the caller gave no model of its own. */
  writeAnswer?: (prompt: string, options: { url?: string; model?: string }) => Promise<string>;
  /** Sends a project's public symbols to the operator's shared server. */
  shareSymbols?: (graph: unknown, rootDir: string, signal?: AbortSignal) => Promise<void>;
  /** Looks a symbol up in the other projects on the operator's shared server. */
  findSymbolElsewhere?: (name: string, limit: number) => Promise<Array<Record<string, unknown>>>;
  /** Opens the one web page that a caller named. */
  fetchPage?: typeof fetch;
}

const connected: OnlineParts = {};

export function connectOnlineParts(parts: OnlineParts): void {
  Object.assign(connected, parts);
}

export function onlineParts(): Readonly<OnlineParts> {
  return connected;
}
