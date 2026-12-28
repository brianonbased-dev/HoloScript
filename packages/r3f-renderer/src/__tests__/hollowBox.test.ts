import { describe, expect, it } from 'vitest';
import { HoloHollowBoxGeometry, hollowWalls } from '../utils/hollowBox';
import { Raycaster, Mesh, Vector3 } from 'three';

/** How far a straight look goes from `from` before it meets the box, or null. */
function look(props: Record<string, unknown>, from: number[], way: number[]) {
  const walls = hollowWalls(props)!;
  const mesh = new Mesh(new HoloHollowBoxGeometry(1, walls.thick, walls.open));
  const s = props.scale as number[];
  mesh.scale.set(s[0], s[1], s[2]);
  mesh.updateMatrixWorld();
  const [hit] = new Raycaster(new Vector3(...from), new Vector3(...way)).intersectObject(mesh);
  return hit ? Math.round(hit.distance * 1e6) / 1e6 : null;
}

describe('hollow box', () => {
  const BOX = { hollow: { wall_thickness: 0.1 }, scale: [4, 2, 2] };
  it('is open on top, down to a floor as thick as its walls', () => {
    expect(look(BOX, [0, 5, 0], [0, -1, 0])).toBe(5.9);
    expect(look(BOX, [1.95, 5, 0], [0, -1, 0]), 'the rim').toBe(4);
  });
  it('has four walls and a floor from outside, each as thick as asked, whatever its size', () => {
    expect(look(BOX, [9, 0, 0], [-1, 0, 0])).toBe(7);
    expect(look(BOX, [0, 0, 9], [0, 0, -1])).toBe(8);
    expect(look(BOX, [0, -5, 0], [0, 1, 0])).toBe(4);
    expect(look(BOX, [0, 0, 0], [1, 0, 0])).toBe(1.9);
    expect(look(BOX, [0, 0, 0], [0, 0, -1])).toBe(0.9);
  });
  it('opens on the side that is asked for', () => {
    const side = { ...BOX, hollow: { wall_thickness: 0.1, open_side: 'right' } };
    expect(look(side, [9, 0, 0], [-1, 0, 0])).toBe(10.9);
    expect(look(side, [0, 5, 0], [0, -1, 0])).toBe(4);
  });
  it('stays solid when the walls would meet, or the numbers are no use', () => {
    for (const hollow of [undefined, true, {}, { wall_thickness: 1 }, { wall_thickness: 0 }, { wall_thickness: -1 }, { wall_thickness: 'thin' }, { wall_thickness: 0.1, open_side: 'nowhere' }])
      expect(hollowWalls({ hollow, scale: [4, 2, 2] }), JSON.stringify(hollow)).toBeNull();
  });
});
