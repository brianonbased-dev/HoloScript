/**
 * USDZ Pipeline for HoloScript
 *
 * Generates USD ASCII (.usda) files from HoloScript compositions.
 * USDA files can be converted to USDZ using Apple's usdz_converter or
 * Python's pxr library.
 *
 * Pipeline: HoloScript AST → USDA (text) → usdz_converter → .usdz
 *
 * @version 1.0.0
 */

import type {
  HoloComposition,
  HoloObjectDecl,
  HoloSpatialGroup,
  HoloValue,
} from '../parser/HoloCompositionTypes';
import {
  compileDomainBlocks,
  compileMaterialBlock,
  compilePhysicsBlock,
  compileParticleBlock,
  compilePostProcessingBlock,
  compileAudioSourceBlock,
  compileWeatherBlock,
  materialToUSD,
  particlesToUSD,
  postProcessingToUSD,
  audioSourceToUSD,
  weatherToUSD,
  compileNarrativeBlock,
  narrativeToUSDA,
  compilePaymentBlock,
  paymentToUSDA,
  compileHealthcareBlock,
  healthcareToUSDA,
  compileRoboticsBlock,
  roboticsToUSDA,
  compileIoTBlock,
  iotToUSDA,
  compileDataVizBlock,
  datavizToUSDA,
  compileEducationBlock,
  educationToUSDA,
  compileMusicBlock,
  musicToUSDA,
  compileArchitectureBlock,
  architectureToUSDA,
  compileWeb3Block,
  web3ToUSDA,
  compileProceduralBlock,
  proceduralToUSDA,
  compileRenderingBlock,
  renderingToUSDA,
  compileNavigationBlock,
  navigationToUSDA,
  compileInputBlock,
  inputToUSDA,
} from './DomainBlockCompilerMixin';
import { MATERIAL_PRESETS } from './scene-presets';
import { lightNumbers } from './colorNumbers';
import {
  changes,
  joinTracks,
  readMoves,
  sceneClips,
  type ClipTrack,
  type ClipTracks,
  type Moves,
  type MovingThing,
} from './SceneClips';
import { planeLiesFlat } from './ScenePlaces';
import { usdShape, usdTurn } from './usdShapes';
import { holderName, sizeToTakeBack, takenBack } from './SceneParts';
import { readModelFile } from './gltf/model-files';
import { usdModel } from './usdModels';
import { drawsNothing, isHidden, modelFile } from './SceneShapes';

function presetString(p: Record<string, unknown>, k: string): string | undefined {
  const v = p[k];
  return typeof v === 'string' ? v : undefined;
}

