/**
 * Air that is blown: `@wind(direction: [1, 0, 0], strength: 8, radius: 0.8, falloff: "linear")` on a
 * thing. It leaves the side of the thing that looks that way, goes straight on as wide as the thing is,
 * and ends `radius` metres further, or gets weaker till there. What stands in it shelters what is behind.
 *
 * The air is as warm as the thing, if that has a `temperature`: heat.ts takes it to what it reaches.
 * steam.ts bends steam and flames with it. How hard it pushes is worked out too, and nothing moves by it yet.
 */
import { Box3, Matrix4, Ray, Sphere, Vector3, type Object3D } from 'three';
import type { OBB } from 'three/examples/jsm/math/OBB.js';

interface Blows {
  way: Vector3;
  /** Metres a second where it comes out, and how many metres it goes. */
  speed: number;
  reach: number;
  falloff: unknown;
}
export interface Wind extends Blows {
  from: Object3D;
  /** The middle of where it comes out, and how far to each side of that. */
  at: Vector3;
  wide: number;
}
/** What the wind can meet. */
export interface Solid {
  mesh: Object3D;
  turned: OBB;
  /** The radius of a ball, else 0. */
  ball: number;
}
export interface Gust {
  wind: Wind;
  /** How much of what it could hit is hit, 0 to 1, how fast on average there, and that next to where it came out. */
  share: number;
  speed: number;
  kept: number;
  /** Newtons on it while it stands still, and how far off its middle, in metres, to turn it about its height. */
  push: number;
  off: number;
}

/** Half the weight of a cubic metre of air. */
const HALF_AIR = 0.6;
/** How well a shape catches wind. Tables give 0.8 to 1.05 for a cube and about 0.5 for a ball. */
const CATCHES = { ball: 0.5, other: 1 };
/** Its shape is looked at in so many places each way. */
const GRID = 8;

const number = (value: unknown, least: number, most: number, otherwise: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, least), most) : otherwise;

/** As the ability says it (core's WindTrait.ts), and what it does not say as there. */
export function windOf(props: Record<string, unknown>): Blows | undefined {
  if (!props.wind || typeof props.wind !== 'object') return undefined;
  const said = props.wind as Record<string, unknown>;
  const [x, y, z] = Array.isArray(said.direction) ? said.direction.map((n) => number(n, -1e6, 1e6, 0)) : [1, 0, 0];
  const way = new Vector3(x, y ?? 0, z ?? 0).normalize();
  const [speed, reach] = [number(said.strength, 0, 100, 5), number(said.radius, 0, 10_000, 100)];
  return speed && reach && way.lengthSq() ? { way, speed, reach, falloff: said.falloff } : undefined;
}

/** All that blow now under `root`. */
export function windsIn(root: Object3D): Wind[] {
  const all: Wind[] = [];
  root.traverseVisible((from) => {
    const blows = from.userData.wind as Blows | undefined;
    if (!blows) return;
    const box = new Box3().setFromObject(from);
    if (box.isEmpty()) return;
    const half = box.getSize(new Vector3()).divideScalar(2);
    const [x, y, z] = blows.way.toArray().map(Math.abs);
    // A round stream, as large as what is seen of the thing from there.
    const wide = Math.sqrt((4 * (x * half.y * half.z + y * half.x * half.z + z * half.x * half.y)) / Math.PI);
    all.push({ ...blows, from, wide, at: box.getCenter(new Vector3()).addScaledVector(blows.way, x * half.x + y * half.y + z * half.z) });
  });
  return all;
}

function meets(ray: Ray, { turned, ball }: Solid): Vector3 | null {
  return ball ? ray.intersectSphere(new Sphere(turned.center, ball), new Vector3()) : turned.intersectRay(ray, new Vector3());
}
const partOf = (one: Object3D | null, whole: Object3D): boolean => !!one && (one === whole || partOf(one.parent, whole));

