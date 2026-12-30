/**
 * Shapes as triangles, for exports that carry their own geometry (glTF, USD).
 *
 * Each is one unit wide, high and deep, as it is in the WebGPU and Godot exports; a torus is 1.3
 * wide and 0.3 high, and lies. The solids with flat faces have their corners on a ball one unit
 * wide. A circle and a ring stand and face +z. Every triangle runs counter-clockwise as seen from
 * outside.
 */
import type { GeometryData } from './ProceduralGeometry';
import { shapeName } from './SceneShapes';

type Vec3 = [number, number, number];
/** A point of an outline, and which way the surface looks there: [out, up, look out, look up]. */
type Point = [number, number, number, number];

const ROUND = 32;

/** Points on a part of a circle, from one angle to another. */
function arc(
  out: number,
  up: number,
  radius: number,
  from: number,
  to: number,
  steps: number
): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    return [Math.abs(out + radius * c), up + radius * s, c, s];
  });
}

/** Turns outlines about the y axis. An outline runs from below, by the outside, to above. */
function turned(outlines: Point[][]): GeometryData {
  const [positions, normals, uvs, indices]: number[][] = [[], [], [], []];
  for (const outline of outlines) {
    const first = positions.length / 3;
    outline.forEach(([out, up, lookOut, lookUp], j) => {
      for (let i = 0; i <= ROUND; i++) {
        const angle = (i / ROUND) * Math.PI * 2;
        const [s, c] = [Math.sin(angle), Math.cos(angle)];
        positions.push(out * s, up, out * c);
        normals.push(lookOut * s, lookUp, lookOut * c);
        uvs.push(i / ROUND, j / (outline.length - 1));
      }
    });
    for (let j = 0; j + 1 < outline.length; j++) {
      for (let i = 0; i < ROUND; i++) {
        const a = first + j * (ROUND + 1) + i;
        const b = a + ROUND + 1;
        // Where an outline touches the axis, one of the two triangles is nothing.
        if (outline[j][0] > 1e-9) indices.push(a, a + 1, b + 1);
        if (outline[j + 1][0] > 1e-9) indices.push(a, b + 1, b);
      }
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

const FOOT: Point[] = [
  [0, -0.5, 0, -1],
  [0.5, -0.5, 0, -1],
];

const cylinder = () =>
  turned([
    FOOT,
    [
      [0.5, -0.5, 1, 0],
      [0.5, 0.5, 1, 0],
    ],
    [
      [0.5, 0.5, 0, 1],
      [0, 0.5, 0, 1],
    ],
  ]);

const cone = () => {
  const [out, up] = [2 / Math.sqrt(5), 1 / Math.sqrt(5)];
  return turned([
    FOOT,
    [
      [0.5, -0.5, out, up],
      [0, 0.5, out, up],
    ],
  ]);
};

const sphere = () => turned([arc(0, 0, 0.5, -Math.PI / 2, Math.PI / 2, 16)]);

const torus = () => turned([arc(0.5, 0, 0.15, -Math.PI, Math.PI, 16)]);

/** Its ends are as high as it is wide once it is scaled, so that they are round. */
function capsule([wide, high, deep]: Vec3): GeometryData {
  const end = Math.min(0.5, Math.max(Math.abs(wide), Math.abs(deep)) / 2 / Math.abs(high) || 0.5);
  const cap = (from: number, to: number, middle: number): Point[] =>
    arc(0, 0, 1, from, to, 8).map(([x, y]) => {
      const long = Math.hypot(x / 0.5, y / end);
      return [Math.max(0, x * 0.5), middle + y * end, x / 0.5 / long, y / end / long];
    });
  return turned([[...cap(-Math.PI / 2, 0, end - 0.5), ...cap(0, Math.PI / 2, 0.5 - end)]]);
}

/** A plane, `wide` by `high`: lying it faces up, standing it faces +z. */
export function planeShape(wide: number, high: number, liesFlat: boolean): GeometryData {
  const [x, y] = [wide / 2, high / 2];
  const at = (a: number, b: number): Vec3 => (liesFlat ? [a, 0, -b] : [a, b, 0]);
  const look: Vec3 = liesFlat ? [0, 1, 0] : [0, 0, 1];
  return {
    positions: new Float32Array([at(-x, -y), at(x, -y), at(x, y), at(-x, y)].flat()),
    normals: new Float32Array([look, look, look, look].flat()),
    uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
  };
}

const T = (1 + Math.sqrt(5)) / 2;
const R = 1 / T;
/** The corners of each solid with flat faces, and its triangles: the tables of three.js. */
const SOLIDS: Record<string, [corners: number[], triangles: number[]]> = {
  tetrahedron: [
    [1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1],
    [2, 1, 0, 0, 3, 2, 1, 3, 0, 2, 3, 1],
  ],
  octahedron: [
    [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1],
    [0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 3, 1, 3, 4, 1, 4, 2],
  ],
  // prettier-ignore
  icosahedron: [
    [-1, T, 0, 1, T, 0, -1, -T, 0, 1, -T, 0, 0, -1, T, 0, 1, T, 0, -1, -T, 0, 1, -T,
      T, 0, -1, T, 0, 1, -T, 0, -1, -T, 0, 1],
    [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
      3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1],
  ],
  // prettier-ignore
  dodecahedron: [
    [-1, -1, -1, -1, -1, 1, -1, 1, -1, -1, 1, 1, 1, -1, -1, 1, -1, 1, 1, 1, -1, 1, 1, 1,
      0, -R, -T, 0, -R, T, 0, R, -T, 0, R, T, -R, -T, 0, -R, T, 0, R, -T, 0, R, T, 0,
      -T, 0, -R, T, 0, -R, -T, 0, R, T, 0, R],
    [3, 11, 7, 3, 7, 15, 3, 15, 13, 7, 19, 17, 7, 17, 6, 7, 6, 15, 17, 4, 8, 17, 8, 10, 17, 10, 6,
      8, 0, 16, 8, 16, 2, 8, 2, 10, 0, 12, 1, 0, 1, 18, 0, 18, 16, 6, 10, 2, 6, 2, 13, 6, 13, 15,
      2, 16, 18, 2, 18, 3, 2, 3, 13, 18, 1, 9, 18, 9, 11, 18, 11, 3, 4, 14, 12, 4, 12, 0, 4, 0, 8,
      11, 9, 5, 11, 5, 19, 11, 19, 7, 19, 5, 14, 19, 14, 4, 19, 4, 17, 1, 12, 14, 1, 14, 5, 1, 5, 9],
  ],
};

/** Every face has corners of its own, so that it is flat to the light too. */
function solid([corners, triangles]: [number[], number[]]): GeometryData {
  const long = Math.hypot(corners[0], corners[1], corners[2]) * 2;
  const positions = new Float32Array(
    triangles.flatMap((at) => [0, 1, 2].map((side) => corners[at * 3 + side] / long))
  );
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 9) {
    const [a, b, c] = [0, 3, 6].map((from) => positions.subarray(i + from, i + from + 3));
    const [u, v] = [b, c].map((point) => [0, 1, 2].map((side) => point[side] - a[side]));
    const out = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ].map((n, _, all) => n / Math.hypot(...all));
    normals.set([...out, ...out, ...out], i);
  }
  const uvs = new Float32Array((positions.length / 3) * 2);
  for (let i = 0; i < uvs.length / 2; i++) {
    uvs.set([positions[i * 3] + 0.5, positions[i * 3 + 1] + 0.5], i * 2);
  }
  return { positions, normals, uvs, indices: new Uint16Array(triangles.length).map((_, i) => i) };
}

/** What is between two circles, standing. From the middle out it is a circle. */
function flatRing(inner: number, outer: number): GeometryData {
  const [positions, normals, uvs, indices]: number[][] = [[], [], [], []];
  for (let i = 0; i <= ROUND; i++) {
    const angle = (i / ROUND) * Math.PI * 2;
    for (const out of [inner, outer]) {
      const [x, y] = [out * Math.cos(angle), out * Math.sin(angle)];
      positions.push(x, y, 0);
      normals.push(0, 0, 1);
      uvs.push(x / outer / 2 + 0.5, y / outer / 2 + 0.5);
    }
    if (i === ROUND) break;
    const a = i * 2;
    indices.push(a, a + 1, a + 3);
    if (inner > 0) indices.push(a, a + 3, a + 2);
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    indices: new Uint16Array(indices),
  };
}

/** The shapes few targets have one of their own for. */
const OTHER_SHAPES = new Map<string, () => GeometryData>([
  ...Object.entries(SOLIDS).map(([name, table]): [string, () => GeometryData] => [
    name,
    () => solid(table),
  ]),
  ['circle', () => flatRing(0, 0.5)],
  ['ring', () => flatRing(0.3, 0.5)],
]);

/**
 * The triangles of a shape a target has no word for, or undefined when it is no shape known here.
 * `radius` is what the thing says as that; a ring has none.
 */
export function otherShape(word: unknown, radius?: unknown): GeometryData | undefined {
  const name = shapeName(word);
  const shape = OTHER_SHAPES.get(name)?.();
  if (!shape) return undefined;
  const wide = typeof radius === 'number' && name !== 'ring' ? radius * 2 : 1;
  return wide === 1 ? shape : { ...shape, positions: shape.positions.map((n) => n * wide) };
}

/** Its corners in the order they are drawn, each with the way it looks. */
export function eachCorner(
  { positions, normals, indices }: GeometryData,
  digits = 5
): { at: Vec3; looks: Vec3 }[] {
  const three = (from: Float32Array, i: number) =>
    Array.from(from.subarray(i * 3, i * 3 + 3), (n) => Number(n.toFixed(digits)) + 0) as Vec3;
  return Array.from(indices, (i) => ({ at: three(positions, i), looks: three(normals, i) }));
}

/** The round shapes. `scale` is what the thing will be scaled by; only a capsule asks. */
export const ROUND_SHAPES: Record<string, (scale: Vec3) => GeometryData> = {
  sphere,
  cylinder,
  cone,
  torus,
  capsule,
};

/** The shape made larger. Its light falls the way its surface then faces. */
export function scaledShape(shape: GeometryData, scale: Vec3): GeometryData {
  const normals = new Float32Array(shape.normals.length);
  for (let i = 0; i < normals.length; i += 3) {
    const look = scale.map((n, j) => shape.normals[i + j] / (n || 1));
    const long = Math.hypot(...look) || 1;
    normals.set(
      look.map((n) => n / long),
      i
    );
  }
  const indices = shape.indices.slice();
  // A mirrored shape is seen from its inside, unless its triangles turn round with it.
  if (scale[0] * scale[1] * scale[2] < 0) indices.reverse();
  return {
    ...shape,
    positions: shape.positions.map((n, i) => n * scale[i % 3]),
    normals,
    indices,
  };
}
