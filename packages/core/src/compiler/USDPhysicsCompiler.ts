/**
 * HoloScript → USD Physics Schema Compiler
 *
 * Exports HoloScript compositions to OpenUSD with Physics schemas for
 * NVIDIA Isaac Sim, Omniverse, and other USD physics runtimes.
 *
 * Implements:
 *   - PhysicsScene - simulation parameters
 *   - PhysicsRigidBodyAPI - rigid body dynamics
 *   - PhysicsCollisionAPI - collision shapes
 *   - PhysicsArticulationRootAPI - articulated robot bases
 *   - PhysicsDriveAPI - joint motors/drives
 *   - PhysicsMassAPI - mass properties
 *
 * Output: USD ASCII (.usda) with physics schemas. Can be converted to
 * binary .usd or .usdc via OpenUSD tools.
 *
 * @version 1.0.0
 */

import { CompilerBase } from './CompilerBase';
import { lightNumbers } from './colorNumbers';
import { planeLiesFlat } from './ScenePlaces';
import { usdShape } from './usdShapes';
import { ANSCapabilityPath, type ANSCapabilityPathValue } from '@holoscript/core-types/ans';
import {
  compileDomainBlocks,
  compileMaterialBlock,
  compilePhysicsBlock,
  compileParticleBlock,
  compilePostProcessingBlock,
  compileAudioSourceBlock,
  compileWeatherBlock,
  materialToUSD,
  physicsToURDF,
  particlesToUSD,
  postProcessingToUSD,
  audioSourceToUSD,
  weatherToUSD,
} from './DomainBlockCompilerMixin';
import { sizesItsParts } from './SceneParts';
import { drawsNothing, isHidden } from './SceneShapes';
import type {
  HoloComposition,
  HoloObjectDecl,
  HoloSpatialGroup,
  HoloValue,
} from '../parser/HoloCompositionTypes';

// =============================================================================
// TYPES
// =============================================================================

/**
 * Target runtime context for USD output.
 *
 * - `'isaac_sim'`: NVIDIA Isaac Sim / Isaac Lab — forces Z-up, GPU dynamics,
 *    and strict `xformOp` ordering (translate → rotateXYZ → scale) required
 *    by Isaac Lab's `ArticulationView` loader.
 * - `'omniverse'`: General NVIDIA Omniverse — Z-up, GPU dynamics optional.
 * - `'generic'`:   Portable USD — no runtime-specific attributes.
 */
export type USDTargetContext = 'isaac_sim' | 'omniverse' | 'generic';

export interface USDPhysicsCompilerOptions {
  /** Stage name for USD */
  stageName?: string;
  /** Up axis (Y or Z) - Isaac Sim uses Z-up */
  upAxis?: 'Y' | 'Z';
  /** Meters per unit */
  metersPerUnit?: number;
  /** Time codes per second */
  timeCodesPerSecond?: number;
  /** Include PhysicsScene prim */
  includePhysicsScene?: boolean;
  /** Default gravity (m/s²) */
  gravity?: [number, number, number];
  /** Default physics timestep (seconds) */
  physicsTimestep?: number;
  /** Enable GPU dynamics (Isaac Sim) */
  enableGPUDynamics?: boolean;
  /** Include collision shapes */
  includeCollision?: boolean;
  /** Include visual geometry */
  includeVisual?: boolean;
  /** Default mass for objects without @physics */
  defaultMass?: number;
  /** Default static friction */
  defaultStaticFriction?: number;
  /** Default dynamic friction */
  defaultDynamicFriction?: number;
  /** Default restitution (bounciness) */
  defaultRestitution?: number;
  /** Export as articulation for robots */
  enableArticulation?: boolean;
  /**
   * Target runtime context.
   *
   * When set to `'isaac_sim'`, the compiler enforces Isaac Lab-compatible
   * xformOp ordering (translate → rotateXYZ → scale) and emits additional
   * PhysX solver hints required by `ArticulationView`.
   *
   * @default 'isaac_sim'
   */
  targetContext?: USDTargetContext;

  /** When set, emits a `# Provenance Hash:` USDA comment after the file preamble (Paper 10 bench). */
  provenanceHash?: string;
  /**
   * Embed the HoloScript semantic AST inside a USD `customData` block
   * on the root Xform prim. This enables round-trip behavioral metadata
   * preservation per the Metaverse Standards Forum interoperability model.
   *
   * @default true
   */
  embedSemanticAST?: boolean;
}

export interface USDPhysicsPrim {
  path: string;
  name: string;
  typeName: string;
  translation?: [number, number, number];
  rotation?: [number, number, number, number]; // quaternion xyzw
  scale?: [number, number, number];
  children: USDPhysicsPrim[];
  apis: USDPhysicsAPI[];
  references?: string[];
  /** The lines that make its shape, one unit large. */
  shape?: string[];
  color?: [number, number, number];
  /** Neither it nor what is in it is seen. */
  hidden?: boolean;
}

export type USDPhysicsAPI =
  | USDRigidBodyAPI
  | USDCollisionAPI
  | USDMassAPI
  | USDArticulationRootAPI
  | USDDriveAPI
  | USDJointAPI;

export interface USDRigidBodyAPI {
  type: 'PhysicsRigidBodyAPI';
  rigidBodyEnabled: boolean;
  kinematicEnabled?: boolean;
  startsAsleep?: boolean;
  linearVelocity?: [number, number, number];
  angularVelocity?: [number, number, number];
}

export interface USDCollisionAPI {
  type: 'PhysicsCollisionAPI';
  collisionEnabled: boolean;
  /** Collision geometry shape type (e.g. 'Cube', 'Sphere', 'Cylinder') */
  collisionShape?: string;
  /** Extents for box/cube collision [x, y, z] */
  collisionSize?: [number, number, number];
  /** Radius for sphere/cylinder/capsule/cone collision */
  collisionRadius?: number;
  /** Height for cylinder/capsule/cone collision */
  collisionHeight?: number;
}

export interface USDMassAPI {
  type: 'PhysicsMassAPI';
  mass: number;
  density?: number;
  centerOfMass?: [number, number, number];
  diagonalInertia?: [number, number, number];
  principalAxes?: [number, number, number, number];
}

export interface USDArticulationRootAPI {
  type: 'PhysicsArticulationRootAPI';
  articulationEnabled: boolean;
  /** Isaac Sim specific: enable self-collision */
  enabledSelfCollisions?: boolean;
  /** Solver position iterations */
  solverPositionIterationCount?: number;
  /** Solver velocity iterations */
  solverVelocityIterationCount?: number;
}

export interface USDDriveAPI {
  type: 'PhysicsDriveAPI';
  driveType: 'position' | 'velocity' | 'force';
  maxForce?: number;
  targetPosition?: number;
  targetVelocity?: number;
  stiffness?: number;
  damping?: number;
}

