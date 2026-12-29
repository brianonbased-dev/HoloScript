/**
 * The WebGPU pipelines hide the triangles that face away. Each shape's own helper
 * is run here, and every triangle it makes must run counter-clockwise as seen from
 * the side its light falls on, and that side must be the outside.
 */
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { WebGPUCompiler } from '../WebGPUCompiler';

type Vec3 = [number, number, number];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

function compile(words: string): string {
  const { ast, errors } = parseHolo(`composition "S" { object "A" { ${words} } }`);
  expect(errors).toEqual([]);
  return new WebGPUCompiler().compile(ast as HoloComposition, '');
}

/** The triangles that the output makes for the one thing in it. */
function triangles(output: string): Array<{ points: Vec3[]; normals: Vec3[]; lit: Vec3 }> {
  const js = ts.transpileModule(output, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const helpers = [...js.matchAll(/^( *)function generate\w+Vertices[\s\S]*?^\1\}/gm)];
  const [, made] = /const AVertices = (.*);/.exec(js)!;
  const all: number[] = [
    ...new Function(`${helpers.map(([text]) => text).join('\n')}\nreturn ${made};`)(),
  ];
  expect(all.length % 18).toBe(0);
  return Array.from({ length: all.length / 18 }, (_, i) => {
    const corner = (n: number) => all.slice(i * 18 + n * 6, i * 18 + n * 6 + 6);
    const corners = [0, 1, 2].map(corner);
    return {
      points: corners.map((c) => c.slice(0, 3) as Vec3),
      normals: corners.map((c) => c.slice(3) as Vec3),
      lit: [3, 4, 5].map((n) => corners.reduce((sum, c) => sum + c[n], 0)) as Vec3,
    };
  });
}

/** Which way a shape's surface looks at a point: away from its middle, or from its tube's. */
const outside: Record<string, (at: Vec3) => Vec3> = {
  // One that is 2 high stands, and faces front.
  plane: ([, y]) => (y ? [0, 0, 1] : [0, 1, 0]),
  torus: ([x, y, z]) => {
    const far = Math.hypot(x, z) / 0.5;
    return [x - x / far, y, z - z / far];
  },
};

describe('a shape is seen from outside', () => {
  it.each([
    ['cube', 1],
    ['sphere', 1],
    ['cylinder', 1],
    ['cone', 1],
    ['plane', 1],
    ['plane', 2],
    ['torus', 1],
    ['capsule', 1],
    ['capsule', 3],
  ])('%s, %s high', (mesh, high) => {
    const output = compile(`mesh: "${mesh}" scale: [1, ${high}, 1]`);
    expect(output).toContain('primitive: { topology: "triangle-list", cullMode: "back" }');
    let seen = 0;
    for (const { points, lit } of triangles(output)) {
      const faces = cross(minus(points[1], points[0]), minus(points[2], points[0]));
      // At the poles of a sphere two corners meet, and there is nothing to see.
      if (Math.hypot(...faces) < 1e-9) continue;
      const middle = [0, 1, 2].map((i) => points.reduce((sum, p) => sum + p[i] / 3, 0)) as Vec3;
      const out = outside[mesh]?.(middle) ?? middle;
      expect(dot(faces, lit)).toBeGreaterThan(0);
      expect(dot(faces, out)).toBeGreaterThan(0);
      seen++;
    }
    expect(seen).toBeGreaterThanOrEqual(2);
  });

  it('water is seen from both sides', () => {
    const output = compile('mesh: "plane" material: "water"');
    expect(output).toMatch(/AWaterPipeline[\s\S]*?cullMode: "none"/);
  });
});

it.each([
  ['cube', 1, 1],
  ['sphere', 1, Math.PI / 6],
  ['cylinder', 1, Math.PI / 4],
  ['cone', 1, Math.PI / 12],
  ['torus', 1, 2 * Math.PI ** 2 * 0.5 * 0.15 ** 2],
  ['capsule', 1, Math.PI / 6],
  ['capsule', 3, (Math.PI / 2 + Math.PI / 6) / 3],
])('%s, %s high, has no holes: its triangles hold what it holds', (mesh, high, room) => {
  const output = compile(`mesh: "${mesh}" scale: [1, ${high}, 1]`);
  const held = triangles(output).reduce(
    (sum, { points: [a, b, c] }) => sum + dot(a, cross(b, c)) / 6,
    0
  );
  // Flat triangles hold a little less than the round thing.
  expect(held / room).toBeGreaterThan(0.92);
  expect(held / room).toBeLessThan(1.001);
});

