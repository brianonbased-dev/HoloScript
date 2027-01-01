import { planetOf, type ScenePlanet } from './ScenePlanet';
import { HSPlusAST, ASTNode, HSPlusDirective, VRTraitName } from '../types';
import type { HoloComposition, CompositionChild } from '../types/index';
import type { HoloDomainBlock, HoloEffect, HoloEventHandler, HoloState, HoloValue } from '../parser/HoloCompositionTypes';
import { fillTemplates } from './fillTemplates';
import { bindState, type SceneBehavior, type SceneStateValues } from './SceneState';
import { drawsNothing, onlyHolds, saysItsLook } from './SceneShapes';
import { animatedWord, canAnimate, readSceneAnimations, type SceneAnimation } from './SceneAnimation';
import { readMemories, readSceneReactions, settleSceneReactions, type SceneLookValue, type SceneMoment, type SceneReaction } from './SceneReactions';
import { settleScenePlaces, type ScenePlaceWord } from './ScenePlaces';
import { readCuts } from './CutShape';
import { settleWorks } from './SceneWorks';
import { withPlacesAsLists } from './ScenePlaceSpelling';
import { settleSceneControls, type SceneControlsSaid } from './SceneControlWords';
import { settleSceneWays } from './SceneWayWords';
import type { SceneWay } from './SceneWays';
import { sceneDoor } from './SceneDoors';
import { isWorldMode, settleSceneCamera, settleWorldMode } from './SceneWorldMode';
import { TraitCompositor } from '../traits/visual/TraitCompositor';
import { ProvenanceSemiring, type ProvenanceContext } from './traits/ProvenanceSemiring';
import {
  applyPerceptualColorPass,
  type PerceptualColorPassInput,
  type PerceptualGradientStop,
} from './PerceptualColorPass';
// Side-effect import: registers all preset visuals into the registry
import '../traits/visual';
import {
  compileDomainBlocks,
  compileMaterialBlock,
  compilePhysicsBlock,
  compileParticleBlock,
  compilePostProcessingBlock,
  compileAudioSourceBlock,
  compileWeatherBlock,
  compileSimulationBlock,
  compileProceduralBlock,
  materialToR3F,
  physicsToR3F,
  particlesToR3F,
  postProcessingToR3F,
  audioSourceToR3F,
  weatherToR3F,
  simulationToR3F,
} from './DomainBlockCompilerMixin';
import { mulberry32 } from '../math/tropicalSpmv';

import {
  PlatformConditionalCompilerMixin,
  createPlatformTarget,
  type CompilePlatformTarget,
} from './PlatformConditionalCompilerMixin';
import { getRBAC, ResourceType } from './identity/AgentRBAC';
import {
  UnauthorizedCompilerAccessError,
  escapeStringValue,
  flattenCompositionScenes,
  readGroupBlocksAsSpatialGroups,
} from './CompilerBase';
import { WorkflowStep } from './identity/AgentIdentity';
import { ASTNodePool } from './ObjectPool';
import {
  applyStaggerToChildren,
  synthesizeEntranceChannels,
  type StaggerableNode,
} from '../animation/stagger';
import type { HolomapPointCloudPayload } from './HolomapExportPayload';
import { resolveMaterial } from './render-modules/material-registry';
import type { AssetMaturity } from '../traits/DraftTrait';
import {
  createBotanicalLotusRenderProfile,
  buildLotusPetalMaterialSpec,
  buildLotusPetalGeometryData,
  lotusPetalGeometryParamsFromProfile,
  buildLotusFlowerPlacements,
  buildLotusSceneScaffold,
  LOTUS_PETAL_UNIFORM_BINDINGS,
  type BotanicalLotusConfigInput,
} from '../traits/BotanicalLotusTrait';

export type { AssetMaturity } from '../traits/DraftTrait';

// OOM fix: Pre-allocation reduced from 20K to 0 (demand-allocated).
// The pool is used (acquire at compileNode, compileComposition, compileLight)
// but 20K × ~80 bytes = ~1.6MB pre-allocated upfront was wasteful.
// Nodes are created on first acquire() and recycled via release().
const sceneIRNodePool = new ASTNodePool<R3FNode>(
  () => ({ type: '', props: {} }),
  (node) => {
    node.type = '';
    node.id = undefined;
    node.props = {};
    node.children = undefined;
    node.traits = undefined;
    node.directives = undefined;
    node.assetMaturity = undefined;
    delete node.whenThen;
    delete node.whenThenLeftOut;
    delete node.remembers;
    delete node.animations;
    delete node.animationsLeftOut;
    delete node.placeLeftOut;
    delete node.cutLeftOut;
    delete node.bound;
    delete node.state;
    delete node.behavior;
    delete node.ways;
    delete node.startWay;
    delete node.waysLeftOut;
    delete node.controls;
    delete node.controlsLeftOut;
  },
  0 // Was 20000 — demand-allocate instead of pre-allocating
);

function isVfxParticleTraitName(name: string): boolean {
  return name.startsWith('vfx_particle_');
}

function vfxParticleEffect(name: string): string {
  return name.replace('vfx_particle_', '');
}

function gemResonanceConfig(config: Record<string, unknown> | undefined): Record<string, unknown> {
  return {
    max_distance: 0.5,
    base_frequencies: 'auto',
    blend_mode: 'harmonic',
    output: 'spatial_audio',
    ...(config || {}),
  };
}

/**
 * Material keys authors write, mapped to the R3FMaterialProps names the renderer reads.
 * Quickstart scenes and the install page write `baseColor`/`metallic`; spread raw, those
 * reached the material under names three.js ignores and the scene drew in the default colour.
 */
const MATERIAL_KEY_ALIASES: ReadonlyArray<readonly [alias: string, canonical: string]> = [
  ['baseColor', 'color'],
  ['base_color', 'color'],
  ['metallic', 'metalness'],
  ['emissive_intensity', 'emissiveIntensity'],
];

/** A copy of an authored material object under renderer names; the renderer name wins if both are written. */
function canonicalMaterialKeys(material: Record<string, unknown>): Record<string, unknown> {
  let out: Record<string, unknown> | undefined;
  for (const [alias, canonical] of MATERIAL_KEY_ALIASES) {
    if (!Object.prototype.hasOwnProperty.call(material, alias)) continue;
    out ??= { ...material };
    if (out[canonical] === undefined) out[canonical] = material[alias];
    delete out[alias];
  }
  return out ?? material;
}

export interface R3FNode {
  type: string;
  id?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic React component props bag; full `unknown` refactor tracked separately
  props: Record<string, unknown>;
  children?: R3FNode[];
  traits?: Map<VRTraitName, Record<string, unknown>>;
  directives?: HSPlusDirective[];
  /**
   * Asset maturity stage in the Draft→Mesh→Simulation pipeline.
   * - 'draft': Geometric primitive (shape-as-pixel), used for blockout AND collision proxy
   * - 'mesh': Imported/generated mesh with LOD, still iterating
   * - 'final': Production-ready asset with full materials and optimized LOD chain
   * Defaults to 'mesh' for backward compatibility.
   */
  assetMaturity?: AssetMaturity;
  /** What it does when clicked or pointed at (SceneReactions.ts). Absent when nothing. */
  whenThen?: SceneReaction[];
  /** Moments the scene asks it to react to in a way a window cannot follow. Absent when none. */
  whenThenLeftOut?: SceneMoment[];
  /** What its reactions remember, as it is at first (SceneReactions.ts). Absent when nothing. */
  remembers?: Record<string, SceneLookValue>;
  /** The animations it has, and the names of those that cannot play (SceneAnimation.ts). Absent when none. */
  animations?: SceneAnimation[];
  animationsLeftOut?: string[];
  /** Words for where it stands that were not followed (ScenePlaces.ts). Absent when none. */
  placeLeftOut?: ScenePlaceWord[];
  /** How many of its cuts could not be made (CutShape.ts). Absent when none. */
  cutLeftOut?: number;
  /** See SceneIRNode (scene-ir-types.ts): what follows the state, whose state it is, and what the scene's files say. */
  bound?: Record<string, string>;
  state?: SceneStateValues;
  behavior?: SceneBehavior;
  /** On a whole scene: the Ways people may be in it, and the one they arrive in (SceneWays.ts). Absent without any. */
  ways?: SceneWay[];
  startWay?: string;
  /** What is wrong with the Ways that are not among those. Absent when nothing. */
  waysLeftOut?: string[];
  /** On a whole scene: what its `controls` block says (SceneControlWords.ts). Absent without one. */
  controls?: SceneControlsSaid;
  /** What that block says that was not followed. Absent when none. */
  controlsLeftOut?: string[];
}

/**
 * Material presets mapping surface names to Three.js PBR properties.
 */