export interface USDJointAPI {
  type: 'PhysicsJoint';
  jointType: 'revolute' | 'prismatic' | 'spherical' | 'fixed' | 'd6';
  body0: string;
  body1: string;
  localPos0?: [number, number, number];
  localPos1?: [number, number, number];
  localRot0?: [number, number, number, number];
  localRot1?: [number, number, number, number];
  axis?: 'X' | 'Y' | 'Z';
  lowerLimit?: number;
  upperLimit?: number;
  drives?: USDDriveAPI[];
}

export interface USDMaterial {
  path: string;
  name: string;
  staticFriction: number;
  dynamicFriction: number;
  restitution: number;
  density?: number;
}

export interface USDPhysicsScene {
  path: string;
  gravityDirection: [number, number, number];
  gravityMagnitude: number;
}

// =============================================================================
// USD PHYSICS COMPILER
// =============================================================================

export class USDPhysicsCompiler extends CompilerBase {
  protected readonly compilerName = 'USDPhysicsCompiler';

  protected override getRequiredCapability(): ANSCapabilityPathValue {
    return ANSCapabilityPath.USD;
  }

  private options: Required<USDPhysicsCompilerOptions>;
  private lines: string[] = [];
  /** Root composition name, set during compile() for USD path resolution. */
  private compositionName: string = 'World';
  private indentLevel: number = 0;
  private prims: USDPhysicsPrim[] = [];
  private joints: USDJointAPI[] = [];
  private materials: Map<string, USDMaterial> = new Map();

  constructor(options: USDPhysicsCompilerOptions = {}) {
    super();
    this.options = {
      stageName: options.stageName ?? 'HoloScriptPhysicsStage',
      upAxis: options.upAxis ?? 'Z', // Isaac Sim default
      metersPerUnit: options.metersPerUnit ?? 1.0,
      timeCodesPerSecond: options.timeCodesPerSecond ?? 60,
      includePhysicsScene: options.includePhysicsScene ?? true,
      gravity: options.gravity ?? [0, 0, -9.81],
      physicsTimestep: options.physicsTimestep ?? 1 / 60,
      enableGPUDynamics: options.enableGPUDynamics ?? true,
      includeCollision: options.includeCollision ?? true,
      includeVisual: options.includeVisual ?? true,
      defaultMass: options.defaultMass ?? 1.0,
      defaultStaticFriction: options.defaultStaticFriction ?? 0.5,
      defaultDynamicFriction: options.defaultDynamicFriction ?? 0.5,
      defaultRestitution: options.defaultRestitution ?? 0.1,
      enableArticulation: options.enableArticulation ?? true,
      targetContext: options.targetContext ?? 'isaac_sim',
      embedSemanticAST: options.embedSemanticAST ?? true,
      provenanceHash: options.provenanceHash ?? '',
    };
  }

  // ===========================================================================
  // HELPER METHODS
  // ===========================================================================

  /** Get trait name from either string or object format */
  private getTraitName(trait: string | { name: string }): string {
    return typeof trait === 'string' ? trait : trait.name;
  }

  /** Check if object has a specific trait */
  private hasTrait(obj: HoloObjectDecl, traitName: string): boolean {
    return obj.traits?.some((t) => this.getTraitName(t) === traitName) ?? false;
  }

  /** Get trait configuration object */
  private getTraitConfig(
    obj: HoloObjectDecl,
    traitName: string
  ): Record<string, unknown> | undefined {
    const trait = obj.traits?.find((t) => this.getTraitName(t) === traitName);
    if (!trait) return undefined;
    if (typeof trait === 'string') return {};
    // Handle both formats:
    // 1. { name: 'trait', config: {...} } - formal HoloObjectTrait
    // 2. { name: 'trait', prop1: val1, ... } - inline test/shorthand format
    const traitObj = trait as unknown as Record<string, unknown>;
    if ('config' in traitObj && typeof traitObj.config === 'object') {
      return traitObj.config as Record<string, unknown>;
    }
    // Spread properties directly (excluding only 'name')
    // Keep 'type' if it's a meaningful value like 'hinge', not if it's 'ObjectTrait'
    const { name: _name, ...rest } = traitObj;
    // If type is the AST node type marker, exclude it
    if (rest.type === 'ObjectTrait') {
      const { type: _type, ...config } = rest;
      return config;
    }
    return rest;
  }

  /**
   * Normalize a joint declaration from ANY supported authoring form into the
   * shape {@link processObject} reads (`{ jointType, connectedBody, axis,
   * lowerLimit, upperLimit }`). Mirrors URDFCompiler.extractJointConfig.
   *
   *  1. Explicit `@joint` trait config (`{jointType|type, connectedBody, axis,
   *     lowerLimit/upperLimit}`) — passed through unchanged.
   *  2. Joint-type trait family (`@joint_revolute` …) + `joint_*` properties
   *     (`joint_parent`, `joint_axis`, `joint_limits:[lo,hi]` RADIANS). The
   *     radian limits are normalized to the DEGREES contract lowerLimit/upperLimit
   *     use, so the single downstream deg→rad conversion stays the only converter.
   *
   * Before this existed, real `.holo` robot source (which authors joints this
   * second way) emitted no articulation at all — plain geometry prims, no
   * PhysicsArticulationRootAPI, no RevoluteJoint.
   */
  private extractJointConfig(obj: HoloObjectDecl): Record<string, unknown> | undefined {
    const jointTrait = this.getTraitConfig(obj, 'joint');
    if (jointTrait && Object.keys(jointTrait).length > 0) {
      return jointTrait;
    }

    // USD/PhysX has no distinct "continuous" joint class; a continuous joint IS a
    // limitless revolute, so map it to revolute here (URDF keeps true continuous).
    // planar/floating are intentionally omitted — USD has no clean primitive and
    // welding them silently would over-advertise support.
    const JOINT_TRAIT_TYPES: Record<string, string> = {
      joint_revolute: 'revolute',
      joint_continuous: 'revolute',
      joint_prismatic: 'prismatic',
      joint_fixed: 'fixed',
      joint_spherical: 'spherical',
      joint_ball: 'spherical',
    };
    const jointTraitName = obj.traits
      ?.map((t) => this.getTraitName(t))
      .find((n) => n in JOINT_TRAIT_TYPES);
    if (!jointTraitName) {
      return undefined;
    }

    const propValue = (key: string): unknown => obj.properties.find((p) => p.key === key)?.value;

    const config: Record<string, unknown> = { jointType: JOINT_TRAIT_TYPES[jointTraitName] };

    const parent = propValue('joint_parent');
    if (typeof parent === 'string') config.connectedBody = parent;

    const axis = propValue('joint_axis');
    if (Array.isArray(axis)) config.axis = axis;

    const limits = propValue('joint_limits');
    if (Array.isArray(limits) && limits.length >= 2) {
      // Only ANGULAR (revolute) limits are radians the downstream converts
      // DEGREES→radians; prismatic limits are LINEAR (meters) taken raw. Gate the
      // pre-scale on jointType so a meters stroke is not scaled by 180/π.
      const isAngular = config.jointType === 'revolute';
      config.lowerLimit = isAngular ? (Number(limits[0]) * 180) / Math.PI : Number(limits[0]);
      config.upperLimit = isAngular ? (Number(limits[1]) * 180) / Math.PI : Number(limits[1]);
    }

    return config;
  }

