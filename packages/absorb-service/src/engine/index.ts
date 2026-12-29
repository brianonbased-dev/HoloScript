/**
 * HoloScript Codebase Absorption Engine
 *
 * Ingests any codebase, builds a knowledge graph, and auto-generates
 * navigable .holo compositions for spatial code visualization.
 * Supports Graph RAG queries and interactive 3D exploration.
 *
 * @version 2.0.0
 */

// Core types
export type {
  SupportedLanguage,
  ExternalSymbolType,
  ExtendedSymbolType,
  ExternalSymbolDefinition,
  ImportEdge,
  CallEdge,
  EmitSite,
  ListenSite,
  EventEdge,
  ProvenanceEdge,
  LanguageAdapter,
  SyntaxNode,
  ParseTree,
  ScanOptions,
  ScannedFile,
  ScanStats,
  ScanError,
  SecretRedaction,
  ScanResult,
} from './types';

// Adapter management
export { AdapterManager } from './AdapterManager';

// Adapter registry
export {
  registerAdapter,
  getAdapterForFile,
  getAdapterForLanguage,
  getSupportedLanguages,
  getSupportedExtensions,
  detectLanguage,
} from './adapters';

// Individual adapters
// TypeScript/JavaScript, Rust, Go, Python, and Ruby are ALL data-driven
// (language-adapters/*.holo → LANGUAGE_TRAITS → TreeSitterTraitAdapter); there
// is no TypeScriptAdapter / RustAdapter / GoAdapter / PythonAdapter class to
// re-export. Use the generic TreeSitterTraitAdapter (re-exported from
// ./adapters) with the desired LanguageTrait for direct extraction.
export { TreeSitterTraitAdapter } from './adapters/TreeSitterTraitAdapter';
export { HoloAdapter, isNativeAdapter } from './adapters/HoloAdapter';
export { PaperAdapter } from './adapters/PaperAdapter';
export { PaperTexAdapter } from './adapters/PaperTexAdapter';
// A19 paper ingest + claim links + replay/cascade binding
export {
  parseMarkdownStructure,
  parseTexStructure,
  parseClaimLedger,
  diffLedgerCells,
  rewriteLedgerCells,
  ingestPaperClaims,
  queryClaimLinks,
  paperIdFromPath,
  runCascade,
  replayAnswer,
  CASCADE_LAYERS,
} from './paper';
export {
  canonicalJson,
  computeEvidenceHash,
  computeGraphSnapshotHash,
  verifyCascadeChain,
  CascadeBinder,
  buildReplayEnvelope,
} from './AnswerProvenance';
export type { ReplayEnvelope, CascadeLayerRecord, CascadeVerification } from './AnswerProvenance';
export type { HoloParseTree } from './adapters/HoloAdapter';

// Scanner + Graph
export { CodebaseScanner } from './CodebaseScanner';
export { maskSecrets } from './secret-guard';
export type { SecretFinding } from './secret-guard';
export type { PlannedScanBatch, ScanInBatchesOptions, ScanPlan } from './CodebaseScanner';
export { CodebaseGraph } from './CodebaseGraph';
export type {
  CodebaseGraphStats,
  SymbolQuery,
  CallChain,
  CallChainOptions,
  ImpactTruncationReason,
  ImpactTraversalOptions,
  ImpactTraversalReceipt,
  CommunityAwareImpactReceipt,
} from './CodebaseGraph';
export { ClaimNetworkGraph } from './ClaimNetworkGraph';
export type {
  ClaimGraphNodeKind,
  ClaimProofStatus,
  ClaimGraphEdgeKind,
  ClaimGraphNode,
  ClaimGraphEdge,
  ClaimGraphEdgeInput,
  ClaimGraphPath,
  DependencyChainEntry,
  RevenueCascadeLine,
  RevenueCascade,
  RevenueCascadeOptions,
  ProofAdjacencyFrame,
  ProofAdjacencyQuery,
  VerifiedSolverMatch,
  SolverMapResolution,
  VerifiedClaimProofSurface,
  ClaimDischargeReceipt,
  ClaimProverInput,
  ClaimProverDischarge,
  ClaimProver,
  ClaimRouterStatus,
  ClaimRouterReason,
  ClaimRouterAttempt,
  ClaimRouterOptions,
  ClaimRouterResult,
  ClaimableGap,
  ClaimNetworkGraphSnapshot,
} from './ClaimNetworkGraph';
export { CommunityDetector } from './CommunityDetector';

// Worker Pool (Phase 9: Parallel scanning support)
export { WorkerPool } from './workers/WorkerPool';

// Emitter
export { HoloEmitter } from './HoloEmitter';
export type { EmitOptions, LayoutMode } from './HoloEmitter';

// Layouts
export { forceDirectedLayout } from './layouts/ForceDirectedLayout';
export type { LayoutNode, LayoutEdge, ForceLayoutOptions } from './layouts/ForceDirectedLayout';
export { layeredLayout } from './layouts/LayeredLayout';
export type { LayeredLayoutOptions } from './layouts/LayeredLayout';

// Visualization
export { CodebaseSceneCompiler } from './visualization/CodebaseSceneCompiler';
export type {
  SceneComposition,
  SceneObject,
  SceneSpatialGroup,
  SceneEdge,
  SceneCompilerOptions,
} from './visualization/CodebaseSceneCompiler';
export { CodebaseTheme } from './visualization/CodebaseTheme';
export type { ThemeOptions, VisualStyle } from './visualization/CodebaseTheme';
export { EdgeRenderer } from './visualization/EdgeRenderer';
export type { RenderedEdge, EdgeRenderOptions } from './visualization/EdgeRenderer';

