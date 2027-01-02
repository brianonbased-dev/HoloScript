/**
 * Export Manager with Circuit Breaker Integration
 *
 * Unified export system that wraps all HoloScript compilers with circuit breaker protection.
 * Provides automatic fallback, monitoring, and graceful degradation for 25+ export targets.
 *
 * Features:
 * - Circuit breaker protection per target
 * - Automatic fallback to reference implementations
 * - Real-time metrics tracking
 * - Event emission for monitoring systems
 * - Batch export support
 * - AgentIdentity RBAC integration ready
 * - Gaussian primitive budget warnings per platform (W.034)
 *
 * @version 1.1.0
 * @package @holoscript/core/compiler
 */

import { lostAskFirst } from './lostAskFirst';
import { lostCuts } from './lostCuts';
import type { HoloComposition } from '../parser/HoloCompositionTypes';
import {
  CircuitBreakerRegistry,
  CircuitState,
  type ExportTarget,
  type CircuitBreakerConfig,
  type CircuitMetrics,
} from './CircuitBreaker';
import { ReferenceExporterRegistry, usdStageHasGeometry } from './ReferenceExporters';

// Import all compilers
import { URDFCompiler } from './URDFCompiler';
import { SDFCompiler } from './SDFCompiler';
import { MJCFCompiler } from './MJCFCompiler';
import { MJXCompiler } from './MJXCompiler';
import { EmbodiedDatasetCompiler } from './EmbodiedDatasetCompiler';
import { UnityCompiler } from './UnityCompiler';
import { UnrealCompiler } from './UnrealCompiler';
import { PCGGraphCompiler } from './PCGGraphCompiler';
import { GodotCompiler } from './GodotCompiler';
import { Canvas2DGameCompiler } from './Canvas2DGameCompilerTarget';
import { WebGPUCompiler } from './WebGPUCompiler';
import { CharacterWebGPUCompiler } from './CharacterWebGPUCompiler';
import { OpenXRCompiler } from './OpenXRCompiler';
import { VRChatCompiler } from './VRChatCompiler';
import { IOSCompiler } from './IOSCompiler';
import { AndroidCompiler } from './AndroidCompiler';
import { AndroidXRCompiler } from './AndroidXRCompiler';
import { QuestCompiler } from './QuestCompiler';
import { VisionOSCompiler } from './VisionOSCompiler';
import { WASMCompiler } from './WASMCompiler';
import { DTDLCompiler } from './DTDLCompiler';
import { IncrementalCompiler } from './IncrementalCompiler';
import { StateCompiler } from './StateCompiler';
import { TraitCompositionCompiler } from './TraitCompositionCompiler';
import { TSLCompiler } from './TSLCompiler';
import { A2AAgentCardCompiler } from './A2AAgentCardCompiler';
import { AgentInferenceCompiler } from './AgentInferenceExportTarget';
import { OmnigentAgentYamlCompiler } from './OmnigentAgentYamlCompiler';
import { DaimonSeedCompiler } from './DaimonSeedCompiler';
import { NIRCompiler } from './NIRCompiler';
import { OpenXRSpatialEntitiesCompiler } from './OpenXRSpatialEntitiesCompiler';
import { USDPhysicsCompiler } from './USDPhysicsCompiler';
import { USDZExportCompiler } from './USDZExportCompiler';
import { FMUCompiler } from './FMUCompiler';
import { GaussianSplattingCompiler } from './GaussianSplattingCompiler';
import { ThreeDTilesCompiler } from './ThreeDTilesCompiler';
import { GaussianTrainCompiler } from './GaussianTrainCompiler';
import { CodeEditorCompiler } from './CodeEditorCompiler';
import { SVGCompiler } from './SVGCompiler';
import { HolobCompiler } from './HolobCompiler';
import { OpenAPICompiler } from './OpenAPICompiler';
import { SDKCompiler } from './SDKCompiler';
import { ONNXCompiler } from './ONNXCompiler';
import { FlutterCompiler } from './FlutterCompiler';
import { STLExportCompiler } from './STLExportCompiler';
import { LensStudioCompiler } from './LensStudioCompiler';
import { ColyseusCompiler } from './ColyseusCompiler';
import { AIGlassesCompiler } from './AIGlassesCompiler';
import { SCMCompiler } from './SCMCompiler';
import { NFTMarketplaceCompiler } from './NFTMarketplaceCompiler';
import { EdgeCompiler } from './EdgeCompiler';
import { LlamaServerCompiler } from './LlamaServerCompiler';
import { BotSwarmCompiler } from './BotSwarmCompiler';
import { DungeonInstancePoolCompiler } from './DungeonInstancePoolCompiler';
import { ShardRegistryCompiler } from './ShardRegistryCompiler';
import {
  CompilerStateMonitor,
  createCompilerStateMonitor,
  type MemoryAlert,
  type MemoryStats,
  type CompilerStateMonitorOptions,
} from './CompilerStateMonitor';
import {
  GaussianBudgetAnalyzer,
  type GaussianPlatform,
  type GaussianBudgetAnalysis,
} from './GaussianBudgetAnalyzer';
import { CompilerDocumentationGenerator } from './CompilerDocumentationGenerator';
import { generateSemanticSceneGraphObject, type JsonLdSceneGraph } from './SemanticSceneGraph';
import { DialectRegistry } from './DialectRegistry';

