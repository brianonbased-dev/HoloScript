/**
 * What fruit does to the fruit beside it (docs/proposals/fruit.md):
 *
 *   touch  rot that has reached the place where two touch goes on into the other one, if that is a fruit that can
 *          get it. Green mould seldom does.
 *   gas    a ripe apple sends out ethylene. It ripens another apple sooner, and other fruit holds rot off less long.
 *
 * It goes out through air that stands still, so it is thicker the nearer: a source sending Q through air with
 * D holds Q / (4 pi D r) at a distance r. Further than an arm's length the air of the room takes it away.
 */
import { Vector3, type Mesh } from 'three';
import type { OBB } from 'three/examples/jsm/math/OBB.js';
import { gasShare, gets, worksAt, type Rots, type Rotting } from './rot';

export interface Fruit {
  mesh: Mesh;
  rot?: Rotting & { from: Vector3; wide: Vector3 };
  rots?: Rots & { weighs: number };
  now: number;
  /** Cubic metres. */
  whole: number;
  turned: OBB;
  /** The radius of a ball, else 0. */
  ball: number;
}

/** What a ripe apple makes at 20 °C, in cubic metres a second for each kilogram: 43 to 200 microlitres in an hour were measured. */
const MADE = (93 * 1e-9) / 3600;
/** How fast the gas goes through still air, in square metres a second. */
const THROUGH = 1.6e-5;
const ROOM = 0.3;
/** How often touching a rotten one is enough, by which rot it is (rot.ts). Green mould: rare, and one in ten is a guess. */
const EASILY = [1, 1, 1, 0.1, 1, 1, 1];
/** Seconds at 20 °C until rot from a neighbour is in. As long as mould takes in a cut orange, which for whole skin is a guess. */
const TAKES = 2 * 86_400;

/** The gas of the others round this one, in millionths of the air. */
export function gasNear(one: Fruit, all: readonly Fruit[]): number {
  let near = 0;
  for (const { rot, rots, whole, now, turned } of all) {
    if (rot === one.rot || !rot?.gas) continue;
    const far = turned.center.distanceTo(one.turned.center);
    if (far >= ROOM) continue;
    const sends = MADE * gasShare(rot.gas) * rots!.weighs * whole * worksAt(now, rots!);
    near += ((sends * 1e6) / (4 * Math.PI * THROUGH)) * (1 / Math.max(far, 0.01) - 1 / ROOM);
  }
  return near;
}

const skinTo = ({ ball, turned }: Fruit, place: Vector3) =>
  ball ? place.clone().sub(turned.center).setLength(ball).add(turned.center) : turned.clampPoint(place, new Vector3());

/** These two touch: the rot of one goes on into the other, once it has come to where that is. */
export function passRot(from: Fruit, to: Fruit): void {
  const [bad, good] = [from.rot, to.rot];
  if (!bad?.spot || !good || good.spot || good.touched >= EASILY[bad.mould] || !gets(bad.mould, to.rots!)) return;
  // It would rot by itself before this had taken hold.
  if ((1 - good.waited) * good.waits <= TAKES) return;
  const place = skinTo(from, to.turned.center).add(skinTo(to, from.turned.center)).multiplyScalar(0.5);
  if (from.mesh.worldToLocal(place.clone()).sub(bad.from).multiply(bad.wide).length() > bad.spot) return;
  Object.assign(good, { mould: bad.mould, waits: TAKES, waited: 0, from: to.mesh.worldToLocal(place) });
}
