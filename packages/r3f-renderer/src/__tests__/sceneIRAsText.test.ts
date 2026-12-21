/**
 * A scene reaches the renderer as text: baked into generated .tsx, or sent to a page that is
 * already open. Text has no Map, so trait maps arrive as plain objects. Before 2026-12-21 the
 * renderer called traits.has / traits.get on them and crashed on the first mesh (measured in a
 * browser: "traits?.has is not a function"). These tests pin both shapes.
 */
import { describe, it, expect } from 'vitest';
import type { R3FNode } from '@holoscript/core';
import { getMaterialProps, resolveDisplacementPlaneSegments } from '../utils/materialUtils';
import { resolveGaussianSplatSrc, resolveWebSurfaceConfig } from '../utils/partitionStudioChildren';

const asText = (node: unknown): R3FNode => JSON.parse(JSON.stringify(node)) as R3FNode;
const mesh = (traits: unknown): R3FNode =>
  ({ type: 'mesh', id: 'M', props: { hsType: 'plane', color: '#ff0000' }, traits }) as R3FNode;

describe('scene data that arrived as text', () => {
  it('material props: an empty trait object does not crash', () => {
    expect(() => getMaterialProps(mesh({}))).not.toThrow();
    expect(getMaterialProps(mesh({})).color).toBe('#ff0000');
  });

  it('material props: a JSON round trip of an empty Map does not crash', () => {
    expect(() => getMaterialProps(asText(mesh(new Map())))).not.toThrow();
  });

  it('material props: trait data in a plain object is used', () => {
    expect(getMaterialProps(mesh({ displacement: { scale: 2, bias: 0.5 } })).displacementScale).toBe(2);
    expect(getMaterialProps(mesh({ displacement: { scale: 2, bias: 0.5 } })).displacementBias).toBe(0.5);
  });

  it('plane segments: trait data in a plain object is used', () => {
    expect(resolveDisplacementPlaneSegments(mesh({ displacement: { segments: 8 } }), {}, 'high')).toEqual([8, 8]);
    expect(resolveDisplacementPlaneSegments(mesh({}), {}, 'high')).toBeNull();
  });

  it('splat and web surface: trait data in a plain object is used', () => {
    expect(resolveGaussianSplatSrc(mesh({ gaussian_splat: { src: 'scan.splat' } }))).toBe('scan.splat');
    expect(resolveWebSurfaceConfig(mesh({ web_surface: { url: 'https://example.test' } }))).toEqual({ url: 'https://example.test' });
    expect(resolveGaussianSplatSrc(mesh({}))).toBeNull();
  });

  it('a real Map still works', () => {
    const m = mesh(new Map([['displacement', { scale: 3, segments: 4 }]]));
    expect(getMaterialProps(m).displacementScale).toBe(3);
    expect(resolveDisplacementPlaneSegments(m, {}, 'high')).toEqual([4, 4]);
  });
});
