/**
 * MCP Graph RAG tools: the local search tools plus holo_ask_codebase, which needs a language
 * model to write its answer. Search on its own is in `./graph-search-tools`.
 */

import { Tool } from '@modelcontextprotocol/sdk/types.js';
import type {
  HoloLlamaBundleSummary,
  HoloLlamaProfile,
  HoloLlamaServeSpec,
} from '@holoscript/holollama';
import { LLMCreditExhaustedError } from '@holoscript/llm-provider';
import {
  INFERENCE_PROXY_AUTH_REJECTED_MESSAGE,
  resolveConfigSecret,
  resolveInferenceProxyKey,
  scrubSecretFromText,
} from '@holoscript/config';
import '../engine/online';
import { GraphRAGEngine, type EnrichedResult, type LLMProvider } from '../engine/GraphRAGEngine';
import { validateCitations, type Citation } from '../engine/ProvenanceIntegrityGuard';
import {
  GraphSelectionManager,
  type VisualGraphFocus,
} from '../engine/visualization/GraphSelectionManager';
import {
  ABSORB_GRAPH_RAG_ENGINE_ERROR,
  ABSORB_HOLO_ABSORB_REPO_HINT,
} from './graph-rag-prerequisite';
import {
  graphRAGState,
  graphSearchTools,
  handleGraphSearchTool,
  prepareGraphSearch,
  readStringArray,
  stringArg,
} from './graph-search-tools';

export {
  getGraphRAGStateStatus,
  isGraphRAGReady,
  manifestArgumentAllowed,
  resetGraphRAGState,
  resetGraphRAGStateForTests,
  setGraphRAGState,
  setVisualGraphState,
} from './graph-search-tools';

export const HOLOLLAMA_SYNTHESIS_RECEIPT_SCHEMA = 'holoscript.absorb.holollama-synthesis.v1';

const HOLOLLAMA_PROFILES: HoloLlamaProfile[] = ['jetson-orin', 'laptop-windows', 'vast-linux-gpu'];

type LLMProviderName = 'openrouter' | 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'holollama';

type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface HoloLlamaSynthesisReceipt {
  schema: typeof HOLOLLAMA_SYNTHESIS_RECEIPT_SCHEMA;
  generatedAt: string;
  provider: 'holollama';
  role: 'answer-synthesis';
  profile: HoloLlamaProfile;
  registryHandle: string;
  endpoint: string;
  chatCompletionsUrl: string;
  healthUrl: string;
  model: string;
  node: string;
  registerAs: string;
  embeddingProvider: 'holoembed';
  embeddingPolicy: 'holoembed-query-tower-only';
  graphProvider: 'holograph';
  warnings: string[];
}

/**
 * How long a model server may take to say anything. Writing an answer can rightly take minutes, and
 * a server that is stuck looks the same meanwhile, so ask it something quick first.
 */
const SERVER_ANSWERS_WITHIN_MS = 5_000;

export interface HoloLlamaSynthesisProvider extends LLMProvider {
  receipt: HoloLlamaSynthesisReceipt;
  /** Throws when the server says nothing at all within {@link SERVER_ANSWERS_WITHIN_MS}. */
  checkAnswering(): Promise<void>;
  listModels(): Promise<unknown>;
}

export interface HoloLlamaSynthesisProviderOptions {
  profile?: unknown;
  endpoint?: unknown;
  model?: string;
  generatedAt?: string;
  fetchImpl?: FetchLike;
}

