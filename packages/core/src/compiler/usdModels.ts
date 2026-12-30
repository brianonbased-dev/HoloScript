/**
 * A glTF model as USD writes it. A USDZ file cannot hold a .glb, so its shapes are written out as
 * meshes. A model with bones stands as it was made, and does not move.
 */
import {
  outermost,
  type ModelAccessor,
  type ModelFile,
  type ModelMaterial,
  type ModelNode,
} from './gltf/model-files';

type Matrix = number[]; // sixteen numbers, column by column, as glTF has them

const READ: Record<
  number,
  [size: number, read: (view: DataView, at: number) => number, max: number]
> = {
  5120: [1, (view, at) => view.getInt8(at), 127],
  5121: [1, (view, at) => view.getUint8(at), 255],
  5122: [2, (view, at) => view.getInt16(at, true), 32767],
  5123: [2, (view, at) => view.getUint16(at, true), 65535],
  5125: [4, (view, at) => view.getUint32(at, true), 1],
  5126: [4, (view, at) => view.getFloat32(at, true), 1],
};
const WIDTH: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function numbersOf({ document, buffers }: ModelFile, accessor: ModelAccessor): Float64Array {
  const width = WIDTH[accessor.type];
  const [size, read, max] = READ[accessor.componentType];
  const out = new Float64Array(accessor.count * width);
  if (accessor.bufferView === undefined) return out;
  const view = document.bufferViews![accessor.bufferView];
  const bytes = buffers[view.buffer];
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const step = view.byteStride || width * size;
  for (let i = 0; i < accessor.count; i++)
    for (let j = 0; j < width; j++) {
      const n = read(data, start + i * step + j * size);
      out[i * width + j] = accessor.normalized ? Math.max(n / max, -1) : n;
    }
  return out;
}

const times = (a: Matrix, b: Matrix): Matrix =>
  a.map((_, i) =>
    [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + (i % 4)] * b[(i >> 2) * 4 + k], 0)
  );

function placeOf({ matrix, translation, rotation, scale }: ModelNode): Matrix {
  if (matrix) return matrix;
  const [x, y, z, w] = rotation ?? [0, 0, 0, 1];
  const [a, b, c] = scale ?? [1, 1, 1];
  const [p, q, r] = translation ?? [0, 0, 0];
  return [
    ...[1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)].map((n) => n * a),
    0,
    ...[2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)].map((n) => n * b),
    0,
    ...[2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)].map((n) => n * c),
    0,
    ...[p, q, r, 1],
  ];
}

const AS_IT_IS: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

const list = (all: ArrayLike<number>, width: number): string => {
  const rows: string[] = [];
  for (let i = 0; i < all.length; i += width) {
    const row = Array.from({ length: width }, (_, j) => Number(all[i + j].toFixed(5)) + 0);
    rows.push(width === 1 ? String(row[0]) : `(${row.join(', ')})`);
  }
  return rows.join(', ');
};

const PACKED = ['KHR_draco_mesh_compression', 'EXT_meshopt_compression'];
const PICTURES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg' };

