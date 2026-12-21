import { describe, expect, it } from 'vitest';
import { proceduralGeometryData } from '../utils/proceduralGeometryData';

function extent(positions: ArrayLike<number>): [number, number, number] {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], positions[i + k]);
      hi[k] = Math.max(hi[k], positions[i + k]);
    }
  }
  return [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
}

function allFinite(values: ArrayLike<number>): boolean {
  for (let i = 0; i < values.length; i++) if (!Number.isFinite(values[i])) return false;
  return true;
}

const STRAIGHT = [
  [0, 0, 0],
  [0, 1, 0],
  [0, 2, 0],
];
const SQUARE = [
  [0, 0, 0],
  [1, 0, 0],
  [1, 1, 0],
  [0, 1, 0],
];

describe('proceduralGeometryData', () => {
  it('a spline tube is as thick as the radii the scene asks for', () => {
    const thin = proceduralGeometryData('spline', { points: STRAIGHT, radii: [0.1] })!;
    const thick = proceduralGeometryData('spline', { points: STRAIGHT, radii: [0.3] })!;
    expect(thin.positions.length).toBeGreaterThan(0);
    expect(allFinite(thick.positions)).toBe(true);
    // The tube runs along y, so its x width is twice the radius.
    expect(extent(thin.positions)[0]).toBeCloseTo(0.2, 2);
    expect(extent(thick.positions)[0]).toBeCloseTo(0.6, 2);
  });

  it('a spline with no radii falls back to a 0.1 tube', () => {
    const none = proceduralGeometryData('spline', { points: STRAIGHT })!;
    const empty = proceduralGeometryData('spline', { points: STRAIGHT, radii: [] })!;
    expect(extent(none.positions)[0]).toBeCloseTo(0.2, 2);
    expect(extent(empty.positions)[0]).toBeCloseTo(0.2, 2);
  });

  it('a membrane bulges as far as the scene asks', () => {
    const flat = proceduralGeometryData('membrane', { anchors: SQUARE, bulge: 0 })!;
    const deep = proceduralGeometryData('membrane', { anchors: SQUARE, bulge: 0.5 })!;
    const plain = proceduralGeometryData('membrane', { anchors: SQUARE })!;
    expect(extent(flat.positions)[2]).toBeCloseTo(0, 5);
    expect(extent(deep.positions)[2]).toBeCloseTo(0.5, 2);
    expect(extent(plain.positions)[2]).toBeCloseTo(0.15, 2);
    expect(extent(plain.positions)[0]).toBeCloseTo(1, 5);
  });

  it('a hull of one blob gives finite geometry', () => {
    const hull = proceduralGeometryData('hull', {
      blobs: [{ center: [0, 0, 0], radius: [0.5, 0.5, 0.5] }],
      resolution: 12,
    })!;
    expect(hull.positions.length).toBeGreaterThan(0);
    expect(allFinite(hull.positions)).toBe(true);
    expect(hull.indices.length).toBeGreaterThan(0);
  });

  it('an unknown type gives null so the caller can draw a box', () => {
    expect(proceduralGeometryData('teapot', {})).toBeNull();
  });
});
