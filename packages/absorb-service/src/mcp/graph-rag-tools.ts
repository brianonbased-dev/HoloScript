/**
 * MCP Graph RAG Tools for HoloScript
 *
 * Provides AI agents with semantic search and natural language Q&A
 * over absorbed codebases using Graph RAG (embeddings + graph traversal).
 *
 * Tools:
 * - holo_semantic_search: Hybrid exact-name, lexical, and vector search
 * - holo_ask_codebase: Natural language Q&A with graph-enriched context
 */

import { AsyncLocalStorage } from 'node:async_hooks';
import { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { SearchResult } from '../engine/EmbeddingIndex';
import { matchingLines } from '../engine/code-lines';
import { placesByHouse, tooLittleToJudge } from '../engine/house-search';
import type { ProjectWords } from '../engine/is-it-here';
import { languageModelFolder, placesByMeaning } from '../engine/meaning';
import type { TextChunk } from '../engine/types';
import type { HybridSearchOptions, SymbolSearchIndex } from '../engine/SearchIndex';
import { GraphRAGEngine, type EnrichedResult, type LLMProvider } from '../engine/GraphRAGEngine';
import {
  GraphSelectionManager,
  type VisualGraphFocus,
} from '../engine/visualization/GraphSelectionManager';
import type {
  HoloLlamaBundleSummary,
  HoloLlamaProfile,
  HoloLlamaServeSpec,
} from '@holoscript/holollama';
import {
  createHoloGraphHoloEmbedSearchIndexFromManifest,
  DEFAULT_HOLOGRAPH_HOLOEMBED_STUDENT_SHA256,
  resolveDefaultHoloGraphHoloEmbedManifestPath,
} from '../engine/HoloGraphHoloEmbedManifest';
import { LLMCreditExhaustedError } from '@holoscript/llm-provider';
import { validateCitations, type Citation } from '../engine/ProvenanceIntegrityGuard';
import {
  ABSORB_EMBEDDING_INDEX_ERROR,
  ABSORB_GRAPH_RAG_ENGINE_ERROR,
  ABSORB_HOLO_ABSORB_REPO_HINT,
} from './graph-rag-prerequisite';
import {
  INFERENCE_PROXY_AUTH_REJECTED_MESSAGE,
  resolveConfigSecret,
  resolveInferenceProxyKey,
  scrubSecretFromText,
} from '@holoscript/config';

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

export interface HoloLlamaSynthesisProvider extends LLMProvider {
  receipt: HoloLlamaSynthesisReceipt;
  listModels(): Promise<unknown>;
}

export interface HoloLlamaSynthesisProviderOptions {
  profile?: unknown;
  endpoint?: unknown;
  model?: string;
  generatedAt?: string;
  fetchImpl?: FetchLike;
}

// =============================================================================
// TOOL DEFINITIONS
// =============================================================================

export const graphRagTools: Tool[] = [
  {
    name: 'holo_semantic_search',
    description:
      'Hybrid search over an absorbed codebase. Fuses exact symbol/file names and lexical path evidence with HoloEmbed similarity, including parser-light files such as shell scripts. Returns ranked results; notes, settings and scripts come with the matching lines. Requires a prior holo_absorb_repo call in the same session.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description:
            'Natural language search query. Examples: "authentication handler", "database connection pooling", "error recovery logic"',
        },
        topK: {
          type: 'number',
          description: 'Maximum number of results to return (default: 10)',
        },
        language: {
          type: 'string',
          description: 'Filter to specific language (e.g., "typescript", "python")',
        },
        type: {
          type: 'string',
          description: 'Filter to specific symbol type (e.g., "class", "function", "interface")',
        },
        file: {
          type: 'string',
          description: 'Filter to file path containing this substring',
        },
        holoGraphHoloEmbedManifest: {
          type: 'string',
          description:
            'Optional path to a canonical HoloGraph/HoloEmbed two-tower manifest. It names a file on the server, so it is refused unless the server operator set HOLOGRAPH_HOLOEMBED_MANIFEST_ARG=allow (a single-user local server). When omitted, search uses HOLOGRAPH_HOLOEMBED_MANIFEST or the promoted local ai-ecosystem HoloGraph/HoloEmbed release when present, then falls back to cached absorb state.',
        },
        includeWeak: {
          type: 'boolean',
          description:
            'Also return results that share few of the words in the question. By default they are held back and counted in weakResultsHeldBack, and an empty list means the project does not seem to hold the answer.',
        },
        includeScores: {
          type: 'boolean',
          description:
            'Add language, vectorScore, lexicalScore, exactMatch and matchKind to each result, for debugging a ranking.',
        },
        useCachedAbsorbIndex: {
          type: 'boolean',
          description:
            'When true, search the current holo_absorb_repo in-memory index even if a default HoloGraph/HoloEmbed manifest is present. Intended for repo-local benchmarks and validation.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'holo_visual_graph_context',
    description:
      'Resolve collision-safe node IDs selected in a HoloAbsorb graph.holo scene into cited symbols, bounded graph neighbors, and a machine-readable visual-focus receipt for agents. The receipt can be passed to holo_ask_codebase through visualNodeIds.',
    inputSchema: {
      type: 'object',
      properties: {
        selectedNodeIds: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Collision-safe scene object IDs selected from graph.holo (for example parser__abc123).',
        },
        maxNeighbors: {
          type: 'number',
          description:
            'Maximum direct call/import neighbors to include in the receipt (default: 100).',
        },
      },
      required: ['selectedNodeIds'],
    },
  },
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

// =============================================================================
// HANDLER
// =============================================================================

// Absorb state is per owner. It used to be seven module-level lets, so the
// last caller to absorb a repo served its index, engine, graph and rootDir to
// every other caller of the same process (Mapping H1/H2). Each owner now has its
// own slot; a caller with no slot gets the absorb-first error, never another
// owner's state.

/** Owner for in-process, single-user callers (stdio MCP server, CLI, scripts). */
export const LOCAL_GRAPH_RAG_OWNER = 'local';

/** Per-call identity for handleGraphRagTool. ownerKey is the authenticated principal. */
export interface GraphRagToolContext {
  ownerKey?: string | null;
}

interface GraphRAGOwnerState {
  embeddingIndex: SymbolSearchIndex | null;
  engine: GraphRAGEngine | null;
  rootDir: string | null;
  timestamp: number;
  visualGraph: GraphRAGEngine['graph'] | null;
  visualRootDir: string | null;
  visualTimestamp: number;
}

const graphRAGStateByOwner = new Map<string, GraphRAGOwnerState>();
const graphRAGOwnerScope = new AsyncLocalStorage<string>();

function emptyOwnerState(): GraphRAGOwnerState {
  return {
    embeddingIndex: null,
    engine: null,
    rootDir: null,
    timestamp: 0,
    visualGraph: null,
    visualRootDir: null,
    visualTimestamp: 0,
  };
}

function normalizeOwnerKey(ownerKey: unknown): string | null {
  return typeof ownerKey === 'string' && ownerKey.trim() ? ownerKey.trim() : null;
}

/**
 * Run fn with ownerKey as the GraphRAG owner, so absorb (codebase-tools ->
 * setGraphRAGState) and the graph-rag handlers read and write that owner's slot.
 * A multi-tenant host must wrap every tool call with the authenticated principal.
 */
export function runWithGraphRAGOwner<T>(ownerKey: string, fn: () => T): T {
  const owner = normalizeOwnerKey(ownerKey);
  if (!owner) throw new Error('runWithGraphRAGOwner requires a non-empty ownerKey');
  return graphRAGOwnerScope.run(owner, fn);
}

/** The owner of the current call: the scoped principal, else the local owner. */
export function currentGraphRAGOwner(): string {
  return graphRAGOwnerScope.getStore() ?? LOCAL_GRAPH_RAG_OWNER;
}

function ownerState(ownerKey: string = currentGraphRAGOwner()): GraphRAGOwnerState {
  return graphRAGStateByOwner.get(ownerKey) ?? emptyOwnerState();
}

function writableOwnerState(ownerKey: string): GraphRAGOwnerState {
  let state = graphRAGStateByOwner.get(ownerKey);
  if (!state) {
    state = emptyOwnerState();
    graphRAGStateByOwner.set(ownerKey, state);
  }
  return state;
}

/**
 * Set the structural graph used by visual selection tools, for the current
 * owner (or provenance.ownerKey).
 *
 * Visual graph context does not require HoloEmbed. Keeping this state separate
 * lets a verified stats-only HoloGraph cache serve visual agents without
 * starting a memory-heavy semantic-index rebuild.
 */
export function setVisualGraphState(
  graph: GraphRAGEngine['graph'],
  provenance: { rootDir?: string; timestamp?: number; ownerKey?: string } = {}
): void {
  const state = writableOwnerState(normalizeOwnerKey(provenance.ownerKey) ?? currentGraphRAGOwner());
  state.visualGraph = graph;
  state.visualRootDir = provenance.rootDir ?? null;
  state.visualTimestamp = provenance.timestamp ?? Date.now();
}

/**
 * Set the cached embedding index and RAG engine for the current owner (or
 * provenance.ownerKey). Called from codebase-tools after absorb.
 */
export function setGraphRAGState(
  embeddingIndex: SymbolSearchIndex,
  ragEngine: GraphRAGEngine,
  provenance: { rootDir?: string; timestamp?: number; ownerKey?: string } = {}
): void {
  const ownerKey = normalizeOwnerKey(provenance.ownerKey) ?? currentGraphRAGOwner();
  const state = writableOwnerState(ownerKey);
  state.embeddingIndex = embeddingIndex;
  state.engine = ragEngine;
  state.rootDir = provenance.rootDir ?? null;
  state.timestamp = provenance.timestamp ?? Date.now();
  setVisualGraphState(ragEngine.graph, { ...provenance, ownerKey });
}

/**
 * Get whether Graph RAG is initialized for the current owner.
 */
export function isGraphRAGReady(ownerKey?: string): boolean {
  const state = ownerState(normalizeOwnerKey(ownerKey) ?? currentGraphRAGOwner());
  return state.embeddingIndex !== null && state.engine !== null;
}

/** Status of the current owner's state; rootDir is only ever the caller's own. */
export function getGraphRAGStateStatus(ownerKey?: string): {
  ready: boolean;
  rootDir: string | null;
  timestamp: number | null;
  ageMs: number | null;
} {
  const owner = normalizeOwnerKey(ownerKey) ?? currentGraphRAGOwner();
  const state = ownerState(owner);
  return {
    ready: isGraphRAGReady(owner),
    rootDir: state.rootDir,
    timestamp: state.timestamp || null,
    ageMs: state.timestamp ? Date.now() - state.timestamp : null,
  };
}

/** Clear the current owner's state only. */
export function resetGraphRAGState(): void {
  graphRAGStateByOwner.delete(currentGraphRAGOwner());
}

/** Clear every owner's state (tests). */
export function resetGraphRAGStateForTests(): void {
  graphRAGStateByOwner.clear();
}

export async function handleGraphRagTool(
  name: string,
  args: Record<string, unknown>,
  ctx?: GraphRagToolContext
): Promise<unknown | null> {
  if (ctx !== undefined) {
    // A host that passes a context is multi-tenant: no principal, no state.
    const ownerKey = normalizeOwnerKey(ctx?.ownerKey);
    if (!ownerKey) {
      return {
        error: 'graph_rag_owner_required',
        hint: 'This tool reads per-caller absorb state; the request carried no authenticated caller.',
      };
    }
    return runWithGraphRAGOwner(ownerKey, () => handleGraphRagToolForOwner(name, args));
  }
  return handleGraphRagToolForOwner(name, args);
}

async function handleGraphRagToolForOwner(
  name: string,
  args: Record<string, unknown>
): Promise<unknown | null> {
  const { refuseNestedWorkspaceSliceForSemanticTools } = await import('./codebase-tools');
  const nestedSliceRefuse = await refuseNestedWorkspaceSliceForSemanticTools();
  if (nestedSliceRefuse) {
    return nestedSliceRefuse;
  }

  if (name === 'holo_visual_graph_context' && !ownerState().visualGraph) {
    await hydrateCachedVisualGraphStateFromCodebaseTools();
  } else if (
    (name === 'holo_semantic_search' || name === 'holo_ask_codebase') &&
    !isGraphRAGReady()
  ) {
    await hydrateCachedGraphRAGStateFromCodebaseTools();
  }

  switch (name) {
    case 'holo_semantic_search':
      return handleSemanticSearch(args);
    case 'holo_visual_graph_context':
      return handleVisualGraphContext(args);
    case 'holo_ask_codebase':
      return handleAskCodebase(args);
    default:
      return null;
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

// Disk hydration reads codebase-tools' process-wide absorb cache, which is not
// owner-keyed, so only the local single-user owner may hydrate from it. A scoped
// tenant gets only what it absorbed itself.
function ownerMayHydrateFromDisk(): boolean {
  return currentGraphRAGOwner() === LOCAL_GRAPH_RAG_OWNER;
}

async function hydrateCachedGraphRAGStateFromCodebaseTools(): Promise<void> {
  if (isGraphRAGReady()) return;
  if (!ownerMayHydrateFromDisk()) return;

  try {
    const { ensureCachedGraphRAGStateFromCodebaseTools } = await import('./codebase-tools');
    await ensureCachedGraphRAGStateFromCodebaseTools();
  } catch (err) {
    console.warn(`[GraphRAG] cached graph hydrate skipped: ${String(err)}`);
  }
}

async function hydrateCachedVisualGraphStateFromCodebaseTools(): Promise<void> {
  if (ownerState().visualGraph) return;
  if (!ownerMayHydrateFromDisk()) return;

  try {
    const { getAuthoritativeGraphForVisualContext } = await import('./codebase-tools');
    const state = await getAuthoritativeGraphForVisualContext();
    if (!state) return;
    setVisualGraphState(state.graph as GraphRAGEngine['graph'], {
      rootDir: state.rootDir,
      timestamp: state.timestamp,
    });
  } catch (err) {
    console.warn(`[HoloVisualGraph] authoritative graph hydrate skipped: ${String(err)}`);
  }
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

async function handleSemanticSearch(args: Record<string, unknown>): Promise<unknown> {
  const resolvedIndex = await resolveSemanticSearchIndex(args);
  if ('error' in resolvedIndex) {
    return resolvedIndex;
  }

  if (!resolvedIndex.index) {
    return {
      error: ABSORB_EMBEDDING_INDEX_ERROR,
      hint: ABSORB_HOLO_ABSORB_REPO_HINT,
    };
  }

  const query = args.query as string;
  const topK = (args.topK as number) ?? 10;
  const filters: Record<string, string | undefined> = {};
  if (args.language) filters.language = args.language as string;
  if (args.type) filters.type = args.type as string;
  if (args.file) filters.file = args.file as string;

  const hasFilters = filters.language || filters.type || filters.file;

  try {
    const includeWeak = args.includeWeak === true;
    let weak = 0;
    const options = { includeWeak, onWeak: (count: number) => (weak = count) };
    const { index } = resolvedIndex;
    const find = async (count: number, how: HybridSearchOptions): Promise<SearchResult[]> =>
      index.searchHybridWithFilters
        ? index.searchHybridWithFilters(query, count, hasFilters ? filters : undefined, how)
        : hasFilters
          ? index.searchWithFilters(query, count, filters)
          : index.searchHybrid
            ? index.searchHybrid(query, count)
            : index.search(query, count);
    const byPlaces = filters.type
      ? {}
      : await searchByPlaces(
          async () => {
            const picked = index.pickFiles?.(query, PLACE_FILES, filters) ?? [];
            if (picked.length === PLACE_FILES) return picked;
            // Few files share a word with the question: add what is closest otherwise.
            const seen = new Set(picked.flatMap(({ file, alsoIn = [] }) => [file, ...alsoIn]));
            const more = await find(PLACE_FILES, { includeWeak: true });
            return [...picked, ...more.filter(({ file }) => !seen.has(file))].slice(0, PLACE_FILES);
          },
          query,
          topK,
          includeWeak,
          index.projectWords?.()
        );
    const byWords = async (how: HybridSearchOptions): Promise<SearchResult[]> => {
      const hits = await find(topK, how);
      await addMatchingLines(hits, query);
      // A code file as a whole is only worth a place for the lines it can show.
      return hits.filter((hit) => !hit.symbol.words || hit.excerpt || hit.exactMatch);
    };
    const results = byPlaces.results ?? (await byWords(options));
    // The project does not speak of this: say how much was held back, as the search by words does.
    if (byPlaces.results?.length === 0) weak = (await byWords({ includeWeak: true })).length;

    return {
      query,
      indexSource: resolvedIndex.source,
      ...(resolvedIndex.manifestPath
        ? { holoGraphHoloEmbedManifest: resolvedIndex.manifestPath }
        : {}),
      ...(resolvedIndex.warning ? { warning: resolvedIndex.warning } : {}),
      ...(byPlaces.problem && { languageModel: byPlaces.problem }),
      results: results.map((r: SearchResult) => describeHit(r, args.includeScores === true)),
      count: results.length,
      ...(weak > 0 && {
        weakResultsHeldBack: weak,
        hint: `${results.length === 0 ? 'Nothing here shares enough of the question. ' : ''}Try the project's own words, or pass includeWeak: true to see the rest.`,
      }),
      filters: hasFilters ? filters : undefined,
    };
  } catch (err: unknown) {
    return {
      error: `Semantic search failed: ${err instanceof Error ? err.message : String(err)}`,
      hint: 'Embedding search failed. Shared GraphRAG uses HoloEmbed (structural is a legacy alias) with no API key. For exact structural code intelligence prefer HoloGraph (holo_query_codebase). OpenAI/Ollama/Xenova providers are low-level experiments only and are not valid shared GraphRAG embedding providers.',
    };
  }
}

/** Words find the files; the house search, or a language model when one is set up, picks the places in them. */
async function searchByPlaces(
  pick: () => Promise<SearchResult[]>,
  query: string,
  topK: number,
  includeWeak: boolean,
  project?: ProjectWords
): Promise<{ results?: SearchResult[]; problem?: string }> {
  const folder = languageModelFolder();
  const rootDir = cachedGraphRAGRootDir;
  // One or two words are a name to look up, not a question.
  if (!rootDir || query.trim().split(/\s+/).length < 3) return {};
  const byFile = new Map<string, SearchResult>();
  for (const hit of await pick()) if (!byFile.has(hit.file)) byFile.set(hit.file, hit);
  const files = [...byFile.keys()];
  let problem: string | undefined;
  let places = await placesByHouse(rootDir, files, query, topK, includeWeak, project);
  // A model finds something close to every question, so whether it is here at all stays with
  // the house, unless there is too little text to tell "not here" from "in other words".
  const here = places.length > 0 || includeWeak;
  if (folder && (here || (await tooLittleToJudge(rootDir, files)))) {
    try {
      places = await placesByMeaning(folder, rootDir, files, query, topK);
    } catch (err: unknown) {
      const why = err instanceof Error ? err.message : String(err);
      problem = `Not used, so results come from the search without a model: ${why}`;
    }
  }
  if (places.length === 0 && includeWeak) return { problem };
  const shown = new Map<string, SearchResult>();
  for (const { file, line, text, value } of places) {
    const hit = shown.get(file);
    if (hit) {
      hit.moreLines = [...(hit.moreLines ?? []), { line, text }];
      continue;
    }
    shown.set(file, {
      ...(byFile.get(file) as SearchResult),
      excerpt: { line, text },
      score: Math.round(value * 10_000) / 10_000,
    });
  }
  return { results: [...shown.values()], problem };
}

/** How many files, found by words, are read for places. */
const PLACE_FILES = 40;

/** Adds the best lines: most for the first result, fewer for the rest, to keep replies short. */
async function addMatchingLines(results: SearchResult[], query: string): Promise<void> {
  const rootDir = cachedGraphRAGRootDir;
  if (!rootDir) return;
  const seen = new Set<string>();
  await Promise.all(
    results.map(async (hit, rank) => {
      if (seen.has(hit.file)) return;
      seen.add(hit.file);
      if (hit.excerpt) {
        if (rank >= TAIL) return;
        // A text file already shows its best passage; the answer may stand in another one.
        const found = await matchingLines(rootDir, hit.file, query, MORE_BLOCKS + 2);
        const shown = hit.excerpt;
        const more = found.filter((block) => !overlap(block, shown)).slice(0, MORE_BLOCKS);
        if (more.length > 0) hit.moreLines = more;
        return;
      }
      const max = rank === 0 ? FIRST_BLOCKS : rank < TAIL ? MORE_BLOCKS : 1;
      const [best, ...more] = await matchingLines(rootDir, hit.file, query, max);
      if (!best) return;
      hit.excerpt = best;
      if (more.length > 0) hit.moreLines = more;
    })
  );
}

const FIRST_BLOCKS = 4;
const MORE_BLOCKS = 2;
/** From this rank on, one block is enough. */
const TAIL = 5;

function overlap(a: TextChunk, b: TextChunk): boolean {
  const end = ({ line, text }: TextChunk): number => line + text.split('\n').length;
  return a.line < end(b) && b.line < end(a);
}

/** One result, holding only what helps the reader; empty fields are left out. */
function describeHit(r: SearchResult, includeScores: boolean): Record<string, unknown> {
  const { symbol, excerpt } = r;
  const doc = symbol.docComment?.split('\n')[0];
  return {
    name: symbol.owner ? `${symbol.owner}.${symbol.name}` : symbol.name,
    type: r.type,
    file: r.file,
    line: excerpt?.line ?? symbol.line,
    ...(excerpt
      ? { text: excerpt.text }
      : {
          ...(symbol.signature && { signature: symbol.signature }),
          ...(doc && { docComment: doc }),
        }),
    ...(r.moreLines && { moreLines: r.moreLines }),
    ...(r.alsoIn && {
      alsoIn: r.alsoIn.slice(0, 5),
      ...(r.alsoIn.length > 5 && { alsoInOmitted: r.alsoIn.length - 5 }),
    }),
    score: r.score,
    ...(includeScores && {
      language: symbol.language,
      vectorScore: r.vectorScore ?? null,
      lexicalScore: r.lexicalScore ?? null,
      exactMatch: r.exactMatch ?? false,
      matchKind: r.matchKind ?? 'semantic',
    }),
  };
}

async function resolveSemanticSearchIndex(
  args: Record<string, unknown>
): Promise<
  | { index: SymbolSearchIndex; source: string; manifestPath?: string; warning?: string }
  | { error: string; hint: string }
> {
  const { embeddingIndex: cachedEmbeddingIndex } = ownerState();
  if (args.useCachedAbsorbIndex === true) {
    return cachedEmbeddingIndex
      ? { index: cachedEmbeddingIndex, source: 'cached-embedding-index' }
      : {
          error: ABSORB_EMBEDDING_INDEX_ERROR,
          hint: ABSORB_HOLO_ABSORB_REPO_HINT,
        };
  }

  // Checked before anything touches the disk, and the refusal does not repeat the path:
  // a "no such file" or a parse error would already tell the caller what is on the server.
  const requestedManifestPath = stringArg(args.holoGraphHoloEmbedManifest);
  if (requestedManifestPath && !manifestArgumentAllowed()) {
    return {
      error:
        'holoGraphHoloEmbedManifest names a file on this server, which callers may not do here.',
      hint:
        "Leave it out: search then uses the operator's HOLOGRAPH_HOLOEMBED_MANIFEST, the promoted release, or the cached absorb index. " +
        'On a single-user local server the operator can set HOLOGRAPH_HOLOEMBED_MANIFEST_ARG=allow.',
    };
  }
  const explicitManifestPath =
    requestedManifestPath ?? stringArg(process.env.HOLOGRAPH_HOLOEMBED_MANIFEST);

  // A fresh in-session cached index (holo_absorb_repo of the CURRENT repo) is the ground
  // truth for this query. The promoted DEFAULT manifest is a FIXED shared release that may
  // be built on a DIFFERENT repo (it currently ships an mcp-orchestrator model) or lag the
  // working tree — silently serving it returned confident wrong-repo results. Prefer the
  // cached index; the default manifest is a last-resort fallback for sessions with no
  // in-session absorb. An explicit manifest (arg or env) still wins over both.
  if (!explicitManifestPath && cachedEmbeddingIndex) {
    return { index: cachedEmbeddingIndex, source: 'cached-embedding-index' };
  }

  const defaultManifestPath = explicitManifestPath
    ? undefined
    : resolveDefaultHoloGraphHoloEmbedManifestPath();
  const manifestPath = explicitManifestPath ?? defaultManifestPath;
  if (!manifestPath) {
    return cachedEmbeddingIndex
      ? { index: cachedEmbeddingIndex, source: 'cached-embedding-index' }
      : {
          error: ABSORB_EMBEDDING_INDEX_ERROR,
          hint: ABSORB_HOLO_ABSORB_REPO_HINT,
        };
  }

  try {
    const index = await createHoloGraphHoloEmbedSearchIndexFromManifest({
      manifestPath,
      expectedHoloEmbedQueryTowerSha256: defaultManifestPath
        ? DEFAULT_HOLOGRAPH_HOLOEMBED_STUDENT_SHA256
        : undefined,
    });
    return {
      index,
      source: 'holograph-holoembed-manifest',
      manifestPath,
      // Fail loud: reached only when there is no explicit manifest AND no in-session
      // cached index, so the promoted DEFAULT release was used — it is not guaranteed to
      // match the queried repo. Surface it so a wrong-repo index is never silent.
      ...(defaultManifestPath
        ? {
            warning:
              `Semantic search used the promoted DEFAULT HoloGraph/HoloEmbed release manifest ` +
              `(${manifestPath}) — NOT guaranteed to match the queried repo (it may be built on a ` +
              `different codebase). For repo-accurate results run holo_absorb_repo for the current ` +
              `repo, or pass useCachedAbsorbIndex:true / an explicit holoGraphHoloEmbedManifest.`,
          }
        : {}),
    };
  } catch (err) {
    return {
      error: `HoloGraph/HoloEmbed manifest search failed (${manifestPath}): ${
        err instanceof Error ? err.message : String(err)
      }`,
      hint: 'Verify the manifest schema, graphPath, nodeEmbeddingPath, and that the HoloEmbed query provider dimension matches the HoloGraph node embedding dimension.',
    };
  }
}

/**
 * Whether a CALLER may name the manifest file (the holoGraphHoloEmbedManifest argument).
 *
 * The argument is a path on the server's disk. The loader reads it, reads and hashes
 * every file it lists (absolute paths included), and reports what it found. So a hosted
 * caller holding only tools:codebase could point it at any absolute, relative or `..`
 * path and learn whether a file exists, its JSON `schema` field, the start of a non-JSON
 * file through the parse error, and the sha256 of any file a crafted manifest lists
 * (task 7qz0, 2026-10-08; on main since 3129e2c3d7, 2026-07-05).
 *
 * The refusal lives here because both hosts reach this code: mcp-server's host-path gate
 * admits plain relative paths, which resolve against the server's own folder, and the
 * absorb host has no path gate at all. No caller in either repo passes this argument.
 *
 * Off unless the operator turns it on for a single-user local server
 * (HOLOGRAPH_HOLOEMBED_MANIFEST_ARG=allow). The operator's own
 * HOLOGRAPH_HOLOEMBED_MANIFEST is unaffected.
 */
export function manifestArgumentAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.HOLOGRAPH_HOLOEMBED_MANIFEST_ARG?.trim().toLowerCase() === 'allow';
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

function stringArg(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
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

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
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

function handleVisualGraphContext(args: Record<string, unknown>): Record<string, unknown> {
  const {
    visualGraph: cachedVisualGraph,
    visualRootDir: cachedVisualGraphRootDir,
    visualTimestamp: cachedVisualGraphTimestamp,
  } = ownerState();
  if (!cachedVisualGraph) {
    return {
      error: ABSORB_GRAPH_RAG_ENGINE_ERROR,
      hint: ABSORB_HOLO_ABSORB_REPO_HINT,
    };
  }

  const selectedNodeIds = readStringArray(args.selectedNodeIds);
  const maxNeighbors =
    typeof args.maxNeighbors === 'number' && Number.isFinite(args.maxNeighbors)
      ? Math.max(0, Math.floor(args.maxNeighbors))
      : 100;
  const manager = new GraphSelectionManager(cachedVisualGraph);
  for (const nodeId of selectedNodeIds) manager.select(nodeId);
  const context = manager.getSelectionContext();
  const visualFocus = manager.getVisualFocus(undefined, maxNeighbors);

  return {
    selectedNodeIds,
    context: context.text,
    symbolCount: context.symbolCount,
    fileCount: context.fileCount,
    communities: context.communities,
    visualGraphEvidence: visualFocus,
    quality: {
      resolutionRate: visualFocus.resolutionRate,
      resolvedNodeCount: visualFocus.citations.length,
      unresolvedNodeCount: visualFocus.unresolvedNodeIds.length,
      directNeighborCount: visualFocus.neighborNodeIds.length,
      selectedEdgeCount: visualFocus.selectedEdgeCount,
    },
    graphState: {
      rootDir: cachedVisualGraphRootDir,
      timestamp: cachedVisualGraphTimestamp || null,
      ageMs: cachedVisualGraphTimestamp ? Date.now() - cachedVisualGraphTimestamp : null,
      semanticIndexReady: isGraphRAGReady(),
    },
  };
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
  const { embeddingIndex: cachedEmbeddingIndex, engine: cachedGraphRAGEngine } = ownerState();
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
          const provider = await createHoloLlamaSynthesisProvider({
            profile: args.holoLlamaProfile,
            endpoint: args.holoLlamaEndpoint,
            model: llmModel,
          });
          llmAdapter = provider;
          holoLlamaReceipt = provider.receipt;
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