/** A model written once, as the lines of a USD prim `path`, and the pictures those lines name. */
export function usdModel(
  path: string,
  model: ModelFile
): { lines: string[]; pictures: Map<string, Uint8Array> } {
  const { document } = model;
  const pressed = PACKED.find((name) => document.extensionsRequired?.includes(name));
  if (pressed) throw new Error('it is compressed, which a USDZ file cannot hold');
  const pictures = new Map<string, Uint8Array>();
  const lines: string[] = [];
  const name = path.slice(path.lastIndexOf('/') + 1);
  const accessors = document.accessors ?? [];

  const pictureOf = (index: number | undefined): string | undefined => {
    const image = document.images?.[document.textures?.[index ?? -1]?.source ?? -1];
    const view = document.bufferViews?.[image?.bufferView ?? -1];
    const ending = PICTURES[image?.mimeType ?? ''];
    if (!image || !view || !ending) return undefined;
    const file = `textures/${name}_${document.images!.indexOf(image)}.${ending}`;
    const start = view.byteOffset ?? 0;
    pictures.set(file, model.buffers[view.buffer].subarray(start, start + view.byteLength));
    return file;
  };

  const materialLines = (said: ModelMaterial, name: string, painted: boolean): string[] => {
    const own = `${path}/${name}`;
    const {
      baseColorFactor = [1, 1, 1, 1],
      baseColorTexture,
      metallicFactor = 1,
      roughnessFactor = 1,
    } = said.pbrMetallicRoughness ?? {};
    const picture = pictureOf(baseColorTexture?.index);
    const from = picture ? 'Picture.outputs:rgb' : painted ? 'Paint.outputs:result' : undefined;
    const reader = (prim: string, type: string, primvar: string) => [
      `    def Shader "${prim}"`,
      '    {',
      `        uniform token info:id = "UsdPrimvarReader_${type}"`,
      `        string inputs:varname = "${primvar}"`,
      `        ${type} outputs:result`,
      '    }',
    ];
    return [
      `def Material "${name}"`,
      '{',
      `    token outputs:surface.connect = <${own}/Surface.outputs:surface>`,
      '    def Shader "Surface"',
      '    {',
      '        uniform token info:id = "UsdPreviewSurface"',
      from
        ? `        color3f inputs:diffuseColor.connect = <${own}/${from}>`
        : `        color3f inputs:diffuseColor = ${list(baseColorFactor.slice(0, 3), 3)}`,
      `        float inputs:metallic = ${metallicFactor}`,
      `        float inputs:roughness = ${roughnessFactor}`,
      `        color3f inputs:emissiveColor = ${list(said.emissiveFactor ?? [0, 0, 0], 3)}`,
      `        float inputs:opacity = ${said.alphaMode === 'BLEND' ? baseColorFactor[3] : 1}`,
      '        token outputs:surface',
      '    }',
      ...(picture
        ? [
            ...reader('Place', 'float2', 'st'),
            '    def Shader "Picture"',
            '    {',
            '        uniform token info:id = "UsdUVTexture"',
            `        asset inputs:file = @${picture}@`,
            `        float2 inputs:st.connect = <${own}/Place.outputs:result>`,
            '        token inputs:sourceColorSpace = "sRGB"',
            '        token inputs:wrapS = "repeat"',
            '        token inputs:wrapT = "repeat"',
            `        float4 inputs:scale = ${list(baseColorFactor, 4)}`,
            '        float3 outputs:rgb',
            '    }',
          ]
        : painted
          ? reader('Paint', 'float3', 'displayColor')
          : []),
      '}',
    ];
  };

  const looks = new Map<string, string[]>();
  let count = 0;
  const draw = (at: number, above: Matrix) => {
    const node = document.nodes![at];
    const place = times(above, placeOf(node));
    for (const part of document.meshes?.[node.mesh ?? -1]?.primitives ?? []) {
      const { POSITION, NORMAL, TEXCOORD_0, COLOR_0 } = part.attributes;
      if ((part.mode ?? 4) !== 4 || POSITION === undefined) continue; // lines and points
      // What has bones stands where they do, and not where its node is.
      const m = node.skin === undefined ? place : AS_IT_IS;
      const turns =
        m[0] * (m[5] * m[10] - m[6] * m[9]) -
        m[4] * (m[1] * m[10] - m[2] * m[9]) +
        m[8] * (m[1] * m[6] - m[2] * m[5]);
      const points = numbersOf(model, accessors[POSITION]);
      const corners = points.length / 3;
      for (let i = 0; i < points.length; i += 3) {
        const [x, y, z] = points.subarray(i, i + 3);
        for (let k = 0; k < 3; k++)
          points[i + k] = m[k] * x + m[4 + k] * y + m[8 + k] * z + m[12 + k];
      }
      const indices =
        part.indices === undefined
          ? Array.from({ length: corners }, (_, i) => i)
          : Array.from(numbersOf(model, accessors[part.indices]));
      // A mirrored one is inside out unless its triangles run the other way.
      if (turns < 0)
        for (let i = 0; i + 2 < indices.length; i += 3)
          [indices[i], indices[i + 1]] = [indices[i + 1], indices[i]];
      const normals = NORMAL === undefined ? undefined : numbersOf(model, accessors[NORMAL]);
      if (normals) {
        // A surface that is stretched one way leans the other: by the cofactors.
        const c = [
          m[5] * m[10] - m[6] * m[9],
          m[6] * m[8] - m[4] * m[10],
          m[4] * m[9] - m[5] * m[8],
          m[2] * m[9] - m[1] * m[10],
          m[0] * m[10] - m[2] * m[8],
          m[1] * m[8] - m[0] * m[9],
          m[1] * m[6] - m[2] * m[5],
          m[2] * m[4] - m[0] * m[6],
          m[0] * m[5] - m[1] * m[4],
        ];
        for (let i = 0; i < normals.length; i += 3) {
          const [x, y, z] = normals.subarray(i, i + 3);
          const n = [0, 1, 2].map((k) => c[k * 3] * x + c[k * 3 + 1] * y + c[k * 3 + 2] * z);
          const long = (Math.hypot(...n) || 1) * Math.sign(turns || 1);
          for (let k = 0; k < 3; k++) normals[i + k] = n[k] / long;
        }
      }
      const said = document.materials?.[part.material ?? -1];
      let colors: Float64Array | undefined;
      if (COLOR_0 !== undefined) {
        const width = WIDTH[accessors[COLOR_0].type];
        const all = numbersOf(model, accessors[COLOR_0]);
        const factor = said?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1];
        colors = Float64Array.from(
          { length: corners * 3 },
          (_, i) => all[Math.floor(i / 3) * width + (i % 3)] * factor[i % 3]
        );
      }
      const look = `Look_${part.material ?? 'none'}${colors ? '_painted' : ''}`;
      const hasLook = !!said || !!colors;
      if (hasLook && !looks.has(look)) looks.set(look, materialLines(said ?? {}, look, !!colors));
      lines.push(
        `def Mesh "Part_${count++}"${hasLook ? ' (' : ''}`,
        ...(hasLook ? ['    prepend apiSchemas = ["MaterialBindingAPI"]', ')'] : []),
        '{',
        `    int[] faceVertexCounts = [${Array(Math.floor(indices.length / 3))
          .fill(3)
          .join(', ')}]`,
        `    int[] faceVertexIndices = [${indices.join(', ')}]`,
        `    point3f[] points = [${list(points, 3)}]`,
        ...(normals
          ? [
              `    normal3f[] normals = [${list(normals, 3)}] (`,
              '        interpolation = "vertex"',
              '    )',
            ]
          : []),
        ...(TEXCOORD_0 === undefined
          ? []
          : [
              // glTF counts from the top of a picture, and USD from the bottom.
              `    texCoord2f[] primvars:st = [${list(
                numbersOf(model, accessors[TEXCOORD_0]).map((n, i) => (i % 2 ? 1 - n : n)),
                2
              )}] (`,
              '        interpolation = "vertex"',
              '    )',
            ]),
        ...(colors
          ? [
              `    color3f[] primvars:displayColor = [${list(colors, 3)}] (`,
              '        interpolation = "vertex"',
              '    )',
            ]
          : []),
        '    uniform token subdivisionScheme = "none"',
        ...(said?.doubleSided ? ['    uniform bool doubleSided = 1'] : []),
        ...(hasLook ? [`    rel material:binding = <${path}/${look}>`] : []),
        '}'
      );
    }
    for (const child of node.children ?? []) draw(child, place);
  };
  for (const at of outermost(document)) draw(at, AS_IT_IS);
  return { lines: [...[...looks.values()].flat(), ...lines], pictures };
}