// =============================================================================
// TYPES
// =============================================================================

export interface ExportOptions {
  /** Enable circuit breaker (default: true) */
  useCircuitBreaker?: boolean;
  /** Use fallback on failure (default: true) */
  useFallback?: boolean;
  /** Throw errors instead of returning them (default: false) */
  throwOnError?: boolean;
  /** Custom circuit breaker config */
  circuitConfig?: Partial<CircuitBreakerConfig>;
  /** Target-specific compiler options */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Passed to heterogeneous compiler constructors
  compilerOptions?: Record<string, any>;
  /** Enable memory monitoring (default: true) */
  useMemoryMonitoring?: boolean;
  /** Custom memory monitor config */
  memoryMonitorConfig?: CompilerStateMonitorOptions;
  /**
   * Enable Gaussian primitive budget analysis (default: true).
   * When enabled, compositions containing gaussian_splat traits are checked
   * against platform-specific budgets and warnings are emitted.
   */
  enableGaussianBudgetWarnings?: boolean;
  /**
   * Custom Gaussian budget overrides per platform.
   * Allows callers to set stricter or looser budgets than the defaults.
   */
  gaussianBudgetOverrides?: Partial<Record<GaussianPlatform, number>>;
  /**
   * Generate triple-output documentation (llms.txt, .well-known/mcp, markdown).
   * When enabled, each compilation will produce additional documentation outputs.
   * @default false
   */
  generateDocs?: boolean;
  /**
   * Agent identity token for RBAC integration
   */
  agentToken?: string;
  /**
   * Documentation generator options (service URL, version, etc.)
   * Only used if generateDocs is true.
   */
  docsOptions?: {
    serviceUrl?: string;
    serviceVersion?: string;
    maxLlmsTxtTokens?: number;
    includeTraitDocs?: boolean;
    includeExamples?: boolean;
    mcpTransportType?: string;
    contactRepository?: string;
    contactDocumentation?: string;
  };
}

export interface ExportResult {
  target: ExportTarget;
  success: boolean;
  output?: string;
  error?: Error;
  usedFallback: boolean;
  /**
   * TOP-LEVEL signal that the returned output is a degraded, non-equivalent
   * reference substitute produced because the real compiler threw — NOT a true
   * compile of the composition. Mirrors `usedFallback` but is the unmissable,
   * caller-facing flag: any consumer that treats `success: true` as "this is the
   * compiled artifact" MUST check `degraded` first. Additive/optional so existing
   * consumers do not break. See `warnings` for the human-readable reason.
   */
  degraded?: boolean;
  circuitState: CircuitState;
  warnings: string[];
  metrics: CircuitMetrics;
  executionTime: number;
  /** Memory stats at completion (if memory monitoring enabled) */
  memoryStats?: MemoryStats;
  /** Gaussian primitive budget analysis (if budget warnings enabled and composition has gaussian_splat traits) */
  gaussianBudgetAnalysis?: GaussianBudgetAnalysis;
  /**
   * Triple-output documentation bundle (if generateDocs enabled)
   * Contains llms.txt, .well-known/mcp server card, and markdown documentation
   */
  documentation?: {
    llmsTxt: string;
    wellKnownMcp: Record<string, unknown>;
    markdownDocs: string;
  };
}

export interface BatchExportResult {
  targets: ExportTarget[];
  results: ExportResult[];
  successCount: number;
  failureCount: number;
  fallbackCount: number;
  totalTime: number;
  aggregatedMetrics: ReturnType<CircuitBreakerRegistry['getAggregatedMetrics']>;
}

/**
 * Export event types for monitoring
 */
export type ExportEventType =
  | 'export:start'
  | 'export:success'
  | 'export:failure'
  | 'export:fallback'
  | 'circuit:open'
  | 'circuit:close'
  | 'circuit:half-open';

export interface ExportEvent {
  type: ExportEventType;
  target: ExportTarget;
  timestamp: number;
  data?: unknown;
}

export type ExportEventListener = (event: ExportEvent) => void;

// =============================================================================
// COMPILER FACTORY
// =============================================================================

/**
 * Factory for creating compiler instances
 */