export const MATERIAL_PRESETS: Record<string, Record<string, unknown>> = {
  plastic: { roughness: 0.5, metalness: 0.0, clearcoat: 0.1 },
  metal: { roughness: 0.2, metalness: 1.0 },
  steel: { roughness: 0.28, metalness: 1.0 },
  clay: { roughness: 0.92, metalness: 0.0 },
  chrome: { roughness: 0.05, metalness: 1.0, envMapIntensity: 1.5 },
  gold: { roughness: 0.3, metalness: 1.0, color: '#ffd700' },
  copper: { roughness: 0.4, metalness: 1.0, color: '#b87333' },
  glass: {
    roughness: 0.0,
    metalness: 0.0,
    transmission: 0.95,
    ior: 1.5,
    thickness: 0.5,
    transparent: true,
  },
  crystal: {
    roughness: 0.0,
    metalness: 0.1,
    transmission: 0.9,
    ior: 2.0,
    iridescence: 1.0,
    iridescenceIOR: 1.3,
  },
  wood: { roughness: 0.8, metalness: 0.0 },
  fabric: {
    roughness: 0.95,
    metalness: 0.0,
    sheen: 0.5,
    sheenRoughness: 0.8,
    sheenColor: '#ffffff',
  },
  rubber: { roughness: 0.9, metalness: 0.0 },
  leather: {
    roughness: 0.7,
    metalness: 0.0,
    sheen: 0.3,
    sheenRoughness: 0.6,
    sheenColor: '#3d2b1f',
  },
  water: {
    roughness: 0.0,
    metalness: 0.0,
    transmission: 0.9,
    ior: 1.33,
    transparent: true,
    color: '#006994',
  },
  emissive: { roughness: 0.5, metalness: 0.0, emissiveIntensity: 2.0 },
  hologram: {
    roughness: 0.0,
    metalness: 0.3,
    transparent: true,
    opacity: 0.6,
    emissiveIntensity: 1.0,
  },
  stone: { roughness: 0.85, metalness: 0.0, color: '#808080' },
  marble: { roughness: 0.15, metalness: 0.0, color: '#F0EDE6', envMapIntensity: 0.8 },
  shiny: { roughness: 0.05, metalness: 0.3, envMapIntensity: 1.5, clearcoat: 0.8 },
  neon: {
    roughness: 0.0,
    metalness: 0.0,
    emissiveIntensity: 3.0,
    transparent: true,
    opacity: 0.9,
  },
  toon: { roughness: 1.0, metalness: 0.0 },
  wireframe: { roughness: 0.5, metalness: 0.5, wireframe: true },
  velvet: {
    roughness: 1.0,
    metalness: 0.0,
    sheen: 1.0,
    sheenRoughness: 0.8,
    sheenColor: '#ffffff',
    clearcoat: 0.3,
  },
  xray: { roughness: 0.0, metalness: 0.0, transparent: true, opacity: 0.3, emissiveIntensity: 0.5 },
  gradient: { roughness: 0.5, metalness: 0.0 },
  matte: { roughness: 1.0, metalness: 0.0 },

  // ===========================================================================
  // REALISTIC FABRICS — differentiated by sheen, roughness, and anisotropy
  // ===========================================================================
  cotton: {
    roughness: 0.95,
    metalness: 0.0,
    sheen: 0.6,
    sheenRoughness: 0.9,
    sheenColor: '#ffffff',
  },
  polyester: {
    roughness: 0.7,
    metalness: 0.0,
    sheen: 0.8,
    sheenRoughness: 0.4,
    sheenColor: '#e8e8e8',
  },
  silk: {
    roughness: 0.3,
    metalness: 0.0,
    sheen: 1.0,
    sheenRoughness: 0.2,
    sheenColor: '#fffaf0',
    anisotropy: 0.8,
    anisotropyRotation: 0,
  },
  satin: {
    roughness: 0.25,
    metalness: 0.0,
    sheen: 0.9,
    sheenRoughness: 0.15,
    sheenColor: '#fff5ee',
    anisotropy: 0.6,
    anisotropyRotation: 0,
  },
  linen: {
    roughness: 0.9,
    metalness: 0.0,
    sheen: 0.4,
    sheenRoughness: 0.85,
    sheenColor: '#f5f0e8',
  },
  wool: {
    roughness: 1.0,
    metalness: 0.0,
    sheen: 0.7,
    sheenRoughness: 1.0,
    sheenColor: '#e8dcc8',
  },
  denim: {
    roughness: 0.85,
    metalness: 0.0,
    color: '#2b4570',
    sheen: 0.5,
    sheenRoughness: 0.7,
    sheenColor: '#4a6fa5',
  },
  canvas: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#c8b88a',
    sheen: 0.3,
    sheenRoughness: 0.9,
    sheenColor: '#d4c9a8',
  },
  burlap: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#8b7355',
    sheen: 0.2,
    sheenRoughness: 1.0,
    sheenColor: '#a08060',
  },

  // ===========================================================================
  // SKIN & ORGANIC — differentiated by subsurface scattering
  // ===========================================================================
  skin: {
    roughness: 0.5,
    metalness: 0.0,
    color: '#e8b89d',
    thickness: 0.8,
    attenuationColor: '#cc4422',
    attenuationDistance: 0.5,
  },
  skin_dark: {
    roughness: 0.45,
    metalness: 0.0,
    color: '#8d5524',
    thickness: 1.0,
    attenuationColor: '#661111',
    attenuationDistance: 0.3,
  },
  // Dragon / creature material presets
  dragon_bone: {
    roughness: 0.35,
    metalness: 0.15,
    color: '#e8dcc8',
  },
  dragon_leather: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#5c3a21',
  },
  dragon_scale: {
    roughness: 0.25,
    metalness: 0.4,
    color: '#1a0d3d',
    userData: { scales: true }, // the renderer draws scales on a smooth shape made of this
  },
  obsidian: {
    roughness: 0.05,
    metalness: 0.1,
    color: '#0d0d0d',
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.2,
  },
  skin_pale: {
    roughness: 0.55,
    metalness: 0.0,
    color: '#fde0c8',
    thickness: 0.6,
    attenuationColor: '#ee5533',
    attenuationDistance: 0.6,
  },
  candle_wax: {
    roughness: 0.7,
    metalness: 0.0,
    color: '#fff8dc',
    thickness: 2.0,
    attenuationColor: '#ffaa44',
    attenuationDistance: 0.3,
    transmission: 0.15,
  },
  jade: {
    roughness: 0.2,
    metalness: 0.0,
    color: '#00a86b',
    thickness: 1.5,
    attenuationColor: '#004d32',
    attenuationDistance: 1.0,
    transmission: 0.1,
  },
  milk: {
    roughness: 0.3,
    metalness: 0.0,
    color: '#fdfff5',
    thickness: 1.0,
    attenuationColor: '#fff5d6',
    attenuationDistance: 0.2,
    transmission: 0.6,
    ior: 1.35,
  },
  leaf: {
    roughness: 0.6,
    metalness: 0.0,
    color: '#228b22',
    thickness: 0.3,
    attenuationColor: '#44cc22',
    attenuationDistance: 0.5,
  },
  honey: {
    roughness: 0.1,
    metalness: 0.0,
    color: '#eb9605',
    thickness: 1.5,
    attenuationColor: '#cc6600',
    attenuationDistance: 0.4,
    transmission: 0.7,
    ior: 1.5,
  },

  // ===========================================================================
  // MUD & EARTH — differentiated by roughness, color, and subtle properties
  // ===========================================================================
  clay_mud: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#8b4513',
    thickness: 0.5,
    attenuationColor: '#663311',
    attenuationDistance: 0.8,
  },
  sandy_mud: {
    roughness: 0.85,
    metalness: 0.02,
    color: '#c2a66b',
  },
  wet_mud: {
    roughness: 0.4,
    metalness: 0.0,
    color: '#3d2b1f',
    clearcoat: 0.6,
    clearcoatRoughness: 0.2,
  },
  dry_earth: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#9b7653',
  },
  peat: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#2d1f0e',
  },
  red_clay: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#cc4b2e',
    thickness: 0.4,
    attenuationColor: '#993322',
    attenuationDistance: 0.6,
  },
  volcanic_ash: {
    roughness: 0.8,
    metalness: 0.05,
    color: '#3c3c3c',
  },
  wet_sand: {
    roughness: 0.6,
    metalness: 0.02,
    color: '#c2b280',
    clearcoat: 0.3,
    clearcoatRoughness: 0.4,
  },
  dry_sand: {
    roughness: 0.95,
    metalness: 0.02,
    color: '#e0cc8e',
  },

  // ===========================================================================
  // METALS (BRUSHED/ANISOTROPIC) — directional roughness
  // ===========================================================================
  brushed_steel: {
    roughness: 0.35,
    metalness: 1.0,
    color: '#c0c0c0',
    anisotropy: 0.7,
    anisotropyRotation: 0,
  },
  brushed_aluminum: {
    roughness: 0.3,
    metalness: 1.0,
    color: '#d0d0d0',
    anisotropy: 0.8,
    anisotropyRotation: 0,
  },
  brushed_copper: {
    roughness: 0.35,
    metalness: 1.0,
    color: '#b87333',
    anisotropy: 0.6,
    anisotropyRotation: 0,
  },
  cast_iron: {
    roughness: 0.7,
    metalness: 0.9,
    color: '#3a3a3a',
  },
  bronze: {
    roughness: 0.45,
    metalness: 1.0,
    color: '#cd7f32',
  },
  silver: {
    roughness: 0.15,
    metalness: 1.0,
    color: '#c0c0c0',
    envMapIntensity: 1.3,
  },
  platinum: {
    roughness: 0.2,
    metalness: 1.0,
    color: '#e5e4e2',
    envMapIntensity: 1.2,
  },
  rust: {
    roughness: 0.9,
    metalness: 0.3,
    color: '#8b3a15',
  },

  // ===========================================================================
  // HAIR & FIBERS — anisotropy-driven
  // ===========================================================================
  hair_dark: {
    roughness: 0.35,
    metalness: 0.0,
    color: '#1a1209',
    anisotropy: 1.0,
    anisotropyRotation: Math.PI / 2,
    sheen: 0.3,
    sheenRoughness: 0.3,
    sheenColor: '#2a2219',
  },
  hair_blonde: {
    roughness: 0.3,
    metalness: 0.0,
    color: '#c8a55a',
    anisotropy: 1.0,
    anisotropyRotation: Math.PI / 2,
    sheen: 0.4,
    sheenRoughness: 0.25,
    sheenColor: '#d4b86a',
  },
  hair_red: {
    roughness: 0.35,
    metalness: 0.0,
    color: '#8b3a15',
    anisotropy: 1.0,
    anisotropyRotation: Math.PI / 2,
    sheen: 0.35,
    sheenRoughness: 0.3,
    sheenColor: '#a04520',
  },

  // ===========================================================================
  // WET SURFACES — clearcoat simulates water film
  // ===========================================================================
  wet_stone: {
    roughness: 0.3,
    metalness: 0.0,
    color: '#606060',
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
  },
  wet_wood: {
    roughness: 0.4,
    metalness: 0.0,
    color: '#5a3a1a',
    clearcoat: 0.7,
    clearcoatRoughness: 0.15,
  },
  wet_concrete: {
    roughness: 0.5,
    metalness: 0.0,
    color: '#707070',
    clearcoat: 0.5,
    clearcoatRoughness: 0.2,
  },

  // ===========================================================================
  // FOOD & ORGANIC — SSS-heavy
  // ===========================================================================
  fruit: {
    roughness: 0.4,
    metalness: 0.0,
    color: '#ff4444',
    thickness: 0.8,
    attenuationColor: '#cc2200',
    attenuationDistance: 0.5,
    clearcoat: 0.3,
    clearcoatRoughness: 0.2,
  },
  cheese: {
    roughness: 0.7,
    metalness: 0.0,
    color: '#ffc125',
    thickness: 1.2,
    attenuationColor: '#cc9900',
    attenuationDistance: 0.4,
  },
  bread: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#c4a35a',
    thickness: 0.3,
    attenuationColor: '#8b6914',
    attenuationDistance: 0.8,
  },
  chocolate: {
    roughness: 0.5,
    metalness: 0.0,
    color: '#3b1e08',
    clearcoat: 0.2,
    clearcoatRoughness: 0.3,
  },

  // ===========================================================================
  // COATED SURFACES — clearcoat-driven
  // ===========================================================================
  car_paint: {
    roughness: 0.1,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  },
  lacquer: {
    roughness: 0.05,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
  },
  varnished_wood: {
    roughness: 0.3,
    metalness: 0.0,
    color: '#8b5e3c',
    clearcoat: 0.9,
    clearcoatRoughness: 0.1,
  },
  glazed_ceramic: {
    roughness: 0.15,
    metalness: 0.0,
    color: '#f0ede6',
    clearcoat: 0.8,
    clearcoatRoughness: 0.05,
  },
  enamel: {
    roughness: 0.1,
    metalness: 0.0,
    clearcoat: 0.9,
    clearcoatRoughness: 0.03,
  },

  // ===========================================================================
  // IRIDESCENT — thin-film interference
  // ===========================================================================
  soap_bubble: {
    roughness: 0.0,
    metalness: 0.0,
    transmission: 0.9,
    ior: 1.33,
    transparent: true,
    opacity: 0.3,
    iridescence: 1.0,
    iridescenceIOR: 1.5,
  },
  oil_slick: {
    roughness: 0.0,
    metalness: 0.1,
    color: '#1a1a2e',
    iridescence: 1.0,
    iridescenceIOR: 1.8,
  },
  beetle_shell: {
    roughness: 0.2,
    metalness: 0.3,
    color: '#0a3d0a',
    iridescence: 0.8,
    iridescenceIOR: 1.6,
    clearcoat: 0.5,
    clearcoatRoughness: 0.1,
  },
  pearl: {
    roughness: 0.15,
    metalness: 0.0,
    color: '#fdeef4',
    iridescence: 0.6,
    iridescenceIOR: 1.3,
    sheen: 0.3,
    sheenRoughness: 0.2,
    sheenColor: '#fff0f5',
  },
  abalone: {
    roughness: 0.1,
    metalness: 0.1,
    color: '#e0f0e8',
    iridescence: 1.0,
    iridescenceIOR: 1.5,
  },

  // ===========================================================================
  // GEMSTONES — transmission + IOR + iridescence
  // ===========================================================================
  diamond: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#ffffff',
    transmission: 0.95,
    ior: 2.417,
    thickness: 0.5,
    transparent: true,
  },
  ruby: {
    roughness: 0.05,
    metalness: 0.0,
    color: '#e0115f',
    transmission: 0.4,
    ior: 1.76,
    thickness: 1.0,
  },
  sapphire: {
    roughness: 0.05,
    metalness: 0.0,
    color: '#0f52ba',
    transmission: 0.4,
    ior: 1.77,
    thickness: 1.0,
  },
  emerald: {
    roughness: 0.1,
    metalness: 0.0,
    color: '#50c878',
    transmission: 0.3,
    ior: 1.57,
    thickness: 1.2,
  },
  amber: {
    roughness: 0.1,
    metalness: 0.0,
    color: '#ffbf00',
    transmission: 0.6,
    ior: 1.55,
    thickness: 2.0,
    transparent: true,
    attenuationColor: '#cc6600',
    attenuationDistance: 1.0,
  },
  opal: {
    roughness: 0.15,
    metalness: 0.0,
    color: '#e8e0d0',
    iridescence: 0.9,
    iridescenceIOR: 1.45,
    transmission: 0.1,
    ior: 1.45,
  },
  amethyst: {
    roughness: 0.05,
    metalness: 0.0,
    color: '#9966cc',
    transmission: 0.5,
    ior: 1.54,
    thickness: 1.0,
    transparent: true,
  },
  topaz: {
    roughness: 0.02,
    metalness: 0.0,
    color: '#ffc87c',
    transmission: 0.7,
    ior: 1.63,
    thickness: 0.8,
    transparent: true,
  },
  turquoise: {
    roughness: 0.6,
    metalness: 0.0,
    color: '#40e0d0',
  },
  lapis_lazuli: {
    roughness: 0.4,
    metalness: 0.0,
    color: '#26619c',
    clearcoat: 0.3,
    clearcoatRoughness: 0.1,
  },

  // ===========================================================================
  // MORE METALS — extended metallic palette
  // ===========================================================================
  titanium: {
    roughness: 0.25,
    metalness: 1.0,
    color: '#878681',
  },
  tungsten: {
    roughness: 0.3,
    metalness: 1.0,
    color: '#696969',
  },
  tin: {
    roughness: 0.35,
    metalness: 1.0,
    color: '#b0b0b0',
    envMapIntensity: 0.8,
  },
  lead: {
    roughness: 0.6,
    metalness: 0.9,
    color: '#595959',
  },
  brass: {
    roughness: 0.35,
    metalness: 1.0,
    color: '#b5a642',
  },
  wrought_iron: {
    roughness: 0.7,
    metalness: 0.85,
    color: '#2c2c2c',
  },
  mercury: {
    roughness: 0.0,
    metalness: 1.0,
    color: '#d4d4d4',
    envMapIntensity: 2.0,
  },

  // ===========================================================================
  // NATURAL / WEATHER — environmental surfaces
  // ===========================================================================
  snow: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#f0f8ff',
    thickness: 0.5,
    attenuationColor: '#c8e0ff',
    attenuationDistance: 2.0,
  },
  fresh_snow: {
    roughness: 0.6,
    metalness: 0.0,
    color: '#ffffff',
    sheen: 0.3,
    sheenRoughness: 0.5,
    sheenColor: '#e8f0ff',
  },
  frost: {
    roughness: 0.3,
    metalness: 0.0,
    color: '#e8f4f8',
    transmission: 0.15,
    ior: 1.31,
    clearcoat: 0.4,
    clearcoatRoughness: 0.1,
  },
  ice: {
    roughness: 0.1,
    metalness: 0.0,
    color: '#d6eaf8',
    transmission: 0.8,
    ior: 1.31,
    transparent: true,
  },
  moss: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#4a7c3f',
    sheen: 0.2,
    sheenRoughness: 1.0,
    sheenColor: '#5a9c4f',
  },
  lichen: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#8fa37a',
  },
  bark: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#5c4033',
  },
  dried_leaves: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#8b6914',
    thickness: 0.1,
    attenuationColor: '#664400',
    attenuationDistance: 0.3,
  },

  // ===========================================================================
  // AGED / WEATHERED — patina, tarnish, wear
  // ===========================================================================
  patina: {
    roughness: 0.6,
    metalness: 0.4,
    color: '#4a9c7e',
  },
  tarnished_silver: {
    roughness: 0.5,
    metalness: 0.7,
    color: '#8a8a7a',
  },
  aged_bronze: {
    roughness: 0.55,
    metalness: 0.6,
    color: '#6b8e5a',
  },
  weathered_wood: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#8a8070',
  },
  cracked_paint: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#c8c0b0',
  },
  oxidized_copper: {
    roughness: 0.65,
    metalness: 0.5,
    color: '#2e8b57',
  },

  // ===========================================================================
  // CONSTRUCTION — architectural materials
  // ===========================================================================
  asphalt: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#3a3a3a',
  },
  cement: {
    roughness: 0.85,
    metalness: 0.0,
    color: '#a0a0a0',
  },
  tile_ceramic: {
    roughness: 0.2,
    metalness: 0.0,
    color: '#e8e0d0',
    clearcoat: 0.6,
    clearcoatRoughness: 0.05,
  },
  tile_porcelain: {
    roughness: 0.1,
    metalness: 0.0,
    color: '#f5f5f5',
    clearcoat: 0.8,
    clearcoatRoughness: 0.02,
  },
  linoleum: {
    roughness: 0.6,
    metalness: 0.0,
    color: '#c0b090',
    clearcoat: 0.2,
    clearcoatRoughness: 0.3,
  },
  drywall: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#f0ece0',
  },
  rebar: {
    roughness: 0.6,
    metalness: 0.9,
    color: '#5a4a3a',
  },
  stucco: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#e8dcc8',
  },
  gravel: {
    roughness: 1.0,
    metalness: 0.02,
    color: '#8a8070',
  },

  // ===========================================================================
  // LEATHER VARIANTS — sheen + clearcoat differentiation
  // ===========================================================================
  suede: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#8b6914',
    sheen: 0.6,
    sheenRoughness: 1.0,
    sheenColor: '#a07828',
  },
  patent_leather: {
    roughness: 0.05,
    metalness: 0.0,
    color: '#1a1a1a',
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
  },
  distressed_leather: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#5a3a1a',
    sheen: 0.15,
    sheenRoughness: 0.8,
    sheenColor: '#4a3010',
  },
  nubuck: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#c8a882',
    sheen: 0.5,
    sheenRoughness: 0.9,
    sheenColor: '#d4b892',
  },

  // ===========================================================================
  // RUBBER VARIANTS
  // ===========================================================================
  tire_rubber: {
    roughness: 0.85,
    metalness: 0.0,
    color: '#1a1a1a',
  },
  silicone: {
    roughness: 0.6,
    metalness: 0.0,
    color: '#e0e0e0',
    thickness: 0.5,
    attenuationColor: '#cccccc',
    attenuationDistance: 1.0,
    transmission: 0.05,
  },
  latex: {
    roughness: 0.3,
    metalness: 0.0,
    color: '#ffefd5',
    clearcoat: 0.5,
    clearcoatRoughness: 0.1,
    thickness: 0.3,
    attenuationColor: '#ffcc88',
    attenuationDistance: 0.5,
  },
  eraser: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#ff6b81',
  },

  // ===========================================================================
  // LIQUIDS — transmission + animated surface hints
  // ===========================================================================
  lava: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#ff4400',
    emissive: '#ff2200',
    emissiveIntensity: 3.0,
  },
  blood: {
    roughness: 0.2,
    metalness: 0.0,
    color: '#8b0000',
    clearcoat: 0.7,
    clearcoatRoughness: 0.05,
    thickness: 1.0,
    attenuationColor: '#440000',
    attenuationDistance: 0.3,
  },
  oil_liquid: {
    roughness: 0.05,
    metalness: 0.0,
    color: '#1a1a0a',
    clearcoat: 0.9,
    clearcoatRoughness: 0.02,
  },
  molten_metal: {
    roughness: 0.15,
    metalness: 0.8,
    color: '#ff8c00',
    emissive: '#ff6600',
    emissiveIntensity: 5.0,
  },
  syrup: {
    roughness: 0.1,
    metalness: 0.0,
    color: '#8b4513',
    transmission: 0.4,
    ior: 1.49,
    thickness: 2.0,
    attenuationColor: '#663300',
    attenuationDistance: 0.5,
  },

  // ===========================================================================
  // BLACKBODY / THERMAL — temperature-driven emission
  // ===========================================================================
  heated_metal_low: {
    roughness: 0.5,
    metalness: 0.9,
    color: '#4a4a4a',
    emissive: '#ff1a00',
    emissiveIntensity: 1.5,
  },
  heated_metal_mid: {
    roughness: 0.4,
    metalness: 0.8,
    color: '#5a5a5a',
    emissive: '#ff6600',
    emissiveIntensity: 3.0,
  },
  heated_metal_hot: {
    roughness: 0.3,
    metalness: 0.7,
    color: '#6a6a6a',
    emissive: '#ffcc00',
    emissiveIntensity: 5.0,
  },
  heated_metal_white: {
    roughness: 0.2,
    metalness: 0.6,
    color: '#8a8a8a',
    emissive: '#ffffff',
    emissiveIntensity: 8.0,
  },
  ember: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#2a0a00',
    emissive: '#ff4400',
    emissiveIntensity: 2.0,
  },
  coal: {
    roughness: 0.85,
    metalness: 0.0,
    color: '#1a1a1a',
    emissive: '#cc2200',
    emissiveIntensity: 0.5,
  },

  // ===========================================================================
  // SPECIAL EFFECTS — sparkle, glow, energy
  // ===========================================================================
  glitter: {
    roughness: 0.2,
    metalness: 0.8,
    color: '#ffd700',
    envMapIntensity: 2.0,
  },
  sequin: {
    roughness: 0.05,
    metalness: 1.0,
    envMapIntensity: 2.5,
    iridescence: 0.3,
  },
  mica: {
    roughness: 0.3,
    metalness: 0.2,
    color: '#c8b888',
    iridescence: 0.4,
    iridescenceIOR: 1.58,
    sheen: 0.2,
    sheenRoughness: 0.3,
    sheenColor: '#d4c498',
  },
  fluorescent_green: {
    roughness: 0.5,
    metalness: 0.0,
    color: '#39ff14',
    emissive: '#39ff14',
    emissiveIntensity: 1.5,
  },
  fluorescent_orange: {
    roughness: 0.5,
    metalness: 0.0,
    color: '#ff6700',
    emissive: '#ff6700',
    emissiveIntensity: 1.5,
  },
  fluorescent_pink: {
    roughness: 0.5,
    metalness: 0.0,
    color: '#ff1493',
    emissive: '#ff1493',
    emissiveIntensity: 1.5,
  },
  glow_in_dark: {
    roughness: 0.7,
    metalness: 0.0,
    color: '#2a3a2a',
    emissive: '#44ff44',
    emissiveIntensity: 0.8,
  },
  plasma: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#4400ff',
    emissive: '#8844ff',
    emissiveIntensity: 4.0,
    transparent: true,
    opacity: 0.7,
  },
  energy_field: {
    roughness: 0.0,
    metalness: 0.0,
    emissive: '#00ccff',
    emissiveIntensity: 3.0,
    transparent: true,
    opacity: 0.4,
    transmission: 0.6,
  },
  force_field: {
    roughness: 0.0,
    metalness: 0.0,
    emissive: '#00ff88',
    emissiveIntensity: 2.0,
    transparent: true,
    opacity: 0.2,
    iridescence: 0.8,
    iridescenceIOR: 1.5,
  },

  // ===========================================================================
  // RETROREFLECTIVE — safety, signage
  // ===========================================================================
  safety_vest: {
    roughness: 0.6,
    metalness: 0.0,
    color: '#ccff00',
    emissive: '#ccff00',
    emissiveIntensity: 0.3,
  },
  road_sign: {
    roughness: 0.4,
    metalness: 0.1,
    color: '#ffffff',
    envMapIntensity: 1.8,
    emissive: '#ffffff',
    emissiveIntensity: 0.2,
  },
  reflective_tape: {
    roughness: 0.2,
    metalness: 0.3,
    color: '#e0e0e0',
    envMapIntensity: 2.5,
  },

  // ===========================================================================
  // MISC — everything else in the real world
  // ===========================================================================
  chalkboard: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#2a3a2a',
  },
  chalk: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#ffffff',
  },
  charcoal: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#1a1a1a',
  },
  cork: {
    roughness: 0.95,
    metalness: 0.0,
    color: '#b88a50',
  },
  felt: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#5a8a5a',
    sheen: 0.4,
    sheenRoughness: 1.0,
    sheenColor: '#6a9a6a',
  },
  sponge: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#e8c840',
  },
  porcelain: {
    roughness: 0.1,
    metalness: 0.0,
    color: '#f8f4f0',
    clearcoat: 0.7,
    clearcoatRoughness: 0.02,
  },
  terracotta: {
    roughness: 0.85,
    metalness: 0.0,
    color: '#cc6644',
  },
  concrete_polished: {
    roughness: 0.3,
    metalness: 0.0,
    color: '#a0a0a0',
    clearcoat: 0.3,
    clearcoatRoughness: 0.15,
  },
  rope: {
    roughness: 1.0,
    metalness: 0.0,
    color: '#c4a35a',
    sheen: 0.2,
    sheenRoughness: 1.0,
    sheenColor: '#b89848',
  },
  wicker: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#a08050',
  },
  parchment: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#f0e6c8',
    thickness: 0.1,
    attenuationColor: '#d4c0a0',
    attenuationDistance: 0.2,
  },

  // ===========================================================================
  // ANIMATED MATERIALS — time-driven surface effects (wired to scene.time)
  // These set metadata flags that the runtime uses to drive animated shaders.
  // ===========================================================================
  flowing_water: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#006994',
    transmission: 0.85,
    ior: 1.33,
    transparent: true,
    _animated: { pattern: 'flow', speed: 0.8, amplitude: 0.3 },
  },
  rippling_water: {
    roughness: 0.05,
    metalness: 0.0,
    color: '#005577',
    transmission: 0.8,
    ior: 1.33,
    transparent: true,
    _animated: { pattern: 'ripple', speed: 1.0, amplitude: 0.4 },
  },
  flickering_fire: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#ff4400',
    emissive: '#ff2200',
    emissiveIntensity: 3.0,
    _animated: { pattern: 'flicker', speed: 3.0, amplitude: 0.6 },
  },
  pulsing_glow: {
    roughness: 0.5,
    metalness: 0.0,
    emissive: '#00ff88',
    emissiveIntensity: 2.0,
    _animated: { pattern: 'pulse', speed: 1.5, amplitude: 0.5 },
  },
  breathing_light: {
    roughness: 0.3,
    metalness: 0.0,
    emissive: '#4488ff',
    emissiveIntensity: 1.5,
    _animated: { pattern: 'breathe', speed: 0.5, amplitude: 0.8 },
  },
  scrolling_lava: {
    roughness: 0.8,
    metalness: 0.0,
    color: '#ff4400',
    emissive: '#ff2200',
    emissiveIntensity: 4.0,
    _animated: { pattern: 'scroll', speed: 0.3, amplitude: 1.0 },
  },
  waving_grass: {
    roughness: 0.9,
    metalness: 0.0,
    color: '#228b22',
    sheen: 0.2,
    sheenRoughness: 0.8,
    sheenColor: '#44cc22',
    _animated: { pattern: 'wave', speed: 0.8, amplitude: 0.2 },
  },
  flickering_neon: {
    roughness: 0.0,
    metalness: 0.0,
    emissive: '#ff00ff',
    emissiveIntensity: 3.5,
    transparent: true,
    opacity: 0.9,
    _animated: { pattern: 'flicker', speed: 5.0, amplitude: 0.4 },
  },
  pulsing_crystal: {
    roughness: 0.0,
    metalness: 0.1,
    transmission: 0.8,
    ior: 2.0,
    iridescence: 0.8,
    iridescenceIOR: 1.3,
    emissive: '#8844ff',
    emissiveIntensity: 1.0,
    _animated: { pattern: 'pulse', speed: 0.8, amplitude: 0.6 },
  },
  animated_hologram: {
    roughness: 0.0,
    metalness: 0.3,
    transparent: true,
    opacity: 0.5,
    emissive: '#00ccff',
    emissiveIntensity: 1.5,
    _animated: { pattern: 'scroll', speed: 1.5, amplitude: 0.3 },
  },
  boiling_surface: {
    roughness: 0.7,
    metalness: 0.0,
    color: '#cc4400',
    emissive: '#ff6600',
    emissiveIntensity: 2.0,
    _animated: { pattern: 'noise', speed: 2.0, amplitude: 0.5 },
  },
  shimmer_heat: {
    roughness: 0.0,
    metalness: 0.0,
    transparent: true,
    opacity: 0.15,
    _animated: { pattern: 'wave', speed: 2.0, amplitude: 0.1 },
  },

  // ===========================================================================
  // VOLUMETRIC MATERIALS — metadata for ray-marched volume rendering
  // These presets describe volumetric phenomena; the runtime renders them via
  // a ray marching pass on a bounding box/sphere geometry.
  // ===========================================================================
  fog: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#c0c0c0',
    transparent: true,
    opacity: 0.3,
    _volumetric: { type: 'fog', density: 0.3, scattering: 0.8, absorption: 0.05 },
  },
  dense_fog: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#a0a0a0',
    transparent: true,
    opacity: 0.5,
    _volumetric: { type: 'fog', density: 0.7, scattering: 0.9, absorption: 0.1 },
  },
  smoke: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#404040',
    transparent: true,
    opacity: 0.4,
    _volumetric: {
      type: 'smoke',
      density: 0.5,
      scattering: 0.3,
      absorption: 0.4,
      riseSpeed: 0.5,
      turbulence: 0.6,
    },
  },
  campfire_smoke: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#505050',
    transparent: true,
    opacity: 0.35,
    _volumetric: {
      type: 'smoke',
      density: 0.4,
      scattering: 0.25,
      absorption: 0.5,
      riseSpeed: 0.8,
      turbulence: 0.4,
    },
  },
  fire_volume: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#ff4400',
    emissive: '#ff2200',
    emissiveIntensity: 4.0,
    transparent: true,
    opacity: 0.7,
    _volumetric: {
      type: 'fire',
      density: 0.6,
      scattering: 0.1,
      absorption: 0.2,
      riseSpeed: 1.2,
      turbulence: 0.7,
      temperature: 2500,
    },
  },
  candle_flame: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#ffaa33',
    emissive: '#ff8800',
    emissiveIntensity: 3.0,
    transparent: true,
    opacity: 0.6,
    _volumetric: {
      type: 'fire',
      density: 0.4,
      scattering: 0.05,
      absorption: 0.1,
      riseSpeed: 0.3,
      turbulence: 0.2,
      temperature: 1800,
    },
  },
  clouds: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#ffffff',
    transparent: true,
    opacity: 0.6,
    _volumetric: {
      type: 'clouds',
      density: 0.4,
      scattering: 0.95,
      absorption: 0.02,
      noiseScale: 2.0,
      octaves: 6,
    },
  },
  storm_clouds: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#3a3a4a',
    transparent: true,
    opacity: 0.8,
    _volumetric: {
      type: 'clouds',
      density: 0.7,
      scattering: 0.6,
      absorption: 0.15,
      noiseScale: 1.5,
      octaves: 6,
    },
  },
  dust_motes: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#c8b888',
    transparent: true,
    opacity: 0.15,
    _volumetric: { type: 'dust', density: 0.1, scattering: 0.5, absorption: 0.02 },
  },
  mist: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#e0e8f0',
    transparent: true,
    opacity: 0.25,
    _volumetric: {
      type: 'mist',
      density: 0.2,
      scattering: 0.85,
      absorption: 0.03,
      heightFalloff: 1.5,
    },
  },
  steam: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#e8e8e8',
    transparent: true,
    opacity: 0.3,
    _volumetric: {
      type: 'steam',
      density: 0.35,
      scattering: 0.7,
      absorption: 0.05,
      riseSpeed: 1.0,
      turbulence: 0.3,
    },
  },
  aurora_borealis: {
    roughness: 0.0,
    metalness: 0.0,
    emissive: '#00ff88',
    emissiveIntensity: 2.0,
    transparent: true,
    opacity: 0.3,
    _volumetric: {
      type: 'aurora',
      density: 0.15,
      scattering: 0.1,
      absorption: 0.01,
      emissionIntensity: 2.0,
    },
  },
  nebula: {
    roughness: 0.0,
    metalness: 0.0,
    emissive: '#ff44aa',
    emissiveIntensity: 1.5,
    transparent: true,
    opacity: 0.4,
    _volumetric: {
      type: 'nebula',
      density: 0.25,
      scattering: 0.3,
      absorption: 0.05,
      emissionIntensity: 1.5,
      noiseScale: 1.0,
    },
  },
  underwater_caustics: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#003366',
    transparent: true,
    opacity: 0.2,
    _volumetric: { type: 'underwater', density: 0.15, scattering: 0.6, absorption: 0.1 },
  },
  god_rays: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#ffffd0',
    transparent: true,
    opacity: 0.15,
    emissive: '#ffff88',
    emissiveIntensity: 0.5,
    _volumetric: { type: 'god_rays', density: 0.1, scattering: 0.9, absorption: 0.01 },
  },
  neon_gas: {
    roughness: 0.0,
    metalness: 0.0,
    emissive: '#ff4400',
    emissiveIntensity: 3.0,
    transparent: true,
    opacity: 0.5,
    _volumetric: {
      type: 'neon_gas',
      density: 0.3,
      scattering: 0.2,
      absorption: 0.05,
      emissionIntensity: 3.0,
    },
  },
  explosion: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#ff6600',
    emissive: '#ff4400',
    emissiveIntensity: 6.0,
    transparent: true,
    opacity: 0.8,
    _volumetric: {
      type: 'fire',
      density: 0.8,
      scattering: 0.15,
      absorption: 0.3,
      riseSpeed: 2.0,
      turbulence: 1.0,
      temperature: 4000,
    },
  },
  toxic_gas: {
    roughness: 0.0,
    metalness: 0.0,
    color: '#44cc00',
    emissive: '#33aa00',
    emissiveIntensity: 1.0,
    transparent: true,
    opacity: 0.35,
    _volumetric: {
      type: 'smoke',
      density: 0.3,
      scattering: 0.4,
      absorption: 0.2,
      riseSpeed: 0.2,
      turbulence: 0.3,
    },
  },
  magical_mist: {
    roughness: 0.0,
    metalness: 0.0,
    emissive: '#8844ff',
    emissiveIntensity: 1.5,
    transparent: true,
    opacity: 0.3,
    iridescence: 0.6,
    iridescenceIOR: 1.5,
    _volumetric: {
      type: 'mist',
      density: 0.2,
      scattering: 0.5,
      absorption: 0.03,
      emissionIntensity: 1.5,
    },
  },
  // --- Architectural & Natural Stone ---
  brick: { roughness: 0.9, metalness: 0.0, color: '#a6523c' },
  concrete: { roughness: 0.88, metalness: 0.0, color: '#8a8a8a' },
  granite: { roughness: 0.6, metalness: 0.0, color: '#666670' },
  sandstone: { roughness: 0.85, metalness: 0.0, color: '#cca66e' },
  slate: { roughness: 0.7, metalness: 0.0, color: '#3f4450' },
  adobe: { roughness: 0.95, metalness: 0.0, color: '#bf9160' },
  plaster: { roughness: 0.82, metalness: 0.0, color: '#ebe8de' },
  // --- Plant & Cellulose ---
  bamboo: { roughness: 0.65, metalness: 0.0, color: '#b3a84d' },
  paper: { roughness: 0.9, metalness: 0.0, color: '#f3f0e5' },
  cardboard: { roughness: 0.88, metalness: 0.0, color: '#b88c58' },
  // --- Organic & Animal ---
  bone: { roughness: 0.7, metalness: 0.0, color: '#e0d4b5' },
  ivory: { roughness: 0.35, metalness: 0.0, color: '#f0e8c5', envMapIntensity: 0.4 },
  coral: { roughness: 0.75, metalness: 0.0, color: '#f2614d' },
  shell: {
    roughness: 0.25,
    metalness: 0.05,
    color: '#f5ede0',
    iridescence: 0.8,
    iridescenceIOR: 1.5,
    envMapIntensity: 0.6,
  },
  thatch: { roughness: 0.95, metalness: 0.0, color: '#c0a84a' },
  // --- Synthetic & Engineered ---
  resin: {
    roughness: 0.08,
    metalness: 0.0,
    transmission: 0.75,
    ior: 1.5,
    color: '#e8c46a',
    transparent: true,
    opacity: 0.88,
  },
  apple: { roughness: 0.35, metalness: 0.0, clearcoat: 0.3, clearcoatRoughness: 0.35 },
  foam: { roughness: 0.95, metalness: 0.0, color: '#f0f0f0' },
  composite: { roughness: 0.5, metalness: 0.25, color: '#333338' },
  carbon_fiber: {
    roughness: 0.28,
    metalness: 0.6,
    color: '#111114',
    envMapIntensity: 1.2,
    clearcoat: 0.6,
    clearcoatRoughness: 0.1,
  },
  kevlar: { roughness: 0.82, metalness: 0.0, color: '#ccbb66' },
  fiberglass: {
    roughness: 0.3,
    metalness: 0.05,
    transmission: 0.4,
    ior: 1.45,
    color: '#e0ede0',
    transparent: true,
    opacity: 0.92,
  },
  stained_glass: {
    roughness: 0.05,
    metalness: 0.0,
    transmission: 0.85,
    ior: 1.52,
    color: '#cc44ff',
    transparent: true,
    opacity: 0.75,
    thickness: 0.3,
  },
};

