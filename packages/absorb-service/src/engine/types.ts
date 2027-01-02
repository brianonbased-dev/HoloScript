/**
 * Codebase Absorption Engine - Core Types
 *
 * Defines the language-agnostic symbol extraction interface used by
 * tree-sitter adapters to normalize symbols from any supported language
 * into HoloScript's ReferenceGraph.
 *
 * @version 1.0.0
 */

// =============================================================================
// SYMBOLS (shared with ReferenceGraph)
// =============================================================================

/**
 * Symbol types
 */
export type SymbolType =
  | 'orb'
  | 'template'
  | 'function'
  | 'property'
  | 'variable'
  | 'parameter'
  | 'import'
  | 'export'
  | 'composition'
  // External language symbols (codebase absorption)
  | 'class'
  | 'interface'
  | 'enum'
  | 'struct'
  | 'trait'
  | 'method'
  | 'field'
  | 'constant'
  | 'type_alias'
  | 'module'
  | 'namespace'
  | 'package';

/**
 * Source location — raw AST-range preserved without loss.
 *
 * This is the provenance-semiring anchor (A3 artifact). Byte-precise
 * ranges flow from `parseHolo()` through the graph to downstream
 * consumers (DPO splitter, self-improvement pipeline) so extractions
 * can be verified against the original source.
 */
export interface SymbolLocation {
  start: { line: number; column: number };
  end?: { line: number; column: number };
}

/**
 * Cryptographic provenance (CRSEC/X402).
 *
 * Populated when a `.hsplus` or `.holo` source is signed or
 * gated by X402 — lets consumers attest that a graph node came
 * from an authenticated derivation.
 */
export interface SymbolProvenance {
  author?: string;
  timestamp?: number;
  provenanceHash?: string;
}

/**
 * Symbol definition
 */
export interface SymbolDefinition {
  name: string;
  type: SymbolType;
  filePath: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  parent?: string;
  isExported?: boolean;
  isEntryPoint?: boolean;
  /**
   * Native AST location object — preserves byte-precise ranges for the
   * provenance semiring. Populated when the definition originates from
   * `parseHolo()` (see `buildFromHoloComposition`).
   */
  loc?: SymbolLocation;
  /**
   * Cryptographic provenance metadata (CRSEC/X402). Optional.
   */
  provenance?: SymbolProvenance;
  metadata?: Record<string, unknown>;
}

/**
 * Symbol reference
 */
export interface SymbolReference {
  name: string;
  type: SymbolType;
  filePath: string;
  line: number;
  column: number;
  context: ReferenceContext;
  resolvedTo?: string;
}

/**
 * Reference context - where the reference occurs
 */
export type ReferenceContext =
  | 'template-usage'
  | 'function-call'
  | 'property-access'
  | 'variable-read'
  | 'variable-write'
  | 'import'
  | 'export'
  | 'child-reference'
  | 'trait-config'
  | 'spread'
  | 'interpolation';

// =============================================================================
// SUPPORTED LANGUAGES
// =============================================================================

export type SupportedLanguage =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'rust'
  | 'go'
  | 'java'
  | 'cpp'
  | 'csharp'
  | 'php'
  | 'swift'
  | 'kotlin'
  | 'ruby'
  | 'holoscript'
  | 'plaintext';

// =============================================================================
// EXTENDED SYMBOL TYPES (adds to ReferenceGraph.SymbolType)
// =============================================================================

/** Symbol types for external language constructs beyond .holo */
export type ExternalSymbolType =
  | 'file'
  | 'class'
  | 'interface'
  | 'enum'
  | 'struct'
  | 'trait'
  | 'method'
  | 'field'
  | 'constant'
  | 'type_alias'
  | 'module'
  | 'namespace'
  | 'package';

/** Union of HoloScript-native and external symbol types */
export type ExtendedSymbolType = SymbolType | ExternalSymbolType;

// =============================================================================
// SYMBOL DEFINITIONS
// =============================================================================

