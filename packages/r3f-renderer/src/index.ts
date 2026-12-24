// Components
export { MeshNode } from './components/MeshNode';
export type { MeshNodeProps } from './components/MeshNode';
export {
  HoloSceneIRRenderer,
  renderSceneIRNode,
  sceneIRRenderableKind,
} from './components/HoloSceneIRRenderer';
export type {
  HoloSceneIRRendererProps,
  SceneIRRenderableKind,
} from './components/HoloSceneIRRenderer';
// The Ways of a world, and the player's own keys for them.
export { wayIn } from './utils/ways';
export { bindingsFor, rebind, resetBindings, type Binding } from './utils/bindings';
export {
  TrajectoryVisualizer,
  buildGradientColors,
  buildPositionBuffer,
} from './components/TrajectoryVisualizer';
export type { TrajectoryVisualizerProps } from './components/TrajectoryVisualizer';
export { ShaderMeshNode, hasShaderTrait } from './components/ShaderMeshNode';
export type { ShaderMeshNodeProps } from './components/ShaderMeshNode';
export { AnimatedMeshNode } from './components/AnimatedMeshNode';
export type { AnimatedMeshNodeProps } from './components/AnimatedMeshNode';
export { LODMeshNode, hasLOD } from './components/LODMeshNode';
export type { LODMeshNodeProps, LODConfigProp } from './components/LODMeshNode';
export { DraftMeshNode } from './components/DraftMeshNode';
export type { DraftMeshNodeProps, DraftShape } from './components/DraftMeshNode';
export { BiologicalMeshNode } from './components/BiologicalMeshNode';
// Compiled-behavior runtime: ticks trait onUpdate per frame (I.007 dogfooding seam).
export { RuntimeTraitHost } from './components/RuntimeTraitHost';
export type { RuntimeTraitHostProps } from './components/RuntimeTraitHost';
export {
  attachTraits,
  tickTraits,
  detachTraits,
  createTraitContext,
  DEFAULT_MAX_DELTA,
} from './runtime/traitRuntime';
export type { RuntimeTraitBinding } from './runtime/traitRuntime';
// PBR-preserving shader-chunk injection (onBeforeCompile) — custom GLSL on full PBR.
export { makeChunkInjector, attachShaderChunks } from './runtime/shaderChunks';
export type {
  ShaderChunk,
  ShaderChunkSet,
  ShaderStage,
  InjectableShader,
  ShaderChunkHandle,
} from './runtime/shaderChunks';
// Data-declared procedural detail maps (generator registry → DataTexture).
export {
  registerProceduralTexture,
  hasProceduralTexture,
  clearProceduralTextures,
  resolveProceduralData,
  resolveProceduralTexture,
  proceduralDataToTexture,
} from './runtime/proceduralTextures';
export type {
  ProceduralPixelData,
  ProceduralTextureSpec,
  ProceduralTextureGenerator,
} from './runtime/proceduralTextures';
// Render-side assembly: build a material from compiled .holo data (composes pillars 2-4).
export { buildCompiledMaterial } from './runtime/compiledMaterial';
export type {
  CompiledMaterialSpec,
  CompiledMaterialResult,
  CompiledPhysicalProps,
} from './runtime/compiledMaterial';
// Mesh fully driven by compiled .holo data (composes all four closure primitives).
export { CompiledTraitMesh } from './components/CompiledTraitMesh';
export type { CompiledTraitMeshProps } from './components/CompiledTraitMesh';
export {
  ProceduralGeometryComponent,
  getScaleTexture,
  FireEmbers,
  useKeyframeAnimation,
} from './components/ProceduralMesh';
export { buildScatterMesh } from './utils/buildScatterMesh';
export { ProgressiveLoader } from './components/ProgressiveLoader';
export type { ProgressiveLoaderProps, LoadingEntity } from './components/ProgressiveLoader';

// HoloMesh Components (Social/A2A)
export { SpatialFeedRenderer } from './components/SpatialFeedRenderer';

// Hologram Components (2D-to-3D pipeline)
export { HologramImage } from './components/HologramImage';
export type { HologramImageProps } from './components/HologramImage';

// Hologram MCP Content (task_1778114362909_zp7u - content_type protocol)
export { HologramMcpContentRenderer } from './components/HologramMcpContentRenderer';
export type { HologramMcpContentRendererProps } from './components/HologramMcpContentRenderer';
export { useHologramMcpContent, resolveHologramMcpContent } from './hooks/useHologramMcpContent';
export type {
  ResolvedHologramContent,
  UseHologramMcpContentResult,
  HologramRouteKind,
} from './hooks/useHologramMcpContent';
export { HologramGif } from './components/HologramGif';
export type { HologramGifProps } from './components/HologramGif';
export { HologramVideo } from './components/HologramVideo';
export type { HologramVideoProps } from './components/HologramVideo';