  /** Sanitize name for USD path */
  private sanitizeName(name: string): string {
    // USD prim names: alphanumeric + underscore, no leading digit
    let sanitized = name.replace(/[^a-zA-Z0-9_]/g, '_');
    if (/^[0-9]/.test(sanitized)) {
      sanitized = '_' + sanitized;
    }
    return sanitized;
  }

  /** Emit a line with current indent */
  private emit(line: string): void {
    const indent = '    '.repeat(this.indentLevel);
    this.lines.push(indent + line);
  }

  /** Emit empty line */
  private emitBlank(): void {
    this.lines.push('');
  }

  /** Get property value from object properties array */
  private getPropertyValue(obj: HoloObjectDecl, key: string): HoloValue | undefined {
    const prop = obj.properties?.find((p: { key: string; value: HoloValue }) => p.key === key);
    return prop?.value;
  }

  /** Extract position from object properties */
  private extractPosition(obj: HoloObjectDecl): [number, number, number] {
    const pos = this.getPropertyValue(obj, 'position');
    if (Array.isArray(pos) && pos.length >= 3) {
      return [Number(pos[0]) || 0, Number(pos[1]) || 0, Number(pos[2]) || 0];
    }
    return [0, 0, 0];
  }

  /** Extract rotation as quaternion from object properties */
  private extractRotation(obj: HoloObjectDecl): [number, number, number, number] {
    const rot = this.getPropertyValue(obj, 'rotation');
    if (Array.isArray(rot) && rot.length >= 3) {
      // Convert Euler degrees to quaternion
      const euler = [
        (Number(rot[0]) || 0) * (Math.PI / 180),
        (Number(rot[1]) || 0) * (Math.PI / 180),
        (Number(rot[2]) || 0) * (Math.PI / 180),
      ];
      return this.eulerToQuaternion(euler[0], euler[1], euler[2]);
    }
    return [0, 0, 0, 1]; // Identity quaternion
  }

  /** A turn in radians, about z, then y, then x (docs/guides/objects.md), as a quaternion. */
  private eulerToQuaternion(
    roll: number,
    pitch: number,
    yaw: number
  ): [number, number, number, number] {
    const cy = Math.cos(yaw * 0.5);
    const sy = Math.sin(yaw * 0.5);
    const cp = Math.cos(pitch * 0.5);
    const sp = Math.sin(pitch * 0.5);
    const cr = Math.cos(roll * 0.5);
    const sr = Math.sin(roll * 0.5);

    return [
      sr * cp * cy + cr * sp * sy, // x
      cr * sp * cy - sr * cp * sy, // y
      cr * cp * sy + sr * sp * cy, // z
      cr * cp * cy - sr * sp * sy, // w
    ];
  }

  /** Extract scale from object properties */
  private extractScale(obj: HoloObjectDecl): [number, number, number] {
    return this.sizeOf(
      this.getPropertyValue(obj, 'scale') || this.getPropertyValue(obj, 'size') || undefined
    );
  }

  /** One number is a size in all three directions. */
  private sizeOf(scale: HoloValue | undefined): [number, number, number] {
    if (Array.isArray(scale) && scale.length >= 3) {
      return [Number(scale[0]) || 1, Number(scale[1]) || 1, Number(scale[2]) || 1];
    }
    if (typeof scale === 'number') {
      return [scale, scale, scale];
    }
    return [1, 1, 1];
  }

  /** What shape a thing asks for. `mesh` and `type` have other uses, so there only a shape counts. */
  private shapeWord(obj: HoloObjectDecl): string | undefined {
    if (drawsNothing(obj)) return undefined;
    const geometry = this.getPropertyValue(obj, 'geometry');
    if (geometry) return String(geometry);
    return ['mesh', 'type']
      .map((word) => this.getPropertyValue(obj, word))
      .find((word): word is string => typeof word === 'string' && !!this.shapeOf(obj, word));
  }

  private shapeOf(obj: HoloObjectDecl, word: string) {
    const value = (key: string) => this.getPropertyValue(obj, key);
    const [scale, height] = [value('scale') || value('size'), value('height')];
    const liesFlat = planeLiesFlat({ rotation: value('rotation'), height, scale });
    // A `size` says how wide it is too.
    const radius = value('size') ? undefined : value('radius');
    const words = { radius, width: value('width'), height, liesFlat };
    return usdShape(word, this.extractScale(obj), words);
  }

  /** The colour written on a thing, or else in its material. */
  private colorOf(obj: HoloObjectDecl): [number, number, number] | undefined {
    const material = this.getPropertyValue(obj, 'material');
    const block = (material && typeof material === 'object' ? material : {}) as Record<
      string,
      unknown
    >;
    const color = this.getPropertyValue(obj, 'color') ?? block.color ?? block.baseColor;
    return lightNumbers(color)?.map((n) => Number(n.toFixed(4))) as
      [number, number, number] | undefined;
  }

  /** Extract geometry type from object */
  private extractGeometry(
    obj: HoloObjectDecl
  ): { type: string; size?: [number, number, number]; radius?: number } | undefined {
    const geom = this.shapeWord(obj);
    if (!geom) return undefined;

    const geomType = String(geom);
    const scale = this.extractScale(obj);

    switch (geomType) {
      case 'cube':
      case 'box':
        return { type: 'Cube', size: scale };
      case 'sphere':
        return { type: 'Sphere', radius: Math.max(...scale) / 2 };
      case 'cylinder':
        return { type: 'Cylinder', radius: Math.max(scale[0], scale[2]) / 2 };
      case 'capsule':
        return { type: 'Capsule', radius: Math.max(scale[0], scale[2]) / 2 };
      case 'cone':
        return { type: 'Cone', radius: Math.max(scale[0], scale[2]) / 2 };
      default:
        // Could be a mesh path
        if (geomType.endsWith('.usd') || geomType.endsWith('.usda') || geomType.endsWith('.usdc')) {
          return { type: 'Reference', size: scale };
        }
        return { type: 'Cube', size: scale };
    }
  }

  /** Map HoloScript joint types to USD joint types */
  private mapJointType(holoType: string): 'revolute' | 'prismatic' | 'spherical' | 'fixed' | 'd6' {
    switch (holoType) {
      case 'hinge':
      case 'revolute':
        return 'revolute';
      case 'slider':
      case 'prismatic':
        return 'prismatic';
      case 'ball':
      case 'spherical':
        return 'spherical';
      case 'fixed':
        return 'fixed';
      case '6dof':
      case 'd6':
        return 'd6';
      default:
        return 'fixed';
    }
  }