describe('a capsule', () => {
  it('that is oval has ends as high as it is wide at its widest', () => {
    for (const scale of ['[0.2, 1.6, 0.4]', '[0.4, 1.6, 0.2]']) {
      const corners = triangles(compile(`mesh: "capsule" scale: ${scale}`)).flatMap(
        ({ points }) => points
      );
      const wall = corners.filter(([x, , z]) => Math.hypot(x, z) > 0.4999);
      expect(Math.max(...wall.map(([, y]) => y))).toBeCloseTo((0.8 - 0.2) / 1.6, 4);
    }
  });

  /** How far each corner is from the line through the middles of its two ends, once scaled. */
  const reach = (words: string, [wide, high, deep]: Vec3): number[] => {
    const line = high / 2 - wide / 2;
    return triangles(compile(words)).flatMap(({ points }) =>
      points.map(([x, y, z]) => {
        const up = y * high;
        return Math.hypot(x * wide, up - Math.max(-line, Math.min(line, up)), z * deep);
      })
    );
  };

  it('has round ends, however it is scaled', () => {
    const corners = reach('mesh: "capsule" scale: [0.4, 1.6, 0.4]', [0.4, 1.6, 0.4]);
    for (const far of corners) expect(far).toBeCloseTo(0.2, 3);
  });

  it('is a ball when it is as high as it is wide, and never more than that', () => {
    for (const scale of ['1', '[2, 1, 2]']) {
      const corners = reach(`mesh: "capsule" scale: ${scale}`, [1, 1, 1]);
      for (const far of corners) expect(far).toBeCloseTo(0.5, 5);
    }
  });

  it.each(['[0.0001, 50, 0.0001]', '[1, 0, 1]', '[0, 1, 0]', '[0, 0, 0]'])(
    'is made of numbers at scale %s',
    (scale) => {
      const made = triangles(compile(`mesh: "capsule" scale: ${scale}`));
      expect(made.length).toBeGreaterThan(0);
      for (const { points, normals } of made) {
        expect([...points, ...normals].flat().every(Number.isFinite)).toBe(true);
      }
    }
  );

  it('has normals of length one that point the way its surface does', () => {
    for (const { points, normals, lit } of triangles(compile('mesh: "capsule" scale: [1, 4, 1]'))) {
      const faces = cross(minus(points[1], points[0]), minus(points[2], points[0]));
      for (const normal of normals) expect(Math.hypot(...normal)).toBeCloseTo(1, 5);
      const size = Math.hypot(...faces) * Math.hypot(...lit);
      if (size > 1e-9) expect(dot(faces, lit) / size).toBeGreaterThan(0.97);
    }
  });
});

it('light falls on a stretched thing by the way its surface faces', () => {
  const output = compile('mesh: "sphere" scale: [1, 3, 1]');
  const [, shader] = /const WGSL_VERTEX = \/\* wgsl \*\/`([\s\S]*?)`/.exec(output)!;
  // The lines of the shader, worked out here as the graphics card does.
  const x: Vec3 = [1, 0, 0];
  const y: Vec3 = [0, 3, 0];
  const z: Vec3 = [0, 0, -1];
  expect(shader).toContain(
    'let n = cross(y, z) * i.norm.x + cross(z, x) * i.norm.y + cross(x, y) * i.norm.z;'
  );
  expect(shader).toContain('let side = select(-1.0, 1.0, dot(x, cross(y, z)) >= 0.0);');
  expect(shader).toContain('o.wNorm = normalize(n * side);');
  const side = dot(x, cross(y, z)) >= 0 ? 1 : -1;
  const normal = ([a, b, c]: Vec3) =>
    [0, 1, 2].map(
      (i) => side * (cross(y, z)[i] * a + cross(z, x)[i] * b + cross(x, y)[i] * c) + 0
    ) as Vec3;
  // On a ball the normal is the point itself. A step along the surface is square to it.
  const at = Math.SQRT1_2;
  const step: Vec3 = [at, -at * 3, 0];
  expect(dot(normal([at, at, 0]), step)).toBeCloseTo(0, 9);
  expect(normal([1, 0, 0])[0]).toBeGreaterThan(0);
  expect(normal([0, 0, 1])[2]).toBeLessThan(0);
});