/** How fast it is at that place, in metres a second. */
function speedAt({ at, way, speed, reach, wide, falloff }: Wind, place: Vector3): number {
  const off = place.clone().sub(at);
  const far = off.dot(way);
  if (far < 0 || far > reach || off.lengthSq() - far * far > wide * wide) return 0;
  const gone = falloff === 'linear' ? far / reach : falloff === 'quadratic' ? (far / reach) ** 2 : 0;
  return speed * (1 - gone);
}
/** Whether nothing stands between where it comes out and that place. */
function open(wind: Wind, place: Vector3, others: Solid[]): boolean {
  const far = place.clone().sub(wind.at).dot(wind.way);
  const ray = new Ray(place, wind.way.clone().negate());
  return !others.some((one) => {
    const hit = meets(ray, one);
    return hit && hit.distanceTo(place) < far;
  });
}
/** What can stand between it and what is `round` large at that place: not far off that line, and not behind it. */
const between = (wind: Wind, all: Solid[], but: Object3D, place: Vector3, round: number) =>
  all.filter(({ mesh, turned: { center, halfSize } }) => {
    const [x, y, z] = [center.x - place.x, center.y - place.y, center.z - place.z];
    const along = x * wind.way.x + y * wind.way.y + z * wind.way.z;
    const near = round + halfSize.length();
    return along < near && x * x + y * y + z * z - along * along < near * near && mesh !== but && !partOf(mesh, wind.from);
  });

/** The air there, in metres a second each way. `mesh` is what it is over, which does not shelter it. */
export function airAt(winds: Wind[], place: Vector3, all: Solid[], mesh: Object3D): Vector3 {
  const sum = new Vector3();
  for (const wind of winds) {
    const speed = speedAt(wind, place);
    if (speed && open(wind, place, between(wind, all, mesh, place, 0))) sum.addScaledVector(wind.way, speed);
  }
  return sum;
}

/** What each wind does to that thing, where it reaches it. */
export function blownOn(winds: Wind[], one: Solid, all: Solid[]): Gust[] {
  const gusts: Gust[] = [];
  const { center, halfSize } = one.turned;
  const round = halfSize.length();
  for (const wind of winds) {
    const { way, at, reach, wide } = wind;
    const off = center.clone().sub(at);
    const far = off.dot(way);
    if (partOf(one.mesh, wind.from) || far < -round || far > reach + round || Math.sqrt(Math.max(0, off.lengthSq() - far * far)) > wide + round) continue;
    // Two ways across the wind: level, so that a push to that side turns it to the left, and up.
    const level = new Vector3(-way.z, 0, way.x);
    const flat = level.length();
    if (flat < 1e-6) level.set(1, 0, 0);
    level.normalize();
    const up = way.clone().cross(level);
    const axes = new Matrix4().setFromMatrix3(one.turned.rotation);
    const sides = [0, 1, 2].map((i) => new Vector3().setFromMatrixColumn(axes, i).multiplyScalar(halfSize.getComponent(i)));
    const [across, high] = [level, up].map((line) => one.ball || sides.reduce((sum, side) => sum + Math.abs(side.dot(line)), 0));
    const near = between(wind, all, one.mesh, center, round);
    let [seen, hit, sum, squares, turns] = [0, 0, 0, 0, 0];
    for (let i = 0; i < GRID * GRID; i++) {
      const [u, v] = [i % GRID, Math.floor(i / GRID)].map((n) => (2 * n + 1) / GRID - 1);
      const start = center.clone().addScaledVector(level, u * across).addScaledVector(up, v * high).addScaledVector(way, -2 * round);
      const place = meets(new Ray(start, way), one);
      if (!place) continue;
      seen++;
      const speed = speedAt(wind, place);
      if (!speed || !open(wind, place, near)) continue;
      hit++;
      sum += speed;
      squares += speed * speed;
      turns += speed * speed * u * across;
    }
    if (!hit) continue;
    const each = (4 * across * high) / (GRID * GRID);
    const catches = one.ball ? CATCHES.ball : CATCHES.other;
    gusts.push({ wind, share: hit / seen, speed: sum / hit, kept: sum / hit / wind.speed, push: HALF_AIR * catches * squares * each, off: (flat * turns) / squares });
  }
  return gusts;
}
