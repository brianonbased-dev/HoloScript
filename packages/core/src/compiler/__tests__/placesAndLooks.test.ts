/**
 * What an author writes about where a thing stands and how it looks, in the two
 * exports that lost some of it: turns, things inside things and groups in WebGPU,
 * and `geometry` and `color` in Godot. That both show the same is held by
 * ../same-meaning; this file holds what that check does not look at.
 */
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { GodotCompiler } from '../GodotCompiler';
import { WebGPUCompiler } from '../WebGPUCompiler';

const read = (body: string): HoloComposition => {
  const { ast, errors } = parseHolo(`composition "S" { ${body} }`);
  expect(errors).toEqual([]);
  return ast as HoloComposition;
};
const webgpu = (body: string) => new WebGPUCompiler().compile(read(body), '');
const godot = (body: string) => new GodotCompiler().compile(read(body), '');

/** The 16 numbers of a thing's place in the output. */
const place = (output: string, v: string): number[] => {
  const [, list] = new RegExp(`const ${v}Model = .*?\\[(.*?)\\]`).exec(output)!;
  return list.split(',').map((n) => Math.round(Number(n) * 1e6) / 1e6 + 0);
};
const manifest = (output: string) =>
  JSON.parse(/const holoSceneManifest = (.*);/.exec(output)![1]).objects;
const drawn = (output: string) =>
  [...output.matchAll(/rp\.setPipeline\((\w+?)(?:Water)?Pipeline\)/g)].map(([, v]) => v);