  /** Map axis string to USD axis */
  private mapAxis(axis: unknown): 'X' | 'Y' | 'Z' {
    if (Array.isArray(axis)) {
      // Find dominant axis
      const absX = Math.abs(Number(axis[0]) || 0);
      const absY = Math.abs(Number(axis[1]) || 0);
      const absZ = Math.abs(Number(axis[2]) || 0);
      if (absX >= absY && absX >= absZ) return 'X';
      if (absY >= absX && absY >= absZ) return 'Y';
      return 'Z';
    }
    const axisStr = String(axis).toUpperCase();
    if (axisStr === 'X' || axisStr === 'Y' || axisStr === 'Z') {
      return axisStr;
    }
    return 'Z'; // Default axis
  }

  // ===========================================================================
  // COMPILATION
  // ===========================================================================

  /**
   * Compile HoloScript composition to USD ASCII with physics schemas
   */
  compile(composition: HoloComposition, agentToken: string, outputPath?: string): string {
    this.validateCompilerAccess(agentToken, outputPath);
    this.compositionName = this.sanitizeName(composition.name);
    this.lines = [];
    this.prims = [];
    this.joints = [];
    this.materials.clear();
    this.indentLevel = 0;

    // Extract physics prims from composition
    this.extractFromComposition(composition);

    // Generate USDA
    this.emitHeader(composition.name);
    this.emitBlank();

    // Define stage root
    this.emit(`def Xform "${this.sanitizeName(composition.name)}" (`);
    this.indentLevel++;
    this.emit(`kind = "component"`);
    this.indentLevel--;
    this.emit(`)
{`);
    this.indentLevel++;

    // Emit HoloScript semantic AST as customData (Metaverse Standards interop)
    if (this.options.embedSemanticAST) {
      this.emitSemanticCustomData(composition);
      this.emitBlank();
    }

    // Physics scene
    if (this.options.includePhysicsScene) {
      this.emitPhysicsScene();
      this.emitBlank();
    }

    // Physics materials
    if (this.materials.size > 0) {
      this.emitPhysicsMaterials();
      this.emitBlank();
    }

    // Root prim for articulation (if robot).
    // Trigger: either an explicit articulation_root trait on a prim, OR any
    // non-fixed joints present when enableArticulation is true (robot with joints
    // but no explicit root annotation still needs the ArticulationRoot wrapper).
    const hasExplicitRoot = this.prims.some((p) =>
      p.apis.some((a) => a.type === 'PhysicsArticulationRootAPI')
    );
    const hasNonFixedJoints = this.joints.some((j) => j.jointType !== 'fixed');
    const isRobot = hasExplicitRoot || hasNonFixedJoints;
    if (isRobot && this.options.enableArticulation) {
      this.emitArticulationRoot();
    } else {
      // Emit prims directly
      for (const prim of this.prims) {
        this.emitPrim(prim);
        this.emitBlank();
      }
    }

    // Emit joints
    for (const joint of this.joints) {
      this.emitJoint(joint);
      this.emitBlank();
    }

    // v4.2: Process all domain blocks (materials, physics, particles, post-fx, audio, weather)
    const domainBlocks = composition.domainBlocks ?? [];
    if (domainBlocks.length > 0) {
      this.emitBlank();
      this.emit(`# === v4.2 Domain Blocks ===`);

      const compiled = compileDomainBlocks(
        domainBlocks,
        {
          material: (block) => {
            const mat = compileMaterialBlock(block);
            return materialToUSD(mat);
          },
          physics: (block) => {
            const phys = compilePhysicsBlock(block);
            const urdf = physicsToURDF(phys);
            return (
              `# Physics: ${phys.keyword} "${phys.name || ''}"\n` +
              urdf
                .split('\n')
                .map((l) => `# URDF: ${l}`)
                .join('\n')
            );
          },
          vfx: (block) => {
            const ps = compileParticleBlock(block);
            return particlesToUSD(ps);
          },
          postfx: (block) => {
            const pp = compilePostProcessingBlock(block);
            return postProcessingToUSD(pp);
          },
          audio: (block) => {
            const audio = compileAudioSourceBlock(block);
            return audioSourceToUSD(audio);
          },
          weather: (block) => {
            const weather = compileWeatherBlock(block);
            return weatherToUSD(weather);
          },
        },
        (block) =>
          `# Domain block: ${block.domain}/${block.keyword} "${this.escapeStringValue(block.name as string, 'TypeScript')}"`
      );

      for (const output of compiled) {
        this.emitBlank();
        for (const line of output.split('\n')) {
          this.emit(line);
        }
      }
    }

    this.indentLevel--;
    this.emit(`}`);

    return this.lines.join('\n');
  }

  // ===========================================================================
  // HEADER EMISSION
  // ===========================================================================

  private emitHeader(name: string): void {
    const runtimeLabel =
      this.options.targetContext === 'isaac_sim'
        ? 'NVIDIA Isaac Sim / Isaac Lab'
        : this.options.targetContext === 'omniverse'
          ? 'NVIDIA Omniverse'
          : 'Generic USD Runtime';

    // Note: gravity is emitted in PhysicsScene, not in header
    this.emit(`#usda 1.0`);
    this.emit(`(`);
    this.indentLevel++;
    this.emit(`defaultPrim = "${this.sanitizeName(name)}"`);
    this.emit(`doc = "Generated by HoloScript USDPhysicsCompiler for ${runtimeLabel}"`);
    this.emit(`metersPerUnit = ${this.options.metersPerUnit}`);
    this.emit(`upAxis = "${this.options.upAxis}"`);
    this.emit(`timeCodesPerSecond = ${this.options.timeCodesPerSecond}`);
    this.emit(`customLayerData = {`);
    this.indentLevel++;
    this.emit(`string generator = "HoloScript v6.0"`);
    this.emit(`string targetRuntime = "${runtimeLabel}"`);
    this.emit(`string holoscript:targetContext = "${this.options.targetContext}"`);
    this.indentLevel--;
    this.emit(`}`);
    this.indentLevel--;
    this.emit(`)`);
    if (this.options.provenanceHash) {
      this.emit(`# Provenance Hash: ${this.options.provenanceHash}`);
    }
  }

  // ===========================================================================
  // PHYSICS SCENE
  // ===========================================================================

  private emitPhysicsScene(): void {
    const gravityMag = Math.sqrt(
      this.options.gravity[0] ** 2 + this.options.gravity[1] ** 2 + this.options.gravity[2] ** 2
    );

    // Normalize gravity direction
    const gravityDir: [number, number, number] =
      gravityMag > 0
        ? [
            this.options.gravity[0] / gravityMag,
            this.options.gravity[1] / gravityMag,
            this.options.gravity[2] / gravityMag,
          ]
        : [0, 0, -1];

    this.emit(`def PhysicsScene "PhysicsScene"`);
    this.emit(`{`);
    this.indentLevel++;
    this.emit(
      `float3 physics:gravityDirection = (${gravityDir[0]}, ${gravityDir[1]}, ${gravityDir[2]})`
    );
    this.emit(`float physics:gravityMagnitude = ${gravityMag}`);
    this.emit(`# Isaac Sim GPU dynamics`);
    this.emit(`bool physxScene:enableGPUDynamics = ${this.options.enableGPUDynamics}`);
    this.emit(`float physxScene:timestep = ${this.options.physicsTimestep}`);
    this.emit(`uint physxScene:solverType = 1  # TGS solver`);
    this.indentLevel--;
    this.emit(`}`);
  }

