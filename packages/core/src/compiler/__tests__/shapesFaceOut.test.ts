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
function triangles(output: string): Array<{ points: Vec3[]; lit: Vec3 }> {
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
      lit: [3, 4, 5].map((n) => corners.reduce((sum, c) => sum + c[n], 0)) as Vec3,
    };
  });
}

/** Which way a shape's surface looks at a point: away from its middle, or from its tube's. */
const outside: Record<string, (at: Vec3) => Vec3> = {
  plane: () => [0, 1, 0],
  torus: ([x, y, z]) => {
    const far = Math.hypot(x, z) / 0.5;
    return [x - x / far, y, z - z / far];
  },
};

describe('a shape is seen from outside', () => {
  it.each(['cube', 'sphere', 'cylinder', 'cone', 'plane', 'torus', 'capsule'])('%s', (mesh) => {
    const output = compile(`mesh: "${mesh}"`);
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
