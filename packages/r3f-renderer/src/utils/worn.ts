/**
 * Wood that a fungus has eaten loses its corners first: there it is open on two sides, and it crumbles. So its
 * outline goes uneven (docs/proposals/wet.md). Where that is belongs to its shape, and how far to how much is eaten.
 *
 * The drawn shape is cut finer along its outward corners, once, and the program of every skin that lies on it moves it
 * in by the same numbers. What bumps into it still meets the whole shape: `plainOf` gives that back.
 */
import { BufferGeometry, Float32BufferAttribute, Line3, Vector3, type IUniform } from 'three';

/** How far in a corner goes when the wood is eaten all it can be, how far from it that is still seen, and how fine it is cut. Guesses. */
const DEEP = 0.004;
const REACH = 0.025;
const FINE = 0.004;
/** Thinner than this, and it has no corners to lose. */
const THIN = 0.008;
/** What is longer is cut less fine, so that a long beam costs a phone no more. */
const PIECES = 500;
/** Corners sharper than this lose wood: the side of a log does not. */
const SHARP = Math.cos(0.7);

interface Corner {
  line: Line3;
  in: Vector3;
}
export interface Worn {
  /** 0 to 1. */
  wornBy: IUniform<number>;
  plain?: BufferGeometry;
  /** How far it goes in there at most, in the shape's own numbers. */
  at?: (place: Vector3) => Vector3;
  /** It broke, and a place of it is there now (breaks.ts). `times` goes up each time that it moves. */
  broke?: { now: (place: Vector3) => Vector3; times: number; move: (seconds: number) => boolean; mend: () => void };
}
const all = new WeakMap<BufferGeometry, Worn>();
export function wornOf(geometry: BufferGeometry): Worn {
  if (!all.has(geometry)) all.set(geometry, { wornBy: { value: 0 } });
  return all.get(geometry)!;
}
/** Its shape before it was cut finer. */
export const plainOf = (geometry: BufferGeometry): BufferGeometry => all.get(geometry)?.plain ?? geometry;
/** Where that place on its side is by now, in the shape's own numbers. One that is not on it goes along with `skin`, which is. */
export const nowAt = (geometry: BufferGeometry, place: Vector3, skin = place): Vector3 => {
  const { at, wornBy, broke } = wornOf(geometry);
  const there = at ? at(skin).multiplyScalar(wornBy.value).add(place) : place.clone();
  return broke ? broke.now(there) : there;
};

/** `broke` is how far each place is from where it is when the wood is whole: what is drawn on it goes by that. */
export const WORN = '#ifndef WORN\n#define WORN\nattribute vec3 worn; attribute vec3 broke; uniform float wornBy;\n#endif';

/** Uneven, from 0.2 to 1.8, and the same for the same place. */
export function uneven(p: Vector3): number {
  const wave = (a: number, b: number, c: number, k: number) => Math.sin(k * (p.x * a + p.y * b + p.z * c) + 3 * Math.sin(0.37 * k * (p.x * c - p.y * a + p.z * b)));
  return 1 + 0.45 * wave(1, 0.8, 1.1, 210) + 0.35 * wave(-0.7, 1.2, 0.9, 560);
}

/** Its outward corners, in metres. */
function cornersIn(places: Vector3[][]): Corner[] {
  const name = (p: Vector3) => p.toArray().map((n) => Math.round(n * 1e5)).join();
  const edges = new Map<string, { line: Line3; out: Vector3; far: Vector3 }>();
  const found: Corner[] = [];
  for (const [a, b, c] of places) {
    const out = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const [from, to, far] of [[a, b, c], [b, c, a], [c, a, b]]) {
      const key = [name(from), name(to)].sort().join();
      const other = edges.get(key);
      if (!other) edges.set(key, { line: new Line3(from, to), out, far });
      else if (other.out.dot(out) < SHARP && other.out.dot(far.clone().sub(from)) < 0) found.push({ line: other.line, in: other.out.clone().add(out).negate() });
    }
  }
  return found;
}

