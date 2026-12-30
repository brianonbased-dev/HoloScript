/**
 * What is really in the files we export: each is opened and measured, and has to hold what the
 * scene says (docs/guides/objects.md). glTF and both USD exports are read here. Unity's output is
 * a script, of which only the lines are checked.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { GLTFPipeline, type GLTFPipelineOptions } from '../GLTFPipeline';
import { UnityCompiler } from '../UnityCompiler';
import { USDPhysicsCompiler } from '../USDPhysicsCompiler';
import { USDZPipeline } from '../USDZPipeline';

type Vec3 = [number, number, number];
/** Three columns and a middle. */
type Frame = [Vec3, Vec3, Vec3, Vec3];
interface Drawn {
  name: string;
  points: Vec3[];
  triangles: Array<[Vec3, Vec3, Vec3]>;
  /** The normals at the corners of each triangle. */
  looks: Array<[Vec3, Vec3, Vec3]>;
  color?: number[];
  metallic?: number;
  roughness?: number;
}

const HERE: Frame = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0, 0, 0],
];
const go = ([x, y, z, m]: Frame, p: Vec3, isTurn = false): Vec3 =>
  [0, 1, 2].map((i) => p[0] * x[i] + p[1] * y[i] + p[2] * z[i] + (isTurn ? 0 : m[i])) as Vec3;
const inside = (outer: Frame, inner: Frame): Frame => [
  go(outer, inner[0], true),
  go(outer, inner[1], true),
  go(outer, inner[2], true),
  go(outer, inner[3]),
];
const moved = (m: Vec3): Frame => [HERE[0], HERE[1], HERE[2], m];
const sized = ([x, y, z]: Vec3): Frame => [
  [x, 0, 0],
  [0, y, 0],
  [0, 0, z],
  [0, 0, 0],
];
/** A turn of its own quaternion, x y z w. */
const quat = ([x, y, z, w]: number[]): Frame => [
  [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)],
  [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)],
  [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)],
  [0, 0, 0],
];
const about = (axis: number, degrees: number): Frame => {
  const half = (degrees * Math.PI) / 360;
  const q = [0, 0, 0, Math.cos(half)];
  q[axis] = Math.sin(half);
  return quat(q);
};
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const scene = (body: string): HoloComposition => {
  const { ast, errors } = parseHolo(`composition "S" { ${body} }`);
  expect(errors).toEqual([]);
  return ast as HoloComposition;
};
const drawn = (name: string, frame: Frame, points: Vec3[], normals: Vec3[], indices: number[]) => {
  // A normal turns as a surface does: by the columns' cross products.
  const [x, y, z] = frame;
  const light: Frame = [cross(y, z), cross(z, x), cross(x, y), [0, 0, 0]];
  const [at, look] = [points.map((p) => go(frame, p)), normals.map((n) => go(light, n, true))];
  const three = <T>(from: T[]) =>
    Array.from({ length: indices.length / 3 }, (_, i) =>
      [0, 1, 2].map((j) => from[indices[i * 3 + j]])
    ) as Array<[T, T, T]>;
  return { name, points: at, triangles: three(at), looks: three(look) };
};
const vectors = (numbers: number[]): Vec3[] =>
  Array.from({ length: numbers.length / 3 }, (_, i) => numbers.slice(i * 3, i * 3 + 3) as Vec3);