class CompilerFactory {
  createCompiler(target: ExportTarget, options: Record<string, any> = {}): any {
    switch (target) {
      case 'urdf':
        return new URDFCompiler(options);
      case 'sdf':
        return new SDFCompiler(options);
      case 'mjcf':
        return new MJCFCompiler(options);
      case 'mjx':
        return new MJXCompiler(options);
      case 'embodied-dataset':
        return new EmbodiedDatasetCompiler(options);
      case 'unity':
        return new UnityCompiler(options);
      case 'unreal':
        return new UnrealCompiler(options);
      case 'pcg-graph':
        return new PCGGraphCompiler(options);
      case 'godot':
        return new GodotCompiler(options);
      case 'webgpu':
        return new WebGPUCompiler(options);
      case 'character-webgpu':
        return new CharacterWebGPUCompiler(options);
      case 'openxr':
        return new OpenXRCompiler(options);
      case 'vrchat':
        return new VRChatCompiler(options);
      case 'ios':
        return new IOSCompiler(options);
      case 'android':
        return new AndroidCompiler(options);
      case 'android-xr':
        return new AndroidXRCompiler(options);
      case 'quest':
        return new QuestCompiler(options);
      case 'visionos':
        return new VisionOSCompiler(options);
      case 'wasm':
        return new WASMCompiler(options);
      case 'dtdl':
        return new DTDLCompiler(options);
      case 'incremental':
        return new IncrementalCompiler(
          options as unknown as ConstructorParameters<typeof IncrementalCompiler>[0]
        );
      case 'state':
        return new StateCompiler();
      case 'trait-composition':
        return new TraitCompositionCompiler(
          options as unknown as ConstructorParameters<typeof TraitCompositionCompiler>[0]
        );
      case 'tsl':
        return new TSLCompiler(options);
      case 'a2a-agent-card':
        return new A2AAgentCardCompiler(options);
      case 'agent-inference':
        return new AgentInferenceCompiler(
          options as unknown as ConstructorParameters<typeof AgentInferenceCompiler>[0]
        );
      case 'omnigent-agent-yaml':
        return new OmnigentAgentYamlCompiler(
          options as unknown as ConstructorParameters<typeof OmnigentAgentYamlCompiler>[0]
        );
      case 'daimon-seed':
        return new DaimonSeedCompiler(
          options as unknown as ConstructorParameters<typeof DaimonSeedCompiler>[0]
        );
      case 'nir':
        return new NIRCompiler(options);
      case 'openxr-spatial-entities':
        return new OpenXRSpatialEntitiesCompiler(options);
      case 'usd':
        return new USDPhysicsCompiler(options);
      case 'usdz':
        return new USDZExportCompiler(options);
      case 'fmu':
        return new FMUCompiler(options);
      case '3dgs':
        return new GaussianSplattingCompiler(options);
      case '3dtiles':
        return new ThreeDTilesCompiler(options);
      case 'gaussian-train':
        return new GaussianTrainCompiler(options);
      case 'canvas2d-game':
        return new Canvas2DGameCompiler(options);
      case 'code-editor':
        return new CodeEditorCompiler();
      case 'svg':
        return new SVGCompiler(options);
      case 'holob':
        return new HolobCompiler(options);
      case 'openapi':
        return new OpenAPICompiler(options);
      case 'sdk':
        return new SDKCompiler(options);
      case 'onnx':
        return new ONNXCompiler(options);
      case 'flutter':
        return new FlutterCompiler(options);
      case 'stl-export':
        return new STLExportCompiler(options);
      case 'lens-studio':
        return new LensStudioCompiler(options);
      case 'colyseus':
        return new ColyseusCompiler(options);
      case 'ai-glasses':
        return new AIGlassesCompiler(options);
      case 'scm':
        return new SCMCompiler(options);
      case 'nft-marketplace':
        return new NFTMarketplaceCompiler(options);
      case 'edge':
        return new EdgeCompiler(options);
      case 'llama-server':
        return new LlamaServerCompiler(options);
      case 'bot-swarm':
        return new BotSwarmCompiler(options);
      case 'dungeon-instance':
        return new DungeonInstancePoolCompiler(options);
      case 'world-shard':
        return new ShardRegistryCompiler(options);
      default:
        if (DialectRegistry.has(target)) {
          return DialectRegistry.create(target, options);
        }
        throw new Error(`Unknown export target: ${target}`);
    }
  }
}

// =============================================================================
// GAUSSIAN BUDGET: TARGET-TO-PLATFORM MAPPING
// =============================================================================

/**
 * Maps export targets to the Gaussian platform(s) they should be validated against.
 *
 * Some targets map to a single platform (e.g., 'visionos' -> ['visionos']),
 * while others map to multiple platforms when the output could run on
 * different hardware (e.g., 'openxr' runs on both Quest 3 and Desktop VR).
 *
 * Targets that have no Gaussian rendering concern (e.g., 'urdf', 'sdf', 'dtdl')
 * are not listed and will skip budget analysis.
 */
