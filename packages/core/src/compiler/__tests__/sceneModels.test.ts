/** A 3D model file that a scene names is in the file that is exported. */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { GLTFPipeline, type GLTFPipelineOptions } from '../GLTFPipeline';
import { GodotCompiler } from '../GodotCompiler';
import { modelFile, modelFiles } from '../SceneShapes';
import { UnityCompiler } from '../UnityCompiler';
import { USDZPipeline } from '../USDZPipeline';
import { VisionOSCompiler } from '../VisionOSCompiler';

type Doc = Record<string, any>;

const scene = (text: string) => parseHolo(`composition "S" { ${text} }`).ast!;

/** A .glb of a document and its data. */
function glb(document: Doc, data: Uint8Array): Uint8Array {
  const json = Buffer.from(JSON.stringify(document));
  const text = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
  const head = Buffer.alloc(12);
  [0x46546c67, 2, 28 + text.length + bin.length].forEach((n, i) => head.writeUInt32LE(n, i * 4));
  const chunk = (size: number, type: number) => {
    const words = Buffer.alloc(8);
    words.writeUInt32LE(size, 0);
    words.writeUInt32LE(type, 4);
    return words;
  };
  return new Uint8Array(
    Buffer.concat([head, chunk(text.length, 0x4e4f534a), text, chunk(bin.length, 0x004e4942), bin])
  );
}

/** One triangle in a node in a node, and one of everything a model can point at by number. */
function everything(change: (document: Doc) => void = () => {}): Uint8Array {
  const parts: Uint8Array[] = [];
  const views: Doc[] = [];
  let at = 0;
  const add = (numbers: ArrayBufferView, more: Doc = {}) => {
    const bytes = new Uint8Array(numbers.buffer, numbers.byteOffset, numbers.byteLength);
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.length, ...more });
    const whole = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    whole.set(bytes);
    parts.push(whole);
    at += whole.length;
    return views.length - 1;
  };
  const f32 = (...n: number[]) => add(new Float32Array(n));
  const accessors: Doc[] = [
    {
      bufferView: f32(0, 0, 0, 1, 0, 0, 0, 1, 0),
      componentType: 5126,
      count: 3,
      type: 'VEC3',
      min: [0, 0, 0],
      max: [1, 1, 0],
    },
    { bufferView: f32(0, 0, 1, 0, 0, 1, 0, 0, 1), componentType: 5126, count: 3, type: 'VEC3' },
    { bufferView: f32(0, 0, 1, 0, 0, 0.25), componentType: 5126, count: 3, type: 'VEC2' },
    {
      bufferView: add(new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255])),
      componentType: 5121,
      normalized: true,
      count: 3,
      type: 'VEC4',
    },
    { bufferView: add(new Uint16Array([0, 1, 2])), componentType: 5123, count: 3, type: 'SCALAR' },
    { bufferView: add(new Uint8Array(12)), componentType: 5121, count: 3, type: 'VEC4' },
    {
      bufferView: f32(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0),
      componentType: 5126,
      count: 3,
      type: 'VEC4',
    },
    {
      bufferView: f32(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1),
      componentType: 5126,
      count: 1,
      type: 'MAT4',
    },
    { bufferView: f32(0, 1), componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
    { bufferView: f32(0, 0, 0, 0, 1, 0), componentType: 5126, count: 2, type: 'VEC3' },
    {
      componentType: 5126,
      count: 3,
      type: 'VEC3',
      sparse: {
        count: 1,
        indices: { bufferView: add(new Uint16Array([1])), componentType: 5123 },
        values: { bufferView: f32(0, 0, 9) },
      },
    },
  ];
  const picture = add(new Uint8Array([137, 80, 78, 71]));
  const document: Doc = {
    asset: { version: '2.0', copyright: 'Ada' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'Base', translation: [0, 2, 0], scale: [-2, 1, 1], children: [1, 3] },
      { name: 'Top', rotation: [0, 0, Math.SQRT1_2, Math.SQRT1_2], mesh: 0 },
      { name: 'Eye', camera: 0, extensions: { MSFT_lod: { ids: [1] } } },
      { name: 'Lamp', extensions: { KHR_lights_punctual: { light: 0 }, ACME_secret: { node: 1 } } },
      { name: 'Bones', mesh: 1, skin: 0 },
    ],
    cameras: [{ type: 'perspective', perspective: { yfov: 1, znear: 1 } }],
    meshes: [
      {
        primitives: [
          { attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 4, material: 0 },
          { attributes: { POSITION: 0, NORMAL: 1, COLOR_0: 3 }, indices: 4, material: 1 },
        ],
      },
      {
        primitives: [
          {
            attributes: { POSITION: 0, JOINTS_0: 5, WEIGHTS_0: 6 },
            targets: [{ POSITION: 10 }],
            extensions: { KHR_draco_mesh_compression: { bufferView: 2, attributes: {} } },
          },
        ],
      },
    ],
    materials: [
      {
        name: 'Wood',
        doubleSided: true,
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, roughnessFactor: 0.7 },
        extensions: {
          KHR_materials_clearcoat: { clearcoatFactor: 1, clearcoatTexture: { index: 1 } },
          MSFT_lod: { ids: [1] },
        },
      },
      { name: 'Paint', pbrMetallicRoughness: { baseColorFactor: [0.5, 1, 1, 1] } },
    ],
    textures: [
      { source: 0, sampler: 0 },
      { sampler: 0, extensions: { EXT_texture_webp: { source: 1 } } },
    ],
    samplers: [{ wrapS: 10497 }],
    images: [
      { bufferView: picture, mimeType: 'image/png' },
      { bufferView: picture, mimeType: 'image/webp' },
    ],
    skins: [{ joints: [0, 1], inverseBindMatrices: 7, skeleton: 0 }],
    animations: [
      {
        name: 'Hop',
        samplers: [{ input: 8, output: 9 }],
        channels: [
          { sampler: 0, target: { node: 1, path: 'translation' } },
          { sampler: 0, target: { path: 'pointer' } },
        ],
      },
    ],
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: at }],
    extensions: { KHR_lights_punctual: { lights: [{ type: 'point', name: 'Bulb' }] } },
    extensionsUsed: ['KHR_lights_punctual', 'EXT_texture_webp', 'ACME_secret'],
  };
  change(document);
  return glb(document, Buffer.concat(parts));
}