export const graphRagTools: Tool[] = [
  ...graphSearchTools,
  {
    name: 'holo_ask_codebase',
    description:
      'Ask a natural language question about an absorbed codebase. Uses Graph RAG: combines semantic search with knowledge graph traversal to generate an accurate, cited answer. Returns the answer, citations (file:line), and supporting graph data. Requires a prior holo_absorb_repo call.',
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description:
            'Natural language question. Examples: "How does authentication work?", "What calls the UserService?", "Explain the data flow from API to database"',
        },
        topK: {
          type: 'number',
          description: 'Number of symbols to use as context (default: 20)',
        },
        language: {
          type: 'string',
          description: 'Filter context to specific language',
        },
        type: {
          type: 'string',
          description: 'Filter context to specific symbol type',
        },
        visualNodeIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional collision-safe node IDs selected in graph.holo. Resolved selections add an explicit, receipted visual-focus score without overriding exact-name intent.',
        },
        llmProvider: {
          type: 'string',
          enum: ['openrouter', 'anthropic', 'openai', 'gemini', 'ollama', 'holollama'],
          description:
            'LLM provider for answer generation. Default is HoloLlama, resolved through the HoloKey-aware HoloLlama profile/endpoint bridge. Cloud providers are explicit opt-in only.',
        },
        llmApiKey: {
          type: 'string',
          description:
            'API key for an explicitly selected cloud LLM provider. Not used for default HoloLlama synthesis.',
        },
        llmModel: {
          type: 'string',
          description:
            'Model name override (e.g., "gpt-4o-mini", "claude-haiku-4-5", "gemini-1.5-flash"). Defaults to provider-specific defaults.',
        },
        holoLlamaProfile: {
          type: 'string',
          enum: HOLOLLAMA_PROFILES,
          description:
            'HoloLlama serving profile used when llmProvider is "holollama" (default: HoloKey-aware HOLOLLAMA_PROFILE/env or "jetson-orin").',
        },
        holoLlamaEndpoint: {
          type: 'string',
          description:
            'OpenAI-compatible HoloLlama endpoint override used when llmProvider is "holollama" (default: HoloKey-aware HOLOLLAMA_ENDPOINT/env or the selected profile registry endpoint). It is an address the server calls, so it is refused unless the server operator set HOLOLLAMA_ENDPOINT_ARG=allow (a single-user local server). Accepts a base URL, /v1 URL, or /v1/chat/completions URL.',
        },
      },
      required: ['question'],
    },
  },
];

export async function handleGraphRagTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown | null> {
  if (name !== 'holo_ask_codebase') return handleGraphSearchTool(name, args);
  return (await prepareGraphSearch()) ?? handleAskCodebase(args);
}

/**
 * Resolve GraphRAG answer synthesis.
 *
 * Bare holo_ask_codebase calls use sovereign HoloLlama. Cloud providers remain
 * available only through explicit tool args or provider override config.
 */
async function detectDefaultLLMProvider(): Promise<LLMProviderName> {
  const configured = (
    (await resolveFirstConfigSecret(
      'ABSORB_GRAPH_RAG_LLM_PROVIDER',
      'HOLO_LLM_PROVIDER',
      'BRITTNEY_PROVIDER'
    )) ?? 'holollama'
  ).toLowerCase();

  switch (configured) {
    case '':
    case 'auto':
    case 'sovereign':
    case 'holollama':
      return 'holollama';
    case 'openrouter':
    case 'anthropic':
    case 'openai':
    case 'gemini':
    case 'ollama':
      return configured;
    default:
      throw new Error(
        `Unsupported GraphRAG synthesis provider "${configured}". ` +
          'Use holollama, ollama, openrouter, anthropic, openai, or gemini.'
      );
  }
}

async function resolveFirstConfigSecret(...names: string[]): Promise<string | undefined> {
  for (const name of names) {
    const value = stringArg(await resolveConfigSecret(name));
    if (value) return value;
  }
  return undefined;
}

function graphRagFailureHint(provider: string | undefined): string {
  if (provider === 'holollama') {
    return 'Ensure the selected HoloLlama profile is serving an OpenAI-compatible endpoint. Provide holoLlamaEndpoint or resolve HOLOLLAMA_ENDPOINT through HoloKey-aware config/env; embeddings remain fixed to HoloEmbed.';
  }

  if (provider && provider !== 'ollama') {
    return `Ensure ${provider.toUpperCase()}_API_KEY is set or passed via llmApiKey parameter, or omit llmProvider to use HoloLlama.`;
  }

  return 'Default synthesis is HoloLlama. Pass llmProvider explicitly for cloud BYOK synthesis, or ensure the selected local provider is running.';
}

// ── Handlers ─────────────────────────────────────────────────────────────────

