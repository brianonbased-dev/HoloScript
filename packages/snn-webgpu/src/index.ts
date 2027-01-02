/**
 * @holoscript/snn-webgpu
 *
 * WebGPU Spiking Neural Network compute library for HoloScript.
 *
 * OVERCLAIMED: package claims inference-only but ships STDP learning kernel
 * (snn-network.ts phase-3 STDP weight updates). STDP is a training/plasticity
 * feature, not inference. Either drop STDP to honor inference-only, or
 * reclassify as training-capable.
 * Provides GPU-accelerated Leaky Integrate-and-Fire (LIF) neuron simulation
 * targeting 10K+ neurons per frame at 60Hz.
 *
 * @packageDocumentation
 */

// Node WebGPU bootstrap — call before feature-detecting navigator.gpu
export { ensureNodeWebGpu, ensureNodeWebGpuSync } from './ensure-node-webgpu.js';

// Core types and constants
export type {
  LIFParams,
  SynapticParams,
  EncodeParams,
  DecodeParams,
  LayerConfig,
  ConnectionConfig,
  NetworkConfig,
  SimulationStats,
  GPUBufferHandle,
  DispatchSize,
  ReadbackResult,
} from './types.js';

export {
  EncodingMode,
  DecodingMode,
  DEFAULT_LIF_PARAMS,
  DEFAULT_ENCODE_PARAMS,
  DEFAULT_DECODE_PARAMS,
  computeDispatchSize,
} from './types.js';

// GPU context management
export { GPUContext } from './gpu-context.js';
export type { GPUContextOptions, GPUCapabilities } from './gpu-context.js';

// Buffer management
export { BufferManager } from './buffer-manager.js';
export type { BufferCreateOptions } from './buffer-manager.js';

// Pipeline factory
export { PipelineFactory } from './pipeline-factory.js';
export type { ShaderEntryPoint, ShaderCategory } from './pipeline-factory.js';

// LIF neuron simulation
export { LIFSimulator } from './lif-simulator.js';

// Spike encoding/decoding
export { SpikeEncoder, SpikeDecoder } from './spike-codec.js';

// Botanical photo fixture material extraction
export { extractBotanicalMaterialFromPhotoFixtures } from './botanical-material-extractor.js';
export type {
  BotanicalColorInput,
  BotanicalExtractedColors,
  BotanicalMaterialConfidence,
  BotanicalMaterialExtractionResult,
  BotanicalMaterialExtractorInput,
  BotanicalMaterialProvenanceReceipt,
  BotanicalMaterialUniforms,
  BotanicalPhotoAnchor,
  BotanicalPhotoFixture,
  BotanicalRegionName,
  BotanicalRegionSample,
  RGBTuple,
} from './botanical-material-extractor.js';

// Tropical / ReLU bridge
export { TropicalActivationTrait } from './traits/TropicalActivationTrait.js';
export type { TropicalActivationConfig } from './traits/TropicalActivationTrait.js';

// Full network orchestration
export { SNNNetwork } from './snn-network.js';

// Tropical graph algebra
export { TropicalShortestPaths } from './graph/TropicalShortestPaths.js';
export type { TropicalCSRGraph } from './graph/TropicalShortestPaths.js';
export {
  TROPICAL_INF,
  type WeightedEdge,
  assertGraphShape,
  normalizeAdjacency,
  denseToCSR,
  fromEdges,
  csrToDense,
} from './graph/TropicalGraphUtils.js';

// PoC utilities (preserved from @holoscript/snn-poc RFC-0042)
export { CPUReferenceSimulator, generateSynapticInput, generateWeightMatrix } from './poc/index.js';
export type { CPUNeuronState, StepResult } from './poc/index.js';

// Paper #2 empirical probe — pairs with @holoscript/core/testing's DeterminismHarness
// for cross-backend LIF determinism validation.
export { runLIFDeterminismProbe, PAPER_2_CANONICAL_CONFIG } from './paper/LIFDeterminismProbe.js';
export type { LIFProbeOptions } from './paper/LIFDeterminismProbe.js';

// Prophetic GI pipeline (Phase 2 foundation) — consumed by
// `@holoscript/r3f-renderer`'s GIRenderer.  See
// `prophetic-gi/RFC-PROPHETIC-GI.md` for design.
export {
  ProphecyOrchestrator,
  ProphecyNotImplementedError,
  LocalProphecyTransport,
  HoloMeshProphecyTransport,
  PROPHECY_SPIKE_FEATURE_COUNT,
  createTrainedSpikeRateProvider,
  decodeProphecySpikeRates,
  decodeSpikeRateWindow,
  encodeProphecySceneProbeFeatures,
  trainProphecySpikeRateModel,
} from './prophetic-gi/index.js';
export type {
  RadianceProbe,
  ProphecyFrame,
  ProphecyConfig,
  ProphecyTemporalConfig,
  ProphecySceneContext,
  ProphecyTransport,
  LocalProphecyTransportOptions,
  HoloMeshProphecyTransportOptions,
  SpikeRateProvider,
  ProphecyTrainingOptions,
  ProphecyTrainingSample,
  TrainedProphecySpikeModel,
} from './prophetic-gi/index.js';

// Botanical photo-to-material extraction for provenance-grounded organic assets.
export {
  extractBotanicalLotusMaterial,
  normalizeBotanicalMaterialExtraction,
  toBotanicalLotusTrait,
} from './material-extraction/index.js';
export type {
  BotanicalExtractionInput,
  BotanicalColorParams,
  BotanicalGeometryParams,
  BotanicalImageSample,
  BotanicalMaterialDiagnostics,
  BotanicalMaterialExtraction,
  BotanicalMaterialExtractionOptions,
  BotanicalMaterialParams,
  BotanicalPetalRing,
  BotanicalReferenceProvenance,
  BotanicalReferenceRole,
  CanonicalBotanicalExtractionStatus,
  CanonicalBotanicalMaterial,
  CanonicalBotanicalMaterialExtraction,
} from './material-extraction/index.js';

// QEC decoding — [[9,1,3]] rotated surface code + GPU belief-propagation decoder.
// The math surface (code layout, exact-ML lookup, BP/OSD) is namespaced under `qec` to
// avoid collisions with generic names (weight, N, xorVec); the GPU class is also flat.
export * as qec from './qec/index.js';
export {
  QECDecoder,
  unpackCorrection,
  packSyndrome,
  tannerEdgesMatchZstab,
} from './qec/qec-decoder.js';
export type {
  QecDecodeResult,
  QecValidationReport,
  QecThroughputReport,
} from './qec/qec-decoder.js';

// NIR-to-package execution route ("One neuron, one answer", SNN plan step 3)
export {
  ONE_NEURON_TOLERANCE_CONTRACT,
  PACKAGE_REFRACTORY_PERIOD_MS,
  extractNIRLIFConfig,
  toSNNNetworkConfig,
  runNIROnCPU,
  runNIROnWebGPU,
  compareLIFOutputs,
  runLegacyNIRToWGSLMath,
} from './nir-runner.js';
export type {
  OneNeuronToleranceContract,
  NIRNodeLike,
  NIREdgeLike,
  NIRGraphLike,
  ExtractedNIRLIFConfig,
  NIRRunOptions,
  NIRSimulationResult,
  LIFEquivalenceResult,
} from './nir-runner.js';