function presetNumber(p: Record<string, unknown>, k: string): number | undefined {
  const v = p[k];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function presetBoolean(p: Record<string, unknown>, k: string): boolean | undefined {
  const v = p[k];
  return typeof v === 'boolean' ? v : undefined;
}

// =============================================================================
// TYPES
// =============================================================================

export interface USDZPipelineOptions {
  /** Default up axis (Y or Z) */
  upAxis?: 'Y' | 'Z';
  /** Meters per unit */
  metersPerUnit?: number;
  /** Include animations */
  includeAnimations?: boolean;
  /** Export materials */
  exportMaterials?: boolean;
  /** Default material */
  defaultMaterial?: string;
  /** Pre-loaded texture image data keyed by path/name (PNG or JPEG bytes) */
  textureData?: Record<string, Uint8Array>;
  /**
   * The 3D models the scene names, by the name it gives them (`modelFiles`): the bytes of a .glb, or
   * of a .gltf that holds its own data. One that is not here is left out, and `warnings` says so.
   */
  modelData?: Record<string, Uint8Array>;
}

export interface USDMaterial {
  name: string;
  baseColor?: [number, number, number];
  metallic?: number;
  roughness?: number;
  emissiveColor?: [number, number, number];
  emissiveIntensity?: number;
  opacity?: number;
  ior?: number;
  // Advanced PBR
  clearcoat?: number;
  clearcoatRoughness?: number;
  transmission?: number;
  thickness?: number;
  attenuationColor?: [number, number, number];
  attenuationDistance?: number;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: [number, number, number];
  iridescence?: number;
  iridescenceIOR?: number;
  anisotropy?: number;
  anisotropyRotation?: number;
  // Texture references
  textureMaps?: Record<string, string>;
  /** What changes as time goes on, by the name of the shader's input. */
  moves?: Record<string, ClipTrack>;
}

export interface USDGeometry {
  type: 'sphere' | 'cube' | 'cylinder' | 'cone' | 'plane' | 'mesh';
  radius?: number;
  size?: [number, number, number];
  height?: number;
  /** Custom mesh data */
  points?: number[][];
  faceVertexCounts?: number[];
  faceVertexIndices?: number[];
}

export interface USDXform {
  name: string;
  translation?: [number, number, number];
  rotation?: [number, number, number]; // Euler angles in degrees
  scale?: [number, number, number];
  geometry?: USDGeometry;
  material?: string;
  children?: USDXform[];
}

/** Moments in a second. A moment can also be between two. */
const TIME_CODES = 24;

export interface USDADocument {
  header: string;
  stage: string;
  materials: string;
  prims: string;
}

// =============================================================================
// USDZ PIPELINE
// =============================================================================

export class USDZPipeline {
  private options: Required<USDZPipelineOptions>;
  private materials: Map<string, USDMaterial> = new Map();
  private indentLevel: number = 0;
  /** What moves by itself, and how long until it all is where it began. */
  private moving: MovingThing<object>[] = [];
  private tracks = new Map<object, ClipTracks>();
  private seconds = 0;
  /** Each model is written once, and referred to wherever it stands. */
  private models = new Map<string, { path: string; lines: string[] } | undefined>();
  private pictures = new Map<string, Uint8Array>();
  /** What of the scene last written is not in the file. */
  warnings: string[] = [];

  constructor(options: USDZPipelineOptions = {}) {
    this.options = {
      upAxis: options.upAxis ?? 'Y',
      metersPerUnit: options.metersPerUnit ?? 1.0,
      includeAnimations: options.includeAnimations ?? true,
      exportMaterials: options.exportMaterials ?? true,
      defaultMaterial: options.defaultMaterial ?? 'DefaultMaterial',
      textureData: options.textureData ?? {},
      modelData: options.modelData ?? {},
    };
  }

  /**
   * Generate USDA from a HoloScript composition
   */
  generateUSDA(composition: HoloComposition): string {
    this.materials.clear();
    this.models.clear();
    this.pictures.clear();
    this.warnings = [];
    this.indentLevel = 0;

    const doc = this.buildDocument(composition);

    return [doc.header, doc.stage, doc.materials, doc.prims].join('\n\n');
  }

  /**
   * Generate a binary USDZ (uncompressed ZIP with 64-byte alignment)
   * containing the USDA file and any embedded texture data.
   */
  generateUSDZ(composition: HoloComposition): Uint8Array {
    const usda = this.generateUSDA(composition);
    const usdaBytes = new TextEncoder().encode(usda);
    const usdaName = `${this.sanitizeName(composition.name)}.usda`;

    const files: Array<{ name: string; data: Uint8Array }> = [{ name: usdaName, data: usdaBytes }];

    // Add texture files
    if (this.options.textureData) {
      for (const [path, data] of Object.entries(this.options.textureData)) {
        if (data && data.length > 0) {
          const texPath = path.startsWith('textures/') ? path : `textures/${path}`;
          files.push({ name: texPath, data });
        }
      }
    }

    for (const [name, data] of this.pictures) files.push({ name, data });

    return USDZPipeline.createUncompressedZip(files);
  }

  /**
   * Create an uncompressed ZIP with 64-byte aligned file data.
   * USDZ requires uncompressed storage and 64-byte alignment per Apple spec.
   */
  private static createUncompressedZip(
    files: Array<{ name: string; data: Uint8Array }>
  ): Uint8Array {
    const localHeaders: Array<{
      offset: number;
      nameBytes: Uint8Array;
      crc: number;
      size: number;
    }> = [];
    const chunks: Uint8Array[] = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = new TextEncoder().encode(file.name);
      const crc = USDZPipeline.crc32(file.data);

      // Local file header (30 bytes + name + extra)
      const headerSize = 30 + nameBytes.length;
      // Calculate padding for 64-byte alignment of data
      const paddingNeeded = (64 - ((offset + headerSize) % 64)) % 64;
      const extraField = new Uint8Array(paddingNeeded);

      const header = new Uint8Array(30 + nameBytes.length + paddingNeeded);
      const view = new DataView(header.buffer);

      // Local file header signature
      view.setUint32(0, 0x04034b50, true);
      // Version needed to extract
      view.setUint16(4, 20, true);
      // General purpose bit flag
      view.setUint16(6, 0, true);
      // Compression method (0 = store)
      view.setUint16(8, 0, true);
      // Last mod time/date
      view.setUint16(10, 0, true);
      view.setUint16(12, 0, true);
      // CRC-32
      view.setUint32(14, crc, true);
      // Compressed size
      view.setUint32(18, file.data.length, true);
      // Uncompressed size
      view.setUint32(22, file.data.length, true);
      // File name length
      view.setUint16(26, nameBytes.length, true);
      // Extra field length
      view.setUint16(28, paddingNeeded, true);
      // File name
      header.set(nameBytes, 30);
      // Extra field (padding)
      header.set(extraField, 30 + nameBytes.length);

      localHeaders.push({ offset, nameBytes, crc, size: file.data.length });
      chunks.push(header);
      chunks.push(file.data);
      offset += header.length + file.data.length;
    }

    // Central directory
    const centralDirOffset = offset;
    for (let i = 0; i < files.length; i++) {
      const { nameBytes, crc, size } = localHeaders[i];
      const localOffset = localHeaders[i].offset;

      const entry = new Uint8Array(46 + nameBytes.length);
      const view = new DataView(entry.buffer);

      // Central directory file header signature
      view.setUint32(0, 0x02014b50, true);
      // Version made by
      view.setUint16(4, 20, true);
      // Version needed to extract
      view.setUint16(6, 20, true);
      // Flags
      view.setUint16(8, 0, true);
      // Compression method
      view.setUint16(10, 0, true);
      // Last mod time/date
      view.setUint16(12, 0, true);
      view.setUint16(14, 0, true);
      // CRC-32
      view.setUint32(16, crc, true);
      // Compressed size
      view.setUint32(20, size, true);
      // Uncompressed size
      view.setUint32(24, size, true);
      // File name length
      view.setUint16(28, nameBytes.length, true);
      // Extra field length
      view.setUint16(30, 0, true);
      // File comment length
      view.setUint16(32, 0, true);
      // Disk number start
      view.setUint16(34, 0, true);
      // Internal file attributes
      view.setUint16(36, 0, true);
      // External file attributes
      view.setUint32(38, 0, true);
      // Relative offset of local header
      view.setUint32(42, localOffset, true);
      // File name
      entry.set(nameBytes, 46);

      chunks.push(entry);
      offset += entry.length;
    }

    const centralDirSize = offset - centralDirOffset;

    // End of central directory record
    const eocd = new Uint8Array(22);
    const eocdView = new DataView(eocd.buffer);
    // Signature
    eocdView.setUint32(0, 0x06054b50, true);
    // Disk number
    eocdView.setUint16(4, 0, true);
    // Disk where central dir starts
    eocdView.setUint16(6, 0, true);
    // Number of central dir records on this disk
    eocdView.setUint16(8, files.length, true);
    // Total number of central dir records
    eocdView.setUint16(10, files.length, true);
    // Size of central directory
    eocdView.setUint32(12, centralDirSize, true);
    // Offset of central directory
    eocdView.setUint32(16, centralDirOffset, true);
    // Comment length
    eocdView.setUint16(20, 0, true);

    chunks.push(eocd);
    offset += eocd.length;

    // Concatenate all chunks
    const result = new Uint8Array(offset);
    let pos = 0;
    for (const chunk of chunks) {
      result.set(chunk, pos);
      pos += chunk.length;
    }

    return result;
  }

  /**
   * Compute CRC-32 checksum for ZIP entries
   */
  private static crc32(data: Uint8Array): number {
    // Build CRC lookup table on first call
    if (!USDZPipeline._crc32Table) {
      const table = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let j = 0; j < 8; j++) {
          c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[i] = c;
      }
      USDZPipeline._crc32Table = table;
    }

    let crc = 0xffffffff;
    for (let i = 0; i < data.length; i++) {
      crc = USDZPipeline._crc32Table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }
  private static _crc32Table: Uint32Array | null = null;

  /**
   * Build the complete USDA document
   */
  private buildDocument(composition: HoloComposition): USDADocument {
    // Collect materials from objects
    this.collectMaterials(composition);
    this.collectMoves(composition);

    const header = this.generateHeader(composition.name);
    const stage = this.generateStageMetadata();
    const materials = this.options.exportMaterials ? this.generateMaterials() : '';
    const prims = this.generatePrims(composition);
    const domainBlocksOutput = this.generateDomainBlocks(composition);

    return {
      header,
      stage,
      materials: domainBlocksOutput ? `${materials}\n\n${domainBlocksOutput}` : materials,
      prims,
    };
  }

  /** A USD stage has one stretch of time, so what waits for a click has no place in it. */
  private collectMoves(composition: HoloComposition): void {
    this.moving = [];
    this.tracks.clear();
    this.seconds = 0;
    if (!this.options.includeAnimations) return;
    const add = (of: object, name: string, moves: Moves | null, word: (key: string) => unknown) => {
      if (!moves) return;
      const three = (value: unknown, unsaid: number) =>
        (typeof value === 'number'
          ? [value, value, value]
          : [0, 1, 2].map((i) => (Array.isArray(value) ? Number(value[i]) : NaN))
        ).map((n) => (Number.isFinite(n) ? n : unsaid)) as [number, number, number];
      const look = this.materials.get(`Material_${this.sanitizeName(name)}`);
      this.moving.push({
        of,
        name,
        moves: { ...moves, animations: moves.animations.filter(({ starts }) => starts) },
        rest: {
          position: three(word('position'), 0),
          rotation: three(word('rotation'), 0),
          scale: three(word('scale') || word('size'), 1),
          ...(look?.baseColor && { color: look.baseColor }),
          ...(look?.opacity !== undefined && { opacity: [look.opacity] }),
          ...(look?.emissiveColor && { emissive: look.emissiveColor }),
          ...(look?.emissiveIntensity !== undefined && {
            emissiveIntensity: [look.emissiveIntensity],
          }),
        },
      });
    };
    const things = (all: HoloObjectDecl[] | undefined) => {
      for (const one of all ?? []) {
        add(one, one.name, readMoves(one), (key) => this.findProp(one, key));
        things(one.children);
      }
    };
    const groups = (all: HoloSpatialGroup[] | undefined) => {
      for (const one of all ?? []) {
        const properties = one.properties;
        const word = (key: string) => properties?.find((said) => said.key === key)?.value;
        add(one, one.name, readMoves({ properties }), word);
        things(one.objects);
        groups(one.groups);
      }
    };
    things(composition.objects);
    groups(composition.spatialGroups);
    const [clip] = sceneClips(composition.name, this.moving);
    if (!clip) return;
    this.seconds = clip.seconds;
    for (const { of, tracks } of clip.things) this.tracks.set(of, tracks);
    for (const { of, name, rest } of this.moving) {
      const { color, opacity, dim, emissive, emissiveIntensity } = this.tracks.get(of) ?? {};
      const look = this.materials.get(`Material_${this.sanitizeName(name)}`);
      if (!look) continue;
      const seen = [opacity ?? rest.opacity ?? [1], dim ?? [1]] as [number[], number[]];
      const glow = [
        emissive ?? rest.emissive ?? [0, 0, 0],
        emissiveIntensity ?? rest.emissiveIntensity ?? [1],
      ] as [number[], number[]];
      look.moves = {
        ...(color && { diffuseColor: color }),
        ...((opacity || dim) && { opacity: joinTracks(seen, ([a], [b]) => [a * b]) }),
        ...((emissive || emissiveIntensity) && {
          emissiveColor: joinTracks(glow, (rgb, [n]) => rgb.map((part) => Math.min(1, part * n))),
        }),
      };
    }
  }

  /** `name` at each moment, after the line that says how it is when nothing moves. */
  private momentLines(name: string, track: ClipTrack | undefined): string[] {
    if (!track) return [];
    const plain = (n: number) => String(Math.round(n * 1e6) / 1e6 || 0);
    const says = track.times.map((time, i) => {
      const value = track.values[i].map(plain);
      const code = plain(time * TIME_CODES);
      return `${code}: ${value.length > 1 ? `(${value.join(', ')})` : value[0]}`;
    });
    return [`${name}.timeSamples = { ${says.join(', ')} }`];
  }

  /**
   * Generate USDA header
   */
  private generateHeader(name: string): string {
    return `#usda 1.0
(
    defaultPrim = "${this.sanitizeName(name)}"
    doc = "Generated by HoloScript USDZPipeline"
    metersPerUnit = ${this.options.metersPerUnit}
    upAxis = "${this.options.upAxis}"${this.seconds ? this.timeLines() : ''}
)`;
  }

  private timeLines(): string {
    return `
    startTimeCode = 0
    endTimeCode = ${Math.round(this.seconds * TIME_CODES * 1e6) / 1e6}
    timeCodesPerSecond = ${TIME_CODES}
    framesPerSecond = ${TIME_CODES}`;
  }

  /**
   * Generate stage metadata
   */
  private generateStageMetadata(): string {
    const lines: string[] = [];
    lines.push('# Stage Configuration');
    lines.push(`# Up Axis: ${this.options.upAxis}`);
    lines.push(`# Meters Per Unit: ${this.options.metersPerUnit}`);
    return lines.join('\n');
  }

  /**
   * Collect all materials from composition
   */
  private collectMaterials(composition: HoloComposition): void {
    // Add default material
    this.materials.set(this.options.defaultMaterial, {
      name: this.options.defaultMaterial,
      baseColor: [0.8, 0.8, 0.8],
      metallic: 0,
      roughness: 0.5,
    });

    // Collect from objects
    if (composition.objects) {
      for (const obj of composition.objects) {
        this.collectMaterialsFromObject(obj);
      }
    }

    // Collect from spatial groups
    if (composition.spatialGroups) {
      for (const group of composition.spatialGroups) {
        this.collectMaterialsFromGroup(group);
      }
    }
  }

  /**
   * Collect materials from a single object
   */
  private collectMaterialsFromObject(obj: HoloObjectDecl): void {
    const color = this.findProp(obj, 'color');
    const material = this.findProp(obj, 'material');
    const materialPreset = this.findProp(obj, 'materialPreset');
    const surface = this.findProp(obj, 'surface');

    const changing =
      this.options.includeAnimations &&
      changes(readMoves(obj), 'color', 'opacity', 'emissive', 'emissiveIntensity');
    const looks = ['emissive', 'opacity', 'metalness', 'metallic', 'roughness'];
    const says = looks.some((look) => this.findProp(obj, look) !== undefined);

    if (color || material || materialPreset || surface || says || changing) {
      const matName = `Material_${this.sanitizeName(obj.name)}`;
      const mat: USDMaterial = { name: matName };

      // 1. Named material preset (e.g., material: "glass")
      const presetName =
        typeof material === 'string'
          ? material
          : typeof materialPreset === 'string'
            ? materialPreset
            : undefined;
      if (presetName && MATERIAL_PRESETS[presetName]) {
        const preset = MATERIAL_PRESETS[presetName] as Record<string, unknown>;
        const colorStr = presetString(preset, 'color');
        if (colorStr) mat.baseColor = this.hexToRGB(colorStr);
        const metal = presetNumber(preset, 'metalness');
        if (metal !== undefined) mat.metallic = metal;
        const rough = presetNumber(preset, 'roughness');
        if (rough !== undefined) mat.roughness = rough;
        const op = presetNumber(preset, 'opacity');
        if (op !== undefined) mat.opacity = op;
        const emissiveStr = presetString(preset, 'emissive');
        if (emissiveStr) mat.emissiveColor = this.hexToRGB(emissiveStr);
        const emissiveInt = presetNumber(preset, 'emissiveIntensity');
        if (emissiveInt !== undefined) mat.emissiveIntensity = emissiveInt;
        const trans = presetNumber(preset, 'transmission');
        if (trans !== undefined) mat.transmission = trans;
        const ior = presetNumber(preset, 'ior');
        if (ior !== undefined) mat.ior = ior;
        const thick = presetNumber(preset, 'thickness');
        if (thick !== undefined) mat.thickness = thick;
        const cc = presetNumber(preset, 'clearcoat');
        if (cc !== undefined) mat.clearcoat = cc;
        const ccr = presetNumber(preset, 'clearcoatRoughness');
        if (ccr !== undefined) mat.clearcoatRoughness = ccr;
        const sheen = presetNumber(preset, 'sheen');
        if (sheen !== undefined) mat.sheen = sheen;
        const sheenR = presetNumber(preset, 'sheenRoughness');
        if (sheenR !== undefined) mat.sheenRoughness = sheenR;
        const sheenColorStr = presetString(preset, 'sheenColor');
        if (sheenColorStr) mat.sheenColor = this.hexToRGB(sheenColorStr);
        const irid = presetNumber(preset, 'iridescence');
        if (irid !== undefined) mat.iridescence = irid;
        const iridIor = presetNumber(preset, 'iridescenceIOR');
        if (iridIor !== undefined) mat.iridescenceIOR = iridIor;
        const aniso = presetNumber(preset, 'anisotropy');
        if (aniso !== undefined) mat.anisotropy = aniso;
        const anisoRot = presetNumber(preset, 'anisotropyRotation');
        if (anisoRot !== undefined) mat.anisotropyRotation = anisoRot;
        const attColorStr = presetString(preset, 'attenuationColor');
        if (attColorStr) mat.attenuationColor = this.hexToRGB(attColorStr);
        const attDist = presetNumber(preset, 'attenuationDistance');
        if (attDist !== undefined) mat.attenuationDistance = attDist;
        if (presetBoolean(preset, 'transparent') && mat.opacity === undefined) mat.opacity = 0.99;
      }

      // 2. Direct color override
      if (typeof color === 'string') {
        mat.baseColor = this.hexToRGB(color);
      } else if (Array.isArray(color)) {
        mat.baseColor = color as [number, number, number];
      }

      // 3. Material object (inline material definition)
      if (typeof material === 'object' && material !== null) {
        const m = material as Record<string, unknown>;
        // A colour of the thing itself wins over that of its material.
        const own = m.color ?? m.baseColor;
        if (own && !color) mat.baseColor = this.parseColor(own);
        const metal = m.metalness ?? m.metallic;
        if (typeof metal === 'number') mat.metallic = metal;
        if (typeof m.roughness === 'number') mat.roughness = m.roughness;
        if (m.emissive) mat.emissiveColor = this.parseColor(m.emissive);
        if (typeof m.opacity === 'number') mat.opacity = m.opacity;
        if (typeof m.clearcoat === 'number') mat.clearcoat = m.clearcoat;
        if (typeof m.clearcoatRoughness === 'number') mat.clearcoatRoughness = m.clearcoatRoughness;
        if (typeof m.transmission === 'number') mat.transmission = m.transmission;
        if (typeof m.ior === 'number') mat.ior = m.ior;
        if (typeof m.thickness === 'number') mat.thickness = m.thickness;
      }

      // What the thing says of itself wins over its material.
      const word = (key: string) => this.findProp(obj, key);
      const number = (key: string) => {
        const value = word(key);
        return typeof value === 'number' ? value : undefined;
      };
      mat.metallic = number('metalness') ?? number('metallic') ?? mat.metallic;
      mat.roughness = number('roughness') ?? mat.roughness;
      mat.opacity = number('opacity') ?? mat.opacity;
      mat.emissiveIntensity = number('emissiveIntensity') ?? mat.emissiveIntensity;
      if (typeof word('emissive') === 'string')
        mat.emissiveColor = this.parseColor(word('emissive'));

      if (says || changing) mat.baseColor ??= [0.8, 0.8, 0.8];

      // 4. Legacy surface presets (backward compatibility)
      if (surface === 'metal') {
        mat.metallic = 1.0;
        mat.roughness = 0.2;
      } else if (surface === 'glass') {
        mat.opacity = 0.1;
        mat.roughness = 0.0;
        mat.ior = 1.5;
        mat.transmission = 0.95;
      } else if (surface === 'plastic') {
        mat.metallic = 0;
        mat.roughness = 0.5;
      } else if (surface === 'emissive' || surface === 'hologram') {
        mat.emissiveColor = mat.baseColor || [1, 1, 1];
      }

      // 5. Collect texture maps from object properties
      const textureMaps: Record<string, string> = {};
      for (const prop of obj.properties || []) {
        if (
          typeof prop.value === 'string' &&
          (prop.key.endsWith('Map') || prop.key.endsWith('_map'))
        ) {
          if (!prop.value.startsWith('#') && !prop.value.startsWith('rgb')) {
            textureMaps[prop.key] = prop.value;
          }
        }
      }
      if (Object.keys(textureMaps).length > 0) {
        mat.textureMaps = textureMaps;
      }

      this.materials.set(matName, mat);
    }

    // Recurse into children
    if (obj.children) {
      for (const child of obj.children) {
        this.collectMaterialsFromObject(child);
      }
    }
  }

  /**
   * Collect materials from spatial group
   */
  private collectMaterialsFromGroup(group: HoloSpatialGroup): void {
    for (const obj of group.objects) {
      this.collectMaterialsFromObject(obj);
    }
    if (group.groups) {
      for (const sub of group.groups) {
        this.collectMaterialsFromGroup(sub);
      }
    }
  }

  // Texture channel mapping: HoloScript → USD UsdPreviewSurface input name
  private static readonly TEXTURE_CHANNEL_MAP: Record<
    string,
    { input: string; type: 'color3f' | 'float' | 'normal3f' }
  > = {
    albedo_map: { input: 'diffuseColor', type: 'color3f' },
    baseColorMap: { input: 'diffuseColor', type: 'color3f' },
    normal_map: { input: 'normal', type: 'normal3f' },
    normalMap: { input: 'normal', type: 'normal3f' },
    roughness_map: { input: 'roughness', type: 'float' },
    roughnessMap: { input: 'roughness', type: 'float' },
    metallic_map: { input: 'metallic', type: 'float' },
    metallicMap: { input: 'metallic', type: 'float' },
    ao_map: { input: 'occlusion', type: 'float' },
    occlusionMap: { input: 'occlusion', type: 'float' },
    ambientOcclusionMap: { input: 'occlusion', type: 'float' },
    emission_map: { input: 'emissiveColor', type: 'color3f' },
    emissiveMap: { input: 'emissiveColor', type: 'color3f' },
    displacement_map: { input: 'displacement', type: 'float' },
    displacementMap: { input: 'displacement', type: 'float' },
    heightMap: { input: 'displacement', type: 'float' },
  };

  /**
   * Generate all materials
   */
  private generateMaterials(): string {
    const lines: string[] = [];
    lines.push('# Materials');

    for (const [name, mat] of this.materials) {
      lines.push('');
      lines.push(`def Material "${name}"`);
      lines.push('{');

      // Surface shader output connection
      lines.push(`    token outputs:surface.connect = </${name}/PBRShader.outputs:surface>`);
      lines.push('');

      // Resolve texture connections
      const textureConnections = this.resolveTextureConnections(mat);

      // PBR Shader
      lines.push(`    def Shader "PBRShader"`);
      lines.push('    {');
      lines.push('        uniform token info:id = "UsdPreviewSurface"');

      // diffuseColor — may be connected to texture
      if (textureConnections.has('diffuseColor')) {
        lines.push(
          `        color3f inputs:diffuseColor.connect = </${name}/${textureConnections.get('diffuseColor')}.outputs:rgb>`
        );
      } else if (mat.baseColor) {
        lines.push(
          `        color3f inputs:diffuseColor = (${mat.baseColor[0]}, ${mat.baseColor[1]}, ${mat.baseColor[2]})`
        );
      }

      // What changes has its moments after how it is at rest.
      const moves = (input: string, type: string) => {
        if (textureConnections.has(input)) return;
        const lined = this.momentLines(`${type} inputs:${input}`, mat.moves?.[input]);
        lines.push(...lined.map((line) => `        ${line}`));
      };
      moves('diffuseColor', 'color3f');

      // metallic — may be connected to texture
      if (textureConnections.has('metallic')) {
        lines.push(
          `        float inputs:metallic.connect = </${name}/${textureConnections.get('metallic')}.outputs:r>`
        );
      } else {
        lines.push(`        float inputs:metallic = ${mat.metallic ?? 0}`);
      }

      // roughness — may be connected to texture
      if (textureConnections.has('roughness')) {
        lines.push(
          `        float inputs:roughness.connect = </${name}/${textureConnections.get('roughness')}.outputs:r>`
        );
      } else {
        lines.push(`        float inputs:roughness = ${mat.roughness ?? 0.5}`);
      }

      // emissiveColor — scale by emissiveIntensity (USD has no separate intensity)
      if (textureConnections.has('emissiveColor')) {
        lines.push(
          `        color3f inputs:emissiveColor.connect = </${name}/${textureConnections.get('emissiveColor')}.outputs:rgb>`
        );
      } else if (mat.emissiveColor) {
        const intensity = mat.emissiveIntensity ?? 1;
        const scaled: [number, number, number] = [
          Math.min(1, mat.emissiveColor[0] * intensity),
          Math.min(1, mat.emissiveColor[1] * intensity),
          Math.min(1, mat.emissiveColor[2] * intensity),
        ];
        lines.push(
          `        color3f inputs:emissiveColor = (${scaled[0]}, ${scaled[1]}, ${scaled[2]})`
        );
      }

      moves('emissiveColor', 'color3f');

      // opacity
      if (mat.opacity !== undefined && mat.opacity < 1) {
        lines.push(`        float inputs:opacity = ${mat.opacity}`);
      }
      moves('opacity', 'float');
      if (mat.transmission && mat.transmission > 0) {
        lines.push(`        float inputs:opacityThreshold = 0`);
      }

      // ior
      if (mat.ior !== undefined) {
        lines.push(`        float inputs:ior = ${mat.ior}`);
      }

      // clearcoat (native UsdPreviewSurface)
      if (mat.clearcoat !== undefined && mat.clearcoat > 0) {
        lines.push(`        float inputs:clearcoat = ${mat.clearcoat}`);
      }
      if (mat.clearcoatRoughness !== undefined && mat.clearcoat && mat.clearcoat > 0) {
        lines.push(`        float inputs:clearcoatRoughness = ${mat.clearcoatRoughness}`);
      }

      // normal — may be connected to texture
      if (textureConnections.has('normal')) {
        lines.push(
          `        normal3f inputs:normal.connect = </${name}/${textureConnections.get('normal')}.outputs:rgb>`
        );
      }

      // occlusion — may be connected to texture
      if (textureConnections.has('occlusion')) {
        lines.push(
          `        float inputs:occlusion.connect = </${name}/${textureConnections.get('occlusion')}.outputs:r>`
        );
      }

      // displacement — may be connected to texture
      if (textureConnections.has('displacement')) {
        lines.push(
          `        float inputs:displacement.connect = </${name}/${textureConnections.get('displacement')}.outputs:r>`
        );
      }

      lines.push('        token outputs:surface');
      lines.push('    }');

      // Generate texture reader nodes
      if (mat.textureMaps && Object.keys(mat.textureMaps).length > 0) {
        lines.push('');
        lines.push(...this.generateTextureReaders(name, mat));
      }

      // Metadata comments for properties not natively supported by UsdPreviewSurface
      if (mat.transmission && mat.transmission > 0) {
        lines.push(`    # HoloScript:transmission = ${mat.transmission}`);
      }
      if (mat.thickness && mat.thickness > 0) {
        lines.push(`    # HoloScript:thickness = ${mat.thickness}`);
      }
      if (mat.attenuationColor) {
        lines.push(
          `    # HoloScript:attenuationColor = (${mat.attenuationColor[0]}, ${mat.attenuationColor[1]}, ${mat.attenuationColor[2]})`
        );
      }
      if (mat.attenuationDistance !== undefined) {
        lines.push(`    # HoloScript:attenuationDistance = ${mat.attenuationDistance}`);
      }
      if (mat.sheen && mat.sheen > 0) {
        lines.push(`    # HoloScript:sheen = ${mat.sheen}`);
        if (mat.sheenRoughness !== undefined)
          lines.push(`    # HoloScript:sheenRoughness = ${mat.sheenRoughness}`);
        if (mat.sheenColor)
          lines.push(
            `    # HoloScript:sheenColor = (${mat.sheenColor[0]}, ${mat.sheenColor[1]}, ${mat.sheenColor[2]})`
          );
      }
      if (mat.iridescence && mat.iridescence > 0) {
        lines.push(`    # HoloScript:iridescence = ${mat.iridescence}`);
        if (mat.iridescenceIOR !== undefined)
          lines.push(`    # HoloScript:iridescenceIOR = ${mat.iridescenceIOR}`);
      }
      if (mat.anisotropy && mat.anisotropy > 0) {
        lines.push(`    # HoloScript:anisotropy = ${mat.anisotropy}`);
        if (mat.anisotropyRotation !== undefined)
          lines.push(`    # HoloScript:anisotropyRotation = ${mat.anisotropyRotation}`);
      }

      lines.push('}');
    }

    return lines.join('\n');
  }

  /**
   * Resolve which PBR inputs should be connected to textures
   */
  private resolveTextureConnections(mat: USDMaterial): Map<string, string> {
    const connections = new Map<string, string>();
    if (!mat.textureMaps) return connections;

    for (const [channel] of Object.entries(mat.textureMaps)) {
      const mapping = USDZPipeline.TEXTURE_CHANNEL_MAP[channel];
      if (mapping && !connections.has(mapping.input)) {
        const readerName = `${mapping.input}Texture`;
        connections.set(mapping.input, readerName);
      }
    }
    return connections;
  }

  /**
   * Generate UsdUVTexture reader nodes for material textures
   */
  private generateTextureReaders(matName: string, mat: USDMaterial): string[] {
    const lines: string[] = [];
    if (!mat.textureMaps) return lines;

    // ST reader (shared across all textures)
    lines.push(`    def Shader "stReader"`);
    lines.push('    {');
    lines.push('        uniform token info:id = "UsdPrimvarReader_float2"');
    lines.push('        token inputs:varname = "st"');
    lines.push('        float2 outputs:result');
    lines.push('    }');

    const emitted = new Set<string>();
    for (const [channel, path] of Object.entries(mat.textureMaps)) {
      const mapping = USDZPipeline.TEXTURE_CHANNEL_MAP[channel];
      if (!mapping || emitted.has(mapping.input)) continue;
      emitted.add(mapping.input);

      const readerName = `${mapping.input}Texture`;
      const texPath = path.startsWith('textures/') ? path : `textures/${path}`;

      lines.push('');
      lines.push(`    def Shader "${readerName}"`);
      lines.push('    {');
      lines.push('        uniform token info:id = "UsdUVTexture"');
      lines.push(`        asset inputs:file = @${texPath}@`);
      lines.push(`        float2 inputs:st.connect = </${matName}/stReader.outputs:result>`);

      if (mapping.type === 'color3f' || mapping.type === 'normal3f') {
        lines.push('        color3f outputs:rgb');
      } else {
        lines.push('        float outputs:r');
      }

      lines.push('    }');
    }

    return lines;
  }

  /**
   * Generate all prims (scene hierarchy)
   */
  private generatePrims(composition: HoloComposition): string {
    const lines: string[] = [];
    const rootName = this.sanitizeName(composition.name);

    lines.push('# Scene Hierarchy');
    lines.push('');
    lines.push(`def Xform "${rootName}" (`);
    lines.push('    kind = "assembly"');
    lines.push(')');
    lines.push('{');

    this.indentLevel = 1;

    // Generate objects
    if (composition.objects) {
      for (const obj of composition.objects) {
        lines.push(...this.generateObjectPrim(obj, rootName));
      }
    }

    // Generate spatial groups
    if (composition.spatialGroups) {
      for (const group of composition.spatialGroups) {
        lines.push(...this.generateGroupPrim(group, rootName));
      }
    }

    lines.push('}');

    // A class is not drawn itself, only where something refers to it.
    const models = [...this.models.values()].filter((model) => model !== undefined);
    if (models.length > 0) {
      lines.push('', 'class "Models"', '{');
      for (const { path, lines: own } of models) {
        lines.push(`    def Xform "${path.slice('/Models/'.length)}"`, '    {');
        for (const line of own) lines.push(`        ${line}`);
        lines.push('    }');
      }
      lines.push('}');
    }

    return lines.join('\n');
  }

  private modelOf(file: string): string | undefined {
    if (!this.models.has(file)) {
      const path = `/Models/M${this.models.size}_${this.sanitizeName(file)}`;
      try {
        const data = this.options.modelData[file];
        if (!data) throw new Error('it was not found');
        const { lines, pictures } = usdModel(path, readModelFile(data));
        this.models.set(file, { path, lines });
        for (const [name, picture] of pictures) this.pictures.set(name, picture);
      } catch (error) {
        this.models.set(file, undefined);
        this.warnings.push(
          `The 3D model "${file}" is not in the exported file: ${(error as Error).message}.`
        );
      }
    }
    return this.models.get(file)?.path;
  }

  /**
   * Generate a single object prim
   */
  private generateObjectPrim(obj: HoloObjectDecl, parentPath: string): string[] {
    const lines: string[] = [];
    const name = this.sanitizeName(obj.name);
    const indent = '    '.repeat(this.indentLevel);
    const primPath = `${parentPath}/${name}`;

    const word = (key: string) => this.findProp(obj, key);
    const mesh = word('geometry') || word('mesh') || word('type') || 'cube';
    const scale = word('scale') || word('size');
    const file = modelFile(obj);

    lines.push('');
    lines.push(`${indent}def Xform "${name}"`);
    lines.push(`${indent}{`);
    if (isHidden(obj)) lines.push(`${indent}    token visibility = "invisible"`);
    lines.push(
      ...this.placeLines(word('position'), word('rotation'), scale, indent, this.tracks.get(obj))
    );

    if (file) {
      const model = isHidden(obj) ? undefined : this.modelOf(file);
      if (model) {
        lines.push(`${indent}    def Xform "Model_of_${name}" (`);
        lines.push(`${indent}        prepend references = <${model}>`);
        lines.push(`${indent}    )`, `${indent}    {`, `${indent}    }`);
      } else lines.push(`${indent}    # External model reference: ${file}`);
    } else if (!drawsNothing(obj)) {
      // Generate geometry
      lines.push(...this.generateGeometry(mesh as string, obj, indent + '    '));
    }

    // Material binding
    const matName = `Material_${name}`;
    if (this.materials.has(matName)) {
      lines.push(`${indent}    rel material:binding = </${matName}>`);
    } else {
      lines.push(`${indent}    rel material:binding = </${this.options.defaultMaterial}>`);
    }

    // Children
    if (obj.children) {
      // A part keeps its own size (SceneParts.ts).
      const own = obj.children.length > 0 && sizeToTakeBack(scale, word('scale_parts'));
      const holder = holderName(
        obj.children.map((part) => ({ name: this.sanitizeName(part.name) }))
      );
      if (own) {
        this.indentLevel++;
        lines.push('', `${indent}    def Xform "${holder}"`, `${indent}    {`);
        lines.push(...this.placeLines(undefined, undefined, takenBack(own), `${indent}    `));
      }
      this.indentLevel++;
      for (const child of obj.children) {
        lines.push(...this.generateObjectPrim(child, own ? `${primPath}/${holder}` : primPath));
      }
      this.indentLevel--;
      if (own) {
        lines.push(`${indent}    }`);
        this.indentLevel--;
      }
    }

    lines.push(`${indent}}`);

    return lines;
  }

  /** Where a thing or a group is, how it is turned, and how large it is. */
  private placeLines(
    position: HoloValue | undefined,
    rotation: HoloValue | undefined,
    scale: HoloValue | undefined,
    indent: string,
    tracks: ClipTracks = {}
  ): string[] {
    const lines: string[] = [];
    const ops: string[] = [];
    const moves = (type: string, op: string, track?: ClipTrack) => {
      if (track && !ops.includes(op)) ops.push(op);
      lines.push(...this.momentLines(`${type} ${op}`, track));
    };
    if (Array.isArray(position)) {
      ops.push('xformOp:translate');
      lines.push(`double3 xformOp:translate = (${position[0]}, ${position[1]}, ${position[2]})`);
    }
    moves('double3', 'xformOp:translate', tracks.position);
    // From the outside in: these come on top of its own turn.
    moves('float', 'xformOp:rotateZ:lean', tracks.lean);
    moves('float', 'xformOp:rotateY:turn', tracks.turn);
    if (Array.isArray(rotation) && !tracks.rotation) {
      const [op, line] = usdTurn(rotation as number[]);
      ops.push(op);
      lines.push(line);
    }
    moves('float3', 'xformOp:rotateZYX', tracks.rotation);
    if (Array.isArray(scale) || typeof scale === 'number') {
      const [x, y, z = 1] = Array.isArray(scale) ? scale : [scale, scale, scale];
      ops.push('xformOp:scale');
      lines.push(`float3 xformOp:scale = (${x}, ${y}, ${z})`);
    }
    moves('float3', 'xformOp:scale', tracks.scale);
    if (ops.length > 0) {
      lines.push(`uniform token[] xformOpOrder = [${ops.map((op) => `"${op}"`).join(', ')}]`);
    }
    return lines.map((line) => `${indent}    ${line}`);
  }

  /** The shape of a thing, one unit large: its `scale` or `size` is on what holds it. */
  private generateGeometry(meshType: string, obj: HoloObjectDecl, indent: string): string[] {
    if (meshType === 'text') {
      // Text requires mesh generation or font support
      const text = this.findProp(obj, 'text') || 'Text';
      return [
        `${indent}# Text: "${text}" — requires font rasterization`,
        `${indent}# Use MeshResource.generateText in RealityKit`,
      ];
    }
    const word = (key: string) => this.findProp(obj, key);
    const [scale, height] = [word('scale') || word('size'), word('height')];
    const words = {
      // A `size` says how wide it is too.
      radius: word('size') ? undefined : word('radius'),
      width: word('width'),
      height,
      liesFlat: planeLiesFlat({ rotation: word('rotation'), height, scale }),
    };
    const three = (Array.isArray(scale) ? scale : [1, 1, 1]) as [number, number, number];
    const shape = usdShape(meshType, three, words);
    const [type, lines] = shape ?? usdShape('cube', three, words)!;
    return [
      ...(shape ? [] : [`${indent}# Unsupported geometry type: ${meshType}`]),
      `${indent}def ${type} "Geometry"`,
      `${indent}{`,
      ...lines.map((line) => `${indent}    ${line}`),
      `${indent}}`,
    ];
  }

  /**
   * Generate spatial group prim
   */
  private generateGroupPrim(group: HoloSpatialGroup, parentPath: string): string[] {
    const lines: string[] = [];
    const name = this.sanitizeName(group.name);
    const indent = '    '.repeat(this.indentLevel);
    const primPath = `${parentPath}/${name}`;

    lines.push('');
    lines.push(`${indent}def Xform "${name}"`);
    lines.push(`${indent}{`);

    const word = (key: string) => group.properties.find((p) => p.key === key)?.value;
    lines.push(
      ...this.placeLines(
        word('position'),
        word('rotation'),
        word('scale'),
        indent,
        this.tracks.get(group)
      )
    );

    this.indentLevel++;
    for (const obj of group.objects) {
      lines.push(...this.generateObjectPrim(obj, primPath));
    }

    if (group.groups) {
      for (const sub of group.groups) {
        lines.push(...this.generateGroupPrim(sub, primPath));
      }
    }
    this.indentLevel--;

    lines.push(`${indent}}`);

    return lines;
  }

  // =============================================================================
  // HELPERS
  // =============================================================================

  private findProp(obj: HoloObjectDecl, key: string): HoloValue | undefined {
    return obj.properties?.find((p) => p.key === key)?.value;
  }

  private sanitizeName(name: string): string {
    return name.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  }

  private hexToRGB(hex: string): [number, number, number] {
    return lightNumbers(hex) ?? [1, 1, 1];
  }

  private parseColor(value: unknown): [number, number, number] {
    return lightNumbers(value) ?? [1, 1, 1];
  }

  /**
   * v4.2: Generate USD domain blocks (materials, physics, particles, post-fx, audio, weather)
   */
  private generateDomainBlocks(composition: HoloComposition): string {
    const domainBlocks = composition.domainBlocks ?? [];
    if (domainBlocks.length === 0) return '';

    const compiled = compileDomainBlocks(
      domainBlocks,
      {
        material: (block) => {
          const mat = compileMaterialBlock(block);
          return materialToUSD(mat);
        },
        physics: (block) => {
          const phys = compilePhysicsBlock(block);
          return `# Physics: ${phys.keyword} "${phys.name || ''}" — ${JSON.stringify(phys.properties)}`;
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
        narrative: (block) => {
          const narr = compileNarrativeBlock(block);
          return narrativeToUSDA(narr);
        },
        payment: (block) => {
          const pay = compilePaymentBlock(block);
          return paymentToUSDA(pay);
        },
        healthcare: (block) => {
          const h = compileHealthcareBlock(block);
          return healthcareToUSDA(h);
        },
        robotics: (block) => {
          const r = compileRoboticsBlock(block);
          return roboticsToUSDA(r);
        },
        iot: (block) => iotToUSDA(compileIoTBlock(block)),
        dataviz: (block) => datavizToUSDA(compileDataVizBlock(block)),
        education: (block) => educationToUSDA(compileEducationBlock(block)),
        music: (block) => musicToUSDA(compileMusicBlock(block)),
        architecture: (block) => architectureToUSDA(compileArchitectureBlock(block)),
        web3: (block) => web3ToUSDA(compileWeb3Block(block)),
        procedural: (block) => proceduralToUSDA(compileProceduralBlock(block)),
        rendering: (block) => renderingToUSDA(compileRenderingBlock(block)),
        navigation: (block) => navigationToUSDA(compileNavigationBlock(block)),
        input: (block) => inputToUSDA(compileInputBlock(block)),
      },
      (block) => `# Domain block: ${block.domain}/${block.keyword} "${block.name}"`
    );

    return `# === v4.2 Domain Blocks ===\n${compiled.join('\n\n')}`;
  }
}

// =============================================================================
// EXPORT FUNCTIONS
// =============================================================================

/**
 * Generate USDA from composition
 */
export function generateUSDA(composition: HoloComposition, options?: USDZPipelineOptions): string {
  const pipeline = new USDZPipeline(options);
  return pipeline.generateUSDA(composition);
}

/**
 * Generate binary USDZ from composition
 */
export function generateUSDZ(
  composition: HoloComposition,
  options?: USDZPipelineOptions
): Uint8Array {
  const pipeline = new USDZPipeline(options);
  return pipeline.generateUSDZ(composition);
}

/**
 * Generate conversion command for usdz_converter
 */
export function getUSDZConversionCommand(usdaPath: string, usdzPath: string): string {
  return `xcrun usdz_converter "${usdaPath}" "${usdzPath}"`;
}

/**
 * Generate Python script for USD conversion
 */
export function getPythonConversionScript(usdaPath: string, usdzPath: string): string {
  return `#!/usr/bin/env python3
from pxr import Usd, UsdUtils

# Convert USDA to USDZ
stage = Usd.Stage.Open("${usdaPath}")
UsdUtils.CreateNewUsdzPackage("${usdaPath}", "${usdzPath}")
print(f"Converted {usdaPath} to {usdzPath}")
`;
}