  // ===========================================================================
  // PHYSICS MATERIALS
  // ===========================================================================

  private emitPhysicsMaterials(): void {
    this.emit(`def Scope "PhysicsMaterials"`);
    this.emit(`{`);
    this.indentLevel++;

    for (const [_key, mat] of this.materials) {
      this.emit(`def Material "${this.escapeStringValue(mat.name as string, 'TypeScript')}" (`);
      this.indentLevel++;
      this.emit(`prepend apiSchemas = ["PhysicsMaterialAPI"]`);
      this.indentLevel--;
      this.emit(`)`);
      this.emit(`{`);
      this.indentLevel++;
      this.emit(`float physics:staticFriction = ${mat.staticFriction}`);
      this.emit(`float physics:dynamicFriction = ${mat.dynamicFriction}`);
      this.emit(`float physics:restitution = ${mat.restitution}`);
      if (mat.density !== undefined) {
        this.emit(`float physics:density = ${mat.density}`);
      }
      this.indentLevel--;
      this.emit(`}`);
    }

    this.indentLevel--;
    this.emit(`}`);
  }

  // ===========================================================================
  // ARTICULATION ROOT
  // ===========================================================================

  private emitArticulationRoot(): void {
    this.emit(`def Xform "RobotArticulation" (`);
    this.indentLevel++;
    this.emit(`prepend apiSchemas = ["PhysicsArticulationRootAPI"]`);
    this.indentLevel--;
    this.emit(`)`);
    this.emit(`{`);
    this.indentLevel++;

    // Articulation settings
    this.emit(`bool physics:articulationEnabled = true`);
    this.emit(`# Isaac Sim articulation settings`);
    this.emit(`bool physxArticulation:enabledSelfCollisions = false`);
    this.emit(`uint physxArticulation:solverPositionIterationCount = 32`);
    this.emit(`uint physxArticulation:solverVelocityIterationCount = 1`);
    this.emitBlank();

    // Emit child prims
    for (const prim of this.prims) {
      this.emitPrim(prim);
      this.emitBlank();
    }

    this.indentLevel--;
    this.emit(`}`);
  }

  // ===========================================================================
  // PRIM EMISSION
  // ===========================================================================

  private emitPrim(prim: USDPhysicsPrim): void {
    // Collect API schemas
    const apiSchemas = prim.apis
      .map((api) => {
        switch (api.type) {
          case 'PhysicsRigidBodyAPI':
            return 'PhysicsRigidBodyAPI';
          case 'PhysicsCollisionAPI':
            return 'PhysicsCollisionAPI';
          case 'PhysicsMassAPI':
            return 'PhysicsMassAPI';
          case 'PhysicsArticulationRootAPI':
            return 'PhysicsArticulationRootAPI';
          default:
            return null;
        }
      })
      .filter(Boolean);

    // Emit prim definition
    if (apiSchemas.length > 0) {
      const schemasStr = apiSchemas.map((s) => `"${s}"`).join(', ');
      this.emit(
        `def ${prim.typeName} "${this.escapeStringValue(prim.name as string, 'TypeScript')}" (`
      );
      this.indentLevel++;
      this.emit(`prepend apiSchemas = [${schemasStr}]`);
      this.indentLevel--;
      this.emit(`)`);
    } else {
      this.emit(
        `def ${prim.typeName} "${this.escapeStringValue(prim.name as string, 'TypeScript')}"`
      );
    }

    this.emit(`{`);
    this.indentLevel++;

    if (prim.hidden) this.emit('token visibility = "invisible"');

    // Transform
    if (prim.translation) {
      this.emit(
        `double3 xformOp:translate = (${prim.translation[0]}, ${prim.translation[1]}, ${prim.translation[2]})`
      );
    }

    // Isaac Sim / Isaac Lab requires rotateXYZ (Euler) instead of orient (quatd)
    // for ArticulationView compatibility. Other contexts use quatd orient.
    const useEulerRotation = this.options.targetContext === 'isaac_sim';
    if (prim.rotation && !this.isIdentityQuaternion(prim.rotation)) {
      if (useEulerRotation) {
        // Convert quaternion back to Euler degrees for Isaac Lab
        const euler = this.quaternionToEulerDegrees(prim.rotation);
        this.emit(
          `float3 xformOp:rotateXYZ = (${euler[0].toFixed(4)}, ${euler[1].toFixed(4)}, ${euler[2].toFixed(4)})`
        );
      } else {
        this.emit(
          `quatd xformOp:orient = (${prim.rotation[3]}, ${prim.rotation[0]}, ${prim.rotation[1]}, ${prim.rotation[2]})`
        );
      }
    }
    if (prim.scale && !this.isUniformScale(prim.scale)) {
      this.emit(`double3 xformOp:scale = (${prim.scale[0]}, ${prim.scale[1]}, ${prim.scale[2]})`);
    }

    // xformOpOrder — Isaac Lab requires strict translate → rotateXYZ → scale ordering
    const hasTransform = prim.translation || prim.rotation || prim.scale;
    if (hasTransform) {
      const ops: string[] = [];
      if (prim.translation) ops.push('"xformOp:translate"');
      if (prim.rotation && !this.isIdentityQuaternion(prim.rotation)) {
        ops.push(useEulerRotation ? '"xformOp:rotateXYZ"' : '"xformOp:orient"');
      }
      if (prim.scale && !this.isUniformScale(prim.scale)) ops.push('"xformOp:scale"');
      this.emit(`uniform token[] xformOpOrder = [${ops.join(', ')}]`);
    }

    for (const line of prim.shape ?? []) this.emit(line);
    if (prim.color) {
      this.emit(`color3f[] primvars:displayColor = [(${prim.color.join(', ')})]`);
    }

    // Emit API-specific attributes
    for (const api of prim.apis) {
      this.emitAPIAttributes(api);
    }

    // Emit children
    for (const child of prim.children) {
      this.emitBlank();
      this.emitPrim(child);
    }

    this.indentLevel--;
    this.emit(`}`);
  }

  private isIdentityQuaternion(q: [number, number, number, number]): boolean {
    return (
      Math.abs(q[0]) < 0.0001 &&
      Math.abs(q[1]) < 0.0001 &&
      Math.abs(q[2]) < 0.0001 &&
      Math.abs(q[3] - 1) < 0.0001
    );
  }

  private isUniformScale(s: [number, number, number]): boolean {
    return (
      Math.abs(s[0] - 1) < 0.0001 && Math.abs(s[1] - 1) < 0.0001 && Math.abs(s[2] - 1) < 0.0001
    );
  }