/** Extended symbol definition for multi-language codebase analysis */
export interface ExternalSymbolDefinition extends Omit<SymbolDefinition, 'type'> {
  type: ExtendedSymbolType;
  /** Source language */
  language: SupportedLanguage;
  /** Visibility modifier */
  visibility: 'public' | 'private' | 'protected' | 'internal';
  /** Function/method signature for display */
  signature?: string;
  /** Doc comment content */
  docComment?: string;
  /** For methods: the owning class/struct name */
  owner?: string;
  /** Number of lines of code */
  lineCount?: number;
  /** For passages of an unparsed text file: the passage itself, starting at `line` */
  text?: string;
  /** For a code file: its distinct words, separated by spaces */
  words?: string;
}

/** A passage of a text file, starting at a 1-based line. */
export interface TextChunk {
  line: number;
  text: string;
}

// =============================================================================
// IMPORT EDGES
// =============================================================================

/** Represents an import/use/require relationship between files */
export interface ImportEdge {
  /** Absolute path of the importing file */
  fromFile: string;
  /** Raw import path as written in source */
  toModule: string;
  /** Resolved absolute path (filled by scanner) */
  resolvedPath?: string;
  /** Specific named imports (e.g., { Foo, Bar }) */
  namedImports?: string[];
  /** Wildcard / star import */
  isWildcard?: boolean;
  /** Default import */
  isDefault?: boolean;
  /** `export … from` re-export (a barrel depends on the re-exported file) */
  isReexport?: boolean;
  /** Line number of the import statement */
  line: number;
}

// =============================================================================
// CALL EDGES
// =============================================================================

/** Represents a function/method call relationship */
export interface CallEdge {
  /** Caller symbol ID */
  callerId: string;
  /** Callee symbol name (may not be resolved to ID yet) */
  calleeName: string;
  /** Callee owner (for method calls: ClassName.methodName) */
  calleeOwner?: string;
  /** File containing the call */
  filePath: string;
  /** Line of the call site */
  line: number;
  /** Column of the call site */
  column: number;
}

// =============================================================================
// EVENT EDGES — HoloGraph innovation
// =============================================================================

/**
 * A site where handler.emit('event:name', ...) is called.
 * Extracted by the TypeScript adapter; resolved cross-file into EventEdge
 * by CodebaseGraph.buildEventEdges().
 */
export interface EmitSite {
  /** Enclosing function/method symbol ID */
  callerId: string;
  /** Event name literal, e.g. 'pillar:slice', 'cortical:routed', 'snn:spike' */
  eventName: string;
  /** Absolute file path */
  filePath: string;
  line: number;
  column: number;
}

/**
 * A site where handler.on('event:name', callback) is registered.
 * Symmetric to EmitSite; resolved cross-file into EventEdge.
 */
export interface ListenSite {
  /** Enclosing function/method symbol ID */
  callerId: string;
  /** Event name literal */
  eventName: string;
  /** Absolute file path */
  filePath: string;
  line: number;
  column: number;
}

/**
 * A resolved producer→consumer relationship via a named event bus.
 * Connects an EmitSite in one file to all ListenSites in any file that
 * register the same eventName. Created by CodebaseGraph.buildEventEdges().
 *
 * This is the key HoloGraph primitive: two call-edges that text-embedding
 * GraphRAG treats as unrelated are here explicitly linked by eventName,
 * enabling O(1) event-chain queries instead of O(K·D) similarity search.
 */
export interface EventEdge {
  /** Event name that links producer to consumer */
  eventName: string;
  /** File containing the emit() call */
  emitterFile: string;
  /** Function/method that calls emit() */
  emitterSymbol: string;
  emitLine: number;
  /** File containing the on() / subscribe() registration */
  listenerFile: string;
  /** Function/method that registers the listener */
  listenerSymbol: string;
  listenLine: number;
}

// =============================================================================
// PROVENANCE EDGES — HoloGraph Phase 2
// =============================================================================

/**
 * A SimulationContract receipt that validates one or more code paths.
 *
 * When a PillarSlice or SemanticCollaborationMessage carries a ReceiptAnchor,
 * the absorb pipeline can record which file/symbol was validated by which
 * simulation run. This makes validated vs. unvalidated code paths queryable
 * without re-running the simulation.
 *
 * Paper 32 §5: "slice diversity" is enriched by provenance — we can answer
 * "how many distinct simulation receipts cover this code path?"
 */