const EXPORT_TARGET_TO_GAUSSIAN_PLATFORMS: Partial<Record<ExportTarget, GaussianPlatform[]>> = {
  // VR targets
  vrchat: ['quest3', 'desktop_vr'],
  openxr: ['quest3', 'desktop_vr'],
  'openxr-spatial-entities': ['quest3', 'desktop_vr'],

  // Mobile VR
  'android-xr': ['quest3'],

  // Meta Quest (Horizon OS / Meta Spatial SDK) — distinct runtime from Google android-xr
  quest: ['quest3'],

  // Desktop/Browser rendering
  webgpu: ['webgpu'],
  wasm: ['webgpu'],

  // Native VR/AR platforms
  visionos: ['visionos'],
  unity: ['quest3', 'desktop_vr', 'visionos'],
  unreal: ['quest3', 'desktop_vr'],
  godot: ['quest3', 'desktop_vr'],

  // Mobile AR (native)
  android: ['mobile_ar'],
  ios: ['mobile_ar', 'visionos'],
};

// =============================================================================
// EXPORT MANAGER
// =============================================================================

/**
 * Main export manager with circuit breaker integration, memory monitoring,
 * and Gaussian primitive budget warnings (W.034).
 */
export class ExportManager {
  private circuitRegistry: CircuitBreakerRegistry;
  private referenceRegistry: ReferenceExporterRegistry;
  private compilerFactory: CompilerFactory;
  private eventListeners: Map<ExportEventType, Set<ExportEventListener>> = new Map();
  private defaultOptions: Required<ExportOptions>;
  private memoryMonitor: CompilerStateMonitor | null = null;
  /** V11: Content hash per backend to skip unchanged recompilations */
  private lastCompositionHash: Map<string, string> = new Map();

  constructor(options: Partial<ExportOptions> = {}) {
    this.defaultOptions = {
      useCircuitBreaker: options.useCircuitBreaker ?? true,
      useFallback: options.useFallback ?? true,
      throwOnError: options.throwOnError ?? false,
      circuitConfig: options.circuitConfig ?? {},
      compilerOptions: options.compilerOptions ?? {},
      useMemoryMonitoring: options.useMemoryMonitoring ?? true,
      memoryMonitorConfig: options.memoryMonitorConfig ?? {},
      enableGaussianBudgetWarnings: options.enableGaussianBudgetWarnings ?? true,
      gaussianBudgetOverrides: options.gaussianBudgetOverrides ?? {},
      generateDocs: options.generateDocs ?? false,
      docsOptions: options.docsOptions ?? {},
      agentToken: options.agentToken ?? '',
    };

    this.circuitRegistry = new CircuitBreakerRegistry({
      ...this.defaultOptions.circuitConfig,
      onStateChange: (oldState, newState, target) => {
        this.emitEvent({
          type: `circuit:${newState.toLowerCase()}` as ExportEventType,
          target,
          timestamp: Date.now(),
          data: { oldState, newState },
        });
      },
      onError: (error, target) => {
        this.emitEvent({
          type: 'export:failure',
          target,
          timestamp: Date.now(),
          data: { error: error.message },
        });
      },
    });

    this.referenceRegistry = new ReferenceExporterRegistry();
    this.compilerFactory = new CompilerFactory();

    // Initialize memory monitor if enabled
    if (this.defaultOptions.useMemoryMonitoring) {
      this.memoryMonitor = createCompilerStateMonitor({
        enabled: true,
        ...this.defaultOptions.memoryMonitorConfig,
        onAlert: (alert: MemoryAlert) => {
          // Log memory alerts
          console.warn(
            `[ExportManager] Memory Alert [${alert.level}]: ${alert.message}`,
            alert.stats
          );

          // Call user-provided callback if exists
          if (this.defaultOptions.memoryMonitorConfig?.onAlert) {
            this.defaultOptions.memoryMonitorConfig.onAlert(alert);
          }
        },
      });
    }
  }

  /**
   * Get memory monitor instance
   */
  getMemoryMonitor(): CompilerStateMonitor | null {
    return this.memoryMonitor;
  }

  /**
   * Get current memory statistics
   */
  getMemoryStats(): MemoryStats | null {
    return this.memoryMonitor?.captureMemoryStats() ?? null;
  }

  /**
   * Dispose export manager and clean up resources
   */
  dispose(): void {
    this.memoryMonitor?.dispose();
    this.eventListeners.clear();
    this.lastCompositionHash.clear();
  }

