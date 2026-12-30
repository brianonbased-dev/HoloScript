/**
 * A glTF model that a scene names (`model: "temple.glb"`), read so that it can be put into an
 * exported file. Nothing here opens a file: whoever exports hands in the bytes.
 */

type Json = Record<string, unknown>;
type Extensions = Record<string, Json>;

export interface ModelView extends Json {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  extensions?: Extensions;
}

export interface ModelAccessor extends Json {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  count: number;
  type: string;
  normalized?: boolean;
  sparse?: { indices: Json; values: Json };
}

export interface ModelPrimitive extends Json {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
  mode?: number;
  targets?: Record<string, number>[];
  extensions?: Extensions;
}

export interface ModelNode extends Json {
  name?: string;
  mesh?: number;
  skin?: number;
  camera?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
  extensions?: Extensions;
}

export interface ModelMaterial extends Json {
  pbrMetallicRoughness?: {
    baseColorFactor?: number[];
    baseColorTexture?: { index: number };
    metallicFactor?: number;
    roughnessFactor?: number;
  };
  emissiveFactor?: number[];
  extensions?: Extensions;
}

export interface ModelDocument extends Json {
  asset?: { version?: string; copyright?: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: ModelNode[];
  meshes?: (Json & { primitives: ModelPrimitive[] })[];
  materials?: ModelMaterial[];
  accessors?: ModelAccessor[];
  bufferViews?: ModelView[];
  buffers?: { byteLength: number; uri?: string }[];
  images?: (Json & { bufferView?: number; uri?: string; mimeType?: string })[];
  textures?: (Json & { source?: number; sampler?: number; extensions?: Extensions })[];
  samplers?: Json[];
  skins?: (Json & { inverseBindMatrices?: number; joints: number[]; skeleton?: number })[];
  animations?: (Json & {
    name?: string;
    samplers: (Json & { input: number; output: number })[];
    channels: {
      sampler: number;
      target: { node?: number; path: string; extensions?: Extensions };
    }[];
  })[];
  extensions?: Extensions;
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}

export interface ModelFile {
  document: ModelDocument;
  buffers: Uint8Array[];
}

/** The parts of a glTF document that others point at by number. */
export interface ModelTables {
  accessors: Json[];
  bufferViews: Json[];
  images: Json[];
  samplers: Json[];
  textures: Json[];
  materials: Json[];
  meshes: Json[];
}

const words = new TextDecoder();

function fromDataUri(uri: string): Uint8Array {
  const [head, data] = [uri.slice(0, uri.indexOf(',')), uri.slice(uri.indexOf(',') + 1)];
  if (!uri.startsWith('data:')) throw new Error(`it keeps its data in another file, "${uri}"`);
  if (!head.endsWith(';base64')) return new TextEncoder().encode(decodeURIComponent(data));
  return Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));
}

/** Reads a .glb, or a .gltf that holds its own data. Throws, in words, when it cannot. */
export function readModelFile(bytes: Uint8Array): ModelFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let text = bytes;
  let binary: Uint8Array | undefined;
  if (bytes.byteLength >= 20 && view.getUint32(0, true) === 0x46546c67) {
    if (view.getUint32(4, true) !== 2) throw new Error('it is not glTF 2.0');
    for (let at = 12; at + 8 <= bytes.byteLength;) {
      const size = view.getUint32(at, true);
      if (at + 8 + size > bytes.byteLength) throw new Error('it is cut short');
      const chunk = bytes.subarray(at + 8, at + 8 + size);
      if (at === 12) text = chunk;
      else if (!binary && view.getUint32(at + 4, true) === 0x004e4942) binary = chunk;
      at += 8 + size;
    }
  }
  let document: ModelDocument;
  try {
    document = JSON.parse(words.decode(text)) as ModelDocument;
  } catch {
    throw new Error('it is not a glTF file');
  }
  if (!document?.asset?.version?.startsWith('2')) throw new Error('it is not glTF 2.0');
  const buffers = (document.buffers ?? []).map(({ uri, byteLength }, i) => {
    const data = uri === undefined ? (i === 0 ? binary : undefined) : fromDataUri(uri);
    if (!data || data.byteLength < byteLength) throw new Error('it is cut short');
    return data;
  });
  for (const { uri } of document.images ?? []) {
    if (uri !== undefined && !uri.startsWith('data:'))
      throw new Error(`it keeps a picture in another file, "${uri}"`);
  }
  return { document, buffers };
}