  private emitAPIAttributes(api: USDPhysicsAPI): void {
    switch (api.type) {
      case 'PhysicsRigidBodyAPI':
        this.emitBlank();
        this.emit(`# PhysicsRigidBodyAPI`);
        this.emit(`bool physics:rigidBodyEnabled = ${api.rigidBodyEnabled}`);
        if (api.kinematicEnabled !== undefined) {
          this.emit(`bool physics:kinematicEnabled = ${api.kinematicEnabled}`);
        }
        if (api.startsAsleep !== undefined) {
          this.emit(`bool physics:startsAsleep = ${api.startsAsleep}`);
        }
        if (api.linearVelocity) {
          this.emit(
            `float3 physics:velocity = (${api.linearVelocity[0]}, ${api.linearVelocity[1]}, ${api.linearVelocity[2]})`
          );
        }
        if (api.angularVelocity) {
          this.emit(
            `float3 physics:angularVelocity = (${api.angularVelocity[0]}, ${api.angularVelocity[1]}, ${api.angularVelocity[2]})`
          );
        }
        break;

      case 'PhysicsCollisionAPI':
        this.emitBlank();
        this.emit(`# PhysicsCollisionAPI`);
        this.emit(`bool physics:collisionEnabled = ${api.collisionEnabled}`);
        // Emit collision geometry extents so Isaac Sim / Omniverse can resolve collision shapes
        if (api.collisionShape) {
          this.emit(`token physics:collisionShape = "${api.collisionShape}"`);
        }
        if (api.collisionSize) {
          this.emit(
            `float3 physics:collisionSize = (${api.collisionSize[0]}, ${api.collisionSize[1]}, ${api.collisionSize[2]})`
          );
        }
        if (api.collisionRadius !== undefined) {
          this.emit(`float physics:collisionRadius = ${api.collisionRadius}`);
        }
        if (api.collisionHeight !== undefined) {
          this.emit(`float physics:collisionHeight = ${api.collisionHeight}`);
        }
        break;

      case 'PhysicsMassAPI':
        this.emitBlank();
        this.emit(`# PhysicsMassAPI`);
        this.emit(`float physics:mass = ${api.mass}`);
        if (api.density !== undefined) {
          this.emit(`float physics:density = ${api.density}`);
        }
        if (api.centerOfMass) {
          this.emit(
            `point3f physics:centerOfMass = (${api.centerOfMass[0]}, ${api.centerOfMass[1]}, ${api.centerOfMass[2]})`
          );
        }
        if (api.diagonalInertia) {
          this.emit(
            `float3 physics:diagonalInertia = (${api.diagonalInertia[0]}, ${api.diagonalInertia[1]}, ${api.diagonalInertia[2]})`
          );
        }
        break;

      case 'PhysicsArticulationRootAPI':
        this.emitBlank();
        this.emit(`# PhysicsArticulationRootAPI`);
        this.emit(`bool physics:articulationEnabled = ${api.articulationEnabled}`);
        break;
    }
  }

  // ===========================================================================
  // JOINT EMISSION
  // ===========================================================================

  private emitJoint(joint: USDJointAPI): void {
    const jointClass = this.getUSDJointClass(joint.jointType);
    const hasLimits = joint.lowerLimit !== undefined || joint.upperLimit !== undefined;
    const hasDrives = joint.drives && joint.drives.length > 0;

    this.emit(`def ${jointClass} "${joint.body0}_to_${joint.body1}_joint"`);
    this.emit(`{`);
    this.indentLevel++;

    // Bodies
    this.emit(`rel physics:body0 = <${joint.body0}>`);
    this.emit(`rel physics:body1 = <${joint.body1}>`);

    // Local transforms
    if (joint.localPos0) {
      this.emit(
        `point3f physics:localPos0 = (${joint.localPos0[0]}, ${joint.localPos0[1]}, ${joint.localPos0[2]})`
      );
    }
    if (joint.localPos1) {
      this.emit(
        `point3f physics:localPos1 = (${joint.localPos1[0]}, ${joint.localPos1[1]}, ${joint.localPos1[2]})`
      );
    }
    if (joint.localRot0) {
      this.emit(
        `quatf physics:localRot0 = (${joint.localRot0[3]}, ${joint.localRot0[0]}, ${joint.localRot0[1]}, ${joint.localRot0[2]})`
      );
    }
    if (joint.localRot1) {
      this.emit(
        `quatf physics:localRot1 = (${joint.localRot1[3]}, ${joint.localRot1[0]}, ${joint.localRot1[1]}, ${joint.localRot1[2]})`
      );
    }

    // Axis (for revolute/prismatic)
    if (joint.jointType === 'revolute' || joint.jointType === 'prismatic') {
      this.emit(`token physics:axis = "${joint.axis || 'Z'}"`);
    }

    // Limits
    if (hasLimits) {
      this.emitBlank();
      this.emit(`# Joint limits`);
      if (joint.lowerLimit !== undefined) {
        this.emit(`float physics:lowerLimit = ${joint.lowerLimit}`);
      }
      if (joint.upperLimit !== undefined) {
        this.emit(`float physics:upperLimit = ${joint.upperLimit}`);
      }
    }

    // Drives
    if (hasDrives) {
      for (const drive of joint.drives!) {
        this.emitDrive(drive, joint.axis || 'Z');
      }
    }

    this.indentLevel--;
    this.emit(`}`);
  }

  private getUSDJointClass(jointType: string): string {
    switch (jointType) {
      case 'revolute':
        return 'PhysicsRevoluteJoint';
      case 'prismatic':
        return 'PhysicsPrismaticJoint';
      case 'spherical':
        return 'PhysicsSphericalJoint';
      case 'fixed':
        return 'PhysicsFixedJoint';
      case 'd6':
        return 'PhysicsD6Joint';
      default:
        return 'PhysicsFixedJoint';
    }
  }

  private emitDrive(drive: USDDriveAPI, axis: string): void {
    const driveAttr = `physics:${axis.toLowerCase()}Drive`;

    this.emitBlank();
    this.emit(`# PhysicsDriveAPI`);
    this.emit(`token ${driveAttr}:type = "${drive.driveType}"`);

    if (drive.maxForce !== undefined) {
      this.emit(`float ${driveAttr}:maxForce = ${drive.maxForce}`);
    }
    if (drive.targetPosition !== undefined) {
      this.emit(`float ${driveAttr}:targetPosition = ${drive.targetPosition}`);
    }
    if (drive.targetVelocity !== undefined) {
      this.emit(`float ${driveAttr}:targetVelocity = ${drive.targetVelocity}`);
    }
    if (drive.stiffness !== undefined) {
      this.emit(`float ${driveAttr}:stiffness = ${drive.stiffness}`);
    }
    if (drive.damping !== undefined) {
      this.emit(`float ${driveAttr}:damping = ${drive.damping}`);
    }
  }

  // ===========================================================================
  // EXTRACTION FROM COMPOSITION
  // ===========================================================================