describe('WebGPU', () => {
  it('writes a thing that is not turned as before', () => {
    const output = webgpu(
      'object "A" { mesh: "cube" position: [1, 0.1, 1000] scale: [2, 3, 0.5] }'
    );
    expect(output).toContain('new Float32Array([2,0,0,0, 0,3,0,0, 0,0,0.5,0, 1,0.1,1000,1])');
    expect(output).not.toContain('axes: [');
  });

  it('turns by degrees, about Z, then Y, then X', () => {
    const turned = (rotation: string) =>
      place(webgpu(`object "A" { mesh: "cube" rotation: ${rotation} scale: [1, 2, 3] }`), 'A');
    expect(turned('[90, 0, 0]')).toEqual([1, 0, 0, 0, 0, 0, 2, 0, 0, -3, 0, 0, 0, 0, 0, 1]);
    expect(turned('[0, 90, 0]')).toEqual([0, 0, -1, 0, 0, 2, 0, 0, 3, 0, 0, 0, 0, 0, 0, 1]);
    expect(turned('[0, 0, 90]')).toEqual([0, 1, 0, 0, -2, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 1]);
    expect(turned('[90, 0, 90]')).toEqual([0, 0, 1, 0, -2, 0, 0, 0, 0, -3, 0, 0, 0, 0, 0, 1]);
    expect(turned('[0, 90, 90]')).toEqual([0, 1, 0, 0, 0, 0, 2, 0, 3, 0, 0, 0, 0, 0, 0, 1]);
    expect(turned('[90, 90, 0]')).toEqual([0, 1, 0, 0, 0, 0, 2, 0, 3, 0, 0, 0, 0, 0, 0, 1]);
  });

  it('writes a quarter turn exactly', () => {
    expect(webgpu('object "A" { mesh: "cube" rotation: [0, 90, 0] }')).toContain(
      'new Float32Array([0,0,-1,0, 0,1,0,0, 1,0,0,0, 0,0,0,1])'
    );
  });

  it('a group ends where it ends', () => {
    const output = webgpu(`spatial_group "One" { position: [0, 0, 5] object "A" { mesh: "cube" } }
      spatial_group "Two" { position: [1, 0, 0] object "B" { mesh: "cube" } }`);
    expect(place(output, 'B').slice(12, 15)).toEqual([1, 0, 0]);
  });

  it('turns and sizes what is in a group with the group', () => {
    const output = webgpu(`spatial_group "Out" { position: [0, 0, 5] rotation: [0, 90, 0] scale: 2
      object "A" { mesh: "cube" position: [1, 0, 0] } }`);
    expect(place(output, 'A')).toEqual([0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 0, 0, 0, 3, 1]);
  });

  it('has a plane as wide and high as it says, and stands one that has a height', () => {
    const plane = (words: string) =>
      /const AVertices = (.*);/.exec(webgpu(`object "A" { mesh: "plane" ${words} }`))![1];
    expect(plane('width: 20 height: 10')).toBe('generateStandingPlaneVertices(20, 10)');
    expect(plane('width: 20')).toBe('generatePlaneVertices(20, 1.0)');
    expect(plane('size: [4, 2, 1]')).toBe('generateStandingPlaneVertices(1.0, 1.0)');
    expect(plane('')).toBe('generatePlaneVertices(1.0, 1.0)');
  });

  it('warns of a turn that is no three numbers', () => {
    expect(webgpu('object "A" { mesh: "cube" rotation: "left" }')).toContain(
      '// WARNING: the rotation of "A" is not three numbers'
    );
  });

  it('puts what is in a group where the group is, and draws a group in a group', () => {
    const output = webgpu(`spatial_group "Out" { position: [0, 0, 5]
      object "A" { mesh: "cube" position: [1, 0, 0] }
      spatial_group "In" { position: [0, 2, 0] object "B" { mesh: "cube" } }
      object "Pond" { mesh: "plane" material: "water" position: [0, 1, 0] } }
      object "C" { mesh: "cube" }`);
    expect(['A', 'B', 'Pond', 'C'].map((v) => place(output, v).slice(12, 15))).toEqual([
      [1, 0, 5],
      [0, 2, 5],
      [0, 1, 5],
      [0, 0, 0],
    ]);
    expect(drawn(output).sort()).toEqual(['A', 'B', 'C', 'Pond']);
    expect(manifest(output).map(({ position }: { position: number[] }) => position)).toEqual(
      expect.arrayContaining([
        [1, 0, 5],
        [0, 2, 5],
      ])
    );
  });

  it('a thing in a thing that is not shown still goes where that one is', () => {
    const output = webgpu(`object "A" { mesh: "cube" visible: false position: [1, 2, 3]
      object "B" { mesh: "cube" visible: false position: [1, 0, 0] }
      object "C" { mesh: "cube" position: [0, 1, 0] } }
      object "D" { mesh: "cube" }`);
    expect(place(output, 'C').slice(12, 15)).toEqual([1, 3, 3]);
    expect(place(output, 'D').slice(12, 15)).toEqual([0, 0, 0]);
    expect(manifest(output).map(({ position }: { position: number[] }) => position)).toEqual([
      [1, 2, 3],
      [2, 2, 3],
      [1, 3, 3],
      [0, 0, 0],
    ]);
  });

  it('says how large a thing is in the world, turned or not', () => {
    const output = webgpu(`object "A" { mesh: "cube" scale: [1, 2, 3] rotation: [0, 0, 90]
      object "B" { mesh: "cube" scale: 2 } }
      object "C" { mesh: "cube" scale: [1, 2, 3] scale_parts: true
      object "D" { mesh: "cube" scale: 2 } }`);
    const sizes = manifest(output).map(({ scale }: { scale: number[] }) => scale);
    expect(sizes).toEqual([
      [1, 2, 3],
      [2, 2, 2],
      [1, 2, 3],
      [2, 4, 6],
    ]);
  });

  it('water is turned, and so is the way its waves face', () => {
    const output = webgpu(
      'object "Pond" { mesh: "plane" material: "water" rotation: [-90, 0, 0] scale: [4, 5, 1] }'
    );
    expect(place(output, 'Pond')).toEqual([4, 0, 0, 0, 0, 0, -5, 0, 0, 1, 0, 0, 0, 0, 0, 1]);
    expect(output).toContain(
      'o.wNorm = normalize(model.m[0].xyz / sx * -dhdx + model.m[1].xyz / sy * -dhdy + model.m[2].xyz / sz);'
    );
  });

  it('a thing that is hidden and shown again stands as it stood', () => {
    const output = webgpu(`object "A" { mesh: "cube" position: [1, 2, 3] scale: [1, 2, 3] }
      object "B" { mesh: "cube" position: [4, 5, 6] rotation: [10, 20, 30] scale: 2 }`);
    const write = /function hsWriteModel.*/.exec(output)![0];
    for (const v of ['A', 'B']) {
      const push = new RegExp(`holoGraphObjects\\.push\\((\\{ id: "${v}".*\\})\\);`).exec(
        output
      )![1];
      const written: number[][] = [];
      const thing = runInNewContext(
        `${write}; const o = ${push}; hsWriteModel(o); o.visible = false; hsWriteModel(o); o`,
        {
          AModel: 0,
          AMat: 0,
          BModel: 0,
          BMat: 0,
          device: {
            queue: { writeBuffer: (_: 0, __: 0, all: number[]) => written.push([...all]) },
          },
        }
      );
      place(output, v).forEach((n, i) => expect(written[0][i]).toBeCloseTo(n, 5));
      expect(written[1]).toEqual([...Array(12).fill(0), ...thing.position, 1]);
    }
  });
});