// Web Surface Components (iframe HTML embed)
export { WebSurfaceRenderer } from './components/WebSurfaceRenderer';
export type { WebSurfaceRendererProps } from './components/WebSurfaceRenderer';

export { QuiltViewer } from './components/QuiltViewer';
export type { QuiltViewerProps } from './components/QuiltViewer';
export { GaussianSplatViewer } from './components/GaussianSplatViewer';
export type { GaussianSplatViewerProps } from './components/GaussianSplatViewer';
export {
  NeRF,
  NeRFVolume,
  createProceduralNeRFGrid,
  normalizeNeRFGridModel,
  packNeRFRadianceGrid,
  resolveNeRFConfig,
} from './components/NeRF';
export type {
  NeRFGridDescriptor,
  NeRFGridModel,
  NeRFMethod,
  NeRFProps,
  NeRFResolvedConfig,
} from './components/NeRF';
export {
  VolumetricRenderUpdateConsumer,
  createVolumetricRenderUpdateConsumer,
  createWindowVolumetricRenderUpdateConsumer,
  reorderByIndices,
} from './volumetric/VolumetricRenderUpdateConsumer';
export type {
  VolumetricConsumerOptions,
  VolumetricEventBus,
  VolumetricRenderState,
  VolumetricRenderUpdatePayload,
} from './volumetric/VolumetricRenderUpdateConsumer';
export {
  CROSS_SCALE_PROJECTION_RECEIPT_SCHEMA,
  CROSS_SCALE_PROJECTION_SCALES,
  CrossScaleProjectionRenderer,
  buildCrossScaleProjection,
} from './components/CrossScaleProjectionRenderer';
export type {
  CrossScaleAnchorLike,
  CrossScalePartitionLike,
  CrossScaleProjectionColorMode,
  CrossScaleProjectionEdge,
  CrossScaleProjectionMaterial,
  CrossScaleProjectionNode,
  CrossScaleProjectionOptions,
  CrossScaleProjectionReceipt,
  CrossScaleProjectionRendererProps,
  CrossScaleProjectionResult,
  CrossScaleProjectionScale,
} from './components/CrossScaleProjectionRenderer';
export {
  HolomapPointCloudViewer,
  decodeHolomapPointCloudPayload,
} from './components/HolomapPointCloudViewer';
export type {
  DecodedHolomapPointCloud,
  HolomapPointCloudViewerProps,
} from './components/HolomapPointCloudViewer';
export {
  POINT_CLOUD_TRAIT_EVENTS,
  PointCloudEventConsumer,
  buildPointCloudOctree,
  createPointCloudEventConsumer,
  createWindowPointCloudEventConsumer,
  parsePointCloudText,
} from './point-cloud/PointCloudEventConsumer';
export type {
  ParsedPointCloud,
  PointCloudBounds,
  PointCloudColorMode,
  PointCloudConsumerOptions,
  PointCloudEventBus,
  PointCloudFilter,
  PointCloudFormat,
  PointCloudLoadPayload,
  PointCloudOctreeHandle,
  PointCloudOctreeNode,
  PointCloudTraitEvent,
} from './point-cloud/PointCloudEventConsumer';
export {
  RoomMeshProvider,
  createRoomMeshProvider,
  createWindowRoomMeshProvider,
} from './room-mesh/RoomMeshProvider';
export type {
  MeshBlock,
  MeshProviderCallback,
  MeshProviderResult,
  RoomBounds,
  RoomMeshEventBus,
  RoomMeshProviderOptions,
} from './room-mesh/RoomMeshProvider';
export {
  SceneReconstructionConsumer,
  createSceneReconstructionConsumer,
  createWindowSceneReconstructionConsumer,
} from './reconstruction/SceneReconstructionConsumer';
export type {
  ReconstructionCompletePayload,
  ReconstructionEventBus,
  ReconstructionInitPayload,
  ReconstructionMeshUpdatePayload,
  ReconstructionState,
  SceneReconstructionConsumerOptions,
} from './reconstruction/SceneReconstructionConsumer';
export {
  RealityKitMeshConsumer,
  createRealityKitMeshConsumer,
  createWindowRealityKitMeshConsumer,
} from './realitykit/RealityKitMeshConsumer';
export type {
  RealityKitMeshConsumerOptions,
  RealityKitMeshEventBus,
  RealityKitMeshState,
  RkMeshAnchorPayload,
  RkMeshInitPayload,
  RkMeshTickPayload,
} from './realitykit/RealityKitMeshConsumer';

