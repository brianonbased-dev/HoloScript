import { defineConfig } from 'tsup';
import { execSync } from 'child_process';
import { readFileSync } from 'fs';

// Capture version metadata at build time
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
let gitSha = 'unknown';
try {
  gitSha = execSync('git rev-parse --short HEAD').toString().trim();
} catch {
  // Not in a git repo or git not available — keep 'unknown'
}

export default defineConfig({
  entry: {
    // Core exports (always loaded)
    index: 'src/index.ts',
    testing: 'src/testing/DeterminismHarness.ts',
    'math/vec3': 'src/math/vec3.ts',
    'math/tropical-spmv': 'src/math/tropicalSpmv.ts',
    constants: 'src/constants.ts',
    parser: 'src/parser/index.ts',
    'parser/read': 'src/parser/read.ts',
    'parser/HoloCompositionTypes': 'src/parser/HoloCompositionTypes.ts',
    'parser/NFTMarketplaceTypes': 'src/parser/NFTMarketplaceTypes.ts',
    runtime: 'src/runtime.ts',
    'type-checker': 'src/HoloScriptTypeChecker.ts',
    debugger: 'src/HoloScriptDebugger.ts',
    'storage/index': 'src/storage/index.ts',
    // ContentPolicyGate — CONTENT axis of the legal/illegal system (@holoscript/core/policy)
    'policy/index': 'src/policy/index.ts',

    // Compiler targets (dynamically loaded on-demand)
    // VR/AR/XR Compilers
    'compiler/openxr': 'src/compiler/OpenXRCompiler.ts',
    'compiler/vrchat': 'src/compiler/VRChatCompiler.ts',

    // Engine-Specific Compilers
    'compiler/unity': 'src/compiler/UnityCompiler.ts',
    'compiler/unreal': 'src/compiler/UnrealCompiler.ts',
    'compiler/godot': 'src/compiler/GodotCompiler.ts',

    // Platform-Specific Compilers
    'compiler/android': 'src/compiler/AndroidCompiler.ts',
    'compiler/android-xr': 'src/compiler/AndroidXRCompiler.ts',
    'compiler/ios': 'src/compiler/IOSCompiler.ts',
    'compiler/visionos': 'src/compiler/VisionOSCompiler.ts',

    // Low-Level Compilers
    'compiler/wasm': 'src/compiler/WASMCompiler.ts',
    'compiler/webgpu': 'src/compiler/WebGPUCompiler.ts',

    // Specialized Compilers
    'compiler/dtdl': 'src/compiler/DTDLCompiler.ts',
    'compiler/urdf': 'src/compiler/URDFCompiler.ts',
    'compiler/usd-physics': 'src/compiler/USDPhysicsCompiler.ts',
    'compiler/sdf': 'src/compiler/SDFCompiler.ts',
    'compiler/nir': 'src/compiler/NIRCompiler.ts',
    'compiler/state': 'src/compiler/StateCompiler.ts',
    'compiler/trait-composition': 'src/compiler/TraitCompositionCompiler.ts',
    'compiler/incremental': 'src/compiler/IncrementalCompiler.ts',

    // Codebase Absorption Engine (re-exports from @holoscript/absorb-service)
    'codebase/index': 'src/codebase/index.ts',

    // Native world generation adapters/service
    'world/index': 'src/world/index.ts',
    'world-model/index': 'src/world-model/index.ts',

    // HoloLand runtime integration (world definition schema + client)
    'hololand/index': 'src/hololand/index.ts',

    // Self improvement module
    'self-improvement/index': 'src/self-improvement/index.ts',

    // Canonical agent protocol types
    'agents/index': 'src/agents/index.ts',

    // CLI / Daemon runner (standalone executable)
    'cli/holoscript-runner': 'src/cli/holoscript-runner.ts',

    // Traits barrel (re-exports all trait types for @holoscript/traits)
    'traits/index': 'src/traits/index.ts',
    // Browser-safe webcam gaze adapter without loading the full traits barrel
    'traits/webcam-gaze': 'src/traits/WebcamGazeTrait.ts',
    // Botanical Lotus contract without the full domain-plugin trait barrel
    'traits/botanical-lotus': 'src/traits/BotanicalLotusTrait.ts',
    // Simulation registry without the full domain-plugin trait barrel
    'traits/simulation-solver-factory': 'src/traits/SimulationSolverFactory.ts',
    // Engines lightweight barrel (no plugin imports — for runtime + r3f consumption)
    'traits/engines/index': 'src/traits/engines/index.ts',
    // Consumer-bus coordinators (Pattern E remediation per /stub-audit Phase 3.5)
    'coordinators/index': 'src/coordinators/index.ts',
    'tools/index': 'src/tools/index.ts',

    // Compiler barrel (re-exports all compilers for @holoscript/compiler)
    'compiler/index': 'src/compiler/index.ts',
    // Browser-safe helpers for @holoscript/r3f-renderer's Scene IR path (no Node-only modules).
    'compiler/scene-render-helpers': 'src/compiler/SceneRenderHelpers.ts',
    // The scene compiler alone, for a server compiling scene text (no other compiler, no framework).
    'compiler/scene-ir': 'src/compiler/SceneIREntry.ts',

    // LSP trait hover docs (shared with CompilerDocumentationGenerator)
    'traitDocs/traitDocs': 'src/traitDocs/traitDocs.ts',

    // Sub-barrel focused entry points (lighter than monolithic index.ts)
    'entries/scripting': 'src/entries/scripting.ts',
    'entries/interop': 'src/entries/interop.ts',
    'wot/index': 'src/wot/index.ts',

    // Sprint 2: Compiler extensions
    'compiler/coco': 'src/compiler/COCOExporter.ts',
    'compiler/gltf-pipeline': 'src/compiler/GLTFPipelineMCPTool.ts',
    'compiler/business-quest': 'src/compiler/BusinessQuestTools.ts',
    'compiler/nodetoy': 'src/compiler/NodeToyMapping.ts',
    'compiler/remotion': 'src/compiler/RemotionBridge.ts',
    'compiler/reproducibility': 'src/compiler/ReproducibilityMode.ts',
    'compiler/semantic-scene': 'src/compiler/SemanticSceneGraph.ts',

    // Sprint 3: Agent inference export
    'compiler/agent-inference': 'src/compiler/AgentInferenceExportTarget.ts',
    'compiler/daimon-seed': 'src/compiler/DaimonSeedCompiler.ts',

    // Agent context compiler (CLAUDE.md / AGENTS.md-style context emitters)
    'compiler/context': 'src/compiler/ContextCompiler.ts',
    'compiler/llm-provider-capabilities': 'src/compiler/LLMProviderCapabilitiesCompiler.ts',

    // HoloMap native reconstruction (WebGPU feed-forward, SimulationContract binding)
    'reconstruction/index': 'src/reconstruction/index.ts',

    // Gated self-improvement slice — browser-safe (Web Crypto + fetch + pure parser,
    // no node:fs). The edge AgentRunner imports this light subpath to accrue training
    // corpus in-process on idle, never the heavy main barrel (I.023 executor).
    'evolution/index': 'src/evolution/index.ts',

    // Paper-0c CAEL primitives (subgrid-attestation; consumed by @holoscript/engine)
    'paper-0c-spike/index': 'src/paper-0c-spike/index.ts',

    // ParameterEnvelope — valid-parameter domain for receipts (H1 proof machinery)
    'parameter-envelope/index': 'src/parameter-envelope/index.ts',

    // PluginManifest — declarative plugin descriptor (H1 proof machinery)
    'plugin-manifest/index': 'src/plugin-manifest/index.ts',

    // PluginKeywordRegistry — runtime-injectable .hs verb table (H2 language-extension seam)
    'keyword-registry/index': 'src/keyword-registry/index.ts',

    // PluginSolverContract — declarative pre/inv/post clause discipline for plugin solvers (H2)
    'plugin-solver-contract/index': 'src/plugin-solver-contract/index.ts',

    // ProofCompositionLaw — algebraic receipt composition (Paper 29, H2)
    'proof-composition/index': 'src/proof-composition/index.ts',

    // KinematicChainTrait — DH-parameter FK + damped Jacobian IK (H2)
    'traits/kinematic-chain': 'src/traits/KinematicChainTrait.ts',

    // ControlLoopTrait — PID + linear MPC receding-horizon control (H2)
    'traits/control-loop': 'src/traits/ControlLoopTrait.ts',

    // SensorSamplingTrait — ring-buffer signal acquisition with noise models (H2)
    'traits/sensor-sampling': 'src/traits/SensorSamplingTrait.ts',

    // TransactionTrait — x402 ledger: pay/transfer/stake/unstake/deposit (H2)
    'traits/transaction': 'src/traits/TransactionTrait.ts',

    // StagedMatter — provenance-preserving spatial consolidation (D.059, H2)
    'matter/index': 'src/matter/StagedMatter.ts',

    // Shared compiler utilities (used by @holoscript/compiler-utils)
    'compiler/domain-block-utils': 'src/compiler/DomainBlockCompilerMixin.ts',
  },
  define: {
    __HOLOSCRIPT_VERSION__: JSON.stringify(pkg.version),
    __GIT_COMMIT_SHA__: JSON.stringify(gitSha),
    __BUILD_TIMESTAMP__: JSON.stringify(new Date().toISOString()),
  },
  format: ['cjs', 'esm'],
  dts: false, // Hand-crafted by scripts/generate-types.mjs (runs after tsup)
  clean: true,
  sourcemap: true,
  splitting: true, // Enable code splitting for shared chunks
  treeshake: true, // Remove unused code
  minify: false, // Keep readable for debugging, enable for production
  external: [
    // Externalize Node.js CJS packages that break in ESM bundles
    'dotenv',
    'jsonwebtoken',
    'jws',
    'safe-buffer',
    'ws',
    // Externalize React (peer dependency for UI components like DegradedModeBanner)
    'react',
    'react-dom',
    // Externalize Three.js (peer dependency to prevent multiple instance crashes)
    'three',
    '@react-three/fiber',
    '@react-three/drei',
    '@mediapipe/tasks-vision',
    // Externalize workspace dependencies
    '@holoscript/absorb-service',
    '@holoscript/absorb-service/engine',
    '@holoscript/absorb-service/self-improvement',
    '@holoscript/absorb-service/daemon',
    '@holoscript/engine',
    '@holoscript/framework',
    /^@holoscript\/engine\//,
    /^@holoscript\/framework\//,
    // holo-vm is consumed only via HolobCompiler's guarded runtime require(). Keep it
    // external: bundling it inlines a deprecated package AND breaks once holo-vm's
    // barrel imports back into core (renderHolo) — esbuild then can't resolve
    // "@holoscript/core" inside the inlined holo-vm copy. External = runtime require.
    '@holoscript/holo-vm',
    /^@holoscript\/holo-vm\//,
    '@holoscript/agent-protocol',
    // Node wasm glue reads holoscript_wasm_bg.wasm from its own directory
    // (pkg-node). Bundling it would break that read. The .hsplus checker
    // loads it at runtime through the "./node" export.
    '@holoscript/wasm',
    /^@holoscript\/wasm\//,
    '@holoscript/mesh',
    /^@holoscript\/mesh\//,
    '@holoscript/platform',
    /^@holoscript\/platform\//,
    '@holoscript/mcp-server',
    // loro-crdt is only needed by mcp-server at runtime, but esbuild follows
    // relative imports from holoscript-runner.ts into mcp-server source
    'loro-crdt',
    // Externalize tree-sitter (native bindings, loaded at runtime)
    'tree-sitter',
    'tree-sitter-typescript',
    'tree-sitter-python',
    'tree-sitter-rust',
    'tree-sitter-go',
    'tree-sitter-javascript',
    'web-tree-sitter',
    // Externalize onnxruntime — native bindings (onnxruntime-node) + WebGPU
    // platform packages (onnxruntime-web). Bundling them makes tsup pull in
    // ort.node.min.mjs / ort.bundle.min.mjs which webpack downstream cannot
    // resolve (referenced by a relative path inside the bundled file). The
    // motion-matching trait already lazy-imports these via dynamic import +
    // try/catch fallback, so they should always be runtime-resolved.
    'onnxruntime-node',
    'onnxruntime-web',
    'onnxruntime-common',
    // Externalize Playwright's browser automation stack. ComputerUseTrait loads
    // it lazily at runtime; bundling follows Playwright internal subpaths that
    // are intentionally package-export guarded.
    'playwright',
    'playwright-core',
    /^playwright-core\//,
    /^chromium-bidi\//,
    // Externalize WebGPU Dawn binding — native C++ addon that must be
    // require()'d at runtime, not bundled. The ensureNodeWebGpuSync() path
    // uses require('webgpu') which only works if the package stays external.
    'webgpu',
  ],
  // Rollup-specific options for advanced code splitting
  esbuildOptions(options) {
    // Enable advanced tree-shaking
    options.treeShaking = true;
  },
});