/** A place on it, in metres, and what else is known there, one after the other. */
export interface Point {
  at: Vector3;
  rest: number[];
}
const NAMES = ['normal', 'uv', 'flesh', 'worn'];
/** Its sides, three places for each, and how to give it others. */
export function sidesIn(geometry: BufferGeometry, wide: Vector3) {
  const { index } = geometry;
  const at = geometry.getAttribute('position');
  const all = NAMES.filter((name) => geometry.getAttribute(name)).map((name) => ({ name, many: geometry.getAttribute(name).itemSize, from: geometry.getAttribute(name) }));
  const points: Point[] = Array.from({ length: at.count }, (_, i) => ({ at: new Vector3().fromBufferAttribute(at, i).multiply(wide), rest: all.flatMap(({ many, from }) => Array.from({ length: many }, (_n, k) => from.getComponent(i, k))) }));
  const sides = Array.from({ length: (index ?? at).count / 3 }, (_, i) => [0, 1, 2].map((k) => points[index?.getX(3 * i + k) ?? 3 * i + k]));
  const write = (corners: Point[], more: Record<string, (place: Vector3) => Vector3> = {}) => {
    const numbers = new Map([...new Set(corners)].map((point, i) => [point, i]));
    const every = [...numbers.keys()];
    const set = (name: string, many: number, of: (point: Point) => number[]) => geometry.setAttribute(name, new Float32BufferAttribute(every.flatMap(of), many));
    set('position', 3, ({ at: one }) => one.clone().divide(wide).toArray());
    let from = 0;
    for (const { name, many } of all) {
      const start = from;
      set(name, many, ({ rest }) => rest.slice(start, start + many));
      from += many;
    }
    for (const [name, of] of Object.entries(more)) set(name, 3, ({ at: one }) => of(one).toArray());
    geometry.setIndex(corners.map((point) => numbers.get(point)!));
    return every;
  };
  return { sides, write, all };
}

/** Cut each side in two until `ask` has enough, by the middle of an edge and how long that is. Whether an edge is cut goes by
 * that edge alone, so that both sides that share it agree, and no gap comes between them. */
export function finer(sides: Point[][], ask: (place: Vector3, long: number) => boolean): Point[] {
  const done: Point[] = [];
  const middles = new Map<Point, Map<Point, Point | null>>();
  const middle = (a: Point, b: Point): Point | null => {
    const had = middles.get(a)?.get(b) ?? middles.get(b)?.get(a);
    if (had !== undefined) return had;
    const at = a.at.clone().lerp(b.at, 0.5);
    const made = ask(at, a.at.distanceTo(b.at)) ? { at, rest: a.rest.map((n, i) => (n + b.rest[i]) / 2) } : null;
    if (!middles.has(a)) middles.set(a, new Map());
    middles.get(a)!.set(b, made);
    return made;
  };
  const cut = (side: Point[]): void => {
    const long = [0, 1, 2].map((k) => side[k].at.distanceTo(side[(k + 1) % 3].at));
    for (const k of [0, 1, 2].sort((a, b) => long[b] - long[a])) {
      const [a, b, c] = [side[k], side[(k + 1) % 3], side[(k + 2) % 3]];
      const half = middle(a, b);
      if (!half) continue;
      cut([a, half, c]);
      cut([half, b, c]);
      return;
    }
    done.push(...side);
  };
  sides.forEach(cut);
  return done;
}

/** Cut it finer along its corners. `wide` makes metres of its own numbers. */
export function wears(geometry: BufferGeometry, wide: Vector3): void {
  const one = wornOf(geometry);
  if (one.at || one.broke) return;
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new Vector3()).multiply(wide);
  const thin = Math.min(...size.toArray());
  one.at = () => new Vector3();
  if (thin < THIN) return;
  const { sides, write } = sidesIn(geometry, wide);
  const corners = cornersIn(sides.map((side) => side.map(({ at }) => at)));
  const fine = Math.max(FINE, corners.reduce((sum, { line }) => sum + line.distance(), 0) / PIECES);
  const reach = Math.min(Math.max(REACH, 2.5 * fine), 0.3 * thin);
  // Deeper next to how far it goes, and what is left would be hollow there, and not round.
  const deep = Math.min(DEEP, reach / 8);
  const near = new Vector3();
  const nearest = (place: Vector3) => Math.min(Infinity, ...corners.map(({ line }) => line.closestPointToPoint(place, true, near).distanceTo(place)));
  const inward = (place: Vector3) => {
    const sum = new Vector3();
    // As uneven as the corner is next to there, so that nothing is turned over where it goes in.
    for (const { line, in: way } of corners) {
      const off = line.closestPointToPoint(place, true, near).distanceTo(place);
      if (off < reach) sum.addScaledVector(way, (1 - off / reach) ** 2 * uneven(near));
    }
    // Where many short ones meet, on a round rim, they are one.
    return sum.clampLength(0, 3.6).multiplyScalar(deep);
  };
  // Finest on the corner itself, and the rest just fine enough to go along.
  const done = finer(sides, (place, long) => {
    const off = nearest(place);
    return long > (off < 1e-5 ? fine : 2.5 * fine) && off < reach + long / 2;
  });
  one.plain = Object.assign(new BufferGeometry().copy(geometry), { type: geometry.type, parameters: (geometry as { parameters?: unknown }).parameters });
  one.at = (place) => inward(place.clone().multiply(wide)).divide(wide);
  write(done, { worn: (at) => inward(at).divide(wide) });
}
