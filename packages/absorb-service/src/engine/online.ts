/**
 * The engine's online parts: encoders that call a server or download a model, and the Ollama
 * call that writes an answer when the caller gave no model. Importing this file connects them.
 */
import { LOCAL_DEFAULT_MODEL } from '@holoscript/llm-provider';
import { connectOnlineParts } from './online-port';

async function askOllama(
  prompt: string,
  { url = 'http://localhost:11434', model = LOCAL_DEFAULT_MODEL }: { url?: string; model?: string }
): Promise<string> {
  const response = await fetch(url + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, prompt, stream: false }),
  });

  if (!response.ok) {
    throw new Error(`Ollama Generate API error: ${response.statusText}`);
  }

  const data = await response.json();
  return data.response ?? '';
}

connectOnlineParts({
  embeddingWorker: 'embedding-worker-online',
  writeAnswer: askOllama,
  embeddingProviders: {
    xenova: async (opts) => {
      const { XenovaEmbeddingProvider } = await import('./providers/XenovaEmbeddingProvider');
      return new XenovaEmbeddingProvider(opts.xenovaModel);
    },
    openai: async (opts) => {
      const { OpenAIEmbeddingProvider } = await import('./providers/OpenAIEmbeddingProvider');
      return new OpenAIEmbeddingProvider(opts.openaiApiKey, opts.openaiModel);
    },
    ollama: async (opts) => {
      const { OllamaEmbeddingProvider } = await import('./providers/OllamaEmbeddingProvider');
      return new OllamaEmbeddingProvider(opts.ollamaUrl, opts.ollamaModel);
    },
  },
});

export { XenovaEmbeddingProvider } from './providers/XenovaEmbeddingProvider';
export { OllamaEmbeddingProvider } from './providers/OllamaEmbeddingProvider';
export { OpenAIEmbeddingProvider } from './providers/OpenAIEmbeddingProvider';