export async function createHoloLlamaSynthesisProvider(
  options: HoloLlamaSynthesisProviderOptions = {}
): Promise<HoloLlamaSynthesisProvider> {
  const holoLlama = await import('@holoscript/holollama');
  const explicitProfile = stringArg(options.profile);
  const profile = resolveHoloLlamaProfile(
    explicitProfile,
    explicitProfile ? undefined : await resolveHoloLlamaConfigSecret('HOLOLLAMA_PROFILE')
  );
  const spec = holoLlama.resolveHoloLlamaServeSpec(profile);
  const bundle = holoLlama.compileHoloLlamaBundle({ profile });
  const summary = holoLlama.summarizeHoloLlamaBundle(bundle);
  const explicitEndpoint = stringArg(options.endpoint);
  const endpoint =
    explicitEndpoint ??
    (explicitEndpoint
      ? undefined
      : await resolveFirstConfigSecret('HOLOLLAMA_ENDPOINT', 'HOLOLLAMA_URL')) ??
    // summary.endpoint (bundle.registryEntry.endpoint) is derived from the serve
    // spec's BIND host (spec.host, e.g. "0.0.0.0" for jetson-orin/vast-linux-gpu)
    // — the address llama-server listens on, never a valid CONNECT target for a
    // remote MCP consumer (a laptop asking a Jetson-hosted profile). Prefer the
    // package's own live-endpoint resolution (the same one
    // probeHoloLlamaLiveLifecycle uses) so a bare holo_ask_codebase call doesn't
    // silently target an address that can never answer regardless of whether the
    // node is actually up (task_1784541081251_sdmp).
    holoLlama.resolveHoloLlamaLiveEndpoint(profile) ??
    summary.endpoint ??
    `http://${spec.host}:${spec.port}/v1`;
  const chatCompletionsUrl = normalizeHoloLlamaChatCompletionsUrl(endpoint);
  const model = options.model ?? spec.model;
  const fetchImpl = options.fetchImpl ?? fetch;
  const receipt = buildHoloLlamaSynthesisReceipt({
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    profile,
    spec,
    summary,
    endpoint: trimTrailingSlashes(endpoint),
    chatCompletionsUrl,
    model,
  });

  const modelsUrl = holoLlamaModelsUrl(endpoint);

  return {
    receipt,
    async checkAnswering() {
      try {
        // Any reply will do, a refusal included.
        await fetchImpl(modelsUrl, { signal: AbortSignal.timeout(SERVER_ANSWERS_WITHIN_MS) });
      } catch (err) {
        if (!(err instanceof Error && err.name === 'TimeoutError')) throw err;
        throw new Error(
          `the HoloLlama server did not answer within ${SERVER_ANSWERS_WITHIN_MS / 1000} seconds`
        );
      }
    },
    async listModels() {
      const secret = await resolveInferenceProxyKey();
      const response = await fetchProxy(
        fetchImpl,
        modelsUrl,
        {
          method: 'GET',
          ...(secret ? { headers: { Authorization: `Bearer ${secret}` } } : {}),
        },
        secret
      );
      if (response.status === 401) {
        throw new Error(INFERENCE_PROXY_AUTH_REJECTED_MESSAGE);
      }
      if (!response.ok) {
        throw new Error(
          `HoloLlama models error: ${response.status} ${scrubSecretFromText(response.statusText, secret)}`
        );
      }
      return response.json();
    },
    async complete(request, modelOverride) {
      const secret = await resolveInferenceProxyKey();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (secret) headers.Authorization = `Bearer ${secret}`;
      const response = await fetchProxy(
        fetchImpl,
        chatCompletionsUrl,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: modelOverride ?? model,
            messages: request.messages,
            stream: false,
          }),
        },
        secret
      );

      if (response.status === 401) {
        throw new Error(INFERENCE_PROXY_AUTH_REJECTED_MESSAGE);
      }
      if (!response.ok) {
        throw new Error(
          `HoloLlama chat completions error: ${response.status} ${scrubSecretFromText(response.statusText, secret)}`
        );
      }

      return { content: extractChatCompletionContent(await response.json()) };
    },
  };
}

async function fetchProxy(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  secret: string
): Promise<Response> {
  try {
    return await fetchImpl(url, init);
  } catch (err) {
    if (!secret) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(scrubSecretFromText(msg, secret));
  }
}

async function resolveHoloLlamaConfigSecret(name: string): Promise<string | undefined> {
  return stringArg(await resolveConfigSecret(name));
}