const gltf = (body: string, options: GLTFPipelineOptions = {}) => {
  const { json, buffer } = new GLTFPipeline({ ...options, format: 'gltf' }).compile(
    scene(body),
    ''
  );
  return { json: json as any, buffer: buffer! };
};
function readGltf(body: string): Drawn[] {
  const { json, buffer } = gltf(body);
  const read = (index: number): number[] => {
    const { bufferView, componentType, count, type, byteOffset = 0 } = json.accessors[index];
    const { byteOffset: from = 0 } = json.bufferViews[bufferView];
    const kind = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[
      componentType as 5126
    ]!;
    const length = count * (type === 'VEC3' ? 3 : 1);
    const start = from + byteOffset;
    return [...new kind(buffer.slice(start, start + length * kind.BYTES_PER_ELEMENT).buffer)];
  };
  const found: Drawn[] = [];
  const visit = (index: number, around: Frame) => {
    const { name, translation, rotation, scale, mesh, children } = json.nodes[index];
    let frame = inside(around, moved(translation ?? [0, 0, 0]));
    frame = inside(frame, quat(rotation ?? [0, 0, 0, 1]));
    frame = inside(frame, sized(scale ?? [1, 1, 1]));
    if (mesh !== undefined) {
      const { attributes, indices, material } = json.meshes[mesh].primitives[0];
      const look = json.materials[material].pbrMetallicRoughness;
      const [points, normals] = [read(attributes.POSITION), read(attributes.NORMAL)].map(vectors);
      found.push({
        ...drawn(name, frame, points, normals, read(indices)),
        color: look.baseColorFactor.slice(0, 3),
        metallic: look.metallicFactor,
        roughness: look.roughnessFactor,
      });
    }
    for (const child of children ?? []) visit(child, frame);
  };
  for (const node of json.scenes[0].nodes) visit(node, HERE);
  return found;
}

/** The corners of a shape that USD draws itself: enough of them to measure it. */
function usdOwn(type: string, value: (key: string) => string | undefined): Vec3[] {
  const number = (key: string, unsaid: number) => Number(value(key) ?? unsaid);
  if (type === 'Cube') {
    const half = number('size', 2) / 2;
    return [-half, half].flatMap((x) =>
      [-half, half].flatMap((y) => [-half, half].map((z): Vec3 => [x, y, z]))
    );
  }
  const radius = number('radius', type === 'Capsule' ? 0.5 : 1);
  const ends = type === 'Sphere' || type === 'Capsule' ? radius : 0;
  const half = type === 'Sphere' ? 0 : number('height', type === 'Capsule' ? 1 : 2) / 2;
  const up = type === 'Sphere' || value('axis') === '"Y"' ? 1 : 2;
  const ring = (at: number, r: number) =>
    Array.from({ length: 64 }, (_, i): Vec3 => {
      const [c, s] = [Math.cos((i * Math.PI) / 32) * r, Math.sin((i * Math.PI) / 32) * r];
      return up === 1 ? [c, at, s] : [c, s, at];
    });
  const tip = (at: number): Vec3 => (up === 1 ? [0, at, 0] : [0, 0, at]);
  return [
    ...ring(-half, radius),
    ...ring(half, type === 'Cone' ? 0 : radius),
    tip(-half - ends),
    tip(half + ends),
  ];
}
function readUsd(text: string): Drawn[] {
  const found: Drawn[] = [];
  const lines = text.split('\n').map((line) => line.trim());
  const colors = new Map<string, number[]>();
  let at = 0;
  const visit = (around: Frame, path: string) => {
    const [, type, name] = /^def (\w+) "(.*?)"/.exec(lines[at])!;
    while (lines[at] !== '{') at++;
    at++;
    const values = new Map<string, string>();
    const inner: number[] = [];
    let depth = 0;
    const start = at;
    for (; depth > 0 || lines[at] !== '}'; at++) {
      if (depth === 0 && lines[at].startsWith('def ')) inner.push(at);
      if (lines[at] === '{') depth++;
      else if (lines[at] === '}') depth--;
      else if (depth === 0) {
        const [, key, value] = /(\S+) = (.*)$/.exec(lines[at]) ?? [];
        if (key) values.set(key, value);
        const [, bound] = /material:binding = <\/(.*)>/.exec(lines[at]) ?? [];
        if (bound) values.set('bound', bound);
      }
    }
    const end = at;
    const numbers = (key: string) =>
      (values.get(key)?.match(/-?\d+(\.\d+)?(e-?\d+)?/g) ?? []).map(Number);
    if (type === 'Shader') colors.set(path.split('/')[1], numbers('inputs:diffuseColor'));
    let frame = around;
    for (const op of values.get('xformOpOrder')?.match(/xformOp:\w+/g) ?? []) {
      const v = numbers(op) as Vec3;
      const turns = (...axes: number[]) =>
        axes.reduce((f, axis) => inside(f, about(axis, v[axis])), frame);
      if (op === 'xformOp:translate') frame = inside(frame, moved(v));
      else if (op === 'xformOp:scale') frame = inside(frame, sized(v));
      // USD names the first turn first.
      else if (op === 'xformOp:rotateXYZ') frame = turns(2, 1, 0);
      else if (op === 'xformOp:rotateZYX') frame = turns(0, 1, 2);
      else if (op === 'xformOp:orient') {
        const [w, x, y, z] = numbers(op);
        frame = inside(frame, quat([x, y, z, w]));
      } else throw new Error(`${op} is not known here`);
    }
    if (type === 'Mesh') {
      const [points, normals] = [numbers('points'), numbers('normals')].map(vectors);
      found.push(drawn(name, frame, points, normals, numbers('faceVertexIndices')));
    } else if (/Cube|Sphere|Cylinder|Cone|Capsule/.test(type)) {
      const points = usdOwn(type, (key) => values.get(key)).map((p) => go(frame, p));
      found.push({ name, points, triangles: [], looks: [] });
    }
    const thing = found.at(-1);
    if (thing && thing.name === name && type !== 'Xform') {
      if (name === 'Geometry') thing.name = path.split('/').at(-2)!;
      const own = numbers('primvars:displayColor');
      thing.color = own.length ? own : colors.get(bounds.at(-1) ?? '');
    }
    bounds.push(values.get('bound') ?? bounds.at(-1) ?? '');
    for (const child of inner) {
      at = child;
      visit(frame, `${path}/${/"(.*?)"/.exec(lines[child])![1]}`);
    }
    bounds.pop();
    at = end;
    void start;
  };
  const bounds: string[] = [];
  for (; at < lines.length; at++) {
    if (lines[at].startsWith('def ')) visit(HERE, `/${/"(.*?)"/.exec(lines[at])![1]}`);
  }
  return found;
}
const READERS: Array<[string, (body: string) => Drawn[]]> = [
  ['glTF', readGltf],
  ['USD for Apple', (body) => readUsd(new USDZPipeline().generateUSDA(scene(body)))],
  [
    'USD for robots',
    (body) =>
      readUsd(new USDPhysicsCompiler({ targetContext: 'generic' }).compile(scene(body), '')),
  ],
  [
    'USD for Isaac Sim',
    (body) =>
      readUsd(new USDPhysicsCompiler({ targetContext: 'isaac_sim' }).compile(scene(body), '')),
  ],
];
const round = (v: number[]) => v.map((n) => Math.round(n * 1000) / 1000 + 0);
const box = ({ points }: Drawn) => {
  const side = (pick: typeof Math.min) => [0, 1, 2].map((i) => pick(...points.map((p) => p[i])));
  const [low, high] = [side(Math.min), side(Math.max)];
  return {
    size: round(high.map((n, i) => n - low[i])),
    middle: round(high.map((n, i) => (n + low[i]) / 2)),
  };
};