  private extractFromComposition(composition: HoloComposition): void {
    // Add default material
    this.materials.set('default', {
      path: '/PhysicsMaterials/DefaultMaterial',
      name: 'DefaultMaterial',
      staticFriction: this.options.defaultStaticFriction,
      dynamicFriction: this.options.defaultDynamicFriction,
      restitution: this.options.defaultRestitution,
    });

    // Process objects
    if (composition.objects) {
      for (const obj of composition.objects) {
        const prim = this.processObject(obj);
        if (prim) {
          this.prims.push(prim);
        }
      }
    }

    // Process spatial groups (potential articulation hierarchies)
    if (composition.spatialGroups) {
      for (const group of composition.spatialGroups) {
        const groupPrims = this.processSpatialGroup(group);
        this.prims.push(...groupPrims);
      }
    }
  }

  private processObject(obj: HoloObjectDecl, parentPath?: string): USDPhysicsPrim | null {
    const name = this.sanitizeName(obj.name);
    const path = parentPath ? `${parentPath}/${name}` : name;

    // Check for traits
    const hasPhysics = this.hasTrait(obj, 'physics') || this.hasTrait(obj, 'rigid');
    const hasCollider = this.hasTrait(obj, 'collidable') || this.hasTrait(obj, 'trigger');
    const isKinematic = this.hasTrait(obj, 'kinematic');
    const isArticulationRoot = this.hasTrait(obj, 'articulation_root');

    // Get trait configs
    const physicsConfig = this.getTraitConfig(obj, 'physics') || {};
    const jointConfig = this.extractJointConfig(obj);

    // Get geometry
    const geometry = this.extractGeometry(obj);
    const position = this.extractPosition(obj);
    const rotation = this.extractRotation(obj);
    const scale = this.extractScale(obj);

    // Determine prim type
    let typeName = 'Xform';
    if (geometry) {
      typeName = geometry.type === 'Reference' ? 'Xform' : geometry.type;
    }
    let shape: string[] | undefined;
    let drawnScale = scale;
    const color = this.colorOf(obj);
    if (typeName === 'Capsule' && scale[0] === scale[2] && !obj.children?.length) {
      // USD makes a capsule of its own round when it is given its real size.
      const [wide, high] = scale;
      const between = Math.max(0, high - wide);
      shape = [
        'uniform token axis = "Y"',
        `double height = ${between}`,
        `double radius = ${wide / 2}`,
      ];
      drawnScale = [1, 1, 1];
    } else if (typeName !== 'Xform') {
      [typeName, shape] = this.shapeOf(obj, this.shapeWord(obj)!) ?? this.shapeOf(obj, 'cube')!;
    }

    // Build APIs
    const apis: USDPhysicsAPI[] = [];

    if (hasPhysics) {
      apis.push({
        type: 'PhysicsRigidBodyAPI',
        rigidBodyEnabled: true,
        kinematicEnabled: isKinematic,
      });
    }

    if (hasCollider || hasPhysics) {
      const collisionApi: USDCollisionAPI = {
        type: 'PhysicsCollisionAPI',
        collisionEnabled: true,
      };
      // Populate collision geometry extents from extracted geometry
      if (geometry && geometry.type !== 'Reference') {
        collisionApi.collisionShape = geometry.type;
        if (geometry.size) {
          collisionApi.collisionSize = geometry.size;
        }
        if (geometry.radius !== undefined) {
          collisionApi.collisionRadius = geometry.radius;
        }
        // For cylinder/capsule/cone, extract height from scale Y axis
        if (
          geometry.type === 'Cylinder' ||
          geometry.type === 'Capsule' ||
          geometry.type === 'Cone'
        ) {
          collisionApi.collisionHeight = scale[1]; // Y-axis height
        }
      }
      apis.push(collisionApi);
    }

    if (hasPhysics) {
      const mass = (physicsConfig.mass as number) ?? this.options.defaultMass;
      apis.push({
        type: 'PhysicsMassAPI',
        mass,
      });
    }

    if (isArticulationRoot) {
      apis.push({
        type: 'PhysicsArticulationRootAPI',
        articulationEnabled: true,
      });
    }

    // Process joint
    if (jointConfig) {
      // Accept both 'type' (USD convention) and 'jointType' (HoloScript trait convention)
      const jointType = this.mapJointType(
        String(jointConfig.type || jointConfig.jointType || 'fixed')
      );
      // Build USD prim paths for joint body references.
      // body0: if connectedBody is specified, resolve it as a path under the
      //   articulation root; if not, use the root Xform path as the fixed base.
      // body1: always the object's own prim path.
      const rawParentBody = String(jointConfig.connectedBody || '');
      const articulationRoot = `/${this.compositionName}`;
      const body0Path = rawParentBody
        ? rawParentBody.startsWith('/')
          ? rawParentBody
          : `${articulationRoot}/${this.sanitizeName(rawParentBody)}`
        : articulationRoot;
      const body1Path = `/${this.compositionName}/${this.sanitizeName(name)}`;
      const axis = this.mapAxis(jointConfig.axis);

      const joint: USDJointAPI = {
        type: 'PhysicsJoint',
        jointType,
        body0: body0Path,
        body1: body1Path,
        axis,
      };

      // Limits
      if (jointConfig.lowerLimit !== undefined || jointConfig.upperLimit !== undefined) {
        const isRevolute = jointType === 'revolute';
        joint.lowerLimit =
          jointConfig.lowerLimit !== undefined
            ? isRevolute
              ? Number(jointConfig.lowerLimit) * (Math.PI / 180)
              : Number(jointConfig.lowerLimit)
            : undefined;
        joint.upperLimit =
          jointConfig.upperLimit !== undefined
            ? isRevolute
              ? Number(jointConfig.upperLimit) * (Math.PI / 180)
              : Number(jointConfig.upperLimit)
            : undefined;
      }

      // Motor/Drive
      if (jointConfig.motor) {
        const motorConfig = jointConfig.motor as Record<string, unknown>;
        joint.drives = [
          {
            type: 'PhysicsDriveAPI',
            driveType: (motorConfig.type as 'position' | 'velocity' | 'force') || 'position',
            maxForce: motorConfig.maxForce as number,
            stiffness: motorConfig.stiffness as number,
            damping: motorConfig.damping as number,
          },
        ];
      }

      this.joints.push(joint);
    }

    const hidden = isHidden(obj) || undefined;
    const place = { path, name, translation: position, rotation, scale: drawnScale, hidden };
    if (!obj.children?.length) return { ...place, typeName, shape, color, children: [], apis };

    // USD puts nothing inside a shape. So both the shape and what is in it are in an Xform.
    const shared = sizesItsParts(obj.properties?.find(({ key }) => key === 'scale_parts')?.value);
    const inside = obj.children
      .map((child) => this.processObject(child, path))
      .filter((prim): prim is USDPhysicsPrim => prim !== null);
    const isCollision = (api: USDPhysicsAPI) => api.type === 'PhysicsCollisionAPI';
    if (shape) {
      const shapeName = inside.some((prim) => prim.name === 'Geometry')
        ? `${name}_Geometry`
        : 'Geometry';
      inside.unshift({
        path: `${path}/${shapeName}`,
        name: shapeName,
        typeName,
        shape,
        color,
        // A part keeps its own size, so the size of the thing is on its shape (SceneParts.ts).
        ...(shared ? {} : { scale: drawnScale }),
        children: [],
        apis: apis.filter(isCollision),
      });
    }
    return {
      ...place,
      ...(shared ? {} : { scale: undefined }),
      typeName: 'Xform',
      children: inside,
      apis: shape ? apis.filter((api) => !isCollision(api)) : apis,
    };
  }