  /**
   * Export composition to a single target
   */
  async export(
    target: ExportTarget,
    composition: HoloComposition,
    options: Partial<ExportOptions> = {}
  ): Promise<ExportResult> {
    const opts = { ...this.defaultOptions, ...options };
    const startTime = Date.now();

    this.emitEvent({
      type: 'export:start',
      target,
      timestamp: startTime,
      data: { composition: composition.name },
    });

    try {
      const result = opts.useCircuitBreaker
        ? await this.exportWithCircuitBreaker(target, composition, opts, startTime)
        : await this.exportDirect(target, composition, opts, startTime);
      return result.success ? { ...result, warnings: [...result.warnings, ...lostCuts(composition, target), ...lostAskFirst(composition, target)] } : result;
    } catch (error) {
      const result: ExportResult = {
        target,
        success: false,
        error: error as Error,
        usedFallback: false,
        circuitState: CircuitState.CLOSED,
        warnings: [(error as Error).message],
        metrics: this.circuitRegistry.getBreaker(target).getMetrics(),
        executionTime: Date.now() - startTime,
      };

      if (opts.throwOnError) {
        throw error;
      }

      return result;
    }
  }

  /**
   * V11: Compute a stable content hash for a composition.
   * Used to detect when a backend's input hasn't changed.
   */
  private computeCompositionHash(composition: HoloComposition): string {
    const objects =
      composition.objects
        ?.map((o) => o.name)
        .sort()
        .join(',') || '';
    const traitCount =
      composition.objects?.reduce((sum, o) => sum + (o.traits?.length || 0), 0) || 0;
    return `${composition.name}:${objects}:${traitCount}:${JSON.stringify(composition).length}`;
  }

  /**
   * Export composition to multiple targets in parallel.
   * V11: Skips backends whose last compilation matches the current composition.
   */
  async batchExport(
    targets: ExportTarget[],
    composition: HoloComposition,
    options: Partial<ExportOptions> = {}
  ): Promise<BatchExportResult> {
    const startTime = Date.now();
    const currentHash = this.computeCompositionHash(composition);

    // V11: Skip backends whose last compilation matches current composition
    const forceRecompile = options.compilerOptions?.forceRecompile;
    const needsCompile = forceRecompile
      ? targets
      : targets.filter((t) => this.lastCompositionHash.get(t) !== currentHash);

    // Export only changed targets in parallel
    const results = await Promise.all(
      needsCompile.map((target) => this.export(target, composition, options))
    );

    // Update hash cache for successful compilations
    for (const result of results) {
      if (result.success) {
        this.lastCompositionHash.set(result.target, currentHash);
      }
    }

    // Calculate statistics (skipped backends count as successes)
    const skippedCount = targets.length - needsCompile.length;
    const successCount = results.filter((r) => r.success).length + skippedCount;
    const failureCount = results.filter((r) => !r.success).length;
    const fallbackCount = results.filter((r) => r.usedFallback).length;

    return {
      targets,
      results,
      successCount,
      failureCount,
      fallbackCount,
      totalTime: Date.now() - startTime,
      aggregatedMetrics: this.circuitRegistry.getAggregatedMetrics(),
    };
  }

  /**
   * Get circuit metrics for a target
   */
  getMetrics(target: ExportTarget): CircuitMetrics {
    return this.circuitRegistry.getBreaker(target).getMetrics();
  }

  /**
   * Get aggregated metrics for all targets
   */
  getAllMetrics(): ReturnType<CircuitBreakerRegistry['getAggregatedMetrics']> {
    return this.circuitRegistry.getAggregatedMetrics();
  }

  /**
   * Reset circuit breaker for a target
   */
  resetCircuit(target: ExportTarget): void {
    this.circuitRegistry.reset(target);
  }

  /**
   * Reset all circuit breakers
   */
  resetAllCircuits(): void {
    this.circuitRegistry.resetAll();
  }

  /**
   * Subscribe to export events
   */
  on(eventType: ExportEventType, listener: ExportEventListener): void {
    if (!this.eventListeners.has(eventType)) {
      this.eventListeners.set(eventType, new Set());
    }
    this.eventListeners.get(eventType)!.add(listener);
  }

  /**
   * Unsubscribe from export events
   */
  off(eventType: ExportEventType, listener: ExportEventListener): void {
    this.eventListeners.get(eventType)?.delete(listener);
  }

  /**
   * Get list of all supported export targets
   */
  getSupportedTargets(): ExportTarget[] {
    return [
      'urdf',
      'sdf',
      'mjcf',
      'mjx',
      'embodied-dataset',
      'unity',
      'unreal',
      'pcg-graph',
      'godot',
      'vrchat',
      'openxr',
      'android',
      'android-xr',
      'ios',
      'visionos',
      'webgpu',
      'wasm',
      'sdk',
      'usd',
      'usdz',
      'fmu',
      'dtdl',
      'multi-layer',
      'incremental',
      'state',
      'trait-composition',
      'tsl',
      'a2a-agent-card',
      'agent-inference',
      'omnigent-agent-yaml',
      'daimon-seed',
      'nir',
      'openxr-spatial-entities',
      '3dgs',
      '3dtiles',
      'mcp-server',
      'llama-server',
    ];
  }

  /**
   * Check if target has reference exporter
   */
  hasReferenceExporter(target: ExportTarget): boolean {
    return this.referenceRegistry.hasExporter(target);
  }