describe.each(READERS)('%s', (target, read) => {
  const one = (words: string) => {
    const things = read(`object "A" { ${words} }`);
    expect(things.map(({ name }) => name)).toEqual(['A']);
    return things[0];
  };

  it.each([
    ['cube', [1, 1, 1]],
    ['sphere', [1, 1, 1]],
    ['cylinder', [1, 1, 1]],
    ['cone', [1, 1, 1]],
    ['capsule', [1, 1, 1]],
    ['torus', [1.3, 0.3, 1.3]],
    ['plane', [1, 0, 1]],
  ])('has a %s one unit large, by each word for a shape', (shape, size) => {
    for (const word of ['geometry', 'mesh', 'type']) {
      expect(box(one(`${word}: "${shape}"`)), word).toEqual({ size, middle: [0, 0, 0] });
    }
  });

  it.each(['cube', 'sphere', 'cylinder', 'cone', 'capsule'])(
    'has a %s as large as it says',
    (shape) => {
      expect(box(one(`geometry: "${shape}" scale: [2, 5, 3]`)).size).toEqual([2, 5, 3]);
      expect(box(one(`geometry: "${shape}" scale: [2, 5, 2]`)).size).toEqual([2, 5, 2]);
      expect(box(one(`geometry: "${shape}" scale: 2`)).size).toEqual([2, 2, 2]);
      expect(box(one(`geometry: "${shape}" size: [2, 5, 3]`)).size).toEqual([2, 5, 3]);
    }
  );

  it.each([
    ['scale: [20, 1, 10]', [20, 0, 10], [0, 1, 0]],
    ['scale: [20, 1, 10] rotation: [180, 0, 0]', [20, 0, 10], [0, -1, 0]],
    ['scale: [20, 10, 1] rotation: [-90, 0, 0]', [20, 0, 10], [0, 1, 0]],
    ['scale: [2, 0.5, 1]', [2, 0.5, 0], [0, 0, 1]],
    ['width: 2 height: 0.5', [2, 0.5, 0], [0, 0, 1]],
  ])('has a plane that lies or stands: %s', (words, size, faces) => {
    const plane = one(`geometry: "plane" ${words}`);
    expect(box(plane).size).toEqual(size);
    for (const [a, b, c] of plane.triangles) {
      const seen = cross(minus(b, a), minus(c, a));
      expect(round(seen.map((n) => n / Math.hypot(...seen)))).toEqual(faces);
    }
    expect(plane.triangles).toHaveLength(2);
  });

  it('has nothing that is seen from its inside, however it is scaled', () => {
    for (const shape of ['cube', 'sphere', 'cylinder', 'cone', 'capsule', 'torus', 'plane']) {
      for (const scale of ['[1, 1, 1]', '[1, 4, 2]', '[3, 1, 3]']) {
        const { triangles, looks } = one(`geometry: "${shape}" scale: ${scale}`);
        triangles.forEach(([a, b, c], i) => {
          const seen = cross(minus(b, a), minus(c, a));
          if (Math.hypot(...seen) < 1e-6) return;
          for (const look of looks[i])
            expect(dot(seen, look), `${shape} ${scale}`).toBeGreaterThan(0);
        });
        if (target === 'glTF') expect(triangles.length).toBeGreaterThan(1);
      }
    }
  });

  it('turns about z, then y, then x', () => {
    const ends = (turn: string) =>
      read(`object "A" { geometry: "cube" rotation: ${turn}
        object "X" { geometry: "cube" position: [5, 0, 0] }
        object "Z" { geometry: "cube" position: [0, 0, 5] } }`)
        .filter(({ name }) => name !== 'A')
        .map((thing) => box(thing).middle);
    expect(ends('[90, 90, 0]')).toEqual([
      [0, 5, 0],
      [5, 0, 0],
    ]);
    expect(ends('[90, 90, 90]')).toEqual([
      [0, 0, 5],
      [5, 0, 0],
    ]);
    expect(ends('[0, 0, 90]')).toEqual([
      [0, 5, 0],
      [0, 0, 5],
    ]);
    expect(ends('[-90, 90, 90]')).toEqual([
      [0, 0, -5],
      [5, 0, 0],
    ]);
    expect(ends('[90, 0, 90]')).toEqual([
      [0, 0, 5],
      [0, -5, 0],
    ]);
    expect(ends('[0, 90, 90]')).toEqual([
      [0, 5, 0],
      [5, 0, 0],
    ]);
  });

  it('stands a cylinder, a cone and a capsule up', () => {
    for (const shape of ['cylinder', 'cone', 'capsule']) {
      // Seen from above it is round.
      const wide = one(`geometry: "${shape}"`).points.map(([x, , z]) => Math.hypot(x, z));
      expect(Math.max(...wide), shape).toBeCloseTo(0.5, 5);
    }
    const tip = one('geometry: "cone"').points.filter(([, y]) => y > 0.49);
    expect(Math.max(...tip.map(([x, , z]) => Math.hypot(x, z)))).toBeCloseTo(0, 5);
  });

  it('moves and turns what is in a thing, and sizes it when asked. A group always sizes it', () => {
    const inside = (words: string) => {
      const things = read(`spatial_group "G" { position: [10, 0, 0] rotation: [0, 90, 0] scale: 2
      object "A" { geometry: "cube" position: [1, 0, 0] scale: [1, 3, 1] ${words}
        object "B" { geometry: "sphere" position: [0, 1, 0] } }
      spatial_group "H" { position: [0, 7, 0] object "C" { geometry: "cube" } } }`);
      return Object.fromEntries(things.map((thing) => [thing.name, box(thing)]));
    };
    const [A, C] = [
      { size: [2, 6, 2], middle: [10, 0, -2] },
      { size: [2, 2, 2], middle: [10, 14, 0] },
    ];
    const kept = { A, B: { size: [2, 2, 2], middle: [10, 2, -2] }, C };
    expect(inside('')).toEqual(kept);
    expect(inside('scale_parts: false')).toEqual(kept);
    expect(inside('scale_parts: true')).toEqual({
      A,
      B: { size: [2, 6, 2], middle: [10, 6, -2] },
      C,
    });
  });

  it('has the colour of the thing, or else of its material, as an amount of light', () => {
    const colour = (words: string) => round(one(`geometry: "cube" ${words}`).color!);
    expect(colour('color: "#ff0033"')).toEqual([1, 0, 0.033]);
    expect(colour('color: "#f03"')).toEqual([1, 0, 0.033]);
    expect(colour('color: "Red"')).toEqual([1, 0, 0]);
    expect(colour('color: "#808080"')).toEqual([0.216, 0.216, 0.216]);
    expect(colour('color: "#0a0a0a"')).toEqual([0.003, 0.003, 0.003]);
    expect(colour('color: "#010101"')).toEqual([0, 0, 0]);
    expect(colour('material: { color: "#ff0033" }')).toEqual([1, 0, 0.033]);
    expect(colour('material: { baseColor: "#ff0033" }')).toEqual([1, 0, 0.033]);
    expect(colour('color: "#ff0033" material: { color: "#00ff00" }')).toEqual([1, 0, 0.033]);
  });
});