const written = (text: string, modelData: GLTFPipelineOptions['modelData']) => {
  const { json, buffer, warnings, stats } = new GLTFPipeline({ format: 'gltf', modelData }).compile(
    scene(text),
    ''
  );
  return { doc: JSON.parse(JSON.stringify(json)) as Doc, data: buffer!, warnings, stats };
};

const load = async (text: string, modelData: Record<string, Uint8Array>) => {
  const { binary } = new GLTFPipeline({ format: 'glb', modelData }).compile(scene(text), '');
  const file = binary!.buffer.slice(binary!.byteOffset, binary!.byteOffset + binary!.byteLength);
  const { scene: whole, animations } = await new GLTFLoader().parseAsync(file as ArrayBuffer, '');
  whole.updateMatrixWorld(true);
  return { whole, animations };
};

const plain = (document: Doc) => {
  // What three.js cannot open here: pictures need a browser, and the draco lines name nothing.
  document.materials.forEach((one: Doc) => {
    delete one.extensions;
    delete one.pbrMetallicRoughness.baseColorTexture;
  });
  for (const key of ['images', 'textures', 'samplers', 'skins', 'extensions', 'extensionsUsed'])
    delete document[key];
  document.nodes.length = 2;
  document.nodes[0].children = [1];
  document.meshes.length = 1;
};

const cornersOf = (mesh: THREE.Object3D) => {
  const { position } = (mesh as THREE.Mesh).geometry.attributes;
  return Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3()
      .fromBufferAttribute(position, i)
      .applyMatrix4(mesh.matrixWorld)
      .toArray()
      .map((n) => Math.round(n * 1000) / 1000 + 0)
  );
};