export interface ProvenanceEdge {
  /** The validated file path */
  filePath: string;
  /**
   * Symbol name within the file (optional — file-level provenance if absent).
   * When present, only this symbol is considered validated.
   */
  symbolName?: string;
  /** SHA-256 of the SimulationContract JSON payload (from ReceiptAnchor) */
  contractHash: string;
  /** Unix ms timestamp of the simulation run */
  simTimestampMs: number;
  /** Optional on-chain anchor tx hash (Base mainnet) */
  onchainTx?: string;
  /** The solver that produced the receipt (e.g. 'thermal', 'structural', 'snn') */
  solver?: string;
  /** The PillarDomain of the slice that carried this receipt */
  domain?: string;
}

// =============================================================================
// LANGUAGE ADAPTER INTERFACE
// =============================================================================

/** Tree-sitter syntax node (minimal interface) */
export interface SyntaxNode {
  type: string;
  text: string;
  startPosition: { row: number; column: number };
  endPosition: { row: number; column: number };
  /** Absolute byte offset of the node's start — stable node identity across wrapper churn. */
  startIndex: number;
  childCount: number;
  children: SyntaxNode[];
  namedChildren: SyntaxNode[];
  parent: SyntaxNode | null;
  childForFieldName(name: string): SyntaxNode | null;
  descendantsOfType(type: string): SyntaxNode[];
}

/** Tree-sitter parse tree (minimal interface) */
export interface ParseTree {
  rootNode: SyntaxNode;
}

/**
 * Language adapter interface.
 *
 * Each supported language implements this to normalize its tree-sitter AST
 * into the common ExternalSymbolDefinition / ImportEdge / CallEdge types.
 */
export interface LanguageAdapter {
  /** Language identifier */
  readonly language: SupportedLanguage;

  /** File extensions handled (e.g., ['.ts', '.tsx']) */
  readonly extensions: string[];

  /** npm package name for tree-sitter grammar */
  readonly grammarPackage: string;

  /** Extract symbol definitions from a parsed tree */
  extractSymbols(tree: ParseTree, filePath: string): ExternalSymbolDefinition[];

  /** Extract import edges from a parsed tree */
  extractImports(tree: ParseTree, filePath: string): ImportEdge[];

  /** Extract call edges from a parsed tree */
  extractCalls(tree: ParseTree, filePath: string): CallEdge[];

  /**
   * Extract emit sites (handler.emit('event:name', ...)) from a parsed tree.
   * Optional — only adapters that support event-bus patterns implement this.
   * Default: not present (scanner skips gracefully via optional chaining).
   */
  extractEmitSites?(tree: ParseTree, filePath: string): EmitSite[];

  /**
   * Extract listen sites (handler.on('event:name', cb)) from a parsed tree.
   * Optional — only adapters that support event-bus patterns implement this.
   * Default: not present (scanner skips gracefully via optional chaining).
   */
  extractListenSites?(tree: ParseTree, filePath: string): ListenSite[];
}

// =============================================================================
// SCAN CONFIGURATION
// =============================================================================

export interface ScanOptions {
  /** Root directory to scan (deprecated in favor of rootDirs) */
  rootDir?: string;
  /** Root directories to scan */
  rootDirs?: string[];
  include?: string[];
  /** Exclude glob patterns (default: node_modules, .git, dist, build, etc.) */
  exclude?: string[];
  /** Slash-normalized path fragments to exclude from content scans */
  excludePathFragments?: string[];
  /** Case-insensitive filename fragments to exclude from content scans */
  excludeNameFragments?: string[];
  /** Maximum number of files to process */
  maxFiles?: number;
  /** Maximum file size in bytes (default: 1MB) */
  maxFileSize?: number;
  /** Enable parallel parsing via workers */
  parallel?: boolean;
  /** Filter to specific languages */
  languages?: SupportedLanguage[];
  /** Include dot-prefixed files/directories that are not otherwise excluded */
  includeHidden?: boolean;
  /** Include build output directories like dist/build/out (default: false) */
  includeBuildArtifacts?: boolean;
  /**
   * Respect the repository's Git ignore rules when Git metadata is available.
   * Defaults to true and falls back to a filesystem walk outside Git worktrees.
   */
  respectGitIgnore?: boolean;
  /**
   * Include non-ignored untracked files in Git-aware discovery. Defaults to true
   * so newly authored source is visible before its first commit.
   */
  includeUntracked?: boolean;
  /** Injectable file reader (for testing / browser) */
  readFile?: (path: string) => Promise<string>;
  /** Progress callback, called after each file is parsed */
  onProgress?: (parsed: number, total: number, file: string) => void;
  /** Cooperative cancellation signal checked between discovery and parse batches. */
  signal?: AbortSignal;
}