  // ─── PRIVATE METHODS ────────────────────────────────────────────────────────

  private async exportWithCircuitBreaker(
    target: ExportTarget,
    composition: HoloComposition,
    options: Required<ExportOptions>,
    startTime: number
  ): Promise<ExportResult> {
    const breaker = this.circuitRegistry.getBreaker(target);

    // Update memory monitor with current AST
    if (this.memoryMonitor) {
      this.memoryMonitor.setAST(composition);
      this.memoryMonitor.checkMemoryStatus();
    }

    // Generate SSG once and cache for this compilation pass
    const sceneGraph = generateSemanticSceneGraphObject(composition);

    // Define main export operation
    const exportOperation = async () => {
      const compiler = this.compilerFactory.createCompiler(target, options.compilerOptions);

      // If compiler is IncrementalCompiler, attach memory monitor
      if (compiler instanceof IncrementalCompiler && this.memoryMonitor) {
        this.memoryMonitor.setIncrementalCompiler(compiler);
      }

      // Some compilers expose compileComposition() for HoloComposition input
      // instead of compile() which expects HSPlusAST.
      const asRecord = compiler as Record<string, unknown>;
      if (
        target === 'mcp-server' &&
        options.compilerOptions?.outputKind !== 'manifest' &&
        typeof asRecord['compileModule'] === 'function'
      ) {
        const compileModuleFn = asRecord['compileModule'] as (
          comp: HoloComposition,
          token?: string,
          path?: string
        ) => unknown;
        return compileModuleFn.call(compiler, composition, options.agentToken ?? '', undefined);
      }
      if (typeof asRecord['compileComposition'] === 'function') {
        const compileFn = asRecord['compileComposition'] as (
          comp: unknown,
          token?: string,
          path?: string,
          ssg?: JsonLdSceneGraph
        ) => unknown;
        const output = await compileFn.call(
          compiler,
          composition,
          options.agentToken,
          undefined,
          sceneGraph
        );
        return output;
      }
      const output = await compiler.compile(
        composition,
        options.agentToken ?? '',
        undefined,
        sceneGraph
      );
      return output;
    };

    // Define fallback operation (if enabled)
    const fallbackOperation =
      options.useFallback && this.referenceRegistry.hasExporter(target)
        ? async () => {
            const result = this.referenceRegistry.export(target, composition);
            if (!result) {
              throw new Error(`No reference exporter available for target: ${target}`);
            }
            this.emitEvent({
              type: 'export:fallback',
              target,
              timestamp: Date.now(),
            });
            return result.output;
          }
        : undefined;

    // Execute with circuit breaker
    const circuitResult = await breaker.execute(exportOperation, fallbackOperation);

    // Capture memory stats after compilation
    const memoryStats = this.memoryMonitor?.captureMemoryStats();

    // Run Gaussian budget analysis (W.034)
    const budgetResult = this.analyzeGaussianBudget(target, composition, options);

    // Generate documentation if enabled
    let documentation: ExportResult['documentation'] | undefined;
    if (options.generateDocs && circuitResult.success && circuitResult.data) {
      const docGen = new CompilerDocumentationGenerator(options.docsOptions);
      const outputStr =
        typeof circuitResult.data === 'string'
          ? circuitResult.data
          : JSON.stringify(circuitResult.data);
      const tripleOutput = docGen.generate(composition, target, outputStr);
      documentation = {
        llmsTxt: tripleOutput.llmsTxt,
        wellKnownMcp: tripleOutput.wellKnownMcp as unknown as Record<string, unknown>,
        markdownDocs: tripleOutput.markdownDocs,
      };
    }

    const fallbackOutput = typeof circuitResult.data === 'string' ? circuitResult.data : undefined;

    // FAIL-CLOSED for USD/USDZ: a successful circuit-breaker fallback that
    // produced a geometry-less stage is never a valid substitute. Demote to a
    // failure instead of shipping a green empty scene.
    if (circuitResult.success && circuitResult.usedFallback) {
      const failClosedError = this.checkFallbackFailClosed(
        target,
        fallbackOutput ?? '',
        circuitResult.error
      );
      if (failClosedError) {
        if (options.throwOnError) throw failClosedError;
        return this.buildFailClosedResult(target, failClosedError, startTime);
      }
    }

    const baseWarnings = budgetResult?.warningMessages ?? [];
    const warnings =
      circuitResult.usedFallback && circuitResult.success
        ? [this.buildDegradedWarning(target, circuitResult.error), ...baseWarnings]
        : baseWarnings;

    const result: ExportResult = {
      target,
      success: circuitResult.success,
      output: circuitResult.data as string | undefined,
      error: circuitResult.error,
      usedFallback: circuitResult.usedFallback,
      // TOP-LEVEL unmissable signal: a successful result that used the reference
      // fallback is a non-equivalent degraded substitute, not a real compile.
      degraded: circuitResult.usedFallback && circuitResult.success ? true : undefined,
      circuitState: circuitResult.state,
      warnings,
      metrics: circuitResult.metrics,
      executionTime: Date.now() - startTime,
      memoryStats,
      gaussianBudgetAnalysis: budgetResult?.analysis,
      documentation,
    };

    if (circuitResult.success) {
      this.emitEvent({
        type: 'export:success',
        target,
        timestamp: Date.now(),
        data: { usedFallback: circuitResult.usedFallback },
      });
    }

    return result;
  }