  private processSpatialGroup(group: HoloSpatialGroup, parentPath?: string): USDPhysicsPrim[] {
    const prims: USDPhysicsPrim[] = [];
    const groupName = this.sanitizeName(group.name);

    // Create group Xform
    const word = (key: string) => group.properties?.find((p) => p.key === key)?.value;
    const three = (value: HoloValue | undefined) =>
      Array.isArray(value) && value.length >= 3
        ? ([0, 1, 2].map((i) => Number(value[i]) || 0) as [number, number, number])
        : undefined;
    const turn = three(word('rotation'))?.map((degrees) => (degrees * Math.PI) / 180);
    const groupPrim: USDPhysicsPrim = {
      path: parentPath ? `${parentPath}/${groupName}` : groupName,
      name: groupName,
      typeName: 'Xform',
      translation: three(word('position')),
      rotation: turn && this.eulerToQuaternion(turn[0], turn[1], turn[2]),
      scale: word('scale') ? this.sizeOf(word('scale')) : undefined,
      children: [],
      apis: [],
    };

    // Check if this is a robot (has articulation)
    const hasRobotObjects = group.objects?.some((obj) => this.hasTrait(obj, 'joint'));
    if (hasRobotObjects) {
      groupPrim.apis.push({
        type: 'PhysicsArticulationRootAPI',
        articulationEnabled: true,
      });
    }

    // Process objects in group
    if (group.objects) {
      for (const obj of group.objects) {
        const childPrim = this.processObject(obj, groupPrim.path);
        if (childPrim) {
          groupPrim.children.push(childPrim);
        }
      }
    }

    for (const inner of group.groups ?? []) {
      groupPrim.children.push(...this.processSpatialGroup(inner, groupPrim.path));
    }

    prims.push(groupPrim);
    return prims;
  }
  // ===========================================================================
  // SEMANTIC AST EMBEDDING (Metaverse Standards Forum interoperability)
  // ===========================================================================

  /**
   * Emit a `customData` block on the root Xform carrying a compact
   * representation of the HoloScript semantic AST.
   *
   * This enables downstream consumers (Omniverse extensions, Isaac Lab
   * pipelines, or any USD-aware tool) to read the original behavioral
   * intent without needing a HoloScript parser.
   *
   * The payload follows the MSF 3D Asset Interoperability WG recommendation
   * of placing behavioral metadata in `customData` (USD) or `extras` (glTF).
   */
  private emitSemanticCustomData(composition: HoloComposition): void {
    this.emit(`# HoloScript Semantic AST (MSF Interoperability)`);
    this.emit(`customData = {`);
    this.indentLevel++;

    this.emit(`string holoscript:version = "6.0"`);
    this.emit(
      `string holoscript:compositionName = "${this.escapeStringValue(composition.name, 'USD')}"`
    );

    // Emit object manifest
    const objectNames = (composition.objects || []).map((o) => o.name);
    if (objectNames.length > 0) {
      const namesStr = objectNames.map((n) => `"${this.escapeStringValue(n, 'USD')}"`).join(', ');
      this.emit(`string[] holoscript:objects = [${namesStr}]`);
    }

    // Emit trait manifest (unique trait names across all objects)
    const allTraits = new Set<string>();
    for (const obj of composition.objects || []) {
      for (const trait of obj.traits || []) {
        const tName = typeof trait === 'string' ? trait : trait.name;
        allTraits.add(tName);
      }
    }
    if (allTraits.size > 0) {
      const traitsStr = [...allTraits]
        .map((t) => `"${this.escapeStringValue(t, 'USD')}"`)
        .join(', ');
      this.emit(`string[] holoscript:traits = [${traitsStr}]`);
    }

    // Emit spatial group manifest
    const groupNames = (composition.spatialGroups || []).map((g) => g.name);
    if (groupNames.length > 0) {
      const groupsStr = groupNames.map((n) => `"${this.escapeStringValue(n, 'USD')}"`).join(', ');
      this.emit(`string[] holoscript:spatialGroups = [${groupsStr}]`);
    }

    // Emit target context for downstream consumers
    this.emit(`string holoscript:targetContext = "${this.options.targetContext}"`);

    this.indentLevel--;
    this.emit(`}`);
  }

  /**
   * Convert a quaternion (x, y, z, w) back to Euler angles in degrees.
   * Used when targetContext === 'isaac_sim' requires rotateXYZ ops.
   */
  private quaternionToEulerDegrees(q: [number, number, number, number]): [number, number, number] {
    const [x, y, z, w] = q;
    const RAD2DEG = 180 / Math.PI;

    // Pitched straight up or down, roll and yaw are one turn, which only their sum tells.
    if (Math.abs(w * y - z * x) > 0.4999999) {
      return [2 * Math.atan2(x, w) * RAD2DEG, Math.sign(w * y - z * x) * 90, 0];
    }

    // Roll (X)
    const sinr_cosp = 2 * (w * x + y * z);
    const cosr_cosp = 1 - 2 * (x * x + y * y);
    const roll = Math.atan2(sinr_cosp, cosr_cosp) * RAD2DEG;

    // Pitch (Y)
    const sinp = 2 * (w * y - z * x);
    const pitch = Math.abs(sinp) >= 1 ? Math.sign(sinp) * 90 : Math.asin(sinp) * RAD2DEG;

    // Yaw (Z)
    const siny_cosp = 2 * (w * z + x * y);
    const cosy_cosp = 1 - 2 * (y * y + z * z);
    const yaw = Math.atan2(siny_cosp, cosy_cosp) * RAD2DEG;

    return [roll, pitch, yaw];
  }
}

// =============================================================================
// CONVENIENCE FUNCTIONS
// =============================================================================

/**
 * Compile HoloScript composition to USD Physics format
 */
export function compileToUSDPhysics(
  composition: HoloComposition,
  options?: USDPhysicsCompilerOptions
): string {
  const compiler = new USDPhysicsCompiler(options);
  return compiler.compile(composition, 'system');
}

/**
 * Generate Isaac Sim compatible USD from HoloScript
 */
export function compileForIsaacSim(
  composition: HoloComposition,
  options?: Partial<USDPhysicsCompilerOptions>
): string {
  const isaacOptions: USDPhysicsCompilerOptions = {
    upAxis: 'Z',
    metersPerUnit: 1.0,
    enableGPUDynamics: true,
    enableArticulation: true,
    timeCodesPerSecond: 60,
    ...options,
  };
  const compiler = new USDPhysicsCompiler(isaacOptions);
  return compiler.compile(composition, 'system');
}