// =============================================================================
// SCAN RESULTS
// =============================================================================

export interface ScannedFile {
  path: string;
  language: SupportedLanguage;
  symbols: ExternalSymbolDefinition[];
  imports: ImportEdge[];
  calls: CallEdge[];
  /** emit() call sites extracted from this file (HoloGraph Phase 1) */
  emitSites?: EmitSite[];
  /** on() / subscribe() registration sites extracted from this file (HoloGraph Phase 1) */
  listenSites?: ListenSite[];
  loc: number;
  sizeBytes: number;
  /** File-level module doc comment (e.g. the top-of-file /** ... *\/ block) */
  docComment?: string;
  /** Contents of a file no parser covers, with secrets already masked */
  textChunks?: TextChunk[];
  /** The distinct words of a code file, masked, so search can find it by what is inside */
  words?: string;
  /** The file was too long, so textChunks stops before its end */
  textCutShort?: true;
}

export interface ScanStats {
  totalFiles: number;
  filesByLanguage: Record<string, number>;
  totalSymbols: number;
  symbolsByType: Record<string, number>;
  totalImports: number;
  totalCalls: number;
  totalLoc: number;
  durationMs: number;
  errors: ScanError[];
  /** Keys masked before parsing. Absent when nothing was masked. */
  secretRedactions?: SecretRedaction[];
}

/** Where a key was masked. Never holds the key itself. */
export interface SecretRedaction {
  file: string;
  /** 1-based line where the secret starts. */
  line: number;
  rule: string;
}

export interface ScanError {
  file: string;
  error: string;
  phase: 'read' | 'parse' | 'extract';
}

/**
 * Raw completion payload from `parse-worker` (forwarded by WorkerPool).
 * Worker uses `message` for failures; {@link ScanError} uses `error`.
 */
export interface WorkerParseJobResult {
  jobId: string;
  file?: ScannedFile;
  error?: {
    file: string;
    phase: string;
    message: string;
  };
}

/** Normalized parallel scan merge shape (matches {@link CodebaseScanner} `parseOneFile`). */
export type ScanWorkerPayload = { file?: ScannedFile; error?: ScanError };

export function toScanWorkerPayload(raw: WorkerParseJobResult): ScanWorkerPayload {
  if (raw.error) {
    const p = raw.error.phase;
    const phase: ScanError['phase'] =
      p === 'read' || p === 'parse' || p === 'extract' ? p : 'parse';
    return {
      error: {
        file: raw.error.file,
        error: raw.error.message,
        phase,
      },
    };
  }
  if (raw.file) {
    return { file: raw.file };
  }
  return {};
}

export interface ScanResult {
  rootDir: string;
  rootDirs: string[];
  files: ScannedFile[];
  stats: ScanStats;
}

// ── Names for symbols in .holo output ────────────────────────────────────────

function shortStableHash(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function makeSymbolObjectId(sym: ExternalSymbolDefinition): string {
  const owner = sym.owner ? `${sym.owner}.` : '';
  const label = `${owner}${sym.name}`;
  const site = `${sym.filePath}:${sym.line ?? 0}:${sym.type}:${sym.visibility}`;
  return `${label}__${shortStableHash(site)}`;
}

export function sanitizeHoloId(value: string): string {
  return value.replace(/[\\\/]/g, '/').replace(/[^a-zA-Z0-9_\-\/\.]/g, '_');
}
