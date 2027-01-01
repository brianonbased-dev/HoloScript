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

import { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { SearchResult } from '../engine/EmbeddingIndex';
import { matchingLines } from '../engine/code-lines';
import { asksTwo } from '../engine/HybridRetrieval';
import {
  type FittingFunction,
  missingWords,
  placesByHouse,
  tooLittleToJudge,
  unknownName,
} from '../engine/house-search';
import type { ProjectWords } from '../engine/is-it-here';
import { areTexts, type Place } from '../engine/telling-lines';
import { closeness, languageModelFolder, placesByMeaning } from '../engine/meaning';
import type { TextChunk } from '../engine/types';
import type { HybridSearchOptions, SymbolSearchIndex } from '../engine/SearchIndex';
import type { GraphRAGEngine } from '../engine/GraphRAGEngine';
import { uploadBelongsToCaller } from './upload-owner';
import { GraphSelectionManager } from '../engine/visualization/GraphSelectionManager';
import {
  createHoloGraphHoloEmbedSearchIndexFromManifest,
  DEFAULT_HOLOGRAPH_HOLOEMBED_STUDENT_SHA256,
  resolveDefaultHoloGraphHoloEmbedManifestPath,
} from '../engine/HoloGraphHoloEmbedManifest';
import { functionsIn } from '../engine/functions';
import {
  ABSORB_EMBEDDING_INDEX_ERROR,
  ABSORB_GRAPH_RAG_ENGINE_ERROR,
  ABSORB_HOLO_ABSORB_REPO_HINT,
} from './graph-rag-prerequisite';
// =============================================================================
// TOOL DEFINITIONS
// =============================================================================

export const graphSearchTools: Tool[] = [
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
            "Also return results that share few of the words in the question. By default they are held back and counted in weakResultsHeldBack, and an empty list comes with a verdict: 'not here' when the project never uses a name you asked about, 'not found' when it may still be here in other words.",
        },
        whole: {
          type: 'boolean',
          description:
            'Show whole passages instead of only the lines that fit the question best. The reply is about three times as long; use it when the lines alone do not settle the question.',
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
];

// =============================================================================
// HANDLER
// =============================================================================

// These will be set by codebase-tools.ts when absorb completes
let cachedEmbeddingIndex: SymbolSearchIndex | null = null;
let cachedGraphRAGEngine: GraphRAGEngine | null = null;
let cachedGraphRAGRootDir: string | null = null;
let cachedGraphRAGTimestamp = 0;
let cachedVisualGraph: GraphRAGEngine['graph'] | null = null;
let cachedVisualGraphRootDir: string | null = null;
let cachedVisualGraphTimestamp = 0;

/**
 * Set the structural graph used by visual selection tools.
 *
 * Visual graph context does not require HoloEmbed. Keeping this state separate
 * lets a verified stats-only HoloGraph cache serve visual agents without
 * starting a memory-heavy semantic-index rebuild.
 */
export function setVisualGraphState(
  graph: GraphRAGEngine['graph'],
  provenance: { rootDir?: string; timestamp?: number } = {}
): void {
  cachedVisualGraph = graph;
  cachedVisualGraphRootDir = provenance.rootDir ?? null;
  cachedVisualGraphTimestamp = provenance.timestamp ?? Date.now();
}

/**
 * Set the cached embedding index and RAG engine (called from codebase-tools after absorb).
 */
export function setGraphRAGState(
  embeddingIndex: SymbolSearchIndex,
  ragEngine: GraphRAGEngine,
  provenance: { rootDir?: string; timestamp?: number } = {}
): void {
  cachedEmbeddingIndex = embeddingIndex;
  cachedGraphRAGEngine = ragEngine;
  cachedGraphRAGRootDir = provenance.rootDir ?? null;
  cachedGraphRAGTimestamp = provenance.timestamp ?? Date.now();
  setVisualGraphState(ragEngine.graph, provenance);
}

/** What one call may answer from. */
export interface SearchState {
  index: SymbolSearchIndex | null;
  engine: GraphRAGEngine | null;
  rootDir: string | null;
  timestamp: number;
}

/**
 * What the last absorb left ready, as the current caller may see it: files another caller
 * sent in read as nothing at all. This process has one such slot, and another call can fill
 * it during any await, so take this once and answer only from what it returned.
 */
export function graphRAGState(): SearchState {
  if (cachedGraphRAGEngine && !uploadBelongsToCaller(cachedGraphRAGEngine.graph))
    return { index: null, engine: null, rootDir: null, timestamp: 0 };
  return {
    index: cachedEmbeddingIndex,
    engine: cachedGraphRAGEngine,
    rootDir: cachedGraphRAGRootDir,
    timestamp: cachedGraphRAGTimestamp,
  };
}

/** The same for the structural graph that visual tools use. */
function visualGraphState(): Omit<SearchState, 'index' | 'engine'> & {
  graph: GraphRAGEngine['graph'] | null;
} {
  if (!uploadBelongsToCaller(cachedVisualGraph))
    return { graph: null, rootDir: null, timestamp: 0 };
  return {
    graph: cachedVisualGraph,
    rootDir: cachedVisualGraphRootDir,
    timestamp: cachedVisualGraphTimestamp,
  };
}

/**
 * Get whether Graph RAG is ready for the current caller.
 */
export function isGraphRAGReady(): boolean {
  const { index, engine } = graphRAGState();
  return index !== null && engine !== null;
}

export function getGraphRAGStateStatus(): {
  ready: boolean;
  rootDir: string | null;
  timestamp: number | null;
  ageMs: number | null;
} {
  const { rootDir, timestamp } = graphRAGState();
  return {
    ready: isGraphRAGReady(),
    rootDir,
    timestamp: timestamp || null,
    ageMs: timestamp ? Date.now() - timestamp : null,
  };
}

export function resetGraphRAGState(): void {
  cachedEmbeddingIndex = null;
  cachedGraphRAGEngine = null;
  cachedGraphRAGRootDir = null;
  cachedGraphRAGTimestamp = 0;
  cachedVisualGraph = null;
  cachedVisualGraphRootDir = null;
  cachedVisualGraphTimestamp = 0;
}

export const resetGraphRAGStateForTests = resetGraphRAGState;

/**
 * Load the saved index when this process has none. Returns a refusal, or null to go on.
 * A caller that brings its own index (`ownIndex`) needs none of this project's.
 */
export async function prepareGraphSearch(ownIndex = false): Promise<unknown | null> {
  const { refuseNestedWorkspaceSliceForSemanticTools } = await import('./codebase-tools');
  const nestedSliceRefuse = await refuseNestedWorkspaceSliceForSemanticTools();
  if (nestedSliceRefuse) return nestedSliceRefuse;
  if (isGraphRAGReady()) return null;
  const refusal = await hydrateCachedGraphRAGStateFromCodebaseTools();
  // Said here, so that a project that changed is not answered from some other index.
  return isGraphRAGReady() || ownIndex ? null : refusal;
}

export async function handleGraphSearchTool(
  name: string,
  args: Record<string, unknown>
): Promise<unknown | null> {
  switch (name) {
    case 'holo_semantic_search':
      return (
        (await prepareGraphSearch(
          Boolean(
            stringArg(args.holoGraphHoloEmbedManifest) ??
            stringArg(process.env.HOLOGRAPH_HOLOEMBED_MANIFEST)
          )
        )) ?? handleSemanticSearch(args)
      );
    case 'holo_visual_graph_context': {
      const { refuseNestedWorkspaceSliceForSemanticTools } = await import('./codebase-tools');
      const nestedSliceRefuse = await refuseNestedWorkspaceSliceForSemanticTools();
      if (nestedSliceRefuse) return nestedSliceRefuse;
      if (!visualGraphState().graph) await hydrateCachedVisualGraphStateFromCodebaseTools();
      return handleVisualGraphContext(args);
    }
    default:
      return null;
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

async function hydrateCachedGraphRAGStateFromCodebaseTools(): Promise<unknown | null> {
  if (isGraphRAGReady()) return null;

  try {
    const { ensureCachedGraphRAGStateFromCodebaseTools } = await import('./codebase-tools');
    return (await ensureCachedGraphRAGStateFromCodebaseTools()).refusal ?? null;
  } catch (err) {
    console.warn(`[GraphRAG] cached graph hydrate skipped: ${String(err)}`);
    return null;
  }
}

async function hydrateCachedVisualGraphStateFromCodebaseTools(): Promise<void> {
  if (visualGraphState().graph) return;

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

async function handleSemanticSearch(args: Record<string, unknown>): Promise<unknown> {
  const own = graphRAGState();
  const resolvedIndex = await resolveSemanticSearchIndex(args, own.index);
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
    const scores = args.includeScores === true;
    let weak = 0;
    const { index } = resolvedIndex;
    // Read with the project, so only true of the project's own index.
    const read = index === own.index ? own.engine?.graph?.fileHashes : null;
    const fingerprint = (file: string): string | undefined => read?.[file];
    const options = { includeWeak, fingerprint, onWeak: (count: number) => (weak = count) };
    const find = async (count: number, how: HybridSearchOptions): Promise<SearchResult[]> =>
      index.searchHybridWithFilters
        ? index.searchHybridWithFilters(query, count, hasFilters ? filters : undefined, how)
        : hasFilters
          ? index.searchWithFilters(query, count, filters)
          : index.searchHybrid
            ? index.searchHybrid(query, count)
            : index.search(query, count);
    const project = index.projectWords?.();
    const byPlaces = filters.type
      ? {}
      : await searchByPlaces(
          own,
          async () => {
            const picked = index.pickFiles?.(query, PLACE_FILES, filters, fingerprint) ?? [];
            if (picked.length >= ENOUGH_FILES) return picked;
            // Few files share a word with the question: add what is closest otherwise.
            const seen = new Set(picked.flatMap(({ file, alsoIn = [] }) => [file, ...alsoIn]));
            const more = await find(PLACE_FILES, { includeWeak: true, fingerprint });
            return [...picked, ...more.filter(({ file }) => !seen.has(file))].slice(0, PLACE_FILES);
          },
          query,
          topK,
          includeWeak,
          project,
          args.whole === true
        );
    const byWords = async (how: HybridSearchOptions): Promise<SearchResult[]> => {
      const hits = await find(topK, how);
      await addMatchingLines(own.rootDir, hits, query);
      // A code file as a whole is only worth a place for the lines it can show.
      return hits.filter((hit) => !hit.symbol.words || hit.excerpt || hit.exactMatch);
    };
    const results = byPlaces.results ?? (await byWords(options));
    if (byPlaces.held !== undefined)
      weak = byPlaces.held || (await byWords({ includeWeak: true, fingerprint })).length;

    return {
      // Lines name their file, so where the index came from only matters when it is not this one.
      ...(!(byPlaces.results && index === own.index) && {
        indexSource: resolvedIndex.source,
      }),
      ...(resolvedIndex.manifestPath
        ? { holoGraphHoloEmbedManifest: resolvedIndex.manifestPath }
        : {}),
      ...(resolvedIndex.warning ? { warning: resolvedIndex.warning } : {}),
      ...(byPlaces.problem && { languageModel: byPlaces.problem }),
      results: results.map((r) => (byPlaces.results ? describePlace : describeHit)(r, scores)),
      ...(byPlaces.functions?.length && { functions: functionList(byPlaces.functions) }),
      count: results.length,
      ...(weak > 0 && { weakResultsHeldBack: weak }),
      ...withSecondQuestion(
        byPlaces.asksTwo,
        await sayWhatIsMissing(
          own.rootDir,
          query,
          results.length,
          weak,
          byPlaces.unknown,
          byPlaces.doubtful,
          byPlaces.certain,
          index === own.index ? project : undefined,
          index === own.index ? (own.engine?.graph?.unreadDocuments?.() ?? []) : []
        )
      ),
      filters: hasFilters ? filters : undefined,
    };
  } catch (err: unknown) {
    return {
      error: `Semantic search failed: ${err instanceof Error ? err.message : String(err)}`,
      hint: 'Embedding search failed. Shared GraphRAG uses HoloEmbed (structural is a legacy alias) with no API key. For exact structural code intelligence prefer HoloGraph (holo_query_codebase). OpenAI/Ollama/Xenova providers are low-level experiments only and are not valid shared GraphRAG embedding providers.',
    };
  }
}

/** One reply has room for about three sections, so each of two things is found best on its own. */
function withSecondQuestion<T extends { hint?: string }>(asksTwo: boolean | undefined, said: T): T {
  if (!asksTwo) return said;
  const advice =
    'This asks for two things: if one is not answered here, ask for it in a full question of its own.';
  return { ...said, hint: said.hint ? `${said.hint} ${advice}` : advice };
}

/** Enough names to go and look, without filling a short reply. */
const UNREAD_SHOWN = 3;

/** Tells "it is not here" from "I did not find it": an empty list alone reads as the first. */
async function sayWhatIsMissing(
  rootDir: string | null,
  query: string,
  found: number,
  weak: number,
  unknown: string | undefined,
  /** Whether what is shown may be about something else; unknown for code. */
  doubtful: boolean | undefined,
  /** What a language model says of it, when one is set up. */
  certain: boolean | undefined,
  project: ProjectWords | undefined,
  unread: string[]
): Promise<{ verdict?: 'not here' | 'not found'; hint?: string }> {
  const { names, words } =
    unknown || !project || !rootDir
      ? { names: unknown ? [unknown] : [], words: [] }
      : await missingWords(rootDir, query, project);
  const nowhere = (what: string, list: string[]): string =>
    `No indexed file ${what} ${list.join(' or ')} (files over 1 MB are not indexed).`;
  if (found > 0) {
    if (names.length > 0)
      return { hint: `${nowhere('uses the name', names)} Check that these are about it.` };
    if (words.length > 0) {
      // One everyday word may well be missing; two say that it is about something else.
      const isLikelyIt = certain ?? (doubtful === false && words.length === 1);
      const doubt = isLikelyIt ? '' : ' What is shown may not answer that.';
      return { hint: `${nowhere('holds the word', words)}${doubt}` };
    }
    if (doubtful)
      return { hint: 'What is shown holds little of the question, and may not answer it.' };
    const rest = "Try the project's own words, or pass includeWeak: true to see the rest.";
    return weak > 0 ? { hint: rest } : {};
  }
  const closest = 'Pass includeWeak: true to see what comes closest.';
  const shown = unread.slice(0, UNREAD_SHOWN).join(', ');
  const rest = unread.length > UNREAD_SHOWN ? ` and ${unread.length - UNREAD_SHOWN} more` : '';
  const closed =
    unread.length > 0 ? ` No text could be read from ${shown}${rest}: it may be in there.` : '';
  if (names.length > 0) {
    const verdict = unread.length > 0 ? 'not found' : 'not here';
    return { verdict, hint: `${nowhere('uses the name', names)}${closed} ${closest}` };
  }
  const why = (words.length > 0 ? ` ${nowhere('holds the word', words)}` : '') + closed;
  return {
    verdict: 'not found',
    hint: `This is not a no: it may be here in other words.${why} ${closest}`,
  };
}

/** Words find the files; the house search, or a language model when one is set up, picks the places in them. */
async function searchByPlaces(
  { rootDir, engine }: SearchState,
  pick: () => Promise<SearchResult[]>,
  query: string,
  topK: number,
  includeWeak: boolean,
  project?: ProjectWords,
  whole = false
): Promise<{
  results?: SearchResult[];
  problem?: string;
  held?: number;
  unknown?: string;
  functions?: FittingFunction[];
  /** Shown, but it holds little of the question. */
  doubtful?: boolean;
  /** Whether a language model finds it so close that missing words do not matter. */
  certain?: boolean;
  /** A question to a text that asks for two things. */
  asksTwo?: boolean;
}> {
  const folder = languageModelFolder();
  // One or two words are a name to look up, not a question.
  if (!rootDir || query.trim().split(/\s+/).length < 3) return {};
  if (project && !includeWeak) {
    const unknown = await unknownName(rootDir, query, project);
    if (unknown) return { results: [], unknown };
  }
  const byFile = new Map<string, SearchResult>();
  for (const hit of await pick()) if (!byFile.has(hit.file)) byFile.set(hit.file, hit);
  const files = [...byFile.keys()];
  let problem: string | undefined;
  // Counted as the same question shows them with includeWeak.
  let held = 0;
  const count = (weak: Place[]): void => void (held = new Set(weak.map(({ file }) => file)).size);
  const graph = engine?.graph;
  let functions: FittingFunction[] = [];
  const fitting = graph && {
    of: (file: string, lines: readonly string[]) => functionsIn(graph, file, lines),
    onFound: (found: FittingFunction[]) => void (functions = found),
  };
  let doubtful = areTexts(files) ? false : undefined;
  const isText = doubtful === false;
  const unused = (err: unknown): string => {
    const why = err instanceof Error ? err.message : String(err);
    return `Not used, so results come from the search without a model: ${why}`;
  };
  const close = folder
    ? (asked: string, sections: { file: string; lines: string[] }[]) =>
        closeness(
          folder,
          asked,
          sections.map(({ file, lines }) => ({ file, text: lines.join('\n') }))
        ).catch((err: unknown) => void (problem = unused(err)))
    : undefined;
  let certain: boolean | undefined;
  const onDoubt = (isDoubtful: boolean, isCertain?: boolean): void => {
    doubtful = isDoubtful;
    certain = isCertain;
  };
  const more = [includeWeak, project, count, whole, fitting, onDoubt, close] as const;
  let places = await placesByHouse(rootDir, files, query, topK, ...more);
  // In code a model finds something close to every question, so whether it is here at all stays
  // with the house, unless there is too little text to tell "not here" from "in other words".
  const here = places.length > 0 || includeWeak;
  // In a text the model has had its say already.
  if (folder && !isText && (here || (await tooLittleToJudge(rootDir, files)))) {
    try {
      places = await placesByMeaning(folder, rootDir, files, query, topK);
    } catch (err: unknown) {
      problem = unused(err);
    }
  }
  const two = { asksTwo: isText && asksTwo(query) };
  if (places.length === 0)
    return includeWeak ? { problem, ...two } : { results: [], problem, held, ...two };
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
  return { results: [...shown.values()], problem, functions, doubtful, certain, ...two };
}

/** How many files, found by words, are read for places. */
const PLACE_FILES = 40;
/** With fewer files that share a word with the question, those closest otherwise are read too. */
const ENOUGH_FILES = 10;

/** Adds the best lines: most for the first result, fewer for the rest, to keep replies short. */
async function addMatchingLines(
  rootDir: string | null,
  results: SearchResult[],
  query: string
): Promise<void> {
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
    ...moreLines(r),
    ...copies(r),
    score: r.score,
    ...(includeScores && scoresOf(r)),
  };
}

/** Lines of a file. They speak for themselves, so the reply spends nothing on labels. */
function describePlace(r: SearchResult, includeScores: boolean): Record<string, unknown> {
  return {
    file: r.file,
    line: r.excerpt?.line,
    text: r.excerpt?.text,
    ...moreLines(r),
    ...copies(r),
    ...(includeScores && { score: r.score, ...scoresOf(r) }),
  };
}

/** Per file, the lines a function takes up and its name. */
function functionList(functions: FittingFunction[]): Record<string, Record<string, string>> {
  const list: Record<string, Record<string, string>> = {};
  for (const { file, name, from, to } of functions) (list[file] ??= {})[`${from}-${to}`] = name;
  return list;
}

/** Other places in the same file: line number to text. */
function moreLines({ moreLines: more }: SearchResult): Record<string, unknown> {
  return more ? { moreLines: Object.fromEntries(more.map(({ line, text }) => [line, text])) } : {};
}

function copies({ alsoIn }: SearchResult): Record<string, unknown> {
  if (!alsoIn) return {};
  const omitted = alsoIn.length - 5;
  return { alsoIn: alsoIn.slice(0, 5), ...(omitted > 0 && { alsoInOmitted: omitted }) };
}

function scoresOf(r: SearchResult): Record<string, unknown> {
  return {
    language: r.symbol.language,
    vectorScore: r.vectorScore ?? null,
    lexicalScore: r.lexicalScore ?? null,
    exactMatch: r.exactMatch ?? false,
    matchKind: r.matchKind ?? 'semantic',
  };
}

async function resolveSemanticSearchIndex(
  args: Record<string, unknown>,
  ownIndex: SymbolSearchIndex | null
): Promise<
  | { index: SymbolSearchIndex; source: string; manifestPath?: string; warning?: string }
  | { error: string; hint: string }
> {
  if (args.useCachedAbsorbIndex === true) {
    return ownIndex
      ? { index: ownIndex, source: 'cached-embedding-index' }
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
  if (!explicitManifestPath && ownIndex) {
    return { index: ownIndex, source: 'cached-embedding-index' };
  }

  const defaultManifestPath = explicitManifestPath
    ? undefined
    : resolveDefaultHoloGraphHoloEmbedManifestPath();
  const manifestPath = explicitManifestPath ?? defaultManifestPath;
  if (!manifestPath) {
    return ownIndex
      ? { index: ownIndex, source: 'cached-embedding-index' }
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

export function stringArg(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function handleVisualGraphContext(args: Record<string, unknown>): Record<string, unknown> {
  const own = visualGraphState();
  if (!own.graph) {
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
  const manager = new GraphSelectionManager(own.graph);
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
      rootDir: own.rootDir,
      timestamp: own.timestamp || null,
      ageMs: own.timestamp ? Date.now() - own.timestamp : null,
      semanticIndexReady: isGraphRAGReady(),
    },
  };
}