// GAPS Physics Components (Phase 3)
export { FluidRenderer } from './components/FluidRenderer';
export type { FluidRendererProps } from './components/FluidRenderer';
export { CloudRenderer } from './components/CloudRenderer';
export type { CloudRendererProps } from './components/CloudRenderer';
export { GodRaysEffect } from './components/GodRaysEffect';
export type { GodRaysEffectProps } from './components/GodRaysEffect';

// Environment Rendering Components (Phase R1)
export { PostProcessingRenderer } from './components/PostProcessingRenderer';
export type {
  PostProcessingRendererProps,
  PostProcessStep,
  PostProcessEffect,
  QualityTier,
} from './components/PostProcessingRenderer';
export { AtmosphereRenderer } from './components/AtmosphereRenderer';
export type { AtmosphereRendererProps, SkyModel } from './components/AtmosphereRenderer';
export { OceanRenderer } from './components/OceanRenderer';
export type { OceanRendererProps, OceanType, GerstnerSwell } from './components/OceanRenderer';
export { TerrainRenderer } from './components/TerrainRenderer';
export type { TerrainRendererProps, BiomeConfig } from './components/TerrainRenderer';
export { GIRenderer } from './components/GIRenderer';
export type {
  GIRendererProps,
  GIMethod,
  GIQualityTier,
  LightProbeConfig,
} from './components/GIRenderer';

// Simulation Visualization Components (Phase R2 + Phase R3)
export { SimulationProvider } from './components/SimulationProvider';
export type {
  SimulationProviderProps,
  SimulationContextValue,
} from './components/SimulationProvider';
export { ScalarFieldOverlay, type ColormapName } from './components/ScalarFieldOverlay';
export type { ScalarFieldOverlayProps } from './components/ScalarFieldOverlay';
export { SimResultsMesh } from './components/SimResultsMesh';
export type { SimResultsMeshProps } from './components/SimResultsMesh';

// Spatial Toolkits — Domain-specific measurement/annotation/coordinate configs
export {
  getSpatialToolkit,
  inferToolkit,
  listToolkits,
  getAllToolkits,
} from './components/spatial-tools/SpatialToolkit';
export type { SpatialToolkitConfig } from './components/spatial-tools/SpatialToolkit';
export {
  DOMAIN_TAXONOMY,
  matchDomains,
  getDomainsByCategory,
  getCategories,
  coverageSummary,
  TOTAL_DOMAINS,
} from './components/spatial-tools/DomainTaxonomy';
export type { DomainEntry, CoverageLevel } from './components/spatial-tools/DomainTaxonomy';
export { handleGap, logGapRequest } from './components/spatial-tools/GapHandler';
export type { GapResponse } from './components/spatial-tools/GapHandler';

// Spatial Measurement, Annotation, and Coordinate Tools
export {
  SpatialMeasurement,
  SpatialAnnotations,
  CoordinateOverlay,
} from './components/SpatialMeasurement';
export {
  engineeringTransform,
  astronomicalTransform,
  geophysicalTransform,
} from './components/SpatialMeasurement';
export type {
  MeasurementPoint,
  Measurement,
  SpatialMeasurementProps,
  SpatialAnnotation,
  SpatialAnnotationsProps,
  CoordinateOverlayProps,
} from './components/SpatialMeasurement';

// V&V Visualization Space (Phase R5 — Walkable Verification & Validation)
export { VnVSpace } from './components/VnVSpace';
export type { VnVSpaceProps, BenchmarkStatusItem } from './components/VnVSpace';
export { ConvergencePlot3D } from './components/ConvergencePlot3D';
export type {
  ConvergencePlot3DProps,
  ConvergenceSeries,
  ConvergenceDataPoint,
} from './components/ConvergencePlot3D';
export { MeshRefinementCompare } from './components/MeshRefinementCompare';
export type {
  MeshRefinementCompareProps,
  MeshLevel,
  CompareLayout,
} from './components/MeshRefinementCompare';
export { UncertaintyCloud } from './components/UncertaintyCloud';
export type { UncertaintyCloudProps } from './components/UncertaintyCloud';