/** What a model may use that is carried over. All numbers in these are moved along below. */
const CARRIED =
  /^(KHR_materials_(?!variants)\w+|KHR_texture_(transform|basisu)|KHR_mesh_quantization|KHR_draco_mesh_compression|KHR_lights_punctual|KHR_node_visibility|EXT_meshopt_compression|EXT_texture_(webp|avif)|EXT_mesh_gpu_instancing|MSFT_lod)$/;

const carried = (extensions: Extensions | undefined): Extensions | undefined => {
  const kept = Object.entries(extensions ?? {}).filter(([name]) => CARRIED.test(name));
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
};

/** A copy of it, with each `…Texture: { index }` in it moved along. */
function movedTextures(value: unknown, by: number, key = ''): unknown {
  if (Array.isArray(value)) return value.map((one) => movedTextures(one, by));
  if (!value || typeof value !== 'object') return value;
  const copy = Object.fromEntries(
    Object.entries(value).map(([name, one]) => [name, movedTextures(one, by, name)])
  );
  if (/texture$/i.test(key) && typeof copy.index === 'number') copy.index += by;
  return copy;
}

const moved = (numbers: Record<string, number>, by: number) =>
  Object.fromEntries(Object.entries(numbers).map(([name, n]) => [name, n + by]));

const plus = (n: number | undefined, by: number) => (n === undefined ? undefined : n + by);

/** One model of an exported file: what it holds is there once, however often it is placed. */
export class PlacedModel {
  /** Where its own numbers begin in the file. */
  private readonly from: Record<keyof ModelTables | 'lights', number>;
  readonly used: string[];
  readonly required: string[];
  readonly copyright: string | undefined;
  readonly lights: Json[];

  /**
   * @param tables of the file that is written; what the model holds is added to them
   * @param addBuffer puts bytes into the file and says where they begin
   */
  constructor(
    private readonly model: ModelFile,
    tables: ModelTables,
    lightCount: number,
    addBuffer: (data: Uint8Array) => number
  ) {
    const { document, buffers } = model;
    this.required = document.extensionsRequired ?? [];
    const unknown = this.required.filter((name) => !CARRIED.test(name));
    if (unknown.length > 0) throw new Error(`it needs ${unknown.join(' and ')}`);
    this.used = (document.extensionsUsed ?? []).filter((name) => CARRIED.test(name));
    this.copyright = document.asset?.copyright;
    this.lights = (document.extensions?.KHR_lights_punctual?.lights as Json[]) ?? [];

    const from = {
      accessors: tables.accessors.length,
      bufferViews: tables.bufferViews.length,
      images: tables.images.length,
      samplers: tables.samplers.length,
      textures: tables.textures.length,
      materials: tables.materials.length,
      meshes: tables.meshes.length,
      lights: lightCount,
    };
    this.from = from;
    const starts = buffers.map(addBuffer);

    for (const one of document.bufferViews ?? []) {
      const extensions = carried(one.extensions);
      const packed = extensions?.EXT_meshopt_compression as unknown as ModelView | undefined;
      if (packed) {
        extensions!.EXT_meshopt_compression = {
          ...packed,
          buffer: 0,
          byteOffset: (packed.byteOffset ?? 0) + starts[packed.buffer],
        };
      }
      tables.bufferViews.push({
        ...one,
        buffer: 0,
        byteOffset: (one.byteOffset ?? 0) + starts[one.buffer],
        extensions,
      });
    }
    for (const one of document.accessors ?? []) {
      const sparse = one.sparse && {
        ...one.sparse,
        indices: {
          ...one.sparse.indices,
          bufferView: (one.sparse.indices.bufferView as number) + from.bufferViews,
        },
        values: {
          ...one.sparse.values,
          bufferView: (one.sparse.values.bufferView as number) + from.bufferViews,
        },
      };
      tables.accessors.push({
        ...one,
        bufferView: plus(one.bufferView, from.bufferViews),
        sparse,
      });
    }
    for (const one of document.images ?? [])
      tables.images.push({ ...one, bufferView: plus(one.bufferView, from.bufferViews) });
    tables.samplers.push(...(document.samplers ?? []));
    for (const one of document.textures ?? []) {
      const extensions = carried(one.extensions);
      for (const [name, said] of Object.entries(extensions ?? {}))
        if (typeof said.source === 'number')
          extensions![name] = { ...said, source: said.source + from.images };
      tables.textures.push({
        ...one,
        source: plus(one.source, from.images),
        sampler: plus(one.sampler, from.samplers),
        extensions,
      });
    }
    for (const one of document.materials ?? []) {
      const extensions = carried(one.extensions);
      const nearer = extensions?.MSFT_lod as { ids: number[] } | undefined;
      if (nearer) extensions!.MSFT_lod = { ids: nearer.ids.map((id) => id + from.materials) };
      tables.materials.push(movedTextures({ ...one, extensions }, from.textures) as Json);
    }
    for (const one of document.meshes ?? []) {
      const primitives = one.primitives.map((part) => {
        const extensions = carried(part.extensions);
        const packed = extensions?.KHR_draco_mesh_compression as { bufferView: number } | undefined;
        if (packed) {
          extensions!.KHR_draco_mesh_compression = {
            ...packed,
            bufferView: packed.bufferView + from.bufferViews,
          };
        }
        return {
          ...part,
          attributes: moved(part.attributes, from.accessors),
          indices: plus(part.indices, from.accessors),
          material: plus(part.material, from.materials),
          targets: part.targets?.map((target) => moved(target, from.accessors)),
          extensions,
        };
      });
      tables.meshes.push({ ...one, primitives, extensions: carried(one.extensions as Extensions) });
    }
  }

