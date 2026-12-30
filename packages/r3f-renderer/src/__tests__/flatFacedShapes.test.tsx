/** The shapes Studio draws are the ones core gives to the exports, corner for corner. */
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getGeometry } from '../utils/materialUtils';

// Core has no public way in to these: they are what its exports write. So the types stop here.
const inCore = fileURLToPath(new URL('../../../core/src/compiler/unitShapes.ts', import.meta.url));
const { otherShape } = (await import(inCore)) as {
  otherShape(
    word: string,
    radius?: number
  ): { positions: Float32Array; normals: Float32Array; indices: Uint16Array } | undefined;
};

const MADE: Record<string, new (...args: number[]) => THREE.BufferGeometry> = {
  tetrahedronGeometry: THREE.TetrahedronGeometry,
  octahedronGeometry: THREE.OctahedronGeometry,
  dodecahedronGeometry: THREE.DodecahedronGeometry,
  icosahedronGeometry: THREE.IcosahedronGeometry,
  circleGeometry: THREE.CircleGeometry,
  ringGeometry: THREE.RingGeometry,
};
const drawn = (word: string, props = {}) => {
  const { type, props: said } = getGeometry(word, 1, props) as unknown as {
    type: string;
    props: { args: number[] };
  };
  return new MADE[type](...said.args);
};
/** Every triangle as the corners it has, whichever is first and in whatever order they come. */
const triangles = (positions: ArrayLike<number>, indices?: ArrayLike<number>) => {
  const order = indices
    ? Array.from(indices)
    : Array.from({ length: positions.length / 3 }, (_, i) => i);
  const corner = (i: number) =>
    [0, 1, 2].map((side) => (Math.round(positions[i * 3 + side] * 1000) + 0) / 1000 + 0).join();
  return Array.from({ length: order.length / 3 }, (_, i) => {
    const three = order.slice(i * 3, i * 3 + 3).map(corner);
    const first = three.indexOf([...three].sort()[0]);
    return [...three.slice(first), ...three.slice(0, first)].join(' ');
  }).sort();
};

describe('a shape with flat faces', () => {
  it.each(['tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron'])('%s', (word) => {
    for (const radius of [undefined, 2]) {
      const studio = drawn(word, radius && { radius });
      const exported = otherShape(word, radius)!;
      expect(triangles(studio.getAttribute('position').array, studio.index?.array)).toEqual(
        triangles(exported.positions, exported.indices)
      );
      const looks = studio.getAttribute('normal').array;
      for (let i = 0; i < looks.length; i++) expect(exported.normals[i]).toBeCloseTo(looks[i], 4);
    }
  });

  it.each(['circle', 'disc', 'ring'])('%s covers the same place, facing the same way', (word) => {
    const [studio, exported] = [drawn(word), otherShape(word)!];
    const sides = new THREE.Box3().setFromArray(exported.positions as unknown as number[]);
    studio.computeBoundingBox();
    expect(sides.max.distanceTo(studio.boundingBox!.max)).toBeLessThan(1e-5);
    expect(sides.min.distanceTo(studio.boundingBox!.min)).toBeLessThan(1e-5);
    expect(studio.getAttribute('normal').getZ(0)).toBe(exported.normals[2]);
  });

  it('none of them, nor a tube, comes out as a box', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((getGeometry('tube', 1) as { type: string }).type).toBe('cylinderGeometry');
    for (const word of ['tetrahedron', 'octahedron', 'dodecahedron', 'icosahedron', 'ring'])
      drawn(word);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
