/** Places the 3D window cannot use: the scene opens, and Studio names what it left out. */
import { describe, expect, it } from 'vitest';
import { readScene } from '../lib/sceneFromCode';

const read = (inside: string) => readScene(`composition "A" { object "Ball" { geometry: "sphere" position: [0, 1, 0] } ${inside} }`) as { ok: boolean; missing: string[] };

describe('a place Studio cannot use', () => {
  it('is named, and the scene still opens', () => {
    expect(read('object "Sign" { geometry: "cube" position: "top-left" }')).toMatchObject({ ok: true, missing: ['the position "top left"'] });
    expect(read('object "Sign" { geometry: "cube" rotation: [0, 45] scale: { x: 1, y: "big", z: 1 } }').missing).toEqual(['the rotation of "Sign" (it takes three numbers)', 'the scale of "Sign" (it takes three numbers)']);
    expect(read('spatial_group "Row" { position: 4 object "B" { geometry: "cube" } }').missing).toEqual(['the position of "Row" (it takes three numbers)']);
  });
  it('is named once, however it is written', () => {
    for (const word of ['position', 'rotation', 'scale'])
      for (const odd of ['"left"', 'state.at', 'null', '[1, 2]', '[1, 2, 3, 4]', '[1, "up", 3]', '{ x: 1, y: "up", z: 0 }', '{ x: 1, y: 2, z: 3, w: 4 }', '{ }'])
        expect(read(`object "Sign" { geometry: "cube" ${word}: ${odd} }`).missing, `${word}: ${odd}`).toHaveLength(1);
  });
  it('is not named when it is one Studio can use', () => {
    for (const fine of ['position: [1, 2, 3]', 'position: { x: 1, y: 2, z: 3 }', 'scale: 2', 'scale: { x: 1, y: 2, z: 3 }', 'rotation: { y: 45 }', '']) expect(read(`object "Box" { geometry: "cube" ${fine} }`), fine).toMatchObject({ ok: true, missing: [] });
  });
});