/**
 * Node-local default (mass-update WS2, D.131): an unconfigured node must default to
 * ITS OWN profile, never cross-node jetson-orin — whose endpoint is jetson.local:18080
 * (mDNS, unresolvable on Windows), the root cause of the laptop synthesis outage. An
 * explicit profile or HOLOLLAMA_PROFILE still wins; this is only the last-resort default.
 */
function defaultHoloLlamaProfileForNode(): HoloLlamaProfile {
  return process.platform === 'win32' ? 'laptop-windows' : 'jetson-orin';
}

function resolveHoloLlamaProfile(value: unknown, configuredProfile?: string): HoloLlamaProfile {
  const candidate = stringArg(value) ?? configuredProfile ?? defaultHoloLlamaProfileForNode();
  if (HOLOLLAMA_PROFILES.includes(candidate as HoloLlamaProfile)) {
    return candidate as HoloLlamaProfile;
  }
  throw new Error(`Unknown HoloLlama profile: ${candidate}`);
}

export function holoLlamaModelsUrl(endpoint: string): string {
  const normalized = trimTrailingSlashes(endpoint);
  if (/\/v1\/models$/i.test(normalized)) return normalized;
  if (/\/v1\/chat\/completions$/i.test(normalized)) {
    return normalized.replace(/\/chat\/completions$/i, '/models');
  }
  if (/\/chat\/completions$/i.test(normalized)) {
    return normalized.replace(/\/chat\/completions$/i, '/models');
  }
  if (/\/v1$/i.test(normalized)) return `${normalized}/models`;
  return `${normalized}/v1/models`;
}

export function normalizeHoloLlamaChatCompletionsUrl(endpoint: string): string {
  const normalized = trimTrailingSlashes(endpoint);
  if (/\/v1\/chat\/completions$/i.test(normalized)) return normalized;
  if (/\/chat\/completions$/i.test(normalized)) return normalized;
  if (/\/v1$/i.test(normalized)) return `${normalized}/chat/completions`;
  return `${normalized}/v1/chat/completions`;
}

function buildHoloLlamaSynthesisReceipt(options: {
  generatedAt: string;
  profile: HoloLlamaProfile;
  spec: HoloLlamaServeSpec;
  summary: HoloLlamaBundleSummary;
  endpoint: string;
  chatCompletionsUrl: string;
  model: string;
}): HoloLlamaSynthesisReceipt {
  const { generatedAt, profile, spec, summary, endpoint, chatCompletionsUrl, model } = options;
  return {
    schema: HOLOLLAMA_SYNTHESIS_RECEIPT_SCHEMA,
    generatedAt,
    provider: 'holollama',
    role: 'answer-synthesis',
    profile,
    registryHandle: summary.registryHandle,
    endpoint,
    chatCompletionsUrl,
    healthUrl: summary.healthUrl,
    model,
    node: spec.node,
    registerAs: spec.registerAs,
    embeddingProvider: 'holoembed',
    embeddingPolicy: 'holoembed-query-tower-only',
    graphProvider: 'holograph',
    warnings: summary.warnings,
  };
}

function trimTrailingSlashes(value: string): string {
  return value.replace(/\/+$/g, '');
}

function extractChatCompletionContent(data: unknown): string {
  const root = asRecord(data);
  const choices = Array.isArray(root?.choices) ? root.choices : [];
  const firstChoice = asRecord(choices[0]);
  const message = asRecord(firstChoice?.message);
  const messageContent = readContentValue(message?.content);
  if (messageContent) return messageContent;

  const text = readStringValue(firstChoice?.text);
  if (text) return text;

  const content = readStringValue(root?.content);
  if (content) return content;

  const response = readStringValue(root?.response);
  if (response) return response;

  throw new Error('HoloLlama response did not include message content');
}

function readContentValue(value: unknown): string | undefined {
  const direct = readStringValue(value);
  if (direct) return direct;
  if (!Array.isArray(value)) return undefined;
  const parts = value
    .map((part) => readStringValue(asRecord(part)?.text))
    .filter((part): part is string => Boolean(part));
  return parts.length ? parts.join('') : undefined;
}

function readStringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined;
}