describe('glTF', () => {
  it('has only what the scene has', () => {
    const { json } = gltf('object "A" { geometry: "cube" }');
    expect(json.nodes.map(({ name }: { name: string }) => name)).toEqual(['A']);
    expect(json.skins).toBeUndefined();
    expect(Object.keys(json.meshes[0].primitives[0].attributes)).not.toContain('JOINTS_0');
  });

  it('has the joints of a creature when they are asked for', () => {
    const { json } = gltf('object "A" { geometry: "cube" }', { creatureJoints: true });
    expect(json.skins).toHaveLength(1);
    expect(json.meshes[0].primitives[0].attributes).toHaveProperty('JOINTS_0');
  });

  it.each(['metallic', 'metalness'])('reads %s and roughness in a material', (word) => {
    const [{ metallic, roughness }] = readGltf(
      `object "A" { geometry: "cube" material: { ${word}: 0.7 roughness: 0.2 } }`
    );
    expect([metallic, roughness]).toEqual([0.7, 0.2]);
  });

  it('shows a hull from its outside', () => {
    const [{ triangles, looks }] = readGltf(
      'object "A" { geometry: "hull" blobs: [{ center: [0, 0, 0], radius: [1, 1, 1] }] resolution: 12 }'
    );
    expect(triangles.length).toBeGreaterThan(50);
    const facing = triangles.map(([a, b, c], i) =>
      looks[i].reduce((sum, look) => sum + dot(cross(minus(b, a), minus(c, a)), look), 0)
    );
    // Its table folds a few slivers over.
    expect(facing.filter((n) => n < 0).length / facing.length).toBeLessThan(0.02);
  });

  it('has round ends on a capsule with others inside', () => {
    const [capsule] = readGltf(`object "A" { geometry: "capsule" scale: [1, 4, 1]
      object "B" { geometry: "cube" } }`);
    // Where the end starts it is still as wide as it gets.
    expect(
      capsule.points.some(([x, y, z]) => Math.abs(y - 1.5) < 1e-3 && Math.hypot(x, z) > 0.499)
    ).toBe(true);
  });
});

