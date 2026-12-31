/**
 * A box is drawn only for a box. A name for its parts, a sound, or a thing whose template is missing
 * draws nothing, and the solids, circles and rings the language has words for are drawn as such.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloObjectDecl } from '../../parser/HoloCompositionTypes';
import { fillTemplates } from '../fillTemplates';
import { GLTFPipeline } from '../GLTFPipeline';
import { GodotCompiler } from '../GodotCompiler';
import { hasNoLook } from '../render-modules/geometry-purpose';
import { FLAT_FACED_HELPERS } from '../render-modules/geometry-registry';
import { checkSameMeaning } from '../same-meaning';
import { SceneIRCompiler } from '../SceneIRCompiler';
import { drawsNothing, shapeName } from '../SceneShapes';
import { otherShape } from '../unitShapes';
import { UnityCompiler } from '../UnityCompiler';
import { USDPhysicsCompiler } from '../USDPhysicsCompiler';
import { USDZPipeline } from '../USDZPipeline';
import { VisionOSCompiler } from '../VisionOSCompiler';
import { WebGPUCompiler } from '../WebGPUCompiler';

const sceneOf = (text: string) => {
  const { ast, errors } = parseHolo(`composition "S" { ${text} }`);
  expect(errors).toEqual([]);
  return ast!;
};
type Node = { name: string; mesh?: number; children?: number[] };
interface Gltf {
  nodes: Node[];
  meshes?: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  accessors: { count: number; min?: number[]; max?: number[] }[];
}
const gltf = (text: string) =>
  new GLTFPipeline({ format: 'gltf' }).compile(sceneOf(text), '').json as unknown as Gltf;

/** What each target writes for a scene. */
const WRITES: Record<string, (text: string) => string> = {
  WebGPU: (text) => new WebGPUCompiler().compile(sceneOf(text), ''),
  Unity: (text) => new UnityCompiler().compile(sceneOf(text), ''),
  Godot: (text) => new GodotCompiler().compile(sceneOf(text), ''),
  'Vision Pro': (text) => new VisionOSCompiler().compile(sceneOf(text), ''),
  USDZ: (text) => new USDZPipeline().generateUSDA(fillTemplates(sceneOf(text))),
  USD: (text) => new USDPhysicsCompiler().compile(sceneOf(text), ''),
};
/** What a drawn shape, whichever, looks like in the text of a target. */
const DRAWN: Record<string, RegExp> = {
  WebGPU: /rp\.setPipeline\(\w+Pipeline\)/g,
  Unity: /CreatePrimitive\(/g,
  Godot: /MeshInstance3D\.new\(\)/g,
  'Vision Pro': /ModelEntity\(mesh:/g,
  USDZ: /def (?:Cube|Sphere|Mesh|Cylinder|Cone|Capsule) /g,
  USD: /def (?:Cube|Sphere|Mesh|Cylinder|Cone|Capsule) /g,
};
const drawn = (target: string, text: string) =>
  (WRITES[target](text).match(DRAWN[target]) ?? []).length;

const BALL = 'object "Ball" { geometry: "sphere" }';
/** Things that show nothing, and how many parts in them do. */
const NOTHING: [what: string, text: string, parts: number][] = [
  ['a name for its parts', `object "Lamp" { position: [1, 2, 3] ${BALL} }`, 1],
  ['a name in a name', `object "Street" { object "Lamp" { ${BALL} } }`, 1],
  ['an empty one', 'object "Spot" { type: "empty" }', 0],
  ['an empty one with a size and a part', `object "Spot" { type: "empty" size: 2 ${BALL} }`, 1],
  ['a sound', 'object "Hum" { type: "audio_emitter" color: "#ff0000" }', 0],
  ['a camera', 'object "Eye" { type: "perspective_camera" }', 0],
  ['what is said of a thing', 'object "Info" { type: "behavior" price: 899 }', 0],
  ['what is said of a thing in words', 'object "Info" { type: "behavior" text: "Oak" }', 0],
  ['one whose template is missing', 'object "Chair" using "Seat" { position: [0, 1, 0] }', 0],
  [
    'one whose template is missing beside another template',
    'template "Desk" { geometry: "cube" } object "Chair" using "Seat" { }',
    0,
  ],
];
const SOMETHING: [what: string, text: string, drawn: number][] = [
  ['one that is a mesh and does not say which', 'object "M" { type: "mesh" }', 1],
  ['a thing that says nothing and has no parts', 'object "Box" { }', 1],
  ['a coloured thing with parts', `object "Body" { color: "#ff0000" ${BALL} }`, 2],
  [
    'a thing with only something said of it',
    'object "Sofa" { object "I" { type: "behavior" } }',
    1,
  ],
  [
    'one that says its look and whose template is missing',
    'object "Chair" using "Seat" { color: "#ff0000" }',
    1,
  ],
];

describe('what draws nothing', () => {
  const all = (text: string): HoloObjectDecl[] => fillTemplates(sceneOf(text)).objects;

  it.each([...NOTHING, ...SOMETHING])('is told the same way by both readers: %s', (_, text) => {
    const nothing = NOTHING.some((one) => one[1] === text);
    expect([drawsNothing(all(text)[0]), hasNoLook(all(text)[0])]).toEqual([nothing, nothing]);
  });

  describe.each(Object.keys(WRITES))('%s', (target) => {
    // The physics USD never drew a thing that names no shape.
    const names = target === 'USD' ? SOMETHING.slice(0, 1) : SOMETHING;
    it.each([...NOTHING, ...names])('%s', (_, text, count) => {
      expect(drawn(target, text)).toBe(count);
    });
  });

  it.each([...NOTHING, ...SOMETHING])('glTF: %s', (_, text, count) => {
    // A ball has simpler ones beside it, for when it is far.
    const seen = gltf(text).nodes.filter(
      ({ name, mesh }) => mesh !== undefined && !/LOD/i.test(name)
    );
    expect(seen).toHaveLength(count);
  });

  it.each([...NOTHING, ...SOMETHING])('Studio: %s', (_, text, count) => {
    let seen = 0;
    const visit = (node: ReturnType<SceneIRCompiler['compileComposition']>) => {
      if (node.props.visible === false) return; // Studio leaves out what is in it too
      if (node.type === 'mesh' && !node.props.holds) seen++;
      node.children?.forEach(visit);
    };
    visit(new SceneIRCompiler({}).compileComposition(sceneOf(text)));
    expect(seen).toBe(count);
  });

  it('keeps the parts where they were, and lets the thing still be found', () => {
    const lamp = NOTHING[0][1];
    expect(WRITES.Unity(lamp)).toContain(
      'LampGO.transform.localPosition = new Vector3(1f, 2f, 3f)'
    );
    expect(WRITES.Unity(lamp)).toContain('BallGO.transform.SetParent(LampGO.transform, false)');
    expect(WRITES.Godot(lamp)).toContain('Lamp.position = Vector3(1, 2, 3)');
    expect(WRITES['Vision Pro'](lamp)).toContain('Lamp.position = SIMD3<Float>(1, 2, 3)');
    const webgpu = WRITES.WebGPU(lamp);
    expect(webgpu).toMatch(/id: "Lamp".*visible: false.*position: \[1,2,3\]/);
    expect(webgpu).toMatch(/id: "Ball".*position: \[1,2,3\]/);
    const file = gltf(lamp);
    const at = file.nodes.findIndex(({ name }) => name === 'Lamp');
    expect(file.nodes[at]).toMatchObject({
      translation: [1, 2, 3],
      children: [expect.any(Number)],
    });
  });

  it('still lets it fall', () => {
    const lamp = `object "Lamp" @physics { ${BALL} }`;
    expect(WRITES.Godot(lamp)).toContain('Lamp_body.add_child(Lamp)');
    expect(WRITES.Godot(lamp)).not.toContain('create_convex_shape');
    expect(WRITES.Unity(lamp)).toContain('LampGO.AddComponent<Rigidbody>()');
  });

  it('does not touch a scene that lacks nothing', () => {
    const scene = sceneOf(`object "A" { ${BALL} }`);
    expect(fillTemplates(scene)).toBe(scene);
  });

  it.each(['starfighter', 'robot'])('leaves no box in the %s of our own examples', (name) => {
    const here = dirname(fileURLToPath(import.meta.url));
    const file = resolve(here, `../../../../../examples/native-assets/${name}.holo`);
    const { ast } = parseHolo(readFileSync(file, 'utf8'));
    const { nodes } = new GLTFPipeline({ format: 'gltf' }).compile(ast!, '')
      .json as unknown as Gltf;
    const boxes: string[] = [];
    let names = 0;
    const visit = (obj: HoloObjectDecl) => {
      const shape = obj.properties.find(({ key }) => key === 'geometry');
      if (!shape) {
        names++;
        if (nodes.some((node) => node.name === obj.name && node.mesh !== undefined))
          boxes.push(obj.name);
      }
      obj.children?.forEach(visit);
    };
    ast!.objects.forEach(visit);
    expect(names).toBeGreaterThan(0);
    expect(boxes).toEqual([]);
  });
});

describe('a hidden thing', () => {
  const text = `object "Safe" { geometry: "cube" visible: false ${BALL} } object "Door" { geometry: "cube" visible: true }`;

  it.each([
    ['Unity', 'SafeGO.SetActive(false);', 'DoorGO.SetActive'],
    ['Godot', 'Safe.visible = false', 'Door.visible'],
    ['Vision Pro', 'Safe.isEnabled = false', 'Door.isEnabled'],
  ])('%s hides it, and what is in it with it', (target, hides, other) => {
    expect(WRITES[target](text)).toContain(hides);
    expect(WRITES[target](text)).not.toContain(other);
  });

  it.each(['USDZ', 'USD'])('%s hides it, and what is in it with it', (target) => {
    const lines = WRITES[target](text)
      .split('\n')
      .map((line) => line.trim());
    expect(lines.filter((line) => line === 'token visibility = "invisible"')).toHaveLength(1);
    const at = lines.indexOf('token visibility = "invisible"');
    expect(lines.slice(0, at).findLast((line) => line.startsWith('def '))).toContain('"Safe"');
  });

  it('a glTF file has it without a shape, and what comes after it has one', () => {
    const seen = gltf(text).nodes.filter(({ mesh }) => mesh !== undefined);
    expect(seen.map(({ name }) => name)).toEqual(['Door']);
  });
});

const SOLID: [name: string, faces: number, volume: number][] = [
  // The volume of each with its corners on a ball of radius 1.
  ['tetrahedron', 4, (8 * Math.sqrt(3)) / 27],
  ['octahedron', 8, 4 / 3],
  ['dodecahedron', 36, 2.785163863],
  ['icosahedron', 20, 2.536150711],
];
/** Six times what a closed shape holds. Below nothing when its triangles look inwards. */
function volume(points: number[][]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 3) {
    const [a, b, c] = points.slice(i, i + 3);
    sum +=
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return sum / 6;
}
/** Six numbers a corner, as [place, way it looks]. */
const cornersOf = (numbers: ArrayLike<number>) =>
  Array.from({ length: numbers.length / 6 }, (_, i) => {
    const six = Array.from(numbers).slice(i * 6, i * 6 + 6);
    return [six.slice(0, 3), six.slice(3)];
  });
const makers = new Function(
  `${FLAT_FACED_HELPERS.join('\n')} return { generateSolidVertices, generateFlatRingVertices };`
)() as Record<string, (...sizes: number[]) => Float32Array>;

describe.each(SOLID)('a %s', (name, triangles, full) => {
  const own = otherShape(name)!;
  const at = Array.from(own.indices, (i) => Array.from(own.positions.subarray(i * 3, i * 3 + 3)));

  it('is closed, looks outwards, and has its corners on a ball one unit wide', () => {
    expect(at).toHaveLength(triangles * 3);
    expect(volume(at)).toBeCloseTo(full / 8, 5);
    for (const point of at) expect(Math.hypot(...point)).toBeCloseTo(0.5, 5);
  });

  it('is flat to the light: each face looks the way it stands', () => {
    at.forEach((point, i) => {
      const looks = Array.from(own.normals.subarray(i * 3, i * 3 + 3));
      expect(Math.hypot(...looks)).toBeCloseTo(1, 5);
      expect(looks.reduce((sum, n, side) => sum + n * point[side], 0)).toBeGreaterThan(0.1);
      expect(looks).toEqual(
        Array.from(own.normals.subarray((i - (i % 3)) * 3, (i - (i % 3)) * 3 + 3))
      );
    });
  });

  it('is the same solid where WebGPU works it out by itself', () => {
    const faces = Number(
      /\d+/.exec(
        new WebGPUCompiler()
          .compile(sceneOf(`object "X" { geometry: "${name}" }`), '')
          .match(/XVertices = generateSolidVertices\((\d+), 0.5\)/)![0]
      )![0]
    );
    const made = cornersOf(makers.generateSolidVertices(faces, 0.5));
    expect(made).toHaveLength(at.length);
    expect(volume(made.map(([point]) => point))).toBeCloseTo(full / 8, 5);
    const key = (point: number[]) =>
      point.map((n) => (n + 0).toFixed(3).replace('-0.000', '0.000')).join();
    expect(new Set(made.map(([point]) => key(point)))).toEqual(new Set(at.map(key)));
    const looks = Array.from(own.indices, (i) =>
      key(Array.from(own.normals.subarray(i * 3, i * 3 + 3)))
    );
    expect(made.map(([, way]) => key(way)).sort()).toEqual(looks.sort());
  });

  it('is as large as its radius says', () => {
    const wide = (radius: string) => {
      const file = gltf(`object "X" { geometry: "${name}" ${radius} }`);
      const { attributes } = file.meshes![0].primitives[0];
      return file.accessors[attributes.POSITION].max![0];
    };
    expect(wide('radius: 2') / wide('')).toBeCloseTo(4, 4);
    expect(WRITES.WebGPU(`object "X" { geometry: "${name}" radius: 2 }`)).toMatch(
      /generateSolidVertices\(\d+, 2\)/
    );
  });
});

describe('a circle and a ring', () => {
  it.each([
    ['circle', 0, 0.5],
    ['ring', 0.3, 0.5],
  ])('a %s is flat, stands and faces +z', (name, inner, outer) => {
    const shape = otherShape(name)!;
    const at = Array.from(shape.indices, (i) =>
      Array.from(shape.positions.subarray(i * 3, i * 3 + 3))
    );
    const area = (points: number[][]) => {
      let sum = 0;
      for (let i = 0; i < points.length; i += 3) {
        const [a, b, c] = points.slice(i, i + 3);
        const part = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        expect(part).toBeGreaterThan(0);
        sum += part / 2;
      }
      return sum;
    };
    const right = Math.PI * (outer ** 2 - inner ** 2);
    expect(Math.abs(area(at) / right - 1)).toBeLessThan(0.01);
    const webgpu = cornersOf(makers.generateFlatRingVertices(inner, outer, 32));
    expect(Math.abs(area(webgpu.map(([point]) => point)) / right - 1)).toBeLessThan(0.01);
    expect(webgpu.every(([, looks]) => looks[2] === 1)).toBe(true);
    expect([...shape.normals].filter((_, i) => i % 3 === 2).every((n) => n === 1)).toBe(true);
  });

  it('a disc is a circle, and a tube a cylinder', () => {
    expect([shapeName('Disc'), shapeName('tube'), shapeName('orb'), shapeName('box')]).toEqual([
      'circle',
      'cylinder',
      'sphere',
      'cube',
    ]);
    expect(otherShape('disc')).toEqual(otherShape('circle'));
  });
});

describe('every target draws them', () => {
  const NAMES = [
    'tetrahedron',
    'octahedron',
    'dodecahedron',
    'icosahedron',
    'circle',
    'disc',
    'ring',
  ];
  const thing = (name: string) => `object "X" { geometry: "${name}" color: "#ff0000" }`;

  it.each(NAMES)('%s', (name) => {
    const { indices } = otherShape(name)!;
    const file = gltf(thing(name));
    expect(file.accessors[file.meshes![0].primitives[0].indices].count).toBe(indices.length);

    const unity = WRITES.Unity(thing(name));
    expect(unity).not.toContain('placeholder');
    expect(unity).toContain(`XMesh.triangles = new int[] { ${indices.join(', ')} };`);
    expect(unity).toContain('XGO.GetComponent<MeshFilter>().mesh = XMesh;');
    expect(unity).toContain('XMat.color');

    expect(WRITES['Vision Pro'](thing(name))).toContain(`.triangles(Array(0..<${indices.length}))`);
    for (const usd of ['USD', 'USDZ']) {
      expect(WRITES[usd](thing(name))).toContain(
        `int[] faceVertexIndices = [${indices.join(', ')}]`
      );
      expect(WRITES[usd](thing(name))).not.toContain('def Cube');
    }
    expect(WRITES.WebGPU(thing(name))).toMatch(
      /const XVertices = generate(?:Solid|FlatRing)Vertices\(/
    );
  });

  it('Godot is given them running clockwise, as it wants', () => {
    const godot = WRITES.Godot(thing('octahedron'));
    const list = /ARRAY_VERTEX\] = PackedVector3Array\(\[(.*)\]\)/.exec(godot)![1];
    const at = [...list.matchAll(/Vector3\(([^)]*)\)/g)].map(([, three]) =>
      three.split(', ').map(Number)
    );
    expect(at).toHaveLength(24);
    expect(volume(at)).toBeCloseTo(-1 / 6, 4);
    expect(godot).toContain('X.mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, X_faces)');
    const looks = [
      .../ARRAY_NORMAL\] = PackedVector3Array\(\[(.*)\]\)/
        .exec(godot)![1]
        .matchAll(/Vector3\(([^)]*)\)/g),
    ].map(([, three]) => three.split(', ').map(Number));
    at.forEach((point, i) =>
      expect(point.reduce((sum, n, side) => sum + n * looks[i][side], 0)).toBeGreaterThan(0.1)
    );
  });

  it('Unity has a cone and a torus too, and Vision Pro all of its own', () => {
    for (const name of ['cone', 'torus'])
      expect(WRITES.Unity(thing(name))).toContain('XMesh.vertices');
    const vision = (name: string) => WRITES['Vision Pro'](thing(name));
    expect(vision('cylinder')).toContain('.generateCylinder(height: 1.0, radius: 0.5)');
    expect(vision('cone')).toContain('.generateCone(height: 1.0, radius: 0.5)');
    for (const name of ['torus', 'capsule'])
      expect(vision(name)).toContain(`MeshDescriptor(name: "${name}")`);
  });

  it('a page without them does not carry what makes them', () => {
    expect(WRITES.WebGPU(thing('cube'))).not.toContain('generateSolidVertices');
    expect(WRITES.WebGPU(`spatial_group "G" { ${thing('ring')} }`)).toContain(
      'function generateFlatRingVertices'
    );
  });
});

describe('the same-meaning check', () => {
  it('takes a name for its parts, and wants it shown by no target', () => {
    const text = `object "Lamp" { position: [1, 2, 3] rotation: [0, 30, 0] scale: [2, 1, 1] ${BALL} }`;
    const source = `composition "S" { ${text} }`;
    expect(checkSameMeaning(source).says).toEqual(['WebGPU and Godot show the thing alike.']);
    const godot = (scene: Parameters<GodotCompiler['compile']>[0]) =>
      new GodotCompiler().compile(scene, '');
    const boxed = checkSameMeaning(source, {
      godot,
      webgpu: (scene) => {
        scene.objects[0].properties.push({
          type: 'ObjectProperty',
          key: 'geometry',
          value: 'cube',
        } as never);
        return new WebGPUCompiler().compile(scene, '');
      },
    });
    expect(boxed.says).toContain(
      'The presence of "Lamp" differs. WebGPU: shown. Godot: not shown.'
    );
  });
});