  private async exportDirect(
    target: ExportTarget,
    composition: HoloComposition,
    options: Required<ExportOptions>,
    startTime: number
  ): Promise<ExportResult> {
    try {
      // Update memory monitor with current AST
      if (this.memoryMonitor) {
        this.memoryMonitor.setAST(composition);
        this.memoryMonitor.checkMemoryStatus();
      }

      const compiler = this.compilerFactory.createCompiler(target, options.compilerOptions);

      // If compiler is IncrementalCompiler, attach memory monitor
      if (compiler instanceof IncrementalCompiler && this.memoryMonitor) {
        this.memoryMonitor.setIncrementalCompiler(compiler);
      }

      const asRecord = compiler as Record<string, unknown>;
      const output =
        target === 'mcp-server' &&
        options.compilerOptions?.outputKind !== 'manifest' &&
        typeof asRecord['compileModule'] === 'function'
          ? await (
              asRecord['compileModule'] as (
                comp: HoloComposition,
                token?: string,
                path?: string
              ) => unknown
            ).call(compiler, composition, options.agentToken ?? '', undefined)
          : await compiler.compile(composition);

      // Capture memory stats after compilation
      const memoryStats = this.memoryMonitor?.captureMemoryStats();

      // Run Gaussian budget analysis (W.034)
      const budgetResult = this.analyzeGaussianBudget(target, composition, options);

      // Generate documentation if enabled
      let documentation: ExportResult['documentation'] | undefined;
      if (options.generateDocs && output) {
        const docGen = new CompilerDocumentationGenerator(options.docsOptions);
        const outputStr = typeof output === 'string' ? output : JSON.stringify(output);
        const tripleOutput = docGen.generate(composition, target, outputStr);
        documentation = {
          llmsTxt: tripleOutput.llmsTxt,
          wellKnownMcp: tripleOutput.wellKnownMcp as unknown as Record<string, unknown>,
          markdownDocs: tripleOutput.markdownDocs,
        };
      }

      const result: ExportResult = {
        target,
        success: true,
        output,
        usedFallback: false,
        circuitState: CircuitState.CLOSED,
        warnings: budgetResult?.warningMessages ?? [],
        metrics: this.circuitRegistry.getBreaker(target).getMetrics(),
        executionTime: Date.now() - startTime,
        memoryStats,
        gaussianBudgetAnalysis: budgetResult?.analysis,
        documentation,
      };

      this.emitEvent({
        type: 'export:success',
        target,
        timestamp: Date.now(),
      });

      return result;
    } catch (error) {
      // Try fallback if enabled
      if (options.useFallback) {
        const refResult = this.referenceRegistry.export(target, composition);
        if (refResult) {
          // FAIL-CLOSED for USD/USDZ: a geometry-less stage is never a valid
          // substitute for a real compile. Refuse to ship a green empty scene.
          const failClosedError = this.checkFallbackFailClosed(target, refResult.output, error);
          if (failClosedError) {
            if (options.throwOnError) throw failClosedError;
            return this.buildFailClosedResult(target, failClosedError, startTime);
          }

          this.emitEvent({
            type: 'export:fallback',
            target,
            timestamp: Date.now(),
          });

          const memoryStats = this.memoryMonitor?.captureMemoryStats();

          // Run Gaussian budget analysis even on fallback path (W.034)
          const budgetResult = this.analyzeGaussianBudget(target, composition, options);

          return {
            target,
            success: true,
            output: refResult.output,
            usedFallback: true,
            // TOP-LEVEL unmissable signal: this output is a non-equivalent
            // reference substitute, NOT a real compile of the composition.
            degraded: true,
            circuitState: CircuitState.CLOSED,
            warnings: [
              this.buildDegradedWarning(target, error),
              ...refResult.warnings,
              ...(budgetResult?.warningMessages ?? []),
            ],
            metrics: this.circuitRegistry.getBreaker(target).getMetrics(),
            executionTime: Date.now() - startTime,
            memoryStats,
            gaussianBudgetAnalysis: budgetResult?.analysis,
          };
        }
      }

      throw error;
    }
  }

  /**
   * Build the human-readable warning that accompanies a degraded (fallback)
   * export, naming the compiler that failed and that the output is a
   * non-equivalent reference substitute.
   */
  private buildDegradedWarning(target: ExportTarget, error: unknown): string {
    const reason = error instanceof Error ? error.message : String(error);
    return (
      `DEGRADED: '${target}' compiler failed (${reason}); ` +
      `output is a non-equivalent reference substitute, not a real compile.`
    );
  }

