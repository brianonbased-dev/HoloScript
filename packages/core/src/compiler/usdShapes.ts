/** How both USD exports write a turn and a shape. */
import type { GeometryData } from './ProceduralGeometry';
import { shapeName } from './SceneShapes';
import { otherShape, planeShape, ROUND_SHAPES } from './unitShapes';

type Vec3 = [number, number, number];
const tuple = (numbers: ArrayLike<number>) =>
  `(${Array.from(numbers, (n) => Number(n.toFixed(6)) + 0).join(', ')})`;
const tuples = (numbers: Float32Array) =>
  Array.from({ length: numbers.length / 3 }, (_, i) =>
    tuple(numbers.subarray(i * 3, i * 3 + 3))
  ).join(', ');

/** The lines that make a USD Mesh this shape. */
export function usdMesh({ positions, normals, indices }: GeometryData): string[] {
  return [
    `int[] faceVertexCounts = [${Array(indices.length / 3)
      .fill(3)
      .join(', ')}]`,
    `int[] faceVertexIndices = [${indices.join(', ')}]`,
    `point3f[] points = [${tuples(positions)}]`,
    `normal3f[] normals = [${tuples(normals)}] (`,
    '    interpolation = "vertex"',
    ')',
    'uniform token subdivisionScheme = "none"',
  ];
}

/** What a thing says of its shape besides its scale. */
export interface ShapeWords {
  radius?: unknown;
  width?: unknown;
  height?: unknown;
  liesFlat: boolean;
}

/**
 * The USD type of a shape, and the lines that make it one unit wide, high and deep, or as large as
 * it says. USD's own are two units large, and its round ones stand along z. Undefined for a shape
 * USD has no lines for.
 */
export function usdShape(
  shape: string,
  scale: Vec3,
  { radius, width, height, liesFlat }: ShapeWords
): [type: string, lines: string[]] | undefined {
  const long = (side: unknown, unsaid: number) => (typeof side === 'number' ? side : unsaid);
  const round = `double radius = ${long(radius, 0.5)}`;
  const name = shapeName(shape);
  switch (name) {
    case 'cube':
      return ['Cube', ['double size = 1']];
    case 'sphere':
      return ['Sphere', [round]];
    case 'cylinder':
    case 'cone':
      return [
        name === 'cone' ? 'Cone' : 'Cylinder',
        ['uniform token axis = "Y"', `double height = ${long(height, 1)}`, round],
      ];
    case 'plane':
      return ['Mesh', usdMesh(planeShape(long(width, 1), long(height, 1), liesFlat))];
    case 'torus':
    case 'capsule':
      return ['Mesh', usdMesh(ROUND_SHAPES[name](scale))];
    default: {
      const other = otherShape(name, radius);
      return other && ['Mesh', usdMesh(other)];
    }
  }
}

/** A turn is about z, then y, then x (docs/guides/objects.md). USD names the first one first. */
export function usdTurn(turn: ArrayLike<number>): [op: string, line: string] {
  const op =
    Array.from(turn).filter(Boolean).length > 1 ? 'xformOp:rotateZYX' : 'xformOp:rotateXYZ';
  return [op, `float3 ${op} = (${turn[0]}, ${turn[1]}, ${turn[2]})`];
}
