/**
 * A box with real walls: `@hollow { wall_thickness: 0.008 }`, open on top unless `open_side` says
 * another side. Walls are as thick as they say, whatever the size of the box.
 */
import { createElement, type ReactElement } from 'react';
import { extend } from '@react-three/fiber';
import { BoxGeometry, BufferAttribute, BufferGeometry } from 'three';

type Three = [number, number, number];
/** Each side: [axis, direction]. */
const SIDES = {
  bottom: [1, -1],
  top: [1, 1],
  left: [0, -1],
  right: [0, 1],
  back: [2, -1],
  front: [2, 1],
} as const;
type Side = keyof typeof SIDES;

/** How thick each wall is for a box one unit wide, and which side is open. Null when it is solid. */
export function hollowWalls(props: Record<string, unknown>): { thick: Three; open: Side } | null {
  const { wall_thickness: wall, open_side: open = 'top' } = (props.hollow ?? {}) as Record<
    string,
    unknown
  >;
  if (
    typeof wall !== 'number' ||
    !(wall > 0) ||
    typeof open !== 'string' ||
    !Object.hasOwn(SIDES, open)
  )
    return null;
  const size = typeof props.size === 'number' && props.size ? props.size : 1;
  const scale = Array.isArray(props.scale)
    ? props.scale
    : [props.scale ?? 1, props.scale ?? 1, props.scale ?? 1];
  const thick = scale.map((n) => wall / Math.abs(Number(n) * size)) as Three;
  return thick.every((t) => t < 0.5) ? { thick, open: open as Side } : null;
}

export class HoloHollowBoxGeometry extends BufferGeometry {
  constructor(size = 1, thick: Three = [0.1, 0.1, 0.1], open: Side = 'top') {
    super();
    // Each wall takes its slice of what is left, so no two of them share a place.
    const [low, high]: Three[] = [
      [-0.5, -0.5, -0.5],
      [0.5, 0.5, 0.5],
    ];
    const walls = (Object.keys(SIDES) as Side[])
      .filter((side) => side !== open)
      .map((side) => {
        const [axis, way] = SIDES[side];
        const [from, to]: Three[] = [[...low], [...high]];
        if (way > 0) from[axis] = high[axis] -= thick[axis];
        else to[axis] = low[axis] += thick[axis];
        return new BoxGeometry(...(to.map((n, i) => (n - from[i]) * size) as Three)).translate(
          ...(to.map((n, i) => ((n + from[i]) / 2) * size) as Three)
        );
      });
    for (const name of ['position', 'normal', 'uv']) {
      const parts = walls.map((wall) => wall.getAttribute(name));
      this.setAttribute(
        name,
        new BufferAttribute(new Float32Array(parts.flatMap((p) => [...p.array])), parts[0].itemSize)
      );
    }
    this.setIndex(walls.flatMap((wall, i) => [...wall.getIndex()!.array].map((n) => n + i * 24)));
    for (const wall of walls) wall.dispose();
  }
}

extend({ HoloHollowBoxGeometry });

export function hollowBox(size: number, walls: { thick: Three; open: Side }): ReactElement {
  return createElement('holoHollowBoxGeometry', { args: [size, walls.thick, walls.open] });
}