describe('which file a shape comes from', () => {
  it.each([
    ['model: "temple.glb"', 'temple.glb'],
    ['src: "/models/a.GLTF"', '/models/a.GLTF'],
    ['source: "b.usdz"', 'b.usdz'],
    ['geometry: "model/chair.glb"', 'model/chair.glb'],
    ['mesh: "c.vrm"', 'c.vrm'],
    ['model: "gpt-4o-mini"', undefined],
    ['geometry: "sphere"', undefined],
    ['src: "wood.png"', undefined],
  ])('%s', (said, file) => {
    expect(modelFile(scene(`object "A" { ${said} }`).objects[0])).toBe(file);
  });

  it('finds each once, in parts, groups and templates', () => {
    const text = `
      template "Tree" { model: "tree.glb" }
      object "A" using "Tree" { }
      object "B" { object "C" { model: "c.glb" } }
      spatial_group "G" { object "D" { model: "tree.glb" } object "E" { model: "e.glb" } }`;
    expect(modelFiles(scene(text)).sort()).toEqual(['c.glb', 'e.glb', 'tree.glb']);
  });
});

describe('a glTF file', () => {
  it('has the model where the thing is, as large as the thing is', async () => {
    const text = 'object "A" { model: "m.glb" position: [10, 0, 0] scale: [3, 3, 3] }';
    const { whole, animations } = await load(text, { 'm.glb': everything(plain) });
    const meshes: THREE.Object3D[] = [];
    whole.getObjectByName('A')!.traverse((one) => (one as THREE.Mesh).isMesh && meshes.push(one));
    // [x, y] of the model: turned a quarter, mirrored and twice as wide, two up, then three times that.
    expect(meshes.map(cornersOf)).toEqual(
      Array(2).fill([
        [10, 6, 0],
        [10, 9, 0],
        [16, 6, 0],
      ])
    );
    expect(animations.map(({ name }) => name)).toEqual(['A: Hop']);
  });

  it('has every number of the model moved along to what it was about', () => {
    const { doc, data } = written(
      'object "Box" { geometry: "cube" } object "A" { model: "m.glb" }',
      { 'm.glb': everything() }
    );
    const named = (name: string) => doc.nodes.find((one: Doc) => one.name === name);
    const bytes = (view: number) => {
      const { byteOffset, byteLength, buffer } = doc.bufferViews[view];
      expect(buffer).toBe(0);
      return data.slice(byteOffset, byteOffset + byteLength);
    };
    const f32 = (accessor: number) => [
      ...new Float32Array(bytes(doc.accessors[accessor].bufferView).buffer),
    ];
    const triangle = [0, 0, 0, 1, 0, 0, 0, 1, 0];

    expect(doc.nodes[named('A').children[0]].name).toBe('Base');
    expect(named('Base').children.map((n: number) => doc.nodes[n].name)).toEqual(['Top', 'Lamp']);
    const [wood, paint] = doc.meshes[named('Top').mesh].primitives;
    expect(f32(wood.attributes.POSITION)).toEqual(triangle);
    expect(f32(wood.attributes.TEXCOORD_0)).toEqual([0, 0, 1, 0, 0, 0.25]);
    expect([...bytes(doc.accessors[wood.indices].bufferView)]).toEqual([0, 0, 1, 0, 2, 0]);
    const material = doc.materials[wood.material];
    expect([material.name, doc.materials[paint.material].name]).toEqual(['Wood', 'Paint']);
    expect(doc.materials[material.extensions.MSFT_lod.ids[0]].name).toBe('Paint');
    const picture = doc.textures[material.pbrMetallicRoughness.baseColorTexture.index];
    expect(doc.samplers[picture.sampler]).toEqual({ wrapS: 10497 });
    expect([...bytes(doc.images[picture.source].bufferView)]).toEqual([137, 80, 78, 71]);
    const { clearcoatTexture } = material.extensions.KHR_materials_clearcoat;
    const webp = doc.textures[clearcoatTexture.index].extensions.EXT_texture_webp.source;
    expect(doc.images[webp].mimeType).toBe('image/webp');

    const bones = named('Bones');
    const [skinned] = doc.meshes[bones.mesh].primitives;
    const packed = skinned.extensions.KHR_draco_mesh_compression.bufferView;
    expect(bytes(packed)).toEqual(bytes(doc.accessors[wood.attributes.TEXCOORD_0].bufferView));
    const { sparse } = doc.accessors[skinned.targets[0].POSITION];
    expect([...new Uint16Array(bytes(sparse.indices.bufferView).buffer)]).toEqual([1]);
    expect([...new Float32Array(bytes(sparse.values.bufferView).buffer)]).toEqual([0, 0, 9]);
    const skin = doc.skins[bones.skin];
    expect(skin.joints.map((n: number) => doc.nodes[n].name)).toEqual(['Base', 'Top']);
    expect(doc.nodes[skin.skeleton].name).toBe('Base');
    expect(doc.accessors[skin.inverseBindMatrices].type).toBe('MAT4');

    const [hop] = doc.animations;
    expect(hop.channels).toHaveLength(1);
    expect(doc.nodes[hop.channels[0].target.node].name).toBe('Top');
    expect(f32(hop.samplers[0].input)).toEqual([0, 1]);
    expect(f32(hop.samplers[0].output)).toEqual([0, 0, 0, 0, 1, 0]);

    expect(doc.nodes[named('Eye').extensions.MSFT_lod.ids[0]].name).toBe('Top');
    expect(named('Eye').camera).toBeUndefined();
    expect(named('Lamp').extensions).toEqual({ KHR_lights_punctual: { light: 0 } });
    expect(doc.extensions.KHR_lights_punctual.lights[0].name).toBe('Bulb');
    expect(doc.extensionsUsed).not.toContain('ACME_secret');
    expect(doc.extensionsUsed).toContain('EXT_texture_webp');
    expect(doc.asset.copyright).toBe('Ada');
  });

  it('holds a model once, however often it is placed', () => {
    const trees = ['A', 'B', 'C'].map((name) => `object "${name}" { model: "m.glb" }`);
    const one = written(trees[0], { 'm.glb': everything() });
    const three = written(trees.join(' '), { 'm.glb': everything() });
    expect(three.data.length).toBe(one.data.length);
    expect(three.doc.meshes).toEqual(one.doc.meshes);
    expect(three.doc.skins.map((skin: Doc) => skin.joints)).toEqual([
      [3, 4],
      [8, 9],
      [13, 14],
    ]);
    expect(three.doc.animations.map((clip: Doc) => clip.name)).toEqual([
      'A: Hop',
      'B: Hop',
      'C: Hop',
    ]);
    expect(three.stats.nodeCount).toBe(three.doc.nodes.length);
  });

  it('keeps the lamps of two models apart', () => {
    const other = everything((document) => {
      document.extensions.KHR_lights_punctual.lights[0].name = 'Torch';
      document.nodes[3].name = 'Torch holder';
    });
    const { doc } = written('object "A" { model: "m.glb" } object "B" { model: "n.glb" }', {
      'm.glb': everything(),
      'n.glb': other,
    });
    const holder = doc.nodes.find((one: Doc) => one.name === 'Torch holder');
    const { light } = holder.extensions.KHR_lights_punctual;
    expect(doc.extensions.KHR_lights_punctual.lights[light].name).toBe('Torch');
  });

  it.each([
    ['is not there', undefined, 'it was not found'],
    ['is no glTF', new TextEncoder().encode('solid cube'), 'it is not a glTF file'],
    ['is cut short', everything().slice(0, -40), 'it is cut short'],
    ['is cut short early on', everything().slice(0, 60), 'it is cut short'],
    [
      'keeps its data elsewhere',
      new TextEncoder().encode(
        '{"asset":{"version":"2.0"},"buffers":[{"uri":"a.bin","byteLength":4}]}'
      ),
      'it keeps its data in another file, "a.bin"',
    ],
    [
      'needs what is not carried over',
      everything((document) => (document.extensionsRequired = ['ACME_secret'])),
      'it needs ACME_secret',
    ],
  ])('says so of a model that %s, once, and draws no box for it', (_, data, why) => {
    const { doc, warnings } = written(
      'object "A" { model: "m.glb" } object "B" { model: "m.glb" }',
      data ? { 'm.glb': data } : {}
    );
    expect(warnings).toEqual([`The 3D model "m.glb" is not in the exported file: ${why}.`]);
    expect(doc.nodes.map(({ name, mesh }: Doc) => [name, mesh])).toEqual([
      ['A', undefined],
      ['B', undefined],
    ]);
  });

  it('says what the file needs to be opened', () => {
    const data = everything((one) => (one.extensionsRequired = ['KHR_draco_mesh_compression']));
    const { doc } = written('object "A" { model: "m.glb" }', { 'm.glb': data });
    expect(doc.extensionsRequired).toEqual(['KHR_draco_mesh_compression']);
  });

  it('leaves out one that is hidden, or in what is hidden', () => {
    const { doc, warnings } = written(
      'object "A" { visible: false object "B" { model: "m.glb" } } object "C" { model: "m.glb" visible: false }',
      {}
    );
    expect([doc.meshes, warnings]).toEqual([[], undefined]);
  });

  it('gives a part beside the model its own size', async () => {
    const text =
      'object "A" { model: "m.glb" scale: [4, 4, 4] object "P" { geometry: "cube" position: [1, 0, 0] } }';
    const { whole } = await load(text, { 'm.glb': everything(plain) });
    const box = new THREE.Box3().setFromObject(whole.getObjectByName('P')!);
    expect(box.getSize(new THREE.Vector3()).toArray()).toEqual([1, 1, 1]);
  });
});