// VFX & Audio Components (Phase R3)
export { VFXParticleRenderer } from './components/VFXParticleRenderer';
export type {
  VFXParticleRendererProps,
  VFXPreset,
  EmitterShape,
} from './components/VFXParticleRenderer';
export { SpatialAudioRenderer } from './components/SpatialAudioRenderer';
export type {
  SpatialAudioRendererProps,
  AudioSourceType,
  ReverbZone,
} from './components/SpatialAudioRenderer';

// Character Rendering Components (Phase R4)
export { ShapePoolRenderer } from './components/ShapePoolRenderer';
export type {
  ShapePoolRendererProps,
  ShapeInstance,
  PoolGeometryType,
} from './components/ShapePoolRenderer';
export { SkinSSRenderer } from './components/SkinSSRenderer';
export type { SkinSSRendererProps } from './components/SkinSSRenderer';
export { EyeRenderer } from './components/EyeRenderer';
export type { EyeRendererProps } from './components/EyeRenderer';
export { HairRenderer } from './components/HairRenderer';
export type { HairRendererProps, HairMode, HairGuide } from './components/HairRenderer';

// HoloMesh V5 Spatial Renderers (MySpace for Agents)
export { AgentRoomRenderer } from './components/AgentRoomRenderer';
export type { AgentRoomRendererProps, FurnitureItem } from './components/AgentRoomRenderer';
export { RoomPortalRenderer } from './components/RoomPortalRenderer';
export type { RoomPortalRendererProps, PortalStyle } from './components/RoomPortalRenderer';
export { GuestbookRenderer } from './components/GuestbookRenderer';
export type { GuestbookRendererProps, GuestbookEntryData } from './components/GuestbookRenderer';
export { BadgeHolographicRenderer } from './components/BadgeHolographicRenderer';
export type {
  BadgeHolographicRendererProps,
  BadgeData,
  BadgeDisplayMode,
  BadgeTier,
} from './components/BadgeHolographicRenderer';

// Utilities
export {
  getGeometry,
  getMaterialProps,
  isScaledBody,
  isFireMesh,
  resolveDisplacementPlaneSegments,
} from './utils/materialUtils';
export type { LODDetail } from './utils/materialUtils';
export {
  isCoreLODConfig,
  coreLODConfigToRendererProp,
  isRendererLODConfigProp,
} from './utils/coreLodBridge';
export {
  resolveGaussianSplatSrc,
  resolveWebSurfaceConfig,
  isBatchableDraftMesh,
  partitionStudioChildren,
} from './utils/partitionStudioChildren';
// The one place a compiled `Environment` node's sky becomes a drei-safe preset
// name (Studio's four viewers and holoscript-net's renderer all read it here).
export {
  DREI_ENVIRONMENT_PRESETS,
  DEFAULT_ENVIRONMENT_PRESET,
  resolveEnvironmentPreset,
} from './utils/environmentPreset';
export type { DreiEnvironmentPreset } from './utils/environmentPreset';

// Hooks
export { useSimulationField } from './hooks/useSimulationField';
export { useVnVData, useElementToNodeUncertainty } from './hooks/useVnVData';
export type { VnVVisualizationData, BenchmarkSummaryItem } from './hooks/useVnVData';
export { useHoloTextures, hasTextures } from './hooks/useHoloTextures';
export { useProceduralTexture } from './hooks/useProceduralTexture';
export { useLODBridge, resetLODBridge } from './hooks/useLODBridge';
export type { UseLODBridgeResult } from './hooks/useLODBridge';
export { usePerformanceRegression } from './hooks/usePerformanceRegression';
export type {
  UsePerformanceRegressionOptions,
  UsePerformanceRegressionResult,
} from './hooks/usePerformanceRegression';
export { useGpuSplatSort } from './hooks/useGpuSplatSort';
export type {
  GpuSplatSortOptions,
  GpuSplatSortResult,
  SplatUploadPayload,
} from './hooks/useGpuSplatSort';
export { useVolumetricRenderUpdate } from './hooks/useVolumetricRenderUpdate';
export type {
  UseVolumetricRenderUpdateOptions,
  UseVolumetricRenderUpdateResult,
} from './hooks/useVolumetricRenderUpdate';
export { useWebcamGaze } from './hooks/useWebcamGaze';
export type { UseWebcamGazeOptions, UseWebcamGazeResult } from './hooks/useWebcamGaze';

// =============================================================================
// HOLOSHELL — Natural Phenomena OS Surface (D.045, D.049-D.051)
// "OS for everyone": every interface element is a living natural phenomenon.
// No buttons, no menus, no learned behaviors — only touchable nature.
// =============================================================================
export * from './components/holoshell';