/**
 * Whether a CALLER may name the HoloLlama endpoint (holo_ask_codebase holoLlamaEndpoint).
 *
 * The server fetches that URL itself, and createHoloLlamaSynthesisProvider attaches the
 * inference-proxy bearer (resolveInferenceProxyKey) to both the models probe and the chat
 * call. So a caller holding only tools:codebase could make the server request any address
 * it can reach, and receive the key there (found by claude9 reviewing #539, 2026-10-09).
 *
 * Off unless the operator turns it on for a single-user local server
 * (HOLOLLAMA_ENDPOINT_ARG=allow). The operator's HOLOLLAMA_ENDPOINT / HOLOLLAMA_URL and
 * the profile's own endpoint are unaffected. mcp-server additionally refuses the key for
 * non-admin, non-loopback callers whatever this says (host-path-args).
 */
export function holoLlamaEndpointArgumentAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.HOLOLLAMA_ENDPOINT_ARG?.trim().toLowerCase() === 'allow';
}

function contextName(r: EnrichedResult): string {
  return r.symbol.owner ? `${r.symbol.owner}.${r.symbol.name}` : r.symbol.name;
}

function contextPayload(context: EnrichedResult[]): Array<Record<string, unknown>> {
  return context.slice(0, 5).map((r: EnrichedResult) => ({
    name: contextName(r),
    type: r.symbol.type,
    file: r.file,
    line: r.symbol.line,
    score: r.score,
    callers: r.callers.slice(0, 3),
    callees: r.callees.slice(0, 3),
    impactRadius: r.impactRadius,
    community: r.community ?? null,
    visualScore: r.visualScore,
    visualReasons: r.visualReasons,
  }));
}

function buildVisualFocus(
  graph: GraphRAGEngine['graph'],
  nodeIds: string[],
  maxNeighbors = 100
): VisualGraphFocus | undefined {
  if (nodeIds.length === 0) return undefined;
  const manager = new GraphSelectionManager(graph);
  for (const nodeId of nodeIds) manager.select(nodeId);
  return manager.getVisualFocus(undefined, maxNeighbors);
}

async function buildExtractiveCodebaseAnswer(options: {
  engine: GraphRAGEngine;
  question: string;
  topK: number;
  language?: string;
  type?: string;
  effectiveProvider?: string;
  holoLlamaReceipt?: HoloLlamaSynthesisReceipt;
  visualFocus?: VisualGraphFocus;
  fallbackReason: string;
}): Promise<Record<string, unknown>> {
  const {
    engine,
    question,
    topK,
    language,
    type,
    effectiveProvider,
    holoLlamaReceipt,
    visualFocus,
    fallbackReason,
  } = options;
  const ragResult = await engine.query(question, { topK, language, type, visualFocus });
  const context = ragResult.results.slice(0, 10);

  if (context.length === 0) {
    return {
      question,
      error: 'Graph RAG query returned no context for extractive answer fallback.',
      fallback: 'extractive-graphrag',
      fallbackReason,
    };
  }

  const citations = context.map((r) => ({
    name: contextName(r),
    file: r.file,
    line: r.symbol.line,
  }));
  const guard = validateCitations(citations as Citation[], engine.graph);
  const filteredCitations = guard.passed
    ? guard.resolved.map(({ name, file, line }) => ({ name, file, line }))
    : [];

  const citedLines = context.slice(0, 5).map((r, index) => {
    const signature = r.symbol.signature ? ` ${r.symbol.signature}` : '';
    const text = r.symbol.text ? `\n${r.symbol.text}` : '';
    return `${index + 1}. ${contextName(r)} (${r.symbol.type}) at ${r.file}:${r.symbol.line}.${signature}${text}`;
  });

  return {
    question,
    // Honest status (task_1784541081251_sdmp): a provenance-guard rejection is
    // NOT a synthesized answer. Previously this branch stuffed
    // `[Provenance guard rejected: ...]` into `answer`, which reads like failed
    // prose an agent might relay verbatim. `answered: false` + `answer: null`
    // make the no-answer case machine-checkable instead of string-sniffable;
    // `context` (below) still carries the raw structural-only retrieval so the
    // caller gets on-topic-or-not symbol data instead of nothing.
    answered: guard.passed,
    answer: guard.passed
      ? [
          `LLM generation was unavailable (${fallbackReason}); returning an extractive GraphRAG answer from cited code context.`,
          '',
          ...citedLines,
        ].join('\n')
      : null,
    ...(guard.passed
      ? {}
      : {
          note:
            `No LLM was reachable (${fallbackReason}), and none of the retrieved context's ` +
            'citations resolved to a real file:line span in the absorbed graph — see ' +
            'provenanceGuard.rejectionReason. Returning raw structural context only; no prose ' +
            'was fabricated.',
        }),
    citations: filteredCitations,
    provenanceGuard: {
      resolvedCount: guard.resolvedCount,
      unresolvedCount: guard.unresolvedCount,
      passed: guard.passed,
      ...(guard.unresolvedCount > 0
        ? {
            unresolvedCitations: guard.unresolved.map(({ name, file, line }) => ({
              name,
              file,
              line,
            })),
          }
        : {}),
    },
    context: contextPayload(context),
    ...(ragResult.visualFocus ? { visualGraphEvidence: ragResult.visualFocus } : {}),
    llmProvider: effectiveProvider ?? 'ollama',
    ...(holoLlamaReceipt ? { holoLlamaReceipt } : {}),
    fallback: 'extractive-graphrag',
    fallbackReason,
  };
}