describe('a USDZ file', () => {
  const usd = (text: string, modelData: Record<string, Uint8Array>) => {
    const pipeline = new USDZPipeline({ modelData });
    return { text: pipeline.generateUSDA(scene(text)), warnings: pipeline.warnings, pipeline };
  };
  const rows = (line: string) =>
    [...line.matchAll(/\(([^()]*)\)/g)].map(([, row]) => row.split(', ').map(Number));

  it('has the shapes, where the model has them, once for all that use it', () => {
    const { text } = usd('object "A" { model: "m.glb" } object "B" { model: "m.glb" }', {
      'm.glb': everything(),
    });
    const [points] = text.match(/point3f\[\] points = .*/)!;
    expect(rows(points)).toEqual([
      [0, 2, 0],
      [0, 3, 0],
      [2, 2, 0],
    ]);
    // Mirrored, its triangle runs the other way, and still faces +z.
    expect(text).toContain('int[] faceVertexIndices = [1, 0, 2]');
    expect(rows(text.match(/normal3f\[\] normals = .*/)![0])).toEqual(Array(3).fill([0, 0, 1]));
    const [st] = text.match(/texCoord2f\[\] primvars:st = .*/)!;
    expect(rows(st)).toEqual([
      [0, 1],
      [1, 1],
      [0, 0.75],
    ]);
    const [paint] = text.match(/color3f\[\] primvars:displayColor = .*/)!;
    expect(rows(paint)).toEqual([
      [0.5, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
    expect(text.match(/def Mesh "Part_/g)).toHaveLength(2);
    expect(text.match(/prepend references = <\/Models\/M0_m_glb>/g)).toHaveLength(2);
    expect(text).toMatch(/class "Models"\n\{\n {4}def Xform "M0_m_glb"/);
  });

  it('has its looks and its pictures, and every path in it leads somewhere', () => {
    const { text, pipeline } = usd('object "A" { model: "m.glb" }', { 'm.glb': everything() });
    expect(text).toContain('asset inputs:file = @textures/M0_m_glb_0.png@');
    expect(text).toContain('float inputs:roughness = 0.7');
    expect(text).toContain('uniform bool doubleSided = 1');
    const file = Buffer.from(
      pipeline.generateUSDZ(scene('object "A" { model: "m.glb" }'))
    ).toString('latin1');
    expect(file).toContain('textures/M0_m_glb_0.png');
    // The picture itself, and not only its name.
    expect(file).toContain('\x89PNG');

    // Every prim by its path.
    const prims = new Set<string>();
    const above: string[] = [];
    let next = '';
    for (const line of text.split('\n').map((one) => one.trim())) {
      next = line.match(/^(?:def|class)(?: \w+)? "(\w+)"/)?.[1] ?? next;
      if (line === '{') {
        above.push(next);
        prims.add('/' + above.join('/'));
      } else if (line === '}') above.pop();
    }
    const paths = [...text.matchAll(/<(\/Models[^>.]*)/g)].map(([, path]) => path);
    expect(paths.length).toBeGreaterThan(6);
    expect(paths.filter((path) => !prims.has(path))).toEqual([]);
  });

  it('says so of a model it cannot hold', () => {
    const packed = everything((one) => (one.extensionsRequired = ['KHR_draco_mesh_compression']));
    const { text, warnings } = usd('object "A" { model: "m.glb" } object "B" { model: "n.glb" }', {
      'm.glb': packed,
    });
    expect(warnings).toEqual([
      'The 3D model "m.glb" is not in the exported file: it is compressed, which a USDZ file cannot hold.',
      'The 3D model "n.glb" is not in the exported file: it was not found.',
    ]);
    expect(text).not.toContain('def Cube');
  });
});

it('a real model has the same corners in a glTF file and in a USDZ file', async () => {
  const file = resolve(__dirname, '../../../../studio/public/models/castle.glb');
  const modelData = { 'castle.glb': new Uint8Array(readFileSync(file)) };
  const text = 'object "A" { model: "castle.glb" }';
  const { whole } = await load(text, modelData);
  const usda = new USDZPipeline({ modelData }).generateUSDA(scene(text));
  const known: number[][] = [];
  whole.traverse((one) => {
    if ((one as THREE.Mesh).isMesh) known.push(...cornersOf(one));
  });
  const theirs = [...usda.matchAll(/point3f\[\] points = (.*)/g)].flatMap(([, line]) =>
    [...line.matchAll(/\(([^()]*)\)/g)].map(([, row]) => row.split(', ').map(Number))
  );
  expect(known.length).toBeGreaterThan(100);
  expect(theirs).toHaveLength(known.length);
  const far = theirs.filter((c, i) => Math.hypot(...c.map((n, k) => n - known[i][k])) > 0.002);
  expect(far).toEqual([]);
});

describe('a game engine looks in its own models folder', () => {
  const compile = (Target: any, said: string): string => {
    const out = new Target().compile(scene(`object "A" { ${said} }`), '');
    return typeof out === 'string' ? out : JSON.stringify(out);
  };
  it.each([
    ['model: "temple.glb"', 'temple'],
    ['model: "/models/npcs/guard.glb"', 'npcs/guard'],
    ['geometry: "model/chair.glb"', 'chair'],
  ])('%s', (said, name) => {
    const godot = compile(GodotCompiler, said);
    expect(godot).toContain(
      `load("res://models/${name}.glb").instantiate() if ResourceLoader.exists("res://models/${name}.glb") else Node3D.new()`
    );
    const unity = compile(UnityCompiler, said);
    const found = `Resources.Load<GameObject>("Models/${name}")`;
    expect(unity).toContain(`${found} != null ? Instantiate(${found}) : new GameObject()`);
    expect(compile(VisionOSCompiler, said)).toMatch(
      /\(try\? await ModelEntity\(named: "[^"]+\.glb", in: realityKitContentBundle\)\) \?\? ModelEntity\(\)/
    );
  });
});