export const ENVIRONMENT_PRESETS: Record<string, Record<string, unknown>> = {
  forest_sunset: {
    background: true,
    envPreset: 'sunset',
    fog: { color: '#ff9966', near: 10, far: 100 },
    ground: { color: '#2d5a27' },
    lighting: {
      ambient: { color: '#ffa366', intensity: 0.3 },
      directional: { color: '#ff7700', intensity: 1.5, position: [10, 20, 5], shadows: true },
    },
  },
  cyberpunk_city: {
    background: true,
    envPreset: 'night',
    fog: { color: '#0a0020', near: 5, far: 60 },
    ground: { color: '#1a1a2e' },
    lighting: {
      ambient: { color: '#220044', intensity: 0.2 },
      directional: { color: '#ff00ff', intensity: 0.5, position: [5, 15, 5], shadows: true },
      points: [
        { color: '#00ffff', intensity: 3, position: [-5, 3, -5], distance: 15 },
        { color: '#ff00ff', intensity: 3, position: [5, 3, 5], distance: 15 },
      ],
    },
    postprocessing: { bloom: { intensity: 1.5, luminanceThreshold: 0.1 } },
  },
  space_void: {
    background: true,
    envPreset: 'night',
    lighting: {
      ambient: { color: '#111133', intensity: 0.1 },
      directional: { color: '#ffffff', intensity: 0.5, position: [0, 10, 0], shadows: false },
    },
  },
  studio: {
    background: true,
    envPreset: 'studio',
    ground: { color: '#cccccc' },
    lighting: {
      ambient: { color: '#ffffff', intensity: 0.4 },
      directional: { color: '#ffffff', intensity: 1.0, position: [5, 10, 5], shadows: true },
    },
  },
  underwater: {
    background: true,
    envPreset: 'dawn',
    fog: { color: '#003366', near: 2, far: 40 },
    ground: { color: '#1a3a4a' },
    lighting: {
      ambient: { color: '#004488', intensity: 0.3 },
      directional: { color: '#66aacc', intensity: 0.8, position: [0, 20, 0], shadows: true },
    },
  },
  desert: {
    background: true,
    envPreset: 'sunset',
    fog: { color: '#d4a574', near: 20, far: 150 },
    ground: { color: '#c4a35a' },
    lighting: {
      ambient: { color: '#f5deb3', intensity: 0.4 },
      directional: { color: '#ffffcc', intensity: 2.0, position: [15, 30, 10], shadows: true },
    },
  },
};

// Geometry types that compile to <mesh> with a specific child geometry
const MESH_TYPES = new Set([
  'orb',
  'sphere',
  'cube',
  'box',
  'cylinder',
  'pyramid',
  'cone',
  'plane',
  'torus',
  'ring',
  'capsule',
  'object',
  'avatar',
  'dna',
  'nerf',
  'volumetric_video',
  // Procedural geometry types (hull/spline/membrane/blob/metaball)
  'hull',
  'spline',
  'membrane',
  'blob',
  'metaball',
]);

/**
 * The post-processing node each effect name becomes inside an `EffectComposer`:
 * the kinds Studio's PostProcessingNode renders. An effects block's entry with
 * any other name keeps that name as its node type. A `post_processing` block's
 * entries become effects only when their name is listed here (see
 * `postProcessingBlockEffects`).
 */
const POST_EFFECT_NODE_TYPES: Record<string, string> = {
  bloom: 'Bloom',
  ssao: 'SSAO',
  vignette: 'Vignette',
  dof: 'DepthOfField',
  chromatic_aberration: 'ChromaticAberration',
  tone_mapping: 'ToneMapping',
  noise: 'Noise',
};

/**
 * UI Component presets for @react-three/uikit mapping.
 * Maps HoloScript UI components to uikit component configurations.
 */
export const UI_COMPONENT_PRESETS: Record<
  string,
  { component: string; defaultProps: Record<string, unknown> }
> = {
  UIPanel: {
    component: 'Container', // @react-three/uikit Container
    defaultProps: {
      flexDirection: 'column',
      padding: 16,
      backgroundColor: 'rgba(0, 0, 0, 0.8)',
      borderRadius: 8,
    },
  },
  UIText: {
    component: 'Text', // @react-three/uikit Text
    defaultProps: {
      fontSize: 16,
      color: 'white',
    },
  },
  UIButton: {
    component: 'Button', // Custom button using Container with hover
    defaultProps: {
      padding: 12,
      paddingX: 24,
      backgroundColor: '#4a90d9',
      borderRadius: 4,
      cursor: 'pointer',
    },
  },
  UISlider: {
    component: 'Slider', // Custom slider implementation
    defaultProps: {
      width: 200,
      height: 20,
      trackColor: '#333',
      fillColor: '#4a90d9',
      thumbSize: 16,
    },
  },
  UIInput: {
    component: 'Input', // @react-three/uikit Input
    defaultProps: {
      width: 200,
      padding: 8,
      backgroundColor: '#222',
      borderColor: '#444',
      borderWidth: 1,
      borderRadius: 4,
      color: 'white',
    },
  },
  UIImage: {
    component: 'Image', // @react-three/uikit Image
    defaultProps: {
      objectFit: 'contain',
    },
  },
  UIChart: {
    component: 'Chart', // Custom chart component
    defaultProps: {
      width: 300,
      height: 200,
      backgroundColor: '#1a1a2e',
    },
  },
  UIGauge: {
    component: 'Gauge', // Custom gauge component
    defaultProps: {
      size: 100,
      strokeWidth: 8,
      trackColor: '#333',
      fillColor: '#4a90d9',
    },
  },
};

/**
 * SceneIRCompiler
 *
 * Translates HoloScript AST into the native scene-IR tree consumed by Studio and runtime renderers.
 * Handles both HSPlusAST (from HoloScriptPlusParser) and HoloComposition AST
 * (from HoloCompositionParser/.holo files).
 */
/** Quality tier controls particle counts, shader complexity, and LOD. */
export type QualityTier = 'low' | 'med' | 'high' | 'ultra';

export interface SceneIRCompilerOptions {
  /** Quality tier (default: 'high') */
  qualityTier?: QualityTier;
  /** Inject default ambient + directional light (default: true) */
  defaultLighting?: boolean;
  /** Optional HoloMap reconstruction samples (MCP export / ingest). */
  holomapPointCloud?: HolomapPointCloudPayload;
  /** Target platform for @platform() conditional compilation (Adaptive Platform Layers). */
  platformTarget?: CompilePlatformTarget | string;
  /** Diagnostic name for compatibility wrappers. */
  compilerName?: string;
  /** What the scene's `.hsplus` and `.hs` files say (SceneFiles.ts). */
  behavior?: SceneBehavior;
}

/** Scale factors per quality tier for runtime tuning. */
export const QUALITY_TIER_SCALES: Record<
  QualityTier,
  {
    particleScale: number;
    lodLevel: AssetMaturity;
    maxLights: number;
    shadowMapSize: number;
    shaderComplexity: 'basic' | 'standard' | 'physical';
  }
> = {
  low: {
    particleScale: 0.25,
    lodLevel: 'draft',
    maxLights: 2,
    shadowMapSize: 512,
    shaderComplexity: 'basic',
  },
  med: {
    particleScale: 0.6,
    lodLevel: 'mesh',
    maxLights: 4,
    shadowMapSize: 1024,
    shaderComplexity: 'standard',
  },
  high: {
    particleScale: 1.0,
    lodLevel: 'final',
    maxLights: 8,
    shadowMapSize: 2048,
    shaderComplexity: 'physical',
  },
  ultra: {
    particleScale: 1.5,
    lodLevel: 'final',
    maxLights: 16,
    shadowMapSize: 4096,
    shaderComplexity: 'physical',
  },
};

/** Traits whose settings `color` and `intensity` describe the object's glow (docs/traits/visual.md). */
const GLOW_TRAITS = new Set(['glowing', 'emissive']);

/**
 * Merge a trait preset look (TraitCompositor) under the scene's own material settings.
 *
 * Joseph's ruling A (2026-12-21): the scene's own colours win; a trait's glow fills in only when
 * the scene gave none. The scene's own glow is, in order: its material or plain emissive
 * setting, the colour and intensity given to @glowing or @emissive, then the object's own colour
 * (@glowing's documented default). A preset colour never covers the object's own colour: the
 * renderer applies materialProps after `color`, so it would paint over it.
 */
function fillTraitPresetLook(
  props: Record<string, unknown>,
  composed: Record<string, unknown>,
  traits: Array<Record<string, unknown>>
): Record<string, unknown> {
  const own: Record<string, unknown> = { ...((props.materialProps as Record<string, unknown>) ?? {}) };
  const glowTraits = traits.filter((t) => GLOW_TRAITS.has(t.name as string));
  for (const trait of glowTraits) {
    const config = (trait.config ?? {}) as Record<string, unknown>;
    if (own.emissive === undefined && typeof config.color === 'string') own.emissive = config.color;
    if (own.emissiveIntensity === undefined && typeof config.intensity === 'number') {
      own.emissiveIntensity = config.intensity;
    }
  }
  if (
    glowTraits.length > 0 &&
    own.emissive === undefined &&
    composed.emissive !== undefined &&
    typeof props.color === 'string'
  ) {
    own.emissive = props.color;
  }
  const filled: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(composed)) {
    if (key === 'color' && props.color != null) continue;
    filled[key] = value;
  }
  // The scene's own settings are spread last, so they win over the preset.
  return { ...filled, ...own };
}

/** What a material the scene names may say about a look. Numbers and colours only, never a picture. */
const SCENE_MATERIAL_NUMBERS = [
  'roughness', 'metalness', 'opacity', 'emissiveIntensity', 'transmission', 'thickness', 'ior', 'clearcoat',
];