it('USD for Apple reads metallic in a material', () => {
  const usda = (words: string) =>
    new USDZPipeline().generateUSDA(
      scene(`object "A" { geometry: "cube" material: { ${words} } }`)
    );
  expect(usda('metallic: 0.7')).toContain('float inputs:metallic = 0.7');
  expect(usda('metalness: 0.7')).toContain('float inputs:metallic = 0.7');
});

it('USD for robots keeps the body on the thing and its collision on its shape', () => {
  const usda = new USDPhysicsCompiler().compile(
    scene('object "A" { @physics geometry: "cube" object "B" { geometry: "sphere" } }'),
    ''
  );
  expect(usda).toMatch(
    /def Xform "A" \(\s*prepend apiSchemas = \["PhysicsRigidBodyAPI", "PhysicsMassAPI"\]/
  );
  expect(usda).toMatch(/def Cube "Geometry" \(\s*prepend apiSchemas = \["PhysicsCollisionAPI"\]/);
});

describe('Unity', () => {
  const unity = (body: string) => new UnityCompiler().compile(scene(body), '');
  const one = (words: string) => unity(`object "A" { ${words} }`);

  it('has the colour of the thing, or else of its material', () => {
    const red = 'AMat.color = new Color(1.000f, 0.000f, 0.200f);';
    expect(one('geometry: "cube" color: "#ff0033"')).toContain(red);
    expect(one('geometry: "cube" color: "#f03"')).toContain(red);
    expect(one('geometry: "cube" material: { baseColor: "#ff0033" }')).toContain(red);
    const both = one('geometry: "cube" color: "#ff0033" material: { color: "#00ff00" }');
    expect(both).toContain(red);
    expect(both.match(/AMat\.color/g)).toHaveLength(1);
    expect(one('geometry: "cube"')).not.toContain('AMat');
  });

  it('reads metallic', () => {
    expect(one('geometry: "cube" material: { metallic: 0.7 }')).toContain('"_Metallic", 0.7f');
  });

  it('turns about z, then y, then x', () => {
    expect(one('geometry: "cube" rotation: [10, 20, 0]')).toContain(
      'AGO.transform.localRotation = Quaternion.Euler(10f, 0f, 0f) * Quaternion.Euler(0f, 20f, 0f) * Quaternion.Euler(0f, 0f, 0f);'
    );
  });

  it('turns and sizes a group', () => {
    const output = unity(
      'spatial_group "G" { rotation: [0, 90, 0] scale: 2 object "A" { geometry: "cube" } }'
    );
    expect(output).toContain('GGO.transform.localEulerAngles = new Vector3(0f, 90f, 0f);');
    expect(output).toContain('GGO.transform.localScale = new Vector3(2f, 2f, 2f);');
  });

  it("makes Unity's own shapes one unit large, and leaves what is inside alone", () => {
    const fit = (words: string) =>
      [...one(words).matchAll(/AShape\.transform\.(local.*);/g)].map(([, line]) => line);
    expect(fit('geometry: "cylinder"')).toEqual(['localScale = new Vector3(1f, 0.5f, 1f)']);
    expect(fit('geometry: "capsule"')).toEqual(['localScale = new Vector3(1f, 0.5f, 1f)']);
    expect(fit('geometry: "cube"')).toEqual([]);
    expect(fit('geometry: "plane" scale: [20, 1, 20]')).toEqual([
      'localScale = new Vector3(0.1f, 1f, 0.1f)',
    ]);
    expect(fit('geometry: "plane" width: 2 height: 5')).toEqual([
      'localScale = new Vector3(0.2f, 1f, 0.5f)',
      'localEulerAngles = new Vector3(90f, 0f, 0f)',
    ]);
    const nested = unity('object "A" { geometry: "cylinder" object "B" { geometry: "cube" } }');
    expect(nested).toContain('BGO.transform.SetParent(AGO.transform, false);');
    expect(one('geometry: "cylinder" color: "#ff0033"')).toContain(
      'AShape.GetComponent<Renderer>()'
    );
  });

  it('says so when it has no such shape', () => {
    expect(one('geometry: "helix"')).toContain('Unity has no "helix" of its own');
    expect(one('geometry: "torus"')).not.toContain('placeholder cube');
  });
});
