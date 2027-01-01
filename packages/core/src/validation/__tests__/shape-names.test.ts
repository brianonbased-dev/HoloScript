/** HS1020: a shape nothing draws is said, on every road a scene is read by, and a real one never is. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HoloCompositionParser, parseHolo } from '../../parser/HoloCompositionParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';
import { UNKNOWN_SHAPE_CODE, WINDOW_SHAPES, isKnownShape, nearShapes } from '../ShapeCheck';

const scene = (says: string) => `composition "Room" {\n  object "Ball" {\n    ${says}\n    position: [0, 2, 0]\n  }\n}`;
const told = (source: string, surface: 'holo' | 'hsplus' = 'holo') =>
  validateCanonicalSource({ source, surface }).warnings.filter(({ code }) => code === UNKNOWN_SHAPE_CODE);

describe('a shape nothing draws', () => {
  it('is said once, at its place, with what it may have been', () => {
    const verdict = validateCanonicalSource({ source: scene('geometry: "spear"'), surface: 'holo' });
    expect(verdict.valid).toBe(true);
    expect(told(scene('geometry: "spear"'))).toEqual([
      {
        severity: 'warning',
        code: 'HS1020',
        message: 'There is no shape called "spear", so something else is drawn in its place (HS1020).',
        line: 3,
        column: 5,
        suggestion: 'Did you mean "sphere" or "star"?',
      },
    ]);
  });

  it('is said by both ways of reading a scene, once each', () => {
    const source = scene('geometry: "spear"');
    for (const { warnings } of [new HoloCompositionParser().parse(source), parseHolo(source)])
      expect(warnings.filter(({ code }) => code === UNKNOWN_SHAPE_CODE)).toHaveLength(1);
  });

  it('offers some shapes when it is like none of them', () => {
    expect(told(scene('geometry: "banana"'))[0].suggestion).toMatch(/^Shapes to choose from: box, cube, sphere/);
    expect(nearShapes('bowl')).toEqual([]);
  });

  it('is found in a template, a part of a thing, a group and .hsplus', () => {
    const inside = [
      'composition "R" {\n  template "T" {\n    geometry: "spear"\n  }\n  object "A" using "T" { }\n}',
      'composition "R" {\n  object "A" {\n    geometry: "box"\n    object "B" {\n      geometry: "spear"\n    }\n  }\n}',
      'composition "R" {\n  spatial_group "G" {\n    object "B" {\n      geometry: "spear"\n    }\n  }\n}',
    ];
    const lines = inside.map((source) => told(source).map(({ line }) => line));
    expect(lines).toEqual([[3], [5], [4]]);
    expect(told('object Ball {\n  geometry: "spear"\n}', 'hsplus')).toHaveLength(1);
  });

  it('is placed at each of two that say the same, not at one in a comment', () => {
    const source = 'composition "R" {\n  object "A" {\n    // geometry: "spear"\n    geometry: "spear"\n  }\n  object "B" {\n    geometry: "spear"\n  }\n}';
    expect(told(source).map(({ line }) => line)).toEqual([4, 7]);
  });

  it('is one written with a capital, which is drawn as another shape', () => {
    expect(told(scene('geometry: "Sphere"'))[0].suggestion).toMatch(/^Did you mean "sphere"/);
  });
});

describe('what is let be', () => {
  it.each([...WINDOW_SHAPES])('%s', (shape) => expect(told(scene(`geometry: "${shape}"`))).toEqual([]));

  it.each(['geometry: "models/cup.glb"', 'mesh: "Body"', 'mesh: "elder_mage"', 'mesh: "lilypad"', 'geometry: "text"', 'color: "spear"'])(
    '%s',
    (says) => expect(told(scene(says))).toEqual([])
  );

  it('what loads its own model', () => {
    expect(told(scene('geometry: "gltf_mesh"\n    model: "cup.glb"'))).toEqual([]);
  });

  it('but a mesh that is nearly a shape is said', () => {
    expect(told(scene('mesh: "cilinder"'))[0].suggestion).toBe('Did you mean "cylinder"?');
  });
});

it('every misspelling here is offered the shape it was meant to be', () => {
  const meant = { spear: 'sphere', sphre: 'sphere', shpere: 'sphere', cilinder: 'cylinder', cylindar: 'cylinder', cubee: 'cube', kube: 'cube', bx: 'box', torrus: 'torus', capsul: 'capsule', piramid: 'pyramid', plain: 'plane', dimond: 'diamond' };
  expect(Object.entries(meant).filter(([said, shape]) => !nearShapes(said).includes(shape))).toEqual([]);
});

it('knows exactly the shapes the window draws', () => {
  const window = readFileSync(join(__dirname, '../../../../r3f-renderer/src/utils/materialUtils.tsx'), 'utf8');
  const drawn = [...window.slice(window.indexOf('switch (hsType)')).matchAll(/case '([a-z_]+)':/g)].map(([, word]) => word);
  expect(drawn.length).toBeGreaterThan(25);
  expect([...WINDOW_SHAPES].sort()).toEqual([...new Set(drawn)].sort());
  expect(drawn.every(isKnownShape)).toBe(true);
});