  /**
   * Fail-closed guard for reference-fallback output. For USD/USDZ specifically,
   * a geometry-less stage (Root Xform with no child prims) is NEVER a valid
   * substitute for a real compile — returns an Error to surface instead of a
   * green empty scene. Returns null when the fallback output is acceptable.
   */
  private checkFallbackFailClosed(
    target: ExportTarget,
    output: string,
    originalError: unknown
  ): Error | null {
    if (target === 'usd' || target === 'usdz') {
      if (!usdStageHasGeometry(output)) {
        const reason =
          originalError instanceof Error ? originalError.message : String(originalError);
        return new Error(
          `${target.toUpperCase()} fallback produced an empty stage (zero geometry) ` +
            `after the real compiler failed (${reason}). An empty USD stage is not a ` +
            `valid substitute for a compile; failing closed instead of shipping a green empty scene.`
        );
      }
    }
    return null;
  }

  /**
   * Construct a non-throwing failed ExportResult for the fail-closed path.
   */
  private buildFailClosedResult(
    target: ExportTarget,
    error: Error,
    startTime: number
  ): ExportResult {
    return {
      target,
      success: false,
      error,
      usedFallback: true,
      degraded: true,
      circuitState: CircuitState.CLOSED,
      warnings: [error.message],
      metrics: this.circuitRegistry.getBreaker(target).getMetrics(),
      executionTime: Date.now() - startTime,
    };
  }

  /**
   * Run Gaussian primitive budget analysis for the given target and composition.
   *
   * Determines the relevant platform(s) for the export target, runs the
   * GaussianBudgetAnalyzer, and returns the analysis result along with
   * formatted warning strings suitable for the ExportResult.warnings array.
   *
   * Returns null if:
   * - Gaussian budget warnings are disabled
   * - The target has no Gaussian-relevant platforms
   * - The composition has no gaussian_splat traits
   */
  private analyzeGaussianBudget(
    target: ExportTarget,
    composition: HoloComposition,
    options: Required<ExportOptions>
  ): { analysis: GaussianBudgetAnalysis; warningMessages: string[] } | null {
    if (!options.enableGaussianBudgetWarnings) return null;

    // Determine which platforms this target should be validated against
    const platforms = EXPORT_TARGET_TO_GAUSSIAN_PLATFORMS[target];
    if (!platforms || platforms.length === 0) return null;

    const analyzer = new GaussianBudgetAnalyzer({
      platforms,
      budgetOverrides: options.gaussianBudgetOverrides as
        Partial<Record<GaussianPlatform, number>> | undefined,
      includeInfoMessages: false,
    });

    const analysis = analyzer.analyze(composition);

    // No gaussian_splat traits found — skip
    if (analysis.totalGaussians === 0) return null;

    // Format warnings as strings for the warnings array
    const warningMessages = analysis.warnings
      .filter((w) => w.severity === 'warning' || w.severity === 'critical')
      .map((w) => {
        const prefix =
          w.severity === 'critical' ? '[GAUSSIAN BUDGET EXCEEDED]' : '[GAUSSIAN BUDGET WARNING]';
        return `${prefix} ${w.message}${w.suggestion ? ' Suggestion: ' + w.suggestion : ''}`;
      });

    return { analysis, warningMessages };
  }

  private emitEvent(event: ExportEvent): void {
    const listeners = this.eventListeners.get(event.type);
    if (listeners) {
      for (const listener of listeners) {
        try {
          listener(event);
        } catch (error) {
          console.error(`Error in event listener for ${event.type}:`, error);
        }
      }
    }
  }
}

// =============================================================================
// SINGLETON INSTANCE
// =============================================================================

let globalExportManager: ExportManager | null = null;

/**
 * Get or create global export manager instance
 */
export function getExportManager(options?: Partial<ExportOptions>): ExportManager {
  if (!globalExportManager) {
    globalExportManager = new ExportManager(options);
  }
  return globalExportManager;
}

/**
 * Reset global export manager instance
 */
export function resetExportManager(): void {
  globalExportManager = null;
}

// =============================================================================
// CONVENIENCE EXPORTS
// =============================================================================

/**
 * Quick export function using global manager
 */
export async function exportComposition(
  target: ExportTarget,
  composition: HoloComposition,
  options?: Partial<ExportOptions>
): Promise<ExportResult> {
  return getExportManager().export(target, composition, options);
}

/**
 * Quick batch export function using global manager
 */
export async function batchExportComposition(
  targets: ExportTarget[],
  composition: HoloComposition,
  options?: Partial<ExportOptions>
): Promise<BatchExportResult> {
  return getExportManager().batchExport(targets, composition, options);
}

// =============================================================================
// EXPORTS
// =============================================================================

export default ExportManager;