// Git Change Detection (incremental absorb)
export { GitChangeDetector } from './GitChangeDetector';
export type { GitChangeResult, FileContentHash } from './GitChangeDetector';

// Graph RAG
export { EmbeddingIndex } from './EmbeddingIndex';
export type {
  EmbeddingIndexOptions,
  EmbeddingRefreshReceipt,
  IndexedSymbol,
  SearchResult,
} from './EmbeddingIndex';
export type { SymbolSearchFilters, SymbolSearchIndex } from './SearchIndex';
export {
  createLexicalDocument,
  createLexicalQuery,
  fuseHybridScore,
  HybridLexicalIndex,
  scoreLexicalDocument,
  scoreLexicalMatch,
} from './HybridRetrieval';
export type {
  HybridMatchKind,
  HybridLexicalEntry,
  LexicalDocument,
  LexicalMatchScore,
  LexicalQuery,
} from './HybridRetrieval';
export { TwoTowerSearchIndex } from './TwoTowerSearchIndex';
export type {
  TwoTowerScoreMode,
  TwoTowerSearchEntry,
  TwoTowerSearchIndexOptions,
} from './TwoTowerSearchIndex';
export {
  HOLOGRAPH_HOLOEMBED_MANIFEST_SCHEMA,
  createHoloGraphHoloEmbedQueryProvider,
  createHoloGraphHoloEmbedSearchIndexFromManifest,
  loadHoloGraphHoloEmbedManifest,
  readFloat32NpyMatrix,
} from './HoloGraphHoloEmbedManifest';
export type {
  CreateHoloGraphHoloEmbedSearchIndexOptions,
  HoloGraphHoloEmbedManifest,
} from './HoloGraphHoloEmbedManifest';
export { GraphRAGEngine } from './GraphRAGEngine';
export type {
  GraphRAGOptions,
  GraphRAGResult,
  EnrichedResult,
  LLMAnswer,
  LLMProvider,
} from './GraphRAGEngine';

// Provenance Integrity Guard
export { validateCitations, filterAnswerCitations } from './ProvenanceIntegrityGuard';
export type {
  Citation,
  ValidatedCitation,
  ProvenanceGuardResult,
} from './ProvenanceIntegrityGuard';

// Embedding Providers
export type {
  EmbeddingProvider,
  EmbeddingProviderName,
  EmbeddingProviderOptions,
} from './providers/EmbeddingProvider';
export { createEmbeddingProvider } from './providers/EmbeddingProviderFactory';
export { XenovaEmbeddingProvider } from './providers/XenovaEmbeddingProvider';
export { OllamaEmbeddingProvider } from './providers/OllamaEmbeddingProvider';
export { OpenAIEmbeddingProvider } from './providers/OpenAIEmbeddingProvider';
export { StructuralEmbeddingProvider } from './providers/StructuralEmbeddingProvider';
export { HoloEmbedProvider } from './providers/HoloEmbedProvider';
export { HoloDistillStudentProvider } from './providers/HoloDistillStudentProvider';
export type { HoloDistillStudentProviderOptions } from './providers/HoloDistillStudentProvider';

// HoloGraph: semantic community detection + brain-coord spatial routing (Phase 1 + 2)
export { TraitCommunityDetector } from './TraitCommunityDetector';
export type { TraitCommunityOptions } from './TraitCommunityDetector';
export { BrainCoordNodeMapper } from './BrainCoordNodeMapper';
export { readPackageDomains } from './package-domains';
export type { PackageDomains } from './package-domains';
export type {
  DomainBrainCoord,
  NodeBrainCoord,
  PopulateResult,
  BrainCoordSurfaceType,
  CacheTier,
} from './BrainCoordNodeMapper';

// Interactive Visualization
export { InteractiveSceneEnricher } from './visualization/InteractiveSceneEnricher';
export type {
  InteractionEvent,
  InteractionAction,
  InteractiveSceneComposition,
  EnricherOptions,
} from './visualization/InteractiveSceneEnricher';
export {
  GraphSelectionManager,
  VISUAL_GRAPH_FOCUS_SCHEMA,
} from './visualization/GraphSelectionManager';
export type {
  SelectionSubgraph,
  SelectionContext,
  VisualGraphCitation,
  VisualGraphFocus,
} from './visualization/GraphSelectionManager';
export { makeSymbolObjectId, sanitizeHoloId } from './SymbolObjectId';
export { GraphRAGVisualizer } from './visualization/GraphRAGVisualizer';
export type { RAGSearchResult, ImpactNode } from './visualization/GraphRAGVisualizer';
export { GraphTooltipGenerator } from './visualization/GraphTooltipGenerator';
export type {
  TooltipData,
  TooltipLine,
  RAGAnnotation,
} from './visualization/GraphTooltipGenerator';

// Knowledge Extraction (auto-extract W/P/G from graph)
export { KnowledgeExtractor } from './KnowledgeExtractor';
export type { KnowledgeEntry, ExtractionResult, ExtractionOptions } from './KnowledgeExtractor';

// Deprecated Symbol Inventory (Gap 5: SCARF-inspired cleanup)
export {
  DeprecatedInventoryBuilder,
  createDeprecatedInventoryBuilder,
  extractExportsFromSource,
} from './DeprecatedInventory';
export type {
  SymbolClassification,
  DeprecatedSymbol,
  DeprecatedInventory,
  MigrationAction,
  MigrationPlan,
} from './DeprecatedInventory';

// Which server folders a codebase scan may open (2026-10-04 custody review).
export {
  absorbAllowedRoots,
  absorbRootRefusal,
  insideServerState,
  serverStateDirs,
  type AbsorbRootEnv,
} from './absorb-root-policy';