/** The top-level `material "name" { … }` blocks of a scene, under the names a renderer reads. */
function sceneMaterials(blocks: unknown): Map<string, Record<string, unknown>> {
  const found = new Map<string, Record<string, unknown>>();
  for (const block of (Array.isArray(blocks) ? blocks : []) as HoloDomainBlock[]) {
    if (block.keyword !== 'material' || !block.name) continue;
    const said = canonicalMaterialKeys((block.properties ?? {}) as Record<string, unknown>);
    const look: Record<string, unknown> = {};
    for (const key of ['color', 'emissive']) {
      if (typeof said[key] === 'string' && /^(?:#[0-9a-f]{3,8}|[a-z]+)$/i.test(said[key] as string)) look[key] = said[key];
    }
    for (const key of SCENE_MATERIAL_NUMBERS) if (typeof said[key] === 'number') look[key] = said[key];
    if (typeof look.opacity === 'number' && look.opacity < 1) look.transparent = true;
    found.set(block.name, look);
  }
  return found;
}

/** Is this a box that says how thick its walls are? Drawn hollow (r3f-renderer hollowBox.ts). */
function hasWalls(shape: string, hollow: unknown): boolean {
  const thick = (hollow as { wall_thickness?: unknown } | undefined)?.wall_thickness;
  return (shape === 'cube' || shape === 'box') && typeof thick === 'number' && thick > 0;
}

const LAMP_KINDS = ['directional', 'point', 'spot', 'hemisphere', 'ambient', 'area'];

/** `point` or `point_light` as `point`; undefined for a word that is no lamp. */
function lampKind(word: unknown): string | undefined {
  return LAMP_KINDS.find((kind) => word === kind || word === `${kind}_light`);
}

/** Every way a lamp says whether it casts shadows. */
const LAMP_SHADOW = ['castShadow', 'cast_shadow', 'castShadows', 'cast_shadows'];

/** Named ways of smoothing a shadow's edge. All of them ask for shadows. */
const SHADOW_STYLES = new Set<unknown>(['pcf', 'pcf_soft', 'soft']);

export class SceneIRCompiler {
  // ─── Options & Quality Tier ────────────────────────────────────────────

  public readonly qualityTier: QualityTier;
  public readonly tierScales: (typeof QUALITY_TIER_SCALES)[QualityTier];
  private readonly _defaultLighting: boolean;
  private readonly _holomapPointCloud?: HolomapPointCloudPayload;
  private readonly _platformTarget?: CompilePlatformTarget;
  /** The materials the scene being compiled names itself. */
  private _sceneMaterials: ReadonlyMap<string, Record<string, unknown>> = new Map();
  private readonly compilerName: string;
  private readonly _behavior?: SceneBehavior;

  constructor(options: SceneIRCompilerOptions = {}) {
    this.compilerName = options.compilerName ?? 'SceneIRCompiler';
    this._behavior = options.behavior;
    this.qualityTier = options.qualityTier ?? 'high';
    this.tierScales = QUALITY_TIER_SCALES[this.qualityTier];
    this._defaultLighting = options.defaultLighting ?? true;
    this._holomapPointCloud = options.holomapPointCloud;
    if (options.platformTarget) {
      this._platformTarget =
        typeof options.platformTarget === 'string'
          ? createPlatformTarget(options.platformTarget as any)
          : options.platformTarget;
    }
  }

  // ─── RBAC Enforcement ─────────────────────────────────────────────────

  private rbac = getRBAC();

  /**
   * Validate agent permissions before compilation.
   * Skips validation when no token is provided (backwards compatibility).
   *
   * Checks:
   * 1. AST read access (can the agent read AST?)
   * 2. Code generation access (can the agent generate code?)
   * 3. Output path scope (if outputPath provided)
   *
   * @param agentToken - Agent JWT token (optional for backwards compat)
   * @param outputPath - Optional output file path for scope validation
   * @throws UnauthorizedCompilerAccessError if token is provided but invalid/unauthorized
   */
  private validateCompilerAccess(agentToken?: string, outputPath?: string): void {
    if (!agentToken) return; // Skip validation when no token provided

    // Validate AST read access
    const astDecision = this.rbac.checkAccess({
      token: agentToken,
      resourceType: ResourceType.AST,
      operation: 'read',
      expectedWorkflowStep: WorkflowStep.GENERATE_ASSEMBLY,
    });
    if (!astDecision.allowed) {
      throw new UnauthorizedCompilerAccessError(astDecision, 'AST access', this.compilerName);
    }

    // Validate code generation access
    const codeDecision = this.rbac.checkAccess({
      token: agentToken,
      resourceType: ResourceType.CODE,
      operation: 'write',
      expectedWorkflowStep: WorkflowStep.GENERATE_ASSEMBLY,
    });
    if (!codeDecision.allowed) {
      throw new UnauthorizedCompilerAccessError(codeDecision, 'code generation', this.compilerName);
    }

    // Validate output path scope (if provided)
    if (outputPath) {
      const outputDecision = this.rbac.checkAccess({
        token: agentToken,
        resourceType: ResourceType.OUTPUT,
        operation: 'write',
        resourcePath: outputPath,
        expectedWorkflowStep: WorkflowStep.SERIALIZE,
      });
      if (!outputDecision.allowed) {
        throw new UnauthorizedCompilerAccessError(
          outputDecision,
          `output write to '${outputPath}'`,
          this.compilerName
        );
      }
    }
  }

  // ─── Spread Expansion Utility ─────────────────────────────────────────

  /**
   * Expands spread expressions in a properties object.
   * Spreads are stored with keys like `__spread_0`, `__spread_1` and have
   * the structure: { type: 'spread', argument: <value> }
   *
   * @param props - The properties object potentially containing spreads
   * @param context - Optional context for resolving references (templates, state)
   * @returns A new object with spreads expanded and merged
   */
  private expandSpreads(
    props: Record<string, unknown>,
    context?: { templates?: Map<string, Record<string, unknown>>; state?: Record<string, unknown> }
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};
    const spreadKeys: string[] = [];

    // First pass: collect spread keys and non-spread properties
    for (const [key, value] of Object.entries(props)) {
      if (key.startsWith('__spread_')) {
        spreadKeys.push(key);
      } else if (
        value &&
        typeof value === 'object' &&
        (value as Record<string, unknown>).type === 'spread'
      ) {
        // Handle spread stored as a regular property value
        spreadKeys.push(key);
      } else {
        // Recursively expand spreads in nested objects
        if (
          value &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          !('__ref' in value) &&
          !('__expr' in value)
        ) {
          result[key] = this.expandSpreads(value as Record<string, unknown>, context);
        } else if (Array.isArray(value)) {
          // Handle arrays - expand spreads within array items
          result[key] = this.expandArraySpreads(value, context);
        } else {
          result[key] = value;
        }
      }
    }

    // Second pass: expand and merge spreads in order
    for (const spreadKey of spreadKeys) {
      const spreadValue = props[spreadKey];
      if (
        spreadValue &&
        typeof spreadValue === 'object' &&
        (spreadValue as Record<string, unknown>).type === 'spread'
      ) {
        const resolved = this.resolveSpreadArgument(
          (spreadValue as Record<string, unknown>).argument,
          context
        );
        if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
          // Merge spread properties - spread comes first, explicit props override
          Object.assign(result, this.expandSpreads(resolved as Record<string, unknown>, context));
        }
      }
    }

    // Re-apply non-spread properties to ensure they override spread values
    for (const [key, value] of Object.entries(props)) {
      if (
        !key.startsWith('__spread_') &&
        !(
          value &&
          typeof value === 'object' &&
          (value as Record<string, unknown>).type === 'spread'
        )
      ) {
        if (
          value &&
          typeof value === 'object' &&
          !Array.isArray(value) &&
          !('__ref' in value) &&
          !('__expr' in value)
        ) {
          result[key] = this.expandSpreads(value as Record<string, unknown>, context);
        } else if (Array.isArray(value)) {
          result[key] = this.expandArraySpreads(value, context);
        } else {
          result[key] = value;
        }
      }
    }

    return result;
  }

  /**
   * Expands spread expressions within an array.
   * Spread elements have { type: 'spread', argument: <value> }
   */
  private expandArraySpreads(
    arr: unknown[],
    context?: { templates?: Map<string, Record<string, unknown>>; state?: Record<string, unknown> }
  ): unknown[] {
    const result: unknown[] = [];

    for (const item of arr) {
      if (item && typeof item === 'object' && (item as Record<string, unknown>).type === 'spread') {
        const resolved = this.resolveSpreadArgument(
          (item as Record<string, unknown>).argument,
          context
        );
        if (Array.isArray(resolved)) {
          result.push(...resolved);
        } else if (resolved !== undefined && resolved !== null) {
          // If spread target isn't an array, just include it as-is
          result.push(resolved);
        }
      } else if (item && typeof item === 'object' && !Array.isArray(item)) {
        // Recursively expand spreads in nested objects
        result.push(this.expandSpreads(item as Record<string, unknown>, context));
      } else {
        result.push(item);
      }
    }

    return result;
  }

  /**
   * Resolves a spread argument to its value.
   * Handles: direct values, __ref references, template references
   */
  private resolveSpreadArgument(
    argument: unknown,
    context?: { templates?: Map<string, Record<string, unknown>>; state?: Record<string, unknown> }
  ): unknown {
    if (argument === null || argument === undefined) {
      return undefined;
    }

    // Direct object/array value
    if (typeof argument === 'object' && !('__ref' in argument)) {
      return argument;
    }

    // Reference: { __ref: 'path.to.value' }
    if (typeof argument === 'object' && '__ref' in argument) {
      const ref = argument.__ref as string;

      // Try to resolve from templates
      if (context?.templates) {
        const template = context.templates.get(ref);
        if (template) {
          return template.properties || template;
        }
      }

      // Try to resolve from state
      if (context?.state && ref in context.state) {
        return context.state[ref];
      }

      // Try dotted path resolution in state
      if (context?.state && ref.includes('.')) {
        const parts = ref.split('.');
        let value: unknown = context.state;
        for (const part of parts) {
          if (value && typeof value === 'object' && part in value) {
            value = (value as Record<string, unknown>)[part];
          } else {
            value = undefined;
            break;
          }
        }
        if (value !== undefined) {
          return value;
        }
      }

      // Return the reference as-is for runtime resolution
      return argument;
    }

    // String reference (template name)
    if (typeof argument === 'string') {
      if (context?.templates) {
        const template = context.templates.get(argument);
        if (template) {
          return template.properties || template;
        }
      }
      // Return as reference for runtime resolution
      return { __ref: argument };
    }

    return argument;
  }

  // ─── HSPlusAST Compilation ────────────────────────────────────────────

  public compile(ast: HSPlusAST, agentToken?: string, outputPath?: string): R3FNode {
    this.validateCompilerAccess(agentToken, outputPath);

    ast = withPlacesAsLists(ast);
    const root = this.compileNode(ast.root as ASTNode);

    if (this.hasPostProcessing(root)) {
      root.children?.unshift({
        type: 'EffectComposer',
        props: {},
        children: this.extractPostProcessingNodes(root),
      });
    }

    this.injectDefaultLighting(root);

    // v4.2: Compile domain blocks (materials, physics, particles, post-fx, audio, weather)
    const domainBlocks = ((ast as unknown as Record<string, unknown>).domainBlocks ?? []) as Array<
      Record<string, unknown>
    >;
    if (domainBlocks.length > 0) {
      const compiled = compileDomainBlocks(
        domainBlocks as unknown as import('../parser/HoloCompositionTypes').HoloDomainBlock[],
        {
          material: (block) => {
            const mat = compileMaterialBlock(block);
            return {
              type: 'DomainBlockOutput',
              props: {
                __raw: materialToR3F(mat, this.tierScales),
                __domain: 'material',
                __name: mat.name,
              },
              children: [],
            } as R3FNode;
          },
          physics: (block) => {
            const phys = compilePhysicsBlock(block);
            return {
              type: 'DomainBlockOutput',
              props: {
                __raw: physicsToR3F(phys),
                __domain: 'physics',
                __name: phys.name || phys.keyword,
              },
              children: [],
            } as R3FNode;
          },
          vfx: (block) => {
            const ps = compileParticleBlock(block);
            return {
              type: 'DomainBlockOutput',
              props: {
                __raw: particlesToR3F(ps, this.tierScales),
                __domain: 'vfx',
                __name: ps.name,
              },
              children: [],
            } as R3FNode;
          },
          postfx: (block) => {
            const pp = compilePostProcessingBlock(block);
            return {
              type: 'DomainBlockOutput',
              props: {
                __raw: postProcessingToR3F(pp),
                __domain: 'postfx',
                __name: pp.name || 'PostProcessing',
              },
              children: [],
            } as R3FNode;
          },
          audio: (block) => {
            const audio = compileAudioSourceBlock(block);
            return {
              type: 'DomainBlockOutput',
              props: { __raw: audioSourceToR3F(audio), __domain: 'audio', __name: audio.name },
              children: [],
            } as R3FNode;
          },
          weather: (block) => {
            const weather = compileWeatherBlock(block);
            return {
              type: 'DomainBlockOutput',
              props: {
                __raw: weatherToR3F(weather),
                __domain: 'weather',
                __name: weather.name || 'Weather',
              },
              children: [],
            } as R3FNode;
          },
          simulation: (block) => {
            const sim = compileSimulationBlock(block);
            return {
              type: 'DomainBlockOutput',
              props: {
                __raw: simulationToR3F(sim),
                __domain: 'simulation',
                __name: sim.name || 'Simulation',
              },
              children: [],
            } as R3FNode;
          },
          procedural: (block) =>
            this.compileProceduralScatterNode(block) ?? this.createNode('Group', {}, block.name),
        }
      );
      if (!root.children) root.children = [];
      for (const c of compiled) {
        if (typeof c === 'object') root.children.push(c as R3FNode);
      }
    }

    return root;
  }

  /**
   * Compiles a declarative 'world' node into R3F scene nodes.
   * Nested `world.children` (objects) are compiled via the same path as top-level objects.
   */
  private compileWorldNode(
    world: import('../parser/HoloCompositionTypes').HoloWorld,
    templateMap: Map<string, CompositionChild>
  ): R3FNode[] {
    const nodes: R3FNode[] = [];
    const props: Record<string, unknown> = {};

    if (world.properties) {
      for (const prop of world.properties) {
        props[prop.key] = prop.value;
      }
    }

    // Ambient Light
    if (props.ambient_light !== undefined) {
      nodes.push(
        this.createNode('ambientLight', {
          intensity: Number(props.ambient_light),
        })
      );
    }

    // Skybox / Environment
    if (props.skybox_color !== undefined) {
      nodes.push(
        this.createNode('Environment', {
          background: true,
          preset: 'sunset', // Default preset if just color is given
        })
      );
      nodes.push(
        this.createNode('color', {
          attach: 'background',
          args: [props.skybox_color],
        })
      );
    }

    // Gravity (Physics config)
    if (props.gravity !== undefined) {
      nodes.push(
        this.createNode('Physics', {
          gravity: [0, -Number(props.gravity), 0],
        })
      );
    }

    const childNodes: R3FNode[] = [];
    if (world.children && world.children.length > 0) {
      for (const child of world.children) {
        childNodes.push(
          this.compileObjectDecl(child as unknown as Record<string, unknown>, templateMap)
        );
      }
    }

    if (childNodes.length === 0) {
      return nodes;
    }

    const group = this.createNode(
      'group',
      {},
      world.name ? escapeStringValue(world.name, 'JSX') : undefined
    );
    group.children = [...nodes, ...childNodes];
    return [group];
  }

  private createNode(type: string, props: Record<string, unknown> = {}, id?: string): R3FNode {
    const node = sceneIRNodePool.acquire();
    node.type = type;
    node.id = id;
    node.props = props;
    node.children = [];
    node.traits = new Map();
    node.directives = [];
    return node;
  }

  /**
   * Compiles a `procedural` domain block (keyword scatter/procedural/generate/
   * distribute/pcg_graph) into an instanced `scatter` R3FNode that the web R3F
   * renderer (ScatterMesh) consumes as a THREE.InstancedMesh.
   *
   * Before this method, `.holo` scatter/procedural blocks parsed into the IR but
   * were silently dropped (compileComposition never read composition.domainBlocks),
   * so every "dense" world rendered only its hand-listed objects.
   *
   * Emitted node shape (shared contract with ImmersiveViewer):
   *   { type: 'scatter', id: block.name, props: { transforms, count, sourceMesh,
   *     hsType, color?, roughness?, metalness?, emissive? }, children: [] }
   * where each transform is [x, y, z, rotationY, scale].
   *
   * Placement is DETERMINISTIC (seeded mulberry32 — never Math.random) so builds
   * are reproducible. Placement is uniform on the XZ plane within `bounds`, with a
   * bounded rejection loop honoring `min_distance`.
   *
   * v1 limitations (documented):
   *  - .glb/.gltf sourceMesh instances as a `box` placeholder (instancing a loaded
   *    GLB across instances is a follow-up).
   *  - Placement is flat (y=0); slope/terrain-conforming placement is out of scope.
   */
  private compileProceduralScatterNode(
    block: import('../parser/HoloCompositionTypes').HoloDomainBlock
  ): R3FNode | null {
    const proc = compileProceduralBlock(block);
    const props = (block.properties ?? {}) as Record<string, unknown>;

    // Resolve a pcg_graph scatter node (the parser stores positional
    // `scatter(mesh, N)` args inside properties.nodes[].properties).
    let scatterNode: Record<string, unknown> | undefined;
    if (Array.isArray(props.nodes)) {
      for (const n of props.nodes as Array<Record<string, unknown>>) {
        const nType = (n.type ?? n.op ?? n.keyword ?? n.kind) as string | undefined;
        if (typeof nType === 'string' && nType.toLowerCase().includes('scatter')) {
          scatterNode = (n.properties ?? n) as Record<string, unknown>;
          break;
        }
      }
    }

    // count: from block.properties.count OR the pcg_graph scatter-node count.
    const rawCount =
      (props.count as number | undefined) ??
      (scatterNode?.count as number | undefined) ??
      (proc.density as number | undefined);
    const count = Math.floor(typeof rawCount === 'number' ? rawCount : 0);
    if (count < 1) return null;

    // sourceMesh: proc → scatter-node source_mesh → 'box'.
    const sourceMesh =
      proc.sourceMesh ||
      ((scatterNode?.source_mesh || scatterNode?.sourceMesh || scatterNode?.mesh) as
        string | undefined) ||
      'box';

    // hsType: a loaded GLB can't be instanced yet (v1) → box placeholder.
    const isGlb = /\.(glb|gltf)$/i.test(sourceMesh);
    const hsType = isGlb ? 'box' : sourceMesh;

    // bounds: properties.bounds || properties.area || [10, 0, 10].
    const boundsRaw = (props.bounds as number[] | undefined) ??
      (props.area as number[] | undefined) ??
      (scatterNode?.bounds as number[] | undefined) ?? [10, 0, 10];
    const bx = typeof boundsRaw[0] === 'number' ? boundsRaw[0] : 10;
    const bz = typeof boundsRaw[2] === 'number' ? boundsRaw[2] : 10;

    const minDistance = (() => {
      const md = (props.min_distance ?? props.minDistance ?? scatterNode?.min_distance) as
        number | undefined;
      return typeof md === 'number' && md > 0 ? md : 0;
    })();

    // scale_range: [sMin, sMax], default [1, 1].
    const sr = proc.scaleRange ?? (props.scale_range as [number, number] | undefined);
    const sMin = Array.isArray(sr) && typeof sr[0] === 'number' ? sr[0] : 1;
    const sMax = Array.isArray(sr) && typeof sr[1] === 'number' ? sr[1] : 1;

    const randomRotation = (() => {
      const rr = (props.random_rotation ?? props.randomRotation ?? scatterNode?.random_rotation) as
        boolean | undefined;
      return rr === true;
    })();

    // DETERMINISTIC seeded placement. Default to a FIXED constant when seed is
    // absent — builds must be reproducible (NEVER Math.random).
    const seed = typeof proc.seed === 'number' ? proc.seed : 1337;
    const rand = mulberry32(seed);

    const halfX = bx / 2;
    const halfZ = bz / 2;
    const minDistSq = minDistance * minDistance;
    const transforms: number[][] = [];
    const maxAttempts = count * 30;
    let attempts = 0;

    while (transforms.length < count && attempts < maxAttempts) {
      attempts++;
      const x = (rand() * 2 - 1) * halfX;
      const z = (rand() * 2 - 1) * halfZ;

      if (minDistSq > 0) {
        let tooClose = false;
        for (const t of transforms) {
          const dx = t[0] - x;
          const dz = t[2] - z;
          if (dx * dx + dz * dz < minDistSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
      }

      const ry = randomRotation ? rand() * Math.PI * 2 : 0;
      const scale = sMin + rand() * (sMax - sMin);
      transforms.push([x, 0, z, ry, scale]);
    }

    if (transforms.length < 1) return null;

    // Pass through optional material props if declared on the block.
    const materialProps: Record<string, unknown> = {};
    if (props.color != null) materialProps.color = props.color;
    if (props.roughness != null) materialProps.roughness = props.roughness;
    if (props.metalness != null) materialProps.metalness = props.metalness;
    if (props.emissive != null) materialProps.emissive = props.emissive;
    if (props.material != null) materialProps.material = props.material;

    return this.createNode(
      'scatter',
      {
        transforms,
        count: transforms.length,
        sourceMesh,
        hsType,
        ...materialProps,
      },
      block.name
    );
  }

  /**
   * I.007 closure: emit a node's compiled petal material spec into its props.
   * Shared by every trait-bearing compile path (compileNode directives + the
   * .holo compileObjectDecl obj.traits path) so the emission can't silently miss
   * the real parser route. The spec is the locked CompiledMaterialSpec shape that
   * the renderer's buildCompiledMaterial consumes — building the petal material
   * from `.holo` data instead of hand-authoring it.
   */
  private emitCompiledLotusMaterial(
    props: Record<string, unknown>,
    config: Record<string, unknown>
  ): void {
    const profile = createBotanicalLotusRenderProfile(config as BotanicalLotusConfigInput);
    props.__compiledMaterial = buildLotusPetalMaterialSpec(profile);
    props.__uniformBindings = LOTUS_PETAL_UNIFORM_BINDINGS;
    // Compile the petal MESH from the same profile (three-free typed-array data);
    // the renderer wraps it in a BufferGeometry. Petal silhouette + petalUv/veinPhase
    // attributes the compiled shader reads — no hand-authored geometry.
    props.__petalGeometry = buildLotusPetalGeometryData(
      lotusPetalGeometryParamsFromProfile(profile)
    );
    // Full bloom: per-petal placements from the live phyllotaxis layout,
    // so the whole lotus — not one petal — assembles from compiled trait data.
    props.__petalPlacements = buildLotusFlowerPlacements(profile);
    // Pond scene descriptor: the flower sits atop a stem rising from water, with
    // lily pads + raised leaves. Colours come from the profile and the full LAYOUT
    // (water size, stem/receptacle/calyx dims, pad + leaf placements) comes from the
    // trait's scaffold — so the whole scene is compiled, not hand-authored in React.
    const scaffold = buildLotusSceneScaffold();
    props.__lotusScene = {
      stemHeight: scaffold.stem.height,
      scaffold,
      colors: {
        water: profile.colors.water,
        leaf: profile.colors.leaf,
        leafDark: profile.colors.leaf_dark,
      },
      // The flower CENTRE: the seed pod (receptacle) ringed by stamen filaments —
      // the iconic lotus centre, colours + count from the profile.
      center: {
        seedPod: profile.colors.seed_pod,
        seedPodRim: profile.colors.seed_pod_rim,
        stamen: profile.colors.stamen,
        stamenTip: profile.colors.stamen_tip,
        stamenCount: profile.stamen_filament_count,
        // Carpel layout for the flat-topped "shower-head" seed pod, parsed from the
        // profile's declared dot pattern (e.g. '1_center_7_12_18_radial' → [1,7,12,18]
        // = 1 central carpel + radial rings of 7, 12, 18). The renderer recesses a
        // carpel well per entry — the iconic lotus receptacle, compiled from `.holo`.
        carpelRings: (
          (profile.seed_pod_dot_pattern as string | undefined)?.match(/\d+/g) ?? [
            '1',
            '7',
            '12',
            '18',
          ]
        ).map(Number),
      },
    };

    // Pond scaffold emitted as GENERIC nodes — they render through the stock
    // MeshNode/getGeometry primitive path, NOT hand-authored geometry in the lotus
    // renderer. STATIC pieces (water, lily pads) are plain `mesh` nodes; ANIMATED
    // pieces (stem rises, leaves unfurl) are `group` nodes carrying
    // `__animatedTransform` channels — a GENERIC declaration that a node's transform
    // is driven by a `.holo` timeline target (smoothstep(edge0,edge1, timeline[target])
    // mapped from→to). The renderer plays those channels for ANY trait, not just the
    // lotus. Only the petal bloom (compiled custom-shader material + per-petal
    // placement + growth uniforms) remains in the compiled component.
    const waterColor = profile.colors.water;
    const leafColor = profile.colors.leaf;
    const leafDarkColor = profile.colors.leaf_dark;
    const stemHeight = scaffold.stem.height;
    const scaffoldNodes: R3FNode[] = [
      this.createNode('mesh', {
        hsType: 'plane',
        width: scaffold.waterSize,
        height: scaffold.waterSize,
        rotation: [-Math.PI / 2, 0, 0],
        color: waterColor,
        roughness: 0.22,
        metalness: 0.5,
        // Mark the pond as a REFLECTIVE surface — the renderer's generic MeshNode draws
        // it with a mirror material so the flower + pads reflect (a real water read).
        reflective: true,
      }),
      ...scaffold.pads.map((pad, padIdx) =>
        this.createNode('mesh', {
          hsType: 'lilypad',
          radius: pad.radius,
          // Per-pad notch width variation so the pads don't look stamped.
          notchAngle: 0.48 + (padIdx % 3) * 0.07,
          position: pad.pos,
          rotation: [-Math.PI / 2, 0, pad.rotation],
          color: pad.dark ? leafDarkColor : leafColor,
          roughness: 0.85,
        })
      ),
    ];

    // Stem: a centred cylinder that grows from the water up to the flower base.
    // scaleY 0→1 (height) + posY 0→stemHeight/2 (so it rises from the base, not the
    // centre), both keyed to developmentalTime over [0, 0.42].
    const stemNode = this.createNode('group', {
      __animatedTransform: [
        { prop: 'scaleY', target: 'developmentalTime', edge0: 0, edge1: 0.42, from: 0.001, to: 1 },
        {
          prop: 'posY',
          target: 'developmentalTime',
          edge0: 0,
          edge1: 0.42,
          from: 0,
          to: stemHeight / 2,
        },
      ],
    });
    stemNode.children = [
      this.createNode('mesh', {
        hsType: 'cylinder',
        radiusTop: scaffold.stem.topRadius,
        radiusBottom: scaffold.stem.bottomRadius,
        height: stemHeight,
        color: leafDarkColor,
        roughness: 0.7,
      }),
    ];
    scaffoldNodes.push(stemNode);

    // Leaves: each a stem + round blade, unfurling (scaleUniform 0→1) with a per-leaf
    // stagger so they don't pop in together.
    scaffold.leaves.forEach((lf, i) => {
      const leafNode = this.createNode('group', {
        position: lf.pos,
        __animatedTransform: [
          {
            prop: 'scaleUniform',
            target: 'developmentalTime',
            edge0: 0.15 + i * 0.08,
            edge1: 0.55 + i * 0.08,
            from: 0,
            to: 1,
          },
        ],
      });
      leafNode.children = [
        this.createNode('mesh', {
          hsType: 'cylinder',
          radiusTop: 0.03,
          radiusBottom: 0.045,
          height: lf.height,
          position: [0, lf.height / 2, 0],
          color: leafDarkColor,
          roughness: 0.7,
        }),
        this.createNode('mesh', {
          hsType: 'circle',
          radius: lf.radius,
          position: [0, lf.height, 0],
          rotation: [-Math.PI / 2 + lf.tilt, 0, lf.rotation],
          color: lf.dark ? leafDarkColor : leafColor,
          roughness: 0.8,
        }),
      ];
      scaffoldNodes.push(leafNode);
    });

    props.__scaffoldNodes = scaffoldNodes;
  }

  public compileNode(node: ASTNode): R3FNode {
    // Dispatch to dedicated methods for rich node types
    if (node.type === 'system') {
      return this.compileSystemNode(node as unknown as CompositionChild);
    }
    if (node.type === 'component') {
      return this.compileComponentNode(node as unknown as CompositionChild);
    }
    if (node.type === 'timeline') {
      return this.compileHsplusTimelineNode(node as unknown as Record<string, unknown>);
    }

    const rawProps = (node as unknown as CompositionChild).properties || {};
    const type = this.mapType(node.type, rawProps);

    const r3fNode = sceneIRNodePool.acquire();
    r3fNode.type = type;
    const rawId =
      ((node as unknown as CompositionChild).id as string) ||
      ((node as unknown as CompositionChild).name as string);
    r3fNode.id = rawId ? escapeStringValue(rawId, 'JSX') : undefined;
    r3fNode.props = this.compileProperties(node, rawProps);
    r3fNode.children = [];
    r3fNode.traits = new Map();
    r3fNode.directives = node.directives || [];

    if (node.directives) {
      for (const directive of node.directives) {
        if (directive.type === 'trait') {
          r3fNode.traits?.set(
            directive.name as VRTraitName,
            directive.config as Record<string, unknown>
          );
        }
      }
    }

    // I.007 closure: a botanical_lotus node carries its compiled petal material spec
    // (CompiledMaterialSpec shape) + uniform bindings in props, so a render consumer
    // (CompiledTraitMesh / buildCompiledMaterial) builds the material from compiled
    // `.holo` data instead of hand-authoring it.
    const lotusConfig = r3fNode.traits?.get('botanical_lotus' as VRTraitName);
    if (lotusConfig) {
      this.emitCompiledLotusMaterial(r3fNode.props, lotusConfig as Record<string, unknown>);
    }

    const enhanced = node as unknown as CompositionChild;
    if (enhanced.graphics) {
      this.applyGraphicsConfig(r3fNode, enhanced.graphics as Record<string, unknown>);
    }

    if (enhanced.children && Array.isArray(enhanced.children)) {
      r3fNode.children = (enhanced.children as ASTNode[]).map((child: ASTNode) =>
        this.compileNode(child)
      );
    }

    return r3fNode;
  }

  // ─── HoloComposition Compilation (.holo files) ────────────────────────

  public compileComposition(
    composition: HoloComposition,
    agentToken?: string,
    outputPath?: string
  ): R3FNode {
    this.validateCompilerAccess(agentToken, outputPath);

    composition = withPlacesAsLists(composition);

    // A `group "X" { ... }` block sits on composition.domainBlocks, which nothing
    // below reads except for procedural blocks, so the objects inside one were
    // left out, while the .hsplus reading of the same text drew them inside their
    // group. Read each one as the spatial group it describes, so it goes through
    // compileSpatialGroup (a `group` node with the block's position, rotation and
    // scale around its objects) and through the @platform() filter below. Without
    // group blocks this is the input itself, so the tree is exactly as before.
    // This runs before scenes are flattened, the order a compiler that passes
    // identifierOf needs (see readGroupBlocksAsSpatialGroups); without
    // identifierOf, as here, the order changes nothing.
    composition = readGroupBlocksAsSpatialGroups(composition);

    // What a `scene "X" { ... }` block holds sits on composition.scenes, which
    // nothing below reads. Studio's viewport, its Preview tab and the share viewer
    // all build their tree here, so a composition whose objects sit in a scene
    // rendered empty. Flatten first, so each scene's objects (and a scene's
    // environment when the composition has none) go through the same path as
    // top-level ones, including the @platform() filter below. Without scenes this
    // is the input itself, so the tree is exactly as before.
    //
    // No identifierOf: an object's node id here is its own name, and top-level
    // objects that share a name are already all rendered, so scene objects are
    // treated the same way and none is left out. A scene environment that is not
    // applied (one world has one environment) is not reported: this compiler
    // returns a tree and has no warnings channel, and this call does not invent
    // one. The list is on the result's `unappliedEnvironments` for when it does.
    composition = flattenCompositionScenes(composition).composition;

    // Apply @platform() conditional filtering (second compiler slice for
    // Adaptive Platform Layers seed 75 + @platform() RFC implementation).
    if (this._platformTarget) {
      const platformMixin = new PlatformConditionalCompilerMixin();
      composition = platformMixin.filterForPlatform(composition, this._platformTarget);
    }
    composition = fillTemplates(composition);

    const root = sceneIRNodePool.acquire();
    root.type = 'group';
    root.id = composition.name ? escapeStringValue(composition.name as string, 'JSX') : undefined;
    root.props = {};
    root.children = [];
    root.traits = new Map();
    root.directives = [];

    this._sceneMaterials = sceneMaterials(composition.domainBlocks);

    // Build template map for trait merging
    const templateMap = new Map<string, CompositionChild>();
    if (Array.isArray(composition.templates)) {
      for (const tmpl of composition.templates) {
        templateMap.set(tmpl.name as string, tmpl);
      }
    }

    // Process children array from parser output (CompositionNode).
    // The parser puts all child declarations (systems, components,
    // templates, objects, etc.) into a flat children array.
    // We extract templates into the templateMap first, then compile
    // all other children via compileChildNode dispatch.
    if (composition.children && Array.isArray(composition.children)) {
      // First pass: collect templates into templateMap
      for (const child of composition.children) {
        if (child.type === 'template' && child.name) {
          templateMap.set(child.name, child);
        }
      }
      // Second pass: compile all children
      for (const child of composition.children) {
        root.children!.push(this.compileChildNode(child, templateMap));
      }
    }

    if (composition.environment) {
      root.children!.push(
        ...this.compileEnvironmentBlock(
          composition.environment as unknown as Record<string, unknown>
        )
      );
    }

    // Compile first-class light blocks
    if (Array.isArray(composition.lights)) {
      for (const light of composition.lights) {
        root.children!.push(this.compileLightBlock(light as unknown as Record<string, unknown>));
      }
    }

    if (Array.isArray(composition.objects)) {
      for (const obj of composition.objects) {
        root.children!.push(this.compileObjectDecl(obj as CompositionChild, templateMap));
      }
    }

    if (Array.isArray(composition.spatialGroups)) {
      for (const group of composition.spatialGroups) {
        root.children!.push(this.compileSpatialGroup(group as CompositionChild, templateMap));
      }
    }

    // Compile timelines
    if (Array.isArray(composition.timelines)) {
      for (const timeline of composition.timelines) {
        root.children!.push(
          this.compileTimelineBlock(timeline as unknown as Record<string, unknown>)
        );
      }
    }

    // Compile audio blocks
    if (Array.isArray(composition.audio)) {
      for (const audio of composition.audio) {
        root.children!.push(this.compileAudioBlock(audio as unknown as Record<string, unknown>));
      }
    }

    // Compile zones
    if (Array.isArray(composition.zones)) {
      for (const zone of composition.zones) {
        root.children!.push(this.compileZoneBlock(zone as unknown as Record<string, unknown>));
      }
    }

    // Compile Worlds (.holo world blocks)
    if (Array.isArray(composition.worlds)) {
      for (const world of composition.worlds) {
        root.children!.push(
          ...this.compileWorldNode(
            world as unknown as import('../parser/HoloCompositionTypes').HoloWorld,
            templateMap
          )
        );
      }
    }

    // Compile UI overlay
    if (composition.ui) {
      root.children!.push(
        this.compileUIBlock(composition.ui as unknown as Record<string, unknown>)
      );
    }

    // Compile transitions
    if (Array.isArray(composition.transitions)) {
      for (const transition of composition.transitions) {
        root.children!.push(
          this.compileTransitionBlock(transition as unknown as Record<string, unknown>)
        );
      }
    }

    // Compile conditional blocks
    if (Array.isArray(composition.conditionals)) {
      for (const cond of composition.conditionals) {
        root.children!.push(this.compileConditionalBlock(cond as CompositionChild, templateMap));
      }
    }

    // Compile for-each blocks
    if (Array.isArray(composition.iterators)) {
      for (const iter of composition.iterators) {
        root.children!.push(this.compileForEachBlock(iter as CompositionChild, templateMap));
      }
    }

    // Compile first-class camera block
    if (composition.camera) {
      root.children!.push(
        this.compileCameraBlock(composition.camera as unknown as Record<string, unknown>)
      );
    }

    // Compile first-class effects block OR auto-detect post-processing.
    //
    // A `post_processing` block (or `post_fx`, `render_pipeline`: the parser's
    // postfx domain) declares effects the way an effects block does, but the
    // parser keeps it on composition.domainBlocks, which this compiler read only
    // for procedural blocks. So its bloom never reached Studio's viewport, while
    // the .hsplus reading of the same text drew it. Its effects now go through
    // compileEffectsBlock as well, after the effects block's own, in the one
    // EffectComposer; like an effects block, it takes the place of
    // auto-detection. A composition without such effects takes the same branch
    // as before, so its tree is exactly as before.
    const blockEffects = this.postProcessingBlockEffects(composition.domainBlocks);
    if (blockEffects.length > 0) {
      const declared = composition.effects?.effects;
      root.children!.unshift(
        this.compileEffectsBlock({
          effects: [...(Array.isArray(declared) ? declared : []), ...blockEffects],
        })
      );
    } else if (composition.effects) {
      root.children!.unshift(
        this.compileEffectsBlock(composition.effects as unknown as Record<string, unknown>)
      );
    } else if (this.hasPostProcessing(root)) {
      root.children!.unshift({
        type: 'EffectComposer',
        props: {},
        children: this.extractPostProcessingNodes(root),
      });
    }

    // Compile procedural domain blocks (scatter/procedural/generate/distribute/
    // pcg_graph) into instanced `scatter` nodes. Before this, compileComposition
    // never read composition.domainBlocks, so ALL domain blocks were dropped for
    // `.holo` — scoped here to procedural ONLY. Post-processing blocks are read
    // with the effects block above and group blocks as spatial groups; the other
    // domains are a separate concern handled on the `.hsplus` path.
    const domainBlocks = (composition.domainBlocks ?? []) as Array<
      import('../parser/HoloCompositionTypes').HoloDomainBlock
    >;
    for (const block of domainBlocks) {
      const kw = (block.keyword ?? '').toLowerCase();
      if (kw === 'portal') {
        const id = block.name ? escapeStringValue(block.name, 'JSX') : undefined;
        root.children!.push(sceneDoor(id, (block.properties ?? {}) as Record<string, unknown>));
        continue;
      }
      if (kw === 'controls') {
        settleSceneControls(root, (block.properties ?? {}) as Record<string, unknown>);
        continue;
      }
      const isProcedural =
        block.domain === 'procedural' ||
        kw === 'scatter' ||
        kw === 'procedural' ||
        kw === 'generate' ||
        kw === 'distribute' ||
        kw === 'pcg_graph';
      if (!isProcedural) continue;
      const node = this.compileProceduralScatterNode(block);
      if (node) root.children!.push(node);
    }

    this.injectHolomapPointCloud(root);
    this.injectDefaultLighting(root);
    settleSceneWays(root, composition);
    // Where a `.hsplus` file keeps the state, a click has no second one of its own to change.
    const remembers = this._behavior ? undefined : readMemories(composition.state);
    if (remembers) root.remembers = remembers;
    settleSceneReactions(root);
    if (this._behavior) {
      bindState(root, composition.state, this._behavior.state);
      root.behavior = this._behavior;
    }
    settleWorks(root);
    if (isWorldMode(composition.environment)) settleWorldMode(root);
    settleScenePlaces(root);
    settleSceneCamera(root);
    return root;
  }

  /** R3F host apps can map this node to BufferGeometry + pointsMaterial from base64 buffers. */
  private injectHolomapPointCloud(root: R3FNode): void {
    const h = this._holomapPointCloud;
    if (!h || h.pointCount < 1 || !h.positionsB64 || !h.colorsB64) return;
    if (!root.children) root.children = [];
    root.children.push({
      type: 'holomapPointCloud',
      props: {
        positionsB64: h.positionsB64,
        colorsB64: h.colorsB64,
        pointCount: h.pointCount,
      },
    });
  }

  private compileLightBlock(light: Record<string, unknown>): R3FNode {
    const lightMapping: Record<string, string> = {
      directional: 'directionalLight',
      point: 'pointLight',
      spot: 'spotLight',
      hemisphere: 'hemisphereLight',
      ambient: 'ambientLight',
      area: 'rectAreaLight',
    };
    const type = lightMapping[light.lightType as string] || 'directionalLight';
    const props: Record<string, unknown> = {};

    if (Array.isArray(light.properties)) {
      for (const prop of light.properties as CompositionChild[]) {
        const key = prop.key as string;
        const value = prop.value;
        if (LAMP_SHADOW.includes(key)) {
          props.castShadow = value;
        } else if (key === 'ground_color' || key === 'groundColor') {
          props.groundColor = value;
        } else if (key === 'shadow_map_size') {
          props['shadow-mapSize'] = Array.isArray(value) ? value : [value, value];
        } else {
          props[key] = value;
        }
      }
    }

    // Default castShadow for directional/spot
    if (
      (light.lightType === 'directional' || light.lightType === 'spot') &&
      props.castShadow === undefined
    ) {
      props.castShadow = true;
    }

    const r3fNode = sceneIRNodePool.acquire();
    r3fNode.type = type;
    r3fNode.id = light.name ? escapeStringValue(light.name as string, 'JSX') : undefined;
    r3fNode.props = props;
    r3fNode.children = [];
    r3fNode.traits = new Map();
    r3fNode.directives = [];
    return r3fNode;
  }

  private compileEffectsBlock(effects: Record<string, unknown>): R3FNode {
    const children: R3FNode[] = [];
    if (Array.isArray(effects.effects)) {
      for (const effect of effects.effects as Record<string, unknown>[]) {
        const effectType = effect.effectType as string;
        const type = POST_EFFECT_NODE_TYPES[effectType] || effectType;
        children.push(
          this.createNode(type, { ...((effect.properties as Record<string, unknown>) || {}) })
        );
      }
    }
    const composer = this.createNode('EffectComposer', {});
    composer.children = children;
    return composer;
  }

  /**
   * The effects that `post_processing` blocks declare, as effects-block entries
   * for {@link compileEffectsBlock}.
   *
   * The parser keeps such a block (keyword `post_processing`, `post_fx` or
   * `render_pipeline`, domain `postfx`) with each effect as one of its
   * properties: `bloom: { intensity: 0.4 }`, or `bloom { intensity: 0.4 }`, which
   * it reads the same way. An entry is an effect when its name is in
   * {@link POST_EFFECT_NODE_TYPES} and its value is a settings object, or `true`
   * (on, with default settings). Left out: an entry switched off with
   * `enabled: false` (or written `false`), a value that is not settings (such as
   * `tone_mapping: "aces"`), and every other property: block-wide settings such as
   * `exposure`, effects no node renders, and a render pipeline's shader code.
   * Blocks are read in source order and entries in the order they are written.
   */
  private postProcessingBlockEffects(blocks: HoloDomainBlock[] | undefined): HoloEffect[] {
    const effects: HoloEffect[] = [];
    for (const block of blocks ?? []) {
      if (block.domain !== 'postfx') continue;
      for (const [effectType, value] of Object.entries(block.properties ?? {})) {
        if (!Object.prototype.hasOwnProperty.call(POST_EFFECT_NODE_TYPES, effectType)) continue;
        if (value === true) {
          effects.push({ type: 'Effect', effectType, properties: {} });
        } else if (
          typeof value === 'object' &&
          value !== null &&
          !Array.isArray(value) &&
          (value as Record<string, unknown>).enabled !== false
        ) {
          effects.push({
            type: 'Effect',
            effectType,
            properties: value as Record<string, HoloValue>,
          });
        }
      }
    }
    return effects;
  }

  private compileCameraBlock(camera: Record<string, unknown>): R3FNode {
    const props: Record<string, unknown> = {};
    if (Array.isArray(camera.properties)) {
      for (const prop of camera.properties as Record<string, unknown>[]) {
        if (prop.key === 'field_of_view' || prop.key === 'fov') {
          props.fov = prop.value;
        } else if (prop.key === 'look_at' || prop.key === 'lookAt') {
          props.lookAt = prop.value;
        } else {
          props[prop.key as string] = prop.value;
        }
      }
    }
    props.cameraType = camera.cameraType;
    return this.createNode('Camera', props, '__camera');
  }

  private compileEnvironmentBlock(env: Record<string, unknown>): R3FNode[] {
    const nodes: R3FNode[] = [];
    const envProps: Record<string, unknown> = {};

    if (env.properties) {
      for (const prop of env.properties as Record<string, unknown>[]) {
        envProps[prop.key as string] = prop.value;
      }
    }

    // Shadows for the whole scene. Kept on the Environment node, for the renderer to follow.
    const kept: { shadows?: boolean; temperature?: number; humidity?: number; clock?: number; planet?: ScenePlanet; lit?: boolean } =
      typeof envProps.shadows === 'boolean'
        ? { shadows: envProps.shadows }
        : SHADOW_STYLES.has(envProps.shadows)
          ? { shadows: true }
          : {};

    // How warm and how damp the air is, and how fast heat goes in this scene (r3f-renderer's heat.ts).
    if (typeof envProps.temperature === 'number') kept.temperature = envProps.temperature;
    if (typeof envProps.humidity === 'number') kept.humidity = envProps.humidity;
    if (typeof envProps.clock === 'number') kept.clock = envProps.clock;
    // The planet it is on, where on it and when (ScenePlanet.ts). Its sun is the light, so the scene needs no lamps of
    // its own; `lit` says that it writes its own `ambient_light`, and that is then held.
    const planet = planetOf(envProps);
    if (planet) {
      kept.planet = planet;
      if (envProps.ambient_light !== undefined) kept.lit = true;
    }

    // Environment preset (skybox or preset name)
    const presetName = (envProps.skybox || envProps.preset) as string | undefined;
    if (presetName) {
      const preset = ENVIRONMENT_PRESETS[presetName];
      if (preset) {
        nodes.push(
          this.createNode('Environment', {
            background: true,
            preset: preset.envPreset || presetName,
            ...kept,
          })
        );

        const lighting = preset.lighting as Record<string, Record<string, unknown>> | undefined;
        if (lighting?.ambient) {
          nodes.push(
            this.createNode('ambientLight', {
              color: lighting.ambient.color,
              intensity: lighting.ambient.intensity,
            })
          );
        }
        if (lighting?.directional) {
          const dl = lighting.directional;
          nodes.push(
            this.createNode('directionalLight', {
              color: dl.color,
              intensity: dl.intensity,
              position: dl.position,
              castShadow: dl.shadows !== false,
              'shadow-mapSize': [2048, 2048],
            })
          );
        }
        if (Array.isArray(lighting?.points)) {
          for (const pl of lighting!.points as unknown[] as Record<string, unknown>[]) {
            nodes.push(
              this.createNode('pointLight', {
                color: pl.color,
                intensity: pl.intensity,
                position: pl.position,
                distance: pl.distance,
              })
            );
          }
        }
        const presetMap = preset as Record<string, unknown>;
        if (presetMap.fog) {
          const fogMap = presetMap.fog as Record<string, unknown>;
          nodes.push(
            this.createNode('fog', {
              attach: 'fog',
              color: fogMap.color,
              near: fogMap.near,
              far: fogMap.far,
            })
          );
        }
        if (presetMap.ground) {
          const groundMap = presetMap.ground as Record<string, unknown>;
          nodes.push(
            this.createNode(
              'mesh',
              {
                hsType: 'plane',
                rotation: [-Math.PI / 2, 0, 0],
                position: [0, -0.01, 0],
                receiveShadow: true,
                args: [200, 200],
                color: groundMap.color,
                materialProps: { roughness: 0.8, metalness: 0.0 },
              },
              '__ground'
            )
          );
        }
      } else {
        nodes.push(this.createNode('Environment', { background: true, preset: presetName, ...kept }));
      }
    } else {
      // No skybox or preset: the block still sets the scene's lighting. The
      // .hsplus reading of the same text gives every environment block an
      // Environment node, without an envPreset, and Studio's viewport renders such
      // a node with its default HDRI preset ("studio"), where a tree without one
      // gets the viewport's own fallback ("apartment") instead. Emit the same
      // node, so both readings light the scene the same way.
      nodes.push(this.createNode('Environment', { ...kept }));
    }

    // Explicit ambient_light
    if (envProps.ambient_light !== undefined) {
      nodes.push(
        this.createNode('ambientLight', {
          intensity: typeof envProps.ambient_light === 'number' ? envProps.ambient_light : 0.5,
        })
      );
    }

    // Explicit fog
    const explicitFog = envProps.fog as Record<string, unknown> | undefined;
    if (explicitFog && typeof explicitFog === 'object') {
      nodes.push(
        this.createNode('fog', {
          attach: 'fog',
          color: explicitFog.color || '#cccccc',
          near: explicitFog.near || 10,
          far: explicitFog.far || 100,
        })
      );
    }

    return nodes;
  }

  private compileObjectDecl(
    obj: Record<string, unknown>,
    templateMap?: Map<string, unknown>
  ): R3FNode {
    const props: Record<string, unknown> = {};
    let geometryType = 'cube';
    let sceneMaterialColor: unknown;
    const cuts: Record<string, unknown>[] = [];

    // Expand spread expressions in properties (for HoloComposition format)
    if (obj.properties && Array.isArray(obj.properties)) {
      const expandedProperties: unknown[] = [];
      for (const p of obj.properties) {
        const prop = p as Record<string, unknown>;
        // Handle spread properties: { type: 'spread', target: 'TemplateName' }
        if (prop && prop.type === 'spread') {
          const resolved = this.resolveSpreadArgument(
            (prop.target || prop.argument) as string | undefined,
            {
              templates: templateMap as Map<string, Record<string, unknown>> | undefined,
            }
          );
          if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
            // Convert resolved object to property array format
            for (const [key, value] of Object.entries(resolved)) {
              expandedProperties.push({ key, value });
            }
          } else if (Array.isArray(resolved)) {
            // If it's already a property array
            expandedProperties.push(...resolved);
          }
        } else {
          expandedProperties.push(prop);
        }
      }
      obj.properties = expandedProperties;
    }

    if (obj.properties) {
      for (const p of obj.properties as Array<Record<string, unknown>>) {
        const key = p.key as string;
        const value = p.value;

        if (key === 'geometry' || key === 'mesh') {
          geometryType = value as string;
        } else if (key === 'type') {
          // Special types override geometry determination
          const valStr = value as string;
          if (['text', 'sparkles', 'portal', 'audio'].includes(valStr)) {
            geometryType = valStr;
          } else if (lampKind(valStr)) {
            // Light-type shorthand: type: "directional" (or "directional_light") implies a light
            geometryType = 'light';
            props.lightType = lampKind(valStr);
          } else {
            props[key] = value;
          }
        } else if (key === 'light_type') {
          props.lightType = value;
        } else if (key === 'position' && Array.isArray(value)) {
          props.position = value;
        } else if (key === 'rotation' && Array.isArray(value)) {
          props.rotation = value;
        } else if (key === 'scale') {
          props.scale = Array.isArray(value) ? value : [value, value, value];
        } else if (key === 'color') {
          props.color = value;
        } else if (key === 'src' || key === 'model' || key === 'source') {
          props.src = value;
          geometryType = 'model';
        } else if (key === 'text') {
          props.children = this.resolveValue(value);
          props.text = this.resolveValue(value);
        } else if (key === 'font_size') {
          props.fontSize = value;
        } else if (key === 'material') {
          const currentMaterialProps = (props.materialProps || {}) as Record<string, unknown>;
          // What it is made of, for whoever draws it to work out its weight, bounce, grip and warmth.
          const { material, defaulted } = resolveMaterial((value as { preset?: unknown } | null)?.preset ?? value);
          const { name, density, restitution, friction, youngsModulus, conductivity, specificHeat, melts, boils, burns, rots } = material;
          if (!defaulted) props.madeOf = { name, density, restitution, friction, youngsModulus, conductivity, specificHeat, ...(melts && { melts }), ...(boils && { boils }), ...(burns && { burns }), ...(rots && { rots }) };
          const own = typeof value === 'string' ? this._sceneMaterials.get(value) : undefined;
          if (own) {
            props.materialProps = { ...own, ...currentMaterialProps };
            sceneMaterialColor = own.color;
          } else if (typeof value === 'string' && MATERIAL_PRESETS[value]) {
            props.materialProps = { ...MATERIAL_PRESETS[value], ...currentMaterialProps };
          } else if (typeof value === 'object' && value !== null) {
            const valObj = value as Record<string, unknown>;
            // Handle material objects with a preset key: { preset: "glass", color: "#aaddff" }
            if (
              valObj.preset &&
              typeof valObj.preset === 'string' &&
              MATERIAL_PRESETS[valObj.preset]
            ) {
              const { preset: _, ...rest } = valObj;
              props.materialProps = {
                ...MATERIAL_PRESETS[valObj.preset],
                ...canonicalMaterialKeys(rest),
                ...currentMaterialProps,
              };
            } else {
              props.materialProps = { ...currentMaterialProps, ...canonicalMaterialKeys(valObj) };
            }
          }
        } else if (key === 'roughness' || key === 'metalness' || key === 'metallic') {
          const mProps = (props.materialProps || {}) as Record<string, unknown>;
          mProps[key === 'metallic' ? 'metalness' : key] = value;
          props.materialProps = mProps;
        } else if (key === 'opacity') {
          const mProps = (props.materialProps || {}) as Record<string, unknown>;
          mProps.opacity = value;
          mProps.transparent = (value as number) < 1;
          props.materialProps = mProps;
        } else if (key === 'emissive') {
          props.materialProps = {
            ...((props.materialProps || {}) as Record<string, unknown>),
            emissive: value,
          };
        } else if (key === 'emissiveIntensity' || key === 'emissive_intensity') {
          props.materialProps = {
            ...((props.materialProps || {}) as Record<string, unknown>),
            emissiveIntensity: value,
          };
        } else if (key === 'size') {
          if (Array.isArray(value)) {
            props.args = value;
          }
          props.size = value;
        } else if (key === 'radius') {
          props.size = (value as number) * 2;
        } else if (key === 'intensity') {
          props.intensity = value;
        } else if (key === 'cast_shadow' || key === 'castShadow') {
          props.castShadow = value;
        } else if (key === 'receiveShadow' || key === 'receive_shadow') {
          props.receiveShadow = value;
        } else if (key === 'visible') {
          props[key] = value;
        } else if (key === 'maturity') {
          // Explicit asset maturity override: maturity: "draft" | "mesh" | "final"
          props.maturityOverride = value;
        } else if (key === 'promoteUrl' || key === 'promote_url') {
          // GLTF URL for draft→mesh promotion
          props.promoteUrl = value;
        } else if (key === 'cut' && value && typeof value === 'object' && !Array.isArray(value)) {
          cuts.push(this.resolveValue(value) as Record<string, unknown>);
        } else if (key === 'collisionShape' || key === 'collision_shape') {
          // Explicit collision proxy shape override
          props.collisionShape = value;
        } else {
          props[key] = this.resolveValue(value);
        }
      }
    }

    // A thing's own colour wins over the colour of a material the scene names.
    if (sceneMaterialColor !== undefined && props.color !== undefined) {
      const look = props.materialProps as Record<string, unknown>;
      if (look.color === sceneMaterialColor) delete look.color;
    }

    // Apply traits from .holo format
    if (obj.traits && Array.isArray(obj.traits)) {
      // Unify physics traits using ProvenanceSemiring for commutative merging
      const semiring = new ProvenanceSemiring();
      const physicsApplications = obj.traits
        .filter((t: Record<string, unknown>) => t.name === 'physics' || t.name === 'collidable')
        .map((t: Record<string, unknown>) => {
          let baseConfig = (t.config as Record<string, unknown>) || {};
          // collidable implies type='fixed' unless overridden; physics implies type='dynamic'
          if (t.name === 'collidable' && !baseConfig.type)
            baseConfig = { ...baseConfig, type: 'fixed' };
          if (t.name === 'physics' && !baseConfig.type)
            baseConfig = { ...baseConfig, type: 'dynamic' };
          return {
            name: t.name as string,
            config: baseConfig,
            context: (obj.provenance as { context?: ProvenanceContext } | undefined)?.context,
          };
        });

      if (physicsApplications.length > 0) {
        const { config: mergedPhysics } = semiring.add(physicsApplications);
        props.rigidBody = { ...mergedPhysics };
        props.collider = { type: 'auto' };

        // Inherit legacy shadow toggles if the resolved type is fixed
        if ((props.rigidBody as Record<string, unknown>)?.type === 'fixed') {
          props.castShadow = true;
          props.receiveShadow = true;
        }
      }

      for (const trait of obj.traits) {
        const name = trait.name;
        if (name === 'physics' || name === 'collidable') {
          continue; // Handled comprehensively by ProvenanceSemiring above
        } else if (name === 'grabbable') {
          props.castShadow = true;
          props.grabbable = trait.config || true;
          if (!props.rigidBody) props.rigidBody = { type: 'dynamic' };
          if (!props.collider) props.collider = { type: 'auto' };
        } else if (name === 'hoverable') {
          props.hoverable = trait.config || true;
        } else if (name === 'animated') {
          props.animated = trait.config || true;
        } else if (name === 'positional' || name === 'spatial_audio') {
          props.spatial = true;
        } else if (name === 'gem_resonance') {
          props.gemResonance = gemResonanceConfig(trait.config);
          props.spatial = true;
        } else if (name === 'shadow') {
          props.castShadow = true;
          if (trait.config?.mapSize)
            props['shadow-mapSize'] = [trait.config.mapSize, trait.config.mapSize];
        } else if (name === 'material') {
          const presetName = trait.config?.preset;
          if (presetName && typeof presetName === 'string' && MATERIAL_PRESETS[presetName]) {
            const { preset: _, ...rest } = trait.config;
            props.materialProps = {
              ...MATERIAL_PRESETS[presetName],
              ...canonicalMaterialKeys(rest),
              ...(props.materialProps as Record<string, unknown>),
            };
          } else {
            props.materialProps = {
              ...(props.materialProps as Record<string, unknown>),
              ...canonicalMaterialKeys((trait.config ?? {}) as Record<string, unknown>),
            };
          }
        } else if (name === 'networked') {
          props.networked = trait.config || true;
        } else if (name === 'moldable') {
          props.moldable = trait.config || true;
        } else if (name === 'stretchable') {
          props.stretchable = trait.config || true;
        } else if (name === 'bloom') {
          props.bloom = trait.config || { intensity: 1.0 };
        } else if (name === 'portal') {
          props.portal = trait.config || true;
        } else if (name === 'attach') {
          props.attach = trait.config || true;
        } else if (name === 'orbit') {
          props.orbit = trait.config || true;
        } else if (name === 'look_at') {
          props.lookAtTarget = trait.config || true;
        } else if (name === 'follow') {
          props.follow = trait.config || true;
        }
        // ── Environment Understanding ─────────────────────────────
        else if (name === 'plane_detection') {
          props.planeDetection = trait.config || { mode: 'all' };
        } else if (name === 'mesh_detection') {
          props.meshDetection = trait.config || { classification: true };
        } else if (name === 'anchor') {
          props.anchor = trait.config || { type: 'spatial' };
        } else if (name === 'persistent_anchor') {
          props.persistentAnchor = trait.config || { storage: 'local' };
        } else if (name === 'shared_anchor') {
          props.sharedAnchor = trait.config || { authority: 'creator' };
        } else if (name === 'occlusion') {
          props.occlusionMode = trait.config?.mode || 'environment';
          props.occlusion = trait.config || true;
        } else if (name === 'light_estimation') {
          props.lightEstimation = trait.config || { auto_apply: true };
        } else if (name === 'geospatial') {
          props.geospatial = trait.config || true;
        }
        // ── Gaussian Splatting & Volumetric ───────────────────────
        else if (name === 'gaussian_splat') {
          props.gaussianSplat = trait.config || true;
        } else if (name === 'nerf') {
          props.nerf = trait.config || true;
        } else if (name === 'volumetric_video') {
          props.volumetricVideo = trait.config || true;
        } else if (name === 'point_cloud') {
          props.pointCloud = trait.config || true;
        } else if (name === 'photogrammetry') {
          props.photogrammetry = trait.config || true;
        } else if (name === 'web_surface') {
          props.webSurface = trait.config || true;
        }
        // ── Physics Expansion ─────────────────────────────────────
        else if (name === 'cloth') {
          props.cloth = trait.config || { stiffness: 0.8 };
          if (!props.rigidBody) props.rigidBody = { type: 'dynamic' };
        } else if (name === 'fluid') {
          props.fluid = trait.config || { viscosity: 0.01 };
          props.__gapsComponents = props.__gapsComponents || [];
          (props.__gapsComponents as string[]).push('FluidRenderer');
        } else if (name === 'soft_body') {
          props.softBody = trait.config || { elasticity: 0.5 };
          if (!props.rigidBody) props.rigidBody = { type: 'dynamic' };
        } else if (name === 'rope') {
          props.rope = trait.config || { segments: 20 };
        } else if (name === 'chain') {
          props.chain = trait.config || { link_count: 20 };
        } else if (name === 'wind') {
          props.wind = trait.config || { strength: 5.0 };
        } else if (name === 'buoyancy') {
          props.buoyancy = trait.config || { water_level: 0 };
        } else if (name === 'destruction') {
          props.destruction = trait.config || { health: 100 };
          if (!props.rigidBody) props.rigidBody = { type: 'dynamic' };
          if (!props.collider) props.collider = { type: 'auto' };
        }
        // ── GAPS Physics Expansion (Phase 2-4) ───────────────────
        else if (name === 'soft_body_pro') {
          props.softBodyPro = trait.config || { tear_threshold: 0.5 };
          if (!props.rigidBody) props.rigidBody = { type: 'dynamic' };
        } else if (name === 'crowd_sim') {
          props.crowdSim = trait.config || { max_agents: 1000 };
        } else if (name === 'deformable_terrain') {
          props.deformableTerrain = trait.config || { resolution: 256 };
        } else if (name === 'volumetric_clouds') {
          props.volumetricClouds = trait.config || { coverage: 0.5 };
          // Emit CloudRenderer as sibling for weather visuals
          props.__gapsComponents = props.__gapsComponents || [];
          (props.__gapsComponents as string[]).push('CloudRenderer');
        } else if (name === 'god_rays') {
          props.godRays = trait.config || { intensity: 1.0 };
          props.__gapsComponents = props.__gapsComponents || [];
          (props.__gapsComponents as string[]).push('GodRaysEffect');
        }
        // ── GAPS Multiplayer & Social ────────────────────────────
        else if (name === 'spatial_voice') {
          props.spatialVoice = trait.config || { max_distance: 30 };
          props.spatial = true;
        } else if (name === 'ai_companion') {
          props.aiCompanion = trait.config || { personality: 'friendly' };
        } else if (name === 'moderation') {
          props.moderation = trait.config || { sensitivity: 'medium' };
        } else if (name === 'anti_grief') {
          props.antiGrief = trait.config || { detection_window: 30 };
        } else if (name === 'world_state') {
          props.worldState = trait.config || { sync_rate: 10 };
        } else if (name === 'token_gated') {
          props.tokenGated = trait.config || { token_contract: '', min_balance: 1 };
        }
        // ── Advanced Spatial Audio ────────────────────────────────
        else if (name === 'ambisonics') {
          props.ambisonics = trait.config || { order: 1 };
          props.spatial = true;
        } else if (name === 'hrtf') {
          props.hrtf = trait.config || true;
          props.spatial = true;
        } else if (name === 'reverb_zone') {
          props.reverbZone = trait.config || { preset: 'room' };
        } else if (name === 'audio_occlusion') {
          props.audioOcclusion = trait.config || true;
        } else if (name === 'audio_portal') {
          props.audioPortal = trait.config || true;
        } else if (name === 'head_tracked_audio') {
          props.headTrackedAudio = trait.config || true;
          props.spatial = true;
        }
        // ── Accessibility ─────────────────────────────────────────
        else if (name === 'accessible') {
          props.accessible = trait.config || { role: 'generic' };
        } else if (name === 'alt_text') {
          props.altText = trait.config?.text || '';
        } else if (name === 'magnifiable') {
          props.magnifiable = trait.config || { max_scale: 3.0 };
        } else if (name === 'high_contrast') {
          props.highContrast = trait.config || { mode: 'outline' };
        } else if (name === 'perceptual_color') {
          props.perceptualColor = trait.config || true;
        } else if (name === 'motion_reduced') {
          props.motionReduced = trait.config || true;
          if (props.animated) props.animated = false;
        }
        // ── WebGPU Compute ────────────────────────────────────────
        else if (name === 'compute') {
          props.compute = trait.config || true;
        } else if (name === 'gpu_particle') {
          props.gpuParticle = trait.config || { count: 10000 };
        } else if (isVfxParticleTraitName(name)) {
          const particleConfig = {
            effect: vfxParticleEffect(name),
            ...(trait.config || {}),
          };
          const gpuParticles = (props.gpuParticles as Record<string, unknown>[] | undefined) ?? [];
          props.gpuParticles = [...gpuParticles, particleConfig];
          if (!props.gpuParticle) props.gpuParticle = particleConfig;
        } else if (name === 'gpu_physics') {
          props.gpuPhysics = trait.config || true;
        }
        // ── Digital Twin & IoT ────────────────────────────────────
        else if (name === 'digital_twin') {
          props.digitalTwin = trait.config || true;
        } else if (name === 'sensor') {
          props.sensor = trait.config || true;
        } else if (name === 'data_binding') {
          props.dataBinding = trait.config || true;
        }
        // ── Autonomous Agents ─────────────────────────────────────
        else if (name === 'behavior_tree') {
          props.behaviorTree = trait.config || true;
        } else if (name === 'llm_agent') {
          props.llmAgent = trait.config || true;
        } else if (name === 'neural_link') {
          props.neuralLink = trait.config || { model: 'brittney-v4.gguf', temperature: 0.7 };
        } else if (name === 'perception') {
          props.perception = trait.config || { sight_range: 20 };
        } else if (name === 'patrol') {
          props.patrol = trait.config || true;
        }
        // ── Co-Presence ───────────────────────────────────────────
        else if (name === 'co_located') {
          props.coLocated = trait.config || true;
        } else if (name === 'shared_world') {
          props.sharedWorld = trait.config || true;
        } else if (name === 'voice_proximity') {
          props.voiceProximity = trait.config || { max_distance: 20 };
          props.spatial = true;
        }
        // ── V43 AI/XR Traits ─────────────────────────────────────
        else if (name === 'spatial_persona') {
          props.spatialPersona = trait.config || { style: 'realistic' };
        } else if (name === 'shareplay') {
          props.sharePlay = trait.config || { activity_type: 'custom' };
        } else if (name === 'object_tracking') {
          props.objectTracking = trait.config || true;
        } else if (name === 'scene_reconstruction') {
          props.sceneReconstruction = trait.config || { mode: 'mesh' };
        } else if (name === 'eye_tracked') {
          props.eyeTracked = true;
        } else if (name === 'eye_hand_fusion') {
          props.eyeHandFusion = true;
        } else if (name === 'controlnet') {
          props.controlNet = trait.config || { model: 'canny' };
        } else if (name === 'ai_texture_gen') {
          props.aiTextureGen = trait.config || { style: 'photorealistic' };
        } else if (name === 'diffusion_realtime') {
          props.diffusionRealtime = trait.config || { backend: 'cuda' };
        } else if (name === 'ai_upscaling') {
          props.aiUpscaling = trait.config || { factor: 2 };
        } else if (name === 'ai_inpainting') {
          props.aiInpainting = trait.config || true;
        } else if (name === 'neural_forge') {
          props.neuralForge = trait.config || true;
        } else if (name === 'embedding_search') {
          props.embeddingSearch = trait.config || { dimensions: 1536 };
        } else if (name === 'ai_npc_brain') {
          props.aiNpcBrain = trait.config || { model: 'llm' };
        } else if (name === 'vector_db') {
          props.vectorDb = trait.config || true;
        } else if (name === 'vision' || name === 'ai_vision') {
          props.vision = trait.config || { task: 'detection' };
        } else if (name === 'spatial_awareness') {
          props.spatialAwareness = trait.config || true;
        } else if (name === 'neural_animation') {
          props.neuralAnimation = trait.config || { style: 'motion_matching' };
        }
        // ── Draft Pipeline ────────────────────────────────────────
        else if (name === 'draft') {
          props.draftMode = true;
          props.draftShape = trait.config?.shape || 'box';
          props.draftColor = trait.config?.color || '#88aaff';
          props.draftOpacity = trait.config?.opacity ?? 1.0;
          props.draftWireframe = trait.config?.wireframe || false;
          if (trait.config?.collision !== false) {
            if (!props.rigidBody) props.rigidBody = { type: 'fixed' };
            if (!props.collider) props.collider = { type: 'auto' };
          }
        }
        // ── I.007 closure: compile the petal material from .holo data ──
        else if (name === 'botanical_lotus') {
          this.emitCompiledLotusMaterial(props, (trait.config as Record<string, unknown>) || {});
        }
        // ── C2 Fix: Fallthrough with analysis ──────────────────────
        // Previously this was "faithful" — accepted everything without
        // checking, dual to gossip's permissiveness. Now we emit but
        // also record what was unrecognized for diagnostics.
        else {
          props[name] = trait.config || true;
          // Track unrecognized traits for faithfulness analysis
          if (!props.__unrecognizedTraits) {
            props.__unrecognizedTraits = [];
          }
          (props.__unrecognizedTraits as string[]).push(name);
        }
      }
    }

    // ── Batch composition: apply multi-trait visual rules ────────────
    // Uses TraitCompositor for layer-ordered merge with suppression,
    // requirement, additive, and multi-trait merge rules. The preset look fills in only
    // what the scene left out (scene-ir-trait-presets.test.ts).
    if (obj.traits && Array.isArray(obj.traits)) {
      const traits = obj.traits as Array<Record<string, unknown>>;
      const traitNames = traits.map((t: Record<string, unknown>) => t.name as string);
      const compositor = new TraitCompositor();
      const composedMaterial = compositor.compose(traitNames);
      // A box with walls of its own is hollow for real, not a solid one you can see into.
      if (hasWalls(geometryType, props.hollow)) {
        delete composedMaterial.transparent;
        delete composedMaterial.opacity;
      }
      if (Object.keys(composedMaterial).length > 0) {
        props.materialProps = fillTraitPresetLook(
          props,
          composedMaterial as Record<string, unknown>,
          traits
        );
      }
    }

    const perceptualTrait = Array.isArray(obj.traits)
      ? obj.traits.find((trait: Record<string, unknown>) => trait.name === 'perceptual_color')
      : undefined;
    const perceptualTraitConfig = perceptualTrait
      ? perceptualTrait.config && typeof perceptualTrait.config === 'object'
        ? (perceptualTrait.config as Record<string, unknown>)
        : {}
      : undefined;
    this.applyPerceptualColorProps(
      props,
      perceptualTraitConfig,
      this.isScientificColorNode(geometryType, props)
    );

    // Determine node type
    let type: string;
    if (geometryType === 'model' && props.src) {
      type = 'gltfModel';
    } else if (geometryType === 'light') {
      const lightType = props.lightType || props.type || 'directional';
      const lightMapping: Record<string, string> = {
        directional: 'directionalLight',
        point: 'pointLight',
        spot: 'spotLight',
        hemisphere: 'hemisphereLight',
        ambient: 'ambientLight',
        area: 'rectAreaLight',
      };
      type = lightMapping[lightType as string] || 'directionalLight';
      delete props.lightType;
      // The same as in a light block: any spelling, and sun and spot lamps cast unless told not to.
      const said = LAMP_SHADOW.find((word) => props[word] !== undefined);
      const casts = said ? props[said] : type === 'directionalLight' || type === 'spotLight';
      for (const word of LAMP_SHADOW) delete props[word];
      if (said || casts) props.castShadow = casts;
    } else if (geometryType === 'text') {
      type = 'Text';
    } else if (geometryType === 'sparkles') {
      type = 'Sparkles';
    } else if (geometryType === 'portal') {
      type = 'Portal';
    } else if (
      geometryType === 'gaussian_splat' ||
      geometryType === 'splat' ||
      props.gaussianSplat !== undefined
    ) {
      // Gaussian-splat nodes render via R3FNodeRenderer's dedicated `case 'splat'`
      // (GaussianSplatViewer), not the generic mesh geometry path. Both the
      // `geometry: gaussian_splat` declaration and the `@gaussian_splat` trait reach here.
      type = 'splat';
    } else {
      type = 'mesh';
      props.hsType = geometryType;
      if (onlyHolds(obj)) props.holds = true;
      // What it is made with is not here: a gap, which the reader names, and not a box.
      else if (obj.template && !templateMap?.has(obj.template as string) && !saysItsLook(obj)) props.visible = false;
      else if (obj.notAPartOf) Object.assign(props, { visible: false, notAPartOf: obj.notAPartOf });
      else if (drawsNothing(obj)) props.visible = false;
      if (!props.args) {
        const size = typeof props.size === 'number' ? props.size : 1;
        props.args = this.getGeometryArgs(geometryType, { size });
      }
    }

    const r3fNode = this.createNode(type, props, obj.name as string | undefined);

    const { whenThen, leftOut } = readSceneReactions(obj.keptHandlers as HoloEventHandler[] | undefined, this._behavior?.actions);
    if (this._behavior) bindState(r3fNode, obj.state as HoloState | undefined, this._behavior.state);
    if (whenThen.length) r3fNode.whenThen = whenThen;
    if (leftOut.length) r3fNode.whenThenLeftOut = [...new Set(leftOut)];
    const remembers = this._behavior ? undefined : readMemories(obj.state as HoloState | undefined);
    if (remembers) r3fNode.remembers = remembers;

    this.addAnimations(r3fNode, obj, templateMap?.get(obj.template as string));

    if (cuts.length) {
      const made = readCuts(geometryType, props, cuts);
      if (made.cuts.length) props.cut = made.cuts;
      if (made.left) r3fNode.cutLeftOut = made.left;
    }

    // Set asset maturity from @draft trait or explicit maturity property
    if (props.draftMode) {
      r3fNode.assetMaturity = 'draft';
    } else if (props.maturityOverride) {
      const m = props.maturityOverride;
      if (m === 'draft' || m === 'mesh' || m === 'final') {
        r3fNode.assetMaturity = m;
      }
    }
    delete props.maturityOverride;

    if (obj.children && Array.isArray(obj.children)) {
      for (const child of obj.children) {
        r3fNode.children!.push(this.compileObjectDecl({ ...(child as Record<string, unknown>) }, templateMap));
      }
    }

    // ── GAPS: inject renderer components for physics/weather traits ──
    if (props.__gapsComponents && Array.isArray(props.__gapsComponents)) {
      for (const componentType of props.__gapsComponents as string[]) {
        const componentProps: Record<string, unknown> = {};

        if (componentType === 'CloudRenderer' && props.volumetricClouds) {
          const vc = props.volumetricClouds as Record<string, unknown>;
          componentProps.coverage = vc.coverage ?? 0.5;
          componentProps.altitude = vc.altitude ?? 500;
          componentProps.windOffset = vc.wind ?? [0, 0, 0];
          componentProps.layers = vc.layers ?? 3;
        } else if (componentType === 'GodRaysEffect' && props.godRays) {
          const gr = props.godRays as Record<string, unknown>;
          componentProps.intensity = gr.intensity ?? 1.0;
          componentProps.decay = gr.decay ?? 0.96;
          componentProps.lightColor = gr.color ?? '#fffde7';
        } else if (componentType === 'FluidRenderer' && props.fluid) {
          const fl = props.fluid as Record<string, unknown>;
          componentProps.color = fl.color ?? '#1a6fc4';
          componentProps.particleSize = fl.particle_radius ?? 0.02;
          componentProps.renderMode = fl.render_mode ?? 'points';
        }

        r3fNode.children!.push(
          this.createNode(componentType, componentProps, `${obj.name}-${componentType}`)
        );
      }
      delete props.__gapsComponents;
    }

    return r3fNode;
  }

  /**
   * Compile a SystemNode into an R3FNode.
   *
   * Systems are logical containers with state, actions, lifecycle hooks,
   * and optionally child objects/UI. In the R3F tree, a system compiles
   * to a group node annotated with its rich metadata (state, actions,
   * hooks) so the runtime/renderer can wire up behavior.
   */
  private compileSystemNode(
    node: Record<string, unknown>,
    templateMap?: Map<string, unknown>
  ): R3FNode {
    const props: Record<string, unknown> = {};

    // Preserve system metadata for runtime
    if (node.state) {
      props.systemState = node.state;
    }
    if (node.actions) {
      props.systemActions = node.actions;
    }
    if (node.hooks) {
      props.systemHooks = node.hooks;
    }

    // Copy regular properties
    if (node.properties && typeof node.properties === 'object') {
      for (const [key, value] of Object.entries(node.properties as Record<string, unknown>)) {
        props[key] = value;
      }
    }

    const r3fNode = this.createNode('System', props, (node.id || node.name) as string | undefined);
    if (node.directives) {
      r3fNode.directives = node.directives as HSPlusDirective[];
    }

    // Add trait directives
    if (node.directives) {
      for (const d of node.directives as HSPlusDirective[]) {
        if (d.type === 'trait') {
          r3fNode.traits?.set(d.name, d.config || {});
        }
      }
    }

    // Compile nested children (objects, templates, etc.)
    if (node.children && Array.isArray(node.children)) {
      for (const child of node.children) {
        r3fNode.children!.push(this.compileChildNode(child, templateMap));
      }
    }

    // Compile embedded UI nodes as children
    if (node.ui && Array.isArray(node.ui)) {
      for (const uiNode of node.ui) {
        r3fNode.children!.push(this.compileNode(uiNode));
      }
    }

    return r3fNode;
  }

  /**
   * Compile a ComponentNode into an R3FNode.
   *
   * Components are UI-focused containers with props, state, actions,
   * and render/UI blocks. They compile to a group node annotated with
   * component metadata for the runtime.
   */
  private compileComponentNode(
    node: Record<string, unknown>,
    templateMap?: Map<string, unknown>
  ): R3FNode {
    const props: Record<string, unknown> = {};

    // Preserve component metadata for runtime
    if (node.props) {
      props.componentProps = node.props;
    }
    if (node.state) {
      props.componentState = node.state;
    }
    if (node.actions) {
      props.componentActions = node.actions;
    }
    if (node.hooks) {
      props.componentHooks = node.hooks;
    }

    // Copy regular properties
    if (node.properties && typeof node.properties === 'object') {
      for (const [key, value] of Object.entries(node.properties as Record<string, unknown>)) {
        props[key] = value;
      }
    }

    const r3fNode = this.createNode(
      'Component',
      props,
      (node.id || node.name) as string | undefined
    );
    if (node.directives) {
      r3fNode.directives = node.directives as HSPlusDirective[];
    }

    // Add trait directives
    if (node.directives) {
      for (const d of node.directives as HSPlusDirective[]) {
        if (d.type === 'trait') {
          r3fNode.traits?.set(d.name, d.config || {});
        }
      }
    }

    // Compile nested children
    if (node.children && Array.isArray(node.children)) {
      for (const child of node.children) {
        r3fNode.children!.push(this.compileChildNode(child, templateMap));
      }
    }

    // Compile embedded UI nodes as children
    if (node.ui && Array.isArray(node.ui)) {
      for (const uiNode of node.ui) {
        r3fNode.children!.push(this.compileNode(uiNode));
      }
    }

    return r3fNode;
  }

  /**
   * Dispatch a child node to the appropriate compile method based on its type.
   * Used by compileSystemNode, compileComponentNode, and compileComposition
   * when processing the parser's children array.
   */
  private compileChildNode(
    child: Record<string, unknown>,
    templateMap?: Map<string, unknown>
  ): R3FNode {
    switch (child.type) {
      case 'system':
        return this.compileSystemNode(child, templateMap);
      case 'component':
        return this.compileComponentNode(child, templateMap);
      case 'object':
        return this.compileObjectDecl(child, templateMap);
      case 'template':
        // Templates are type definitions, not visual elements.
        // Compile as a group containing their children, and add
        // to the templateMap for object declarations to reference.
        if (templateMap && typeof child.name === 'string') {
          templateMap.set(child.name, child);
        }
        return this.compileTemplateNode(child, templateMap);
      case 'spatial_group':
        return this.compileSpatialGroup(child, templateMap);
      default:
        // Use a dirty cast since the base format interfaces differ from the custom ASTNode
        return this.compileNode(child as unknown as ASTNode);
    }
  }

  /**
   * Compile a template node. Templates define reusable types.
   * In the R3F tree, they compile to an empty group (they're not
   * rendered directly — objects "using" them inherit their properties).
   */
  private compileTemplateNode(
    node: Record<string, unknown>,
    _templateMap?: Map<string, unknown>
  ): R3FNode {
    const props: Record<string, unknown> = {};

    // Preserve template metadata
    if (node.state || (node.properties as Record<string, unknown>)?.state) {
      props.templateState = node.state || (node.properties as Record<string, unknown>)?.state;
    }
    if (node.properties) {
      for (const [key, value] of Object.entries(node.properties)) {
        if (key !== 'state') {
          props[key] = value;
        }
      }
    }

    return this.createNode('Template', props, node.name as string | undefined);
  }

  /** Puts on a thing the animations it has (SceneAnimation.ts), and the names of those it cannot play. */
  private addAnimations(node: R3FNode, said: Record<string, unknown>, template?: unknown): void {
    const left: string[] = [];
    const animations = readSceneAnimations(said, template as Record<string, unknown>, (name) =>
      left.push(name)
    ).filter(({ name, tracks }) => {
      const can = tracks.every(({ property }) => canAnimate(node.type, property));
      if (!can) left.push(name);
      return can;
    });
    // `@animated(animation: "spin")` is `animate: "spin"`, unless the thing says that itself.
    const { animated } = node.props;
    const settings = animated && typeof animated === 'object' ? Object.keys(animated) : [];
    const word = animatedWord(animated);
    if (word && node.props.animate === undefined)
      for (const [key, value] of Object.entries(word)) if (value !== undefined) node.props[key] = value;
    const moves = node.props.animate !== undefined || animations.length > 0;
    if (settings.length && !word && !moves && !left.length) left.push('@animated');
    if (animations.length) node.animations = animations;
    if (left.length) node.animationsLeftOut = [...new Set(left)];
  }

  private compileSpatialGroup(
    group: Record<string, unknown>,
    templateMap?: Map<string, unknown>
  ): R3FNode {
    const props: Record<string, unknown> = {};
    // `stagger N`: ripple each direct child's animation start by index*N (the
    // anime.js stagger effect, native). Driver-units (matches __animatedTransform
    // edge0/edge1). Forwarded onto the group node so it survives to the renderer,
    // and applied to children below. 0 / non-numeric ⇒ no stagger.
    let staggerStep = 0;
    if (group.properties) {
      for (const prop of group.properties as Array<Record<string, unknown>>) {
        if (prop.key === 'position') props.position = prop.value;
        else if (prop.key === 'rotation') props.rotation = prop.value;
        else if (prop.key === 'scale')
          props.scale = Array.isArray(prop.value)
            ? prop.value
            : [prop.value, prop.value, prop.value];
        // A group can move as a whole (SceneMotion.ts), like a single object.
        else if (
          prop.key === 'animate' ||
          prop.key === 'animSpeed' ||
          prop.key === 'animAmplitude'
        )
          props[prop.key] = this.resolveValue(prop.value);
        else if (prop.key === 'stagger') {
          const n = Number(prop.value);
          if (Number.isFinite(n)) {
            staggerStep = n;
            props.stagger = n;
          }
        }
      }
    }

    const node = this.createNode('group', props, group.name as string | undefined);
    this.addAnimations(node, { properties: group.properties });

    if (group.objects) {
      for (const obj of group.objects as Array<Record<string, unknown>>)
        node.children!.push(this.compileObjectDecl(obj, templateMap));
    }
    if (group.groups) {
      for (const sub of group.groups as Array<Record<string, unknown>>)
        node.children!.push(this.compileSpatialGroup(sub, templateMap));
    }

    // Ripple animated direct children in declaration order. Static children
    // (no __animatedTransform) are untouched, and nested groups carry their own
    // stagger via their own compile pass, so offsets never compound across levels.
    if (staggerStep && node.children) {
      // Give bare @animated children a default entrance channel so the stagger
      // has something to ripple (closes the stagger-on-@animated gap), then
      // offset each by index*step.
      const entranceTarget = `entrance_${String(group.name ?? 'group').replace(
        /[^a-zA-Z0-9_]/g,
        '_'
      )}`;
      const synthesized = synthesizeEntranceChannels(
        node.children as unknown as StaggerableNode[],
        entranceTarget
      );
      applyStaggerToChildren(node.children as unknown as StaggerableNode[], staggerStep);
      // Drive the synthesized entrances: a hidden Timeline ramps the target 0→1,
      // played by the existing <TimelineDriver>, so the staggered @animated
      // children scale in without an author-supplied timeline.
      if (synthesized > 0) {
        node.children.push(this.buildEntranceDriver(entranceTarget));
      }
    }

    return node;
  }

  /**
   * Build a hidden `Timeline` node that ramps `target` 0→1, played by the
   * existing `<TimelineDriver>`, so the synthesized `@animated` entrance channels
   * in a staggered group animate with no author-supplied timeline. (S3)
   */
  private buildEntranceDriver(target: string): R3FNode {
    const driver = this.createNode('Timeline', { autoplay: true, loop: false });
    driver.children = [
      this.createNode('TimelineEntry', {
        time: 0,
        actionKind: 'animate',
        target,
        properties: { value: 0 },
      }),
      this.createNode('TimelineEntry', {
        time: 1,
        actionKind: 'animate',
        target,
        properties: { value: 1 },
      }),
    ];
    return driver;
  }

  private compileTimelineBlock(timeline: Record<string, unknown>): R3FNode {
    const entries: R3FNode[] = [];
    if (timeline.entries) {
      for (const entry of timeline.entries as Array<Record<string, unknown>>) {
        const action = entry.action as Record<string, unknown>;
        const entryProps: Record<string, unknown> = { time: entry.time, actionKind: action.kind };
        if (action.kind === 'animate') {
          entryProps.target = action.target;
          entryProps.properties = action.properties;
        } else if (action.kind === 'emit') {
          entryProps.event = action.event;
          if (action.data !== undefined) entryProps.data = action.data;
        } else if (action.kind === 'call') {
          entryProps.method = action.method;
          if (action.args) entryProps.args = action.args;
        }
        entries.push(this.createNode('TimelineEntry', entryProps));
      }
    }
    const safeName = timeline.name ? escapeStringValue(timeline.name as string, 'JSX') : undefined;
    const timelineNode = this.createNode(
      'Timeline',
      { autoplay: timeline.autoplay, loop: timeline.loop },
      safeName
    );
    timelineNode.children = entries;
    return timelineNode;
  }

  /**
   * Compile a `.hsplus` keyframe-track timeline (HoloScriptPlusParser shape:
   * `{ type:'timeline', children:[{ type:'track', target, keyframes:[{time,value,easing}] }] }`,
   * the Theatre.js harvest grammar) into the SAME `Timeline` + `TimelineEntry`
   * R3F shape the existing `<TimelineDriver>` already plays — one `TimelineEntry`
   * per keyframe, grouped by the track's target. The per-keyframe `easing` is
   * carried onto the entry so the driver can honor it (driver-side application is
   * the S4b slice; today the driver tweens with smoothstep). End-to-end: a
   * keyframe-track timeline now DRIVES `__animatedTransform` consumers.
   */
  private compileHsplusTimelineNode(node: Record<string, unknown>): R3FNode {
    const entries: R3FNode[] = [];
    const children = (node.children as Array<Record<string, unknown>>) || [];
    for (const track of children) {
      if (track.type !== 'track') continue;
      const target = track.target as string;
      const keyframes = (track.keyframes as Array<Record<string, unknown>>) || [];
      for (const kf of keyframes) {
        const entryProps: Record<string, unknown> = {
          time: Number(kf.time),
          actionKind: 'animate',
          target,
          properties: { value: this.resolveKeyframeValue(kf.value) },
        };
        if (typeof kf.easing === 'string') entryProps.easing = kf.easing;
        entries.push(this.createNode('TimelineEntry', entryProps));
      }
    }
    const props = (node.properties as Record<string, unknown>) || {};
    const safeName = node.name ? escapeStringValue(node.name as string, 'JSX') : undefined;
    const timelineNode = this.createNode(
      'Timeline',
      { autoplay: props.autoplay, loop: props.loop },
      safeName
    );
    timelineNode.children = entries;
    return timelineNode;
  }

  /** Resolve a keyframe value (a HoloScriptPlusParser `parseValue` result) to a
   *  number — a bare number, a `{ value }` literal wrapper, or a coercible. */
  private resolveKeyframeValue(v: unknown): number {
    if (typeof v === 'number') return v;
    if (v && typeof v === 'object' && 'value' in (v as Record<string, unknown>)) {
      const n = Number((v as Record<string, unknown>).value);
      return Number.isFinite(n) ? n : 0;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }

  private compileAudioBlock(audio: Record<string, unknown>): R3FNode {
    const props: Record<string, unknown> = {};
    if (audio.properties) {
      for (const prop of audio.properties as Array<Record<string, unknown>>) {
        if (prop.key === 'src' || prop.key === 'source') {
          props.src = prop.value;
        } else if (prop.key === 'rolloff') {
          props.rolloffFactor = prop.value;
        } else {
          props[prop.key as string] = prop.value;
        }
      }
    }
    const safeName = audio.name ? escapeStringValue(audio.name as string, 'JSX') : undefined;
    return this.createNode('Audio', props, safeName);
  }

  private compileZoneBlock(zone: Record<string, unknown>): R3FNode {
    const props: Record<string, unknown> = {};
    if (zone.properties) {
      for (const prop of zone.properties as Array<Record<string, unknown>>) {
        props[prop.key as string] = prop.value;
      }
    }
    // Attach handlers as props
    if (zone.handlers && (zone.handlers as Array<Record<string, unknown>>).length > 0) {
      props.handlers = (zone.handlers as Array<Record<string, unknown>>).map(
        (h: Record<string, unknown>) => ({
          event: h.event,
          parameters: h.parameters,
          body: h.body,
        })
      );
    }
    const safeName = zone.name ? escapeStringValue(zone.name as string, 'JSX') : undefined;
    return this.createNode('Zone', props, safeName);
  }

  private compileUIBlock(ui: Record<string, unknown>): R3FNode {
    const children: R3FNode[] = [];
    if (ui.elements) {
      for (const el of ui.elements as Array<Record<string, unknown>>) {
        const elProps: Record<string, unknown> = {};
        if (el.properties) {
          for (const prop of el.properties as Array<Record<string, unknown>>) {
            if (prop.key === 'font_size') {
              elProps.fontSize = prop.value;
            } else {
              elProps[prop.key as string] = this.resolveValue(prop.value);
            }
          }
        }
        const safeElName = el.name ? escapeStringValue(el.name as string, 'JSX') : undefined;
        children.push(this.createNode('UIElement', elProps, safeElName));
      }
    }
    const uiNode = this.createNode('UI', {}, '__ui');
    uiNode.children = children;
    return uiNode;
  }

  private compileTransitionBlock(transition: Record<string, unknown>): R3FNode {
    const props: Record<string, unknown> = {};
    if (transition.properties) {
      for (const prop of transition.properties as Array<Record<string, unknown>>) {
        props[prop.key as string] = prop.value;
      }
    }
    const safeName = transition.name
      ? escapeStringValue(transition.name as string, 'JSX')
      : undefined;
    return this.createNode('Transition', props, safeName);
  }

  private compileConditionalBlock(
    cond: Record<string, unknown>,
    templateMap?: Map<string, unknown>
  ): R3FNode {
    const children: R3FNode[] = [];
    if (cond.objects) {
      for (const obj of cond.objects as Array<Record<string, unknown>>)
        children.push(this.compileObjectDecl(obj, templateMap));
    }
    if (cond.spatialGroups) {
      for (const g of cond.spatialGroups as Array<Record<string, unknown>>)
        children.push(this.compileSpatialGroup(g, templateMap));
    }

    const elseChildren: R3FNode[] = [];
    if (cond.elseObjects) {
      for (const obj of cond.elseObjects as Array<Record<string, unknown>>)
        elseChildren.push(this.compileObjectDecl(obj, templateMap));
    }
    if (cond.elseSpatialGroups) {
      for (const g of cond.elseSpatialGroups as Array<Record<string, unknown>>)
        elseChildren.push(this.compileSpatialGroup(g, templateMap));
    }

    const conditionalNode = this.createNode('ConditionalGroup', {
      condition: cond.condition,
      elseChildren: elseChildren.length > 0 ? elseChildren : undefined,
    });
    conditionalNode.children = children;
    return conditionalNode;
  }

  private compileForEachBlock(
    iter: Record<string, unknown>,
    templateMap?: Map<string, unknown>
  ): R3FNode {
    const templateChildren: R3FNode[] = [];
    if (iter.objects) {
      for (const obj of iter.objects as Array<Record<string, unknown>>)
        templateChildren.push(this.compileObjectDecl(obj, templateMap));
    }
    if (iter.spatialGroups) {
      for (const g of iter.spatialGroups as Array<Record<string, unknown>>)
        templateChildren.push(this.compileSpatialGroup(g, templateMap));
    }

    const forEachNode = this.createNode('ForEachGroup', {
      variable: iter.variable,
      iterable: iter.iterable,
    });
    forEachNode.children = templateChildren;
    return forEachNode;
  }

  /**
   * Resolve a property value, converting bind expressions into runtime-reactive markers.
   */
  private resolveValue(value: unknown): unknown {
    if (value && typeof value === 'object' && (value as Record<string, unknown>).__bind) {
      return {
        __bind: true,
        source: (value as Record<string, unknown>).source,
        transform: (value as Record<string, unknown>).transform,
      };
    }
    return value;
  }

  // ─── Shared Helpers ───────────────────────────────────────────────────

  private injectDefaultLighting(root: R3FNode): void {
    if (!this._defaultLighting || this.treeHasSun(root)) return;
    if (!this.treeHasLights(root)) {
      const shadowSize = this.tierScales.shadowMapSize;
      root.children?.unshift(
        this.createNode('ambientLight', { intensity: 0.4, color: '#ffffff' }),
        this.createNode('directionalLight', {
          intensity: 1.0,
          position: [5, 10, 5],
          castShadow: true,
          'shadow-mapSize': [shadowSize, shadowSize],
          color: '#ffffff',
        })
      );
    }
  }

  /** On a planet the sun is the light, unless the scene names a sky: that is held, with the light that goes with it. */
  private treeHasSun(node: R3FNode): boolean {
    if (node.type === 'Environment' && node.props.planet && !node.props.preset) return true;
    return node.children?.some((c) => this.treeHasSun(c)) || false;
  }

  private treeHasLights(node: R3FNode): boolean {
    if (node.type.toLowerCase().includes('light')) return true;
    return node.children?.some((c) => this.treeHasLights(c)) || false;
  }

  private hasPostProcessing(node: R3FNode): boolean {
    if (
      node.traits?.has('bloom' as VRTraitName) ||
      node.traits?.has('postprocessing' as VRTraitName)
    )
      return true;
    if (node.props.bloom) return true;
    return node.children?.some((c) => this.hasPostProcessing(c)) || false;
  }

  private extractPostProcessingNodes(node: R3FNode): R3FNode[] {
    const effects: R3FNode[] = [];

    const ppTrait: Record<string, unknown> = node.traits?.get(
      'postprocessing' as VRTraitName
    ) as Record<string, unknown>;
    if (ppTrait) {
      if (ppTrait.bloom)
        effects.push(this.createNode('Bloom', ppTrait.bloom as Record<string, unknown>));
      if (ppTrait.ssao)
        effects.push(this.createNode('SSAO', ppTrait.ssao as Record<string, unknown>));
      if (ppTrait.vignette)
        effects.push(this.createNode('Vignette', ppTrait.vignette as Record<string, unknown>));
    }
    if (node.props.bloom) {
      const bloom = node.props.bloom;
      const bloomProps: Record<string, unknown> =
        typeof bloom === 'object' && bloom !== null
          ? (bloom as Record<string, unknown>)
          : { intensity: 1.0 };
      effects.push(this.createNode('Bloom', bloomProps));
    }

    node.children?.forEach((child) => effects.push(...this.extractPostProcessingNodes(child)));
    return effects;
  }

  private mapType(type: string, props: Record<string, unknown>): string {
    if (type === 'environment') {
      if (props.name && typeof props.name === 'string' && ENVIRONMENT_PRESETS[props.name]) {
        Object.assign(props, ENVIRONMENT_PRESETS[props.name]);
      }
      return 'Environment';
    }

    if (type === 'light') {
      const lightType = props.type || 'directional';
      const lightMapping: Record<string, string> = {
        directional: 'directionalLight',
        point: 'pointLight',
        spot: 'spotLight',
        hemisphere: 'hemisphereLight',
        ambient: 'ambientLight',
        area: 'rectAreaLight',
      };
      return lightMapping[lightType as string] || 'directionalLight';
    }

    if (type === 'portal') return 'Portal';
    if (type === 'sparkles') return 'Sparkles';

    // Mesh types — set hsType so renderer knows which geometry to create
    if (MESH_TYPES.has(type)) {
      props.hsType = type;
      return 'mesh';
    }

    const mapping: Record<string, string> = {
      ambient_light: 'ambientLight',
      model: 'gltfModel',
      audio: 'positionalAudio',
      composition: 'group',
      scale: 'group',
      focus: 'group',
      spatial_agent: 'SpatialAgent',
      spatial_container: 'group',
      ui_panel: 'UIPanel',
      ui_text: 'UIText',
      ui_button: 'UIButton',
      ui_slider: 'UISlider',
      ui_input: 'UIInput',
      ui_image: 'UIImage',
      ui_chart: 'UIChart',
      ui_gauge: 'UIGauge',
      ui_value: 'UIValue',
      ui_status_indicator: 'UIStatusIndicator',
      tool_slot: 'ToolSlot',
      behavior: 'group',
      system: 'System',
      component: 'Component',
      dna: 'DNA',
      gaussian_splat: 'splat',
      splat: 'splat',
      nerf: 'NeRF',
      volumetric_video: 'VolumetricVideo',
      world: 'group',
    };
    return mapping[type] || type;
  }

  private applyPerceptualColorProps(
    props: Record<string, unknown>,
    traitConfig: Record<string, unknown> | undefined,
    scientific: boolean
  ): void {
    const input = this.resolvePerceptualColorInput(props, traitConfig, scientific);
    if (!input) return;

    const pass = applyPerceptualColorPass(input);
    props.perceptualColor = pass;

    if (pass.palette) {
      props.palette = pass.palette.colors;
    }
    if (pass.gradient) {
      props.gradient = pass.gradient.stops;
      props.gradientColors = pass.gradient.colors;
    }
    if (pass.colorMap) {
      props.colorMap = pass.colorMap.name;
      props.colorMapColors = pass.colorMap.colors;
      delete props.color_map;
    }
    if (!props.color && pass.gradient?.colors[0]) {
      props.color = pass.gradient.colors[0];
    }

    const materialProps =
      props.materialProps && typeof props.materialProps === 'object'
        ? (props.materialProps as Record<string, unknown>)
        : {};
    if (pass.gradient?.colors[0] && materialProps.color === undefined) {
      props.materialProps = { ...materialProps, color: pass.gradient.colors[0] };
    }
  }

  private resolvePerceptualColorInput(
    props: Record<string, unknown>,
    traitConfig: Record<string, unknown> | undefined,
    scientific: boolean
  ): PerceptualColorPassInput | undefined {
    const palette = this.stringArray(props.palette) ?? this.stringArray(traitConfig?.palette);
    const gradient =
      this.gradientStops(props.gradient) ?? this.gradientStops(traitConfig?.gradient);
    const colorMap =
      this.colorMapValue(props.colorMap) ??
      this.colorMapValue(props.color_map) ??
      this.colorMapValue(traitConfig?.color_map) ??
      this.colorMapValue(traitConfig?.colorMap);

    const hasColorInput = palette !== undefined || gradient !== undefined || colorMap !== undefined;
    if (!traitConfig && !(scientific && hasColorInput)) return undefined;

    const mode = typeof traitConfig?.mode === 'string' ? traitConfig.mode : 'auto';
    const base: PerceptualColorPassInput = {
      steps: this.numberValue(traitConfig?.steps) ?? this.numberValue(props.steps) ?? 7,
      dampening: this.numberValue(traitConfig?.dampening),
      targetDeltaE:
        this.numberValue(traitConfig?.target_delta_e) ??
        this.numberValue(traitConfig?.targetDeltaE),
      neutralAxis:
        this.booleanValue(traitConfig?.neutral_axis) ?? this.booleanValue(traitConfig?.neutralAxis),
      scientific,
    };

    if (mode === 'palette') return { ...base, palette: palette ?? ['#1F77B4', '#FF7F0E'] };
    if (mode === 'gradient') return { ...base, gradient: gradient ?? palette };
    if (mode === 'color_map') return { ...base, colorMap: colorMap ?? 'viridis' };
    if (colorMap !== undefined) return { ...base, colorMap };
    if (gradient !== undefined) return { ...base, gradient };
    if (palette !== undefined) return { ...base, palette };
    return { ...base, colorMap: 'viridis' };
  }

  private isScientificColorNode(type: string, props: Record<string, unknown>): boolean {
    return (
      type === 'heatmap_view' ||
      type === 'heatmap' ||
      type === 'chart' ||
      type === 'graph' ||
      type === 'scatter_plot' ||
      type === 'line_graph' ||
      props.scientific === true ||
      props.color_map !== undefined ||
      props.colorMap !== undefined
    );
  }

  private stringArray(value: unknown): string[] | undefined {
    return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
      ? [...value]
      : undefined;
  }

  private gradientStops(value: unknown): Array<string | PerceptualGradientStop> | undefined {
    const stringColors = this.stringArray(value);
    if (stringColors) return stringColors;
    if (!Array.isArray(value)) return undefined;
    const stops: PerceptualGradientStop[] = [];
    for (const entry of value) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      if (typeof record.t === 'number' && typeof record.color === 'string') {
        stops.push({ t: record.t, color: record.color });
      }
    }
    return stops.length > 0 ? stops : undefined;
  }

  private colorMapValue(value: unknown): PerceptualColorPassInput['colorMap'] | undefined {
    if (typeof value === 'string') return value;
    return this.gradientStops(value) ?? this.stringArray(value);
  }

  private numberValue(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }

  private booleanValue(value: unknown): boolean | undefined {
    return typeof value === 'boolean' ? value : undefined;
  }

  private compileProperties(
    node: ASTNode,
    rawProps: Record<string, unknown>
  ): Record<string, unknown> {
    // Expand spread expressions first
    const expandedProps = this.expandSpreads(rawProps);
    const props: Record<string, unknown> = { ...expandedProps };

    if (node.position) {
      props.position = node.position;
    }
    if (rawProps.position && Array.isArray(rawProps.position)) {
      props.position = rawProps.position;
    }

    if (node.hologram) {
      const h = node.hologram;
      if (h.color) props.color = h.color;
      if (MESH_TYPES.has(node.type)) {
        props.args = this.getGeometryArgs(node.type, h as unknown as Record<string, unknown>);
        props.hsType = node.type;
      }
    }

    if (rawProps.scale !== undefined && !props.scale) {
      props.scale = Array.isArray(rawProps.scale)
        ? rawProps.scale
        : [rawProps.scale, rawProps.scale, rawProps.scale];
    }

    if (rawProps.geometry && !props.hsType) {
      props.hsType = rawProps.geometry;
      props.args = this.getGeometryArgs(rawProps.geometry as string, { size: rawProps.size || 1 });
    }

    if (
      rawProps.material &&
      typeof rawProps.material === 'string' &&
      MATERIAL_PRESETS[rawProps.material]
    ) {
      props.materialProps = {
        ...MATERIAL_PRESETS[rawProps.material],
        ...(props.materialProps as Record<string, unknown>),
      };
    }

    if (node.directives) {
      for (const d of node.directives) {
        if (d.type === 'trait') {
          if (d.name === 'grabbable') {
            props.castShadow = true;
            props.grabbable = d.config || true;
            if (!props.rigidBody) props.rigidBody = { type: 'dynamic' };
            if (!props.collider) props.collider = { type: 'auto' };
          } else if ((d.name as string) === 'animated') {
            props.animated = d.config || true;
          } else if ((d.name as string) === 'spatial_audio' || (d.name as string) === 'voice') {
            props.spatial = true;
          } else if ((d.name as string) === 'gem_resonance') {
            props.gemResonance = gemResonanceConfig(
              d.config as Record<string, unknown> | undefined
            );
            props.spatial = true;
          } else if (d.name === 'networked') {
            props.networked = d.config || true;
          } else if (d.name === ('moldable' as VRTraitName)) {
            props.moldable = d.config || true;
          } else if (d.name === ('stretchable' as VRTraitName)) {
            props.stretchable = d.config || true;
          } else if (d.name === ('ai_driven' as VRTraitName)) {
            props.ai_driven = d.config || true;
          } else if (d.name === ('dialogue' as VRTraitName)) {
            props.dialogue = d.config || true;
          } else if (d.name === ('gesture' as VRTraitName)) {
            props.gesture = d.config || true;
          } else if (d.name === ('haptic' as VRTraitName)) {
            props.haptic = d.config || true;
          } else if (d.name === ('avatar_embodiment' as VRTraitName)) {
            props.avatarEmbodiment = d.config || true;
          } else if (d.name === ('lip_sync' as VRTraitName)) {
            props.lipSync = d.config || true;
          } else if (d.name === ('emotion_directive' as VRTraitName)) {
            props.emotionDirective = d.config || true;
          } else if (d.name === ('stt' as VRTraitName)) {
            props.stt = d.config || true;
          } else if (d.name === ('tts' as VRTraitName)) {
            props.tts = d.config || true;
          } else if (d.name === ('generate' as VRTraitName)) {
            props.generate = d.config;
          } else if (d.name === 'skeleton') {
            props.skeleton = d.config || true;
          } else if (d.name === 'body') {
            props.body = d.config || true;
          } else if (d.name === 'gaussian_splat') {
            props.gaussianSplat = d.config || true;
          } else if (d.name === 'nerf') {
            props.nerf = d.config || true;
          } else if (d.name === 'volumetric_video') {
            props.volumetricVideo = d.config || true;
          } else if (d.name === 'web_surface') {
            props.webSurface = d.config || true;
          }
        }
      }
    }

    const perceptualDirective = node.directives?.find(
      (directive) => directive.type === 'trait' && directive.name === 'perceptual_color'
    ) as (HSPlusDirective & { config?: unknown }) | undefined;
    const perceptualDirectiveConfig = perceptualDirective
      ? perceptualDirective.config && typeof perceptualDirective.config === 'object'
        ? (perceptualDirective.config as Record<string, unknown>)
        : {}
      : undefined;
    this.applyPerceptualColorProps(
      props,
      perceptualDirectiveConfig,
      this.isScientificColorNode(node.type, props)
    );

    delete props.type;
    delete props.geometry;
    return props;
  }

  private applyGraphicsConfig(r3fNode: R3FNode, graphics: Record<string, unknown>): void {
    if (graphics.material) {
      const m = graphics.material as {
        preset?: string;
        type?: string;
        pbr?: {
          baseColor?: string | number | Record<string, number>;
          metallic?: number;
          roughness?: number;
          emission?: string | number | Record<string, number>;
          emissionStrength?: number;
          clearcoat?: number;
          transmission?: number;
          ior?: number;
          iridescence?: number;
        };
      };
      const materialProps: Record<string, unknown> = {};

      if (m.preset && MATERIAL_PRESETS[m.preset]) {
        Object.assign(materialProps, MATERIAL_PRESETS[m.preset]);
      }
      if (m.type === 'pbr' && m.pbr) {
        if (m.pbr.baseColor) materialProps['color'] = this.mapColor(m.pbr.baseColor);
        if (m.pbr.metallic !== undefined) materialProps['metalness'] = m.pbr.metallic;
        if (m.pbr.roughness !== undefined) materialProps['roughness'] = m.pbr.roughness;
        if (m.pbr.emission) materialProps['emissive'] = this.mapColor(m.pbr.emission);
        if (m.pbr.emissionStrength) materialProps['emissiveIntensity'] = m.pbr.emissionStrength;
        if (m.pbr.clearcoat !== undefined) materialProps['clearcoat'] = m.pbr.clearcoat;
        if (m.pbr.transmission !== undefined) materialProps['transmission'] = m.pbr.transmission;
        if (m.pbr.ior !== undefined) materialProps['ior'] = m.pbr.ior;
        if (m.pbr.iridescence !== undefined) materialProps['iridescence'] = m.pbr.iridescence;
      }

      const prior = (r3fNode.props.materialProps ?? {}) as Record<string, unknown>;
      r3fNode.props.materialProps = { ...prior, ...materialProps };
    }

    if (graphics.lighting) {
      const l = graphics.lighting as {
        shadows?: boolean;
        intensity?: number;
        color?: string | number | Record<string, number>;
        preset?: string;
      };
      if (r3fNode.type.toLowerCase().includes('light')) {
        if (l.shadows) r3fNode.props.castShadow = true;
        if (l.intensity !== undefined) r3fNode.props.intensity = l.intensity;
        if (l.color) r3fNode.props.color = this.mapColor(l.color);
      }
      if (r3fNode.type === 'Environment' && l.preset) {
        r3fNode.props.preset = l.preset;
      }
    }

    if (graphics.networked) {
      r3fNode.props.networked = graphics.networked;
    }
  }

  private mapColor(c: string | number | Record<string, number>): string {
    if (typeof c === 'string') return c;
    if (typeof c === 'number') return `#${c.toString(16).padStart(6, '0')}`;
    if (c.r !== undefined) {
      const r = c.r > 1 ? c.r : Math.floor(c.r * 255);
      const g = c.g > 1 ? c.g : Math.floor(c.g * 255);
      const b = c.b > 1 ? c.b : Math.floor(c.b * 255);
      return `rgb(${r}, ${g}, ${b})`;
    }
    return '#ffffff';
  }

  private getGeometryArgs(type: string, hologram: Record<string, unknown>): unknown[] {
    const size = (hologram.size as number) || 1;
    switch (type) {
      case 'sphere':
      case 'orb':
        return [size * 0.5, 32, 32];
      case 'cube':
      case 'box':
        return [size, size, size];
      case 'cylinder':
        return [size * 0.5, size * 0.5, size, 32];
      case 'pyramid':
      case 'cone':
        return [size * 0.5, 0, size, 4];
      case 'plane':
        return [size, size];
      case 'torus':
        return [size * 0.5, size * 0.15, 16, 32];
      case 'ring':
        return [size * 0.3, size * 0.5, 32];
      case 'capsule':
        return [size * 0.3, size * 0.5, 4, 16];
      case 'tetrahedron':
      case 'octahedron':
      case 'dodecahedron':
      case 'icosahedron':
        return [size * 0.5, 0];
      default:
        return [size, size, size];
    }
  }
}