describe('Godot', () => {
  it.each([
    ['sphere', 'SphereMesh'],
    ['box', 'BoxMesh'],
    ['cylinder', 'CylinderMesh'],
    ['plane', 'PlaneMesh'],
    ['torus', 'TorusMesh'],
    ['capsule', 'CapsuleMesh'],
  ])('shows geometry: "%s"', (geometry, mesh) => {
    expect(godot(`object "A" { geometry: "${geometry}" }`)).toContain(`A.mesh = ${mesh}.new()`);
  });

  it('shows geometry: "text" as text, whatever is in it', () => {
    const output = godot('object "A" { geometry: "text" text: "say \\"hi\\"" color: "#00ff00" }');
    expect(output).toContain('var A = Label3D.new()');
    expect(output).toContain('A.text = "say \\"hi\\""');
    expect(output).toContain('A.modulate = Color.html("#00ff00")');
  });

  it('has a plane as wide and high as it says, standing', () => {
    const output = godot('object "A" { geometry: "plane" width: 20 height: 10 }');
    expect(output).toContain('A.mesh.size = Vector2(20, 10)');
    expect(output).toContain('A.mesh.orientation = PlaneMesh.FACE_Z');
  });

  it('turns and sizes a group', () => {
    const output = godot('spatial_group "G" { rotation: [10, 20, 0] scale: 2 object "A" { geometry: "cube" } }');
    expect(output).toContain('G.rotation_order = EULER_ORDER_XYZ');
    expect(output).toContain('G.rotation_degrees = Vector3(10, 20, 0)');
    expect(output).toContain('G.scale = Vector3(2, 2, 2)');
  });

  it('a light stays a light when it is given a shape', () => {
    expect(godot('object "A" { type: "point" geometry: "sphere" }')).toContain('OmniLight3D.new()');
  });

  it('colours a thing whose material is a name, or that has none', () => {
    for (const material of ['', 'material: "glass"', 'material: { roughness: 0.2 }']) {
      const output = godot(`object "A" { geometry: "cube" color: "#ff0000" ${material} }`);
      expect(output).toContain('A_mat.albedo_color = Color.html("#ff0000")');
      expect(output).toContain('A.material_override = A_mat');
    }
  });

  it('makes no material for a thing without a look', () => {
    expect(godot('object "A" { geometry: "cube" }')).not.toContain('A_mat');
    expect(godot('object "A" { geometry: "cube" material: "glass" }')).not.toContain('A_mat');
  });

  it('makes a capsule at its own size, so that its ends stay round', () => {
    const output = godot('object "A" { geometry: "capsule" scale: [0.4, 1.6, 0.4] }');
    expect(output).toContain('A.mesh.radius = 0.2');
    expect(output).toContain('A.mesh.height = 1.6');
    expect(output).not.toContain('A.scale');
  });

  it.each([
    'scale: [2, 1, 2]',
    'scale: [1, 3, 2]',
    'scale: [1, 2, 1] scale_parts: true object "B" { mesh: "cube" }',
    'scale: 2',
  ])('scales a capsule that can not be made so: %s', (words) => {
    const output = godot(`object "A" { geometry: "capsule" ${words} }`);
    expect(output).toContain('A.mesh.radius = 0.5');
    expect(output).toContain('A.mesh.height = 1');
    expect(output).toContain('A.scale = Vector3(');
  });

  it('takes metalness over metallic, and color over baseColor', () => {
    const output = godot(`object "A" { geometry: "cube" material: {
      metalness: 0 metallic: 1 color: "#111111" baseColor: "#222222" } }`);
    expect(output).toContain('A_mat.metallic = 0');
    expect(output).toContain('Color.html("#111111")');
  });
});