async function handleAskCodebase(args: Record<string, unknown>): Promise<unknown> {
  // First, before any state or network: a caller-named endpoint is an address this
  // server would call with its own key attached (holoLlamaEndpointArgumentAllowed).
  if (stringArg(args.holoLlamaEndpoint) && !holoLlamaEndpointArgumentAllowed()) {
    return {
      error:
        'holoLlamaEndpoint names an address for this server to call, which callers may not do here.',
      hint:
        "Leave it out: the server uses its operator's HOLOLLAMA_ENDPOINT or the selected profile's own endpoint. " +
        'On a single-user local server the operator can set HOLOLLAMA_ENDPOINT_ARG=allow.',
    };
  }
  const { index: cachedEmbeddingIndex, engine: cachedGraphRAGEngine } = graphRAGState();
  if (!cachedEmbeddingIndex || !cachedGraphRAGEngine) {
    return {
      error: ABSORB_GRAPH_RAG_ENGINE_ERROR,
      hint: ABSORB_HOLO_ABSORB_REPO_HINT,
    };
  }

  const question = args.question as string;
  const topK = (args.topK as number) ?? 20;
  const language = args.language as string | undefined;
  const type = args.type as string | undefined;
  const llmProvider = args.llmProvider as LLMProviderName | undefined;
  const llmApiKey = args.llmApiKey as string | undefined;
  const llmModel = args.llmModel as string | undefined;
  const visualFocus = buildVisualFocus(
    cachedGraphRAGEngine.graph,
    readStringArray(args.visualNodeIds)
  );
  const effectiveProvider = llmProvider ?? (await detectDefaultLLMProvider());
  let holoLlama: HoloLlamaSynthesisProvider | undefined;
  let holoLlamaReceipt: HoloLlamaSynthesisReceipt | undefined;

  try {
    // If a custom LLM provider is specified, create a new engine with that provider
    let engine = cachedGraphRAGEngine;
    if (effectiveProvider && effectiveProvider !== 'ollama') {
      try {
        // The adapter classes from @holoscript/llm-provider satisfy the
        // structural LLMProvider interface from ../engine/GraphRAGEngine
        // at runtime, but signatures drifted during peer's refactor. Cast
        // at construction; runtime invariant intact. (Fix 2026-04-25 to
        // unblock deploy.)
        let llmAdapter: LLMProvider;
        if (effectiveProvider === 'holollama') {
          holoLlama = await createHoloLlamaSynthesisProvider({
            profile: args.holoLlamaProfile,
            endpoint: args.holoLlamaEndpoint,
            model: llmModel,
          });
          llmAdapter = holoLlama;
          holoLlamaReceipt = holoLlama.receipt;
        } else {
          const llmPkg = await import('@holoscript/llm-provider');
          const apiKey =
            llmApiKey || (await resolveConfigSecret(`${effectiveProvider.toUpperCase()}_API_KEY`));

          switch (effectiveProvider) {
            case 'openrouter':
              llmAdapter = new llmPkg.OpenAIAdapter({
                apiKey,
                defaultModel: llmModel ?? 'anthropic/claude-sonnet-4',
                baseURL: 'https://openrouter.ai/api/v1',
              }) as unknown as LLMProvider;
              break;
            case 'openai':
              llmAdapter = new llmPkg.OpenAIAdapter({
                apiKey,
                defaultModel: llmModel ?? 'gpt-4o-mini',
              }) as unknown as LLMProvider;
              break;
            case 'anthropic':
              llmAdapter = new llmPkg.AnthropicAdapter({
                apiKey,
                defaultModel: llmModel ?? 'claude-haiku-4-5',
              }) as unknown as LLMProvider;
              break;
            case 'gemini':
              llmAdapter = new llmPkg.GeminiAdapter({
                apiKey,
                defaultModel: llmModel ?? 'gemini-1.5-flash',
              }) as unknown as LLMProvider;
              break;
            default:
              return {
                error: `Unknown LLM provider: ${effectiveProvider}`,
                hint: 'Supported providers: openrouter, anthropic, openai, gemini, ollama, holollama',
              };
          }
        }

        // Create a temporary engine with the custom LLM provider
        const { GraphRAGEngine } = await import('../engine/GraphRAGEngine');
        const graph = cachedGraphRAGEngine.graph;
        engine = new GraphRAGEngine(graph, cachedEmbeddingIndex!, {
          llmProvider: llmAdapter,
          llmModel: llmModel,
        });
      } catch (err: unknown) {
        return {
          error: `Failed to initialize ${effectiveProvider} provider: ${err instanceof Error ? err.message : String(err)}`,
          hint:
            effectiveProvider === 'holollama'
              ? 'Ensure @holoscript/holollama is installed and the requested HoloLlama profile compiles.'
              : 'Ensure @holoscript/llm-provider is installed and API key is valid',
        };
      }
    }

    await holoLlama?.checkAnswering();
    const answer = await (engine as GraphRAGEngine).queryWithLLM(question, {
      topK,
      language,
      type,
      visualFocus,
    });

    // Provenance integrity guard: validate every cited file:line resolves
    // to a real span in the absorbed graph. Drop unresolvable citations;
    // reject the answer if zero citations survive (F.069, task cykp).
    const guard = validateCitations(
      answer.citations as Citation[],
      (engine as GraphRAGEngine).graph
    );

    const filteredCitations = guard.passed
      ? guard.resolved.map(({ name, file, line }) => ({ name, file, line }))
      : [];

    return {
      question,
      // See buildExtractiveCodebaseAnswer's matching comment: a rejected
      // guard is not a synthesized answer, so don't stuff a bracket-string
      // into `answer` — surface `answered: false` + `note` instead
      // (task_1784541081251_sdmp).
      answered: guard.passed,
      answer: guard.passed ? answer.answer : null,
      ...(guard.passed
        ? {}
        : {
            note:
              "No citable answer: the LLM-synthesized response's citations did not resolve to " +
              'a real file:line span in the absorbed graph — see provenanceGuard.rejectionReason ' +
              'and context.',
          }),
      citations: filteredCitations,
      provenanceGuard: {
        resolvedCount: guard.resolvedCount,
        unresolvedCount: guard.unresolvedCount,
        passed: guard.passed,
        ...(guard.unresolvedCount > 0
          ? {
              unresolvedCitations: guard.unresolved.map(({ name, file, line }) => ({
                name,
                file,
                line,
              })),
            }
          : {}),
      },
      context: answer.context.slice(0, 5).map((r: EnrichedResult) => ({
        name: r.symbol.owner ? `${r.symbol.owner}.${r.symbol.name}` : r.symbol.name,
        type: r.symbol.type,
        file: r.file,
        line: r.symbol.line,
        score: r.score,
        callers: r.callers.slice(0, 3),
        callees: r.callees.slice(0, 3),
        impactRadius: r.impactRadius,
        community: r.community ?? null,
        visualScore: r.visualScore,
        visualReasons: r.visualReasons,
      })),
      ...(answer.visualFocus ? { visualGraphEvidence: answer.visualFocus } : {}),
      llmProvider: effectiveProvider ?? 'ollama',
      ...(holoLlamaReceipt ? { holoLlamaReceipt } : {}),
    };
  } catch (err: unknown) {
    // Fallback on auto-detected Anthropic credit exhaustion
    if (
      err instanceof LLMCreditExhaustedError &&
      effectiveProvider === 'anthropic' &&
      !llmProvider
    ) {
      const fallbackOrder = ['openrouter', 'openai', 'gemini'] as const;
      for (const fb of fallbackOrder) {
        const fbKey = process.env[`${fb.toUpperCase()}_API_KEY`];
        if (!fbKey) continue;
        try {
          const llmPkg = await import('@holoscript/llm-provider');
          let fbAdapter: LLMProvider;
          switch (fb) {
            case 'openrouter':
              fbAdapter = new llmPkg.OpenAIAdapter({
                apiKey: fbKey,
                defaultModel: llmModel ?? 'anthropic/claude-sonnet-4',
                baseURL: 'https://openrouter.ai/api/v1',
              }) as unknown as LLMProvider;
              break;
            case 'openai':
              fbAdapter = new llmPkg.OpenAIAdapter({
                apiKey: fbKey,
                defaultModel: llmModel ?? 'gpt-4o-mini',
              }) as unknown as LLMProvider;
              break;
            case 'gemini':
              fbAdapter = new llmPkg.GeminiAdapter({
                apiKey: fbKey,
                defaultModel: llmModel ?? 'gemini-1.5-flash',
              }) as unknown as LLMProvider;
              break;
            default:
              continue;
          }
          const { GraphRAGEngine } = await import('../engine/GraphRAGEngine');
          const fbEngine = new GraphRAGEngine(cachedGraphRAGEngine.graph, cachedEmbeddingIndex!, {
            llmProvider: fbAdapter,
            llmModel,
          });
          const fbAnswer = await fbEngine.queryWithLLM(question, {
            topK,
            language,
            type,
            visualFocus,
          });

          // Provenance integrity guard (same as primary path)
          const fbGuard = validateCitations(
            fbAnswer.citations as Citation[],
            cachedGraphRAGEngine.graph
          );
          const fbFilteredCitations = fbGuard.passed
            ? fbGuard.resolved.map(({ name, file, line }) => ({ name, file, line }))
            : [];

          return {
            question,
            // Same honesty fix as the primary path (task_1784541081251_sdmp):
            // a rejected guard is not a synthesized answer.
            answered: fbGuard.passed,
            answer: fbGuard.passed ? fbAnswer.answer : null,
            ...(fbGuard.passed
              ? {}
              : {
                  note:
                    "No citable answer: the LLM-synthesized response's citations did not " +
                    'resolve to a real file:line span in the absorbed graph — see ' +
                    'provenanceGuard.rejectionReason and context.',
                }),
            citations: fbFilteredCitations,
            provenanceGuard: {
              resolvedCount: fbGuard.resolvedCount,
              unresolvedCount: fbGuard.unresolvedCount,
              passed: fbGuard.passed,
              ...(fbGuard.unresolvedCount > 0
                ? {
                    unresolvedCitations: fbGuard.unresolved.map(({ name, file, line }) => ({
                      name,
                      file,
                      line,
                    })),
                  }
                : {}),
            },
            context: fbAnswer.context.slice(0, 5).map((r: EnrichedResult) => ({
              name: r.symbol.owner ? `${r.symbol.owner}.${r.symbol.name}` : r.symbol.name,
              type: r.symbol.type,
              file: r.file,
              line: r.symbol.line,
              score: r.score,
              callers: r.callers.slice(0, 3),
              callees: r.callees.slice(0, 3),
              impactRadius: r.impactRadius,
              community: r.community ?? null,
              visualScore: r.visualScore,
              visualReasons: r.visualReasons,
            })),
            ...(fbAnswer.visualFocus ? { visualGraphEvidence: fbAnswer.visualFocus } : {}),
            llmProvider: fb,
            fallbackFrom: 'anthropic',
          };
        } catch {
          // try next fallback
        }
      }
    }
    const failureReason = err instanceof Error ? err.message : String(err);
    try {
      return await buildExtractiveCodebaseAnswer({
        engine: cachedGraphRAGEngine,
        question,
        topK,
        language,
        type,
        effectiveProvider,
        holoLlamaReceipt,
        visualFocus,
        fallbackReason: failureReason,
      });
    } catch (fallbackErr: unknown) {
      return {
        error: `Graph RAG query failed: ${failureReason}`,
        hint: graphRagFailureHint(effectiveProvider),
        fallbackError: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
      };
    }
  }
}