  /** Puts it into the scene once more, and says which nodes are its outermost ones. */
  place(name: string, nodes: Json[], skins: Json[], animations: Json[]): number[] {
    const { document } = this.model;
    const { from } = this;
    const [firstNode, firstSkin] = [nodes.length, skins.length];
    const node = (n: number) => n + firstNode;
    for (const one of document.nodes ?? []) {
      const { camera: _, ...rest } = one;
      const extensions = carried(one.extensions);
      const light = extensions?.KHR_lights_punctual as { light: number } | undefined;
      if (light) extensions!.KHR_lights_punctual = { light: light.light + from.lights };
      const nearer = extensions?.MSFT_lod as { ids: number[] } | undefined;
      if (nearer) extensions!.MSFT_lod = { ids: nearer.ids.map(node) };
      const many = extensions?.EXT_mesh_gpu_instancing as
        { attributes: Record<string, number> } | undefined;
      if (many)
        extensions!.EXT_mesh_gpu_instancing = {
          attributes: moved(many.attributes, from.accessors),
        };
      nodes.push({
        ...rest,
        mesh: plus(one.mesh, from.meshes),
        skin: plus(one.skin, firstSkin),
        children: one.children?.map(node),
        extensions,
      });
    }
    for (const one of document.skins ?? []) {
      skins.push({
        ...one,
        inverseBindMatrices: plus(one.inverseBindMatrices, from.accessors),
        joints: one.joints.map(node),
        skeleton: plus(one.skeleton, firstNode),
      });
    }
    for (const [i, one] of (document.animations ?? []).entries()) {
      // One that moves what is not a node points at it in words, which are not moved along.
      const channels = one.channels.filter(({ target }) => target.node !== undefined);
      if (channels.length === 0) continue;
      animations.push({
        ...one,
        name: `${name}: ${one.name ?? i + 1}`,
        samplers: one.samplers.map((sampler) => ({
          ...sampler,
          input: sampler.input + from.accessors,
          output: sampler.output + from.accessors,
        })),
        channels: channels.map(({ sampler, target }) => ({
          sampler,
          target: { node: node(target.node!), path: target.path },
        })),
      });
    }
    return outermost(document).map(node);
  }
}

/** The nodes that stand in the model's scene by themselves. */
export function outermost(document: ModelDocument): number[] {
  const scene = document.scenes?.[document.scene ?? 0];
  if (scene) return scene.nodes ?? [];
  const parts = new Set((document.nodes ?? []).flatMap(({ children }) => children ?? []));
  return (document.nodes ?? []).map((_, i) => i).filter((i) => !parts.has(i));
}
