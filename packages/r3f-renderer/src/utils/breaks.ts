/**
 * A beam that rot has eaten breaks where it bears more than is left of its strength (docs/proposals/wet.md): under its own
 * weight and what lies on it, between the things it stands on and beyond them. Its broken ends are uneven. Each part turns
 * down over the edge it stands on, until it meets what is below.
 *
 * Wood that no rot is in never breaks here, whatever lies on it, nor does what the scene holds in place. Who walks on it
 * weighs nothing yet, and a stone that falls on it counts as one that lies there.
 */
import { Box3, BufferGeometry, Float32BufferAttribute, Vector3, type BufferAttribute, type Mesh } from 'three';
import { finer, plainOf, sidesIn, uneven, wornOf, type Point } from './worn';

const GRAVITY = 9.81;
/** What pine bears along its grain, in pascals, when it is dry and when its cells hold all the water they can, and how wet, in
 * kilos of water for each of wood, both are. Measured: 107 MPa at 12 %, 49 from 23 % on. */
const BEARS = [107e6, 49e6] as const;
const WET = [0.12, 0.23] as const;
/** How much faster strength goes than weight. 1 to 18 % eaten took 5 to 70 % of it. */
const FASTER = 6.7;
/** What brown rot leaves of its strength, by the share of its weight that is eaten. */
export const leftOf = (eaten: number) => Math.exp(-FASTER * eaten);
/** What it bears before it breaks, in pascals. */
export const bearsAt = (eaten: number, water: number) => leftOf(eaten) * (BEARS[0] + (BEARS[1] - BEARS[0]) * Math.min(1, Math.max(0, (water - WET[0]) / (WET[1] - WET[0]))));

/** This far apart, they still touch. */
const TOUCH = 0.008;
/** How ragged a broken end is, and how fine it is cut. Rotten wood breaks short, and sound wood in long splinters. Guesses. */
const RAGGED = 0.011;
const FINE = 0.006;
/** No part hangs steeper than this, in radians. In life it would slip off. */
const STEEP = 1;

/** Kilos from there to there along the beam, in metres from its middle. */
export interface Load {
  from: number;
  to: number;
  kilos: number;
}
/** Where a beam is bent most, and how hard, in newton metres. Between two things it stands on it counts as a beam of its own there. */
export function bentMost(loads: readonly Load[], stands: readonly (readonly [number, number])[]): { at: number; bent: number } {
  const on = stands.map(([a, b]) => [a, b]).sort(([a], [b]) => a - b).reduce<number[][]>((all, [a, b]) => (all.length && a <= all[all.length - 1][1] ? (all[all.length - 1][1] = Math.max(b, all[all.length - 1][1])) : all.push([a, b]), all), []);
  const most = { at: 0, bent: 0 };
  if (!on.length) return most;
  const PARTS = 200;
  const dots = loads.flatMap(({ from, to, kilos }) => Array.from({ length: PARTS }, (_, i) => ({ at: from + ((i + 0.5) / PARTS) * (to - from), force: (kilos * GRAVITY) / PARTS })));
  const see = (at: number, bent: number) => void (Math.abs(bent) > most.bent && Object.assign(most, { at, bent: Math.abs(bent) }));
  const [first, last] = [on[0][0], on[on.length - 1][1]];
  const over = [dots.filter(({ at }) => at < first), dots.filter(({ at }) => at > last)].map((some, i) => some.reduce((sum, { at, force }) => sum + force * Math.abs(at - [first, last][i]), 0));
  see(first, over[0]);
  see(last, over[1]);
  on.slice(1).forEach(([b], i) => {
    const a = on[i][1];
    const ends = [i ? 0 : over[0], i + 2 < on.length ? 0 : over[1]];
    const here = dots.filter(({ at }) => at > a && at < b);
    const holds = here.reduce((sum, { at, force }) => sum + (force * (b - at)) / (b - a), 0);
    for (let n = 1; n < PARTS; n++) {
      const at = a + (n / PARTS) * (b - a);
      see(at, holds * (at - a) - here.reduce((sum, one) => sum + one.force * Math.max(0, at - one.at), 0) - ends[0] - ((ends[1] - ends[0]) * n) / PARTS);
    }
  });
  return most;
}

/** What is there: whether it falls, and what it weighs. */
export interface There {
  mesh: Mesh;
  falls: boolean;
  mass: number;
}
const boxOf = ({ geometry, matrixWorld }: Mesh) => (geometry.boundingBox ?? (geometry.computeBoundingBox(), geometry.boundingBox!)).clone().applyMatrix4(matrixWorld);
const isOver = (a: Box3, b: Box3) => a.min.x < b.max.x && a.max.x > b.min.x && a.min.z < b.max.z && a.max.z > b.min.z;

/** Break what bears too much. `ground` is how high the unseen ground is. */
export function breaks(all: readonly There[], ground: number | null): void {
  if (!all.some(({ mesh }) => mesh.userData.bears)) return;
  const boxes = new Map(all.map(({ mesh }) => [mesh, boxOf(mesh)]));
  const lies = (up: There, down: There) => up !== down && Math.abs(boxes.get(up.mesh)!.min.y - boxes.get(down.mesh)!.max.y) < TOUCH && isOver(boxes.get(up.mesh)!, boxes.get(down.mesh)!);
  /** With its share of all that lies on it. */
  const weighs = (one: There): number => one.mass + all.filter((up) => up.falls && lies(up, one)).reduce((sum, up) => sum + weighs(up) / all.filter((down) => lies(up, down)).length, 0);
  for (const one of all) {
    const { mesh, falls, mass } = one;
    const { bears, reached } = mesh.userData as { bears?: number; reached?: { from: Vector3; far: number } };
    if (!falls || !bears || wornOf(mesh.geometry).broke || mesh.geometry.type === 'SphereGeometry') continue;
    const wide = mesh.getWorldScale(new Vector3());
    const size = (plainOf(mesh.geometry).boundingBox ?? (plainOf(mesh.geometry).computeBoundingBox(), plainOf(mesh.geometry).boundingBox!)).getSize(new Vector3()).multiply(wide).toArray();
    const long = size.indexOf(Math.max(...size));
    const ways = [0, 1, 2].map((k) => new Vector3().setComponent(k, 1).transformDirection(mesh.matrixWorld));
    const up = [0, 1, 2].filter((k) => k !== long).sort((a, b) => Math.abs(ways[b].y) - Math.abs(ways[a].y))[0];
    const box = boxes.get(mesh)!;
    const middle = box.getCenter(new Vector3());
    // Only what lies level, and flat on a side.
    if (Math.abs(ways[up].y) < 0.98) continue;
    const [way, half, side] = [ways[long], size[long] / 2, size[3 - long - up] / 2];
    /** From where to where along it that lies. */
    const along = (other: Box3): [number, number] | undefined => {
      let [from, to] = [-half, half];
      for (const k of [0, 2]) {
        const [goes, off] = [way.getComponent(k), side * Math.sqrt(Math.max(0, 1 - way.getComponent(k) ** 2))];
        const ends = [other.min.getComponent(k) - off, other.max.getComponent(k) + off].map((n) => n - middle.getComponent(k));
        if (Math.abs(goes) < 1e-6) continue;
        [from, to] = [Math.max(from, Math.min(...ends.map((n) => n / goes))), Math.min(to, Math.max(...ends.map((n) => n / goes)))];
      }
      return to > from ? [from, to] : undefined;
    };
    const stands = all.filter((down) => lies(one, down)).flatMap((down) => { const there = along(boxes.get(down.mesh)!); return there ? [there] : []; });
    if (ground !== null && box.min.y - ground < TOUCH) stands.push([-half, half]);
    const loads = [{ from: -half, to: half, kilos: mass }, ...all.filter((other) => other.falls && lies(other, one)).flatMap((other) => {
      const there = along(boxes.get(other.mesh)!);
      return there ? [{ from: there[0], to: there[1], kilos: weighs(other) / all.filter((down) => lies(other, down)).length }] : [];
    })];
    const { at, bent } = bentMost(loads, stands);
    const round = mesh.geometry.type === 'CylinderGeometry' ? (3 * Math.PI) / 16 : 1;
    if (bent / ((round * 2 * side * size[up] ** 2) / 6) <= bears) continue;
    const place = middle.clone().addScaledVector(way, at);
    // Where the fungus has not come it is sound.
    if (reached && mesh.localToWorld(reached.from.clone()).distanceTo(place) > reached.far) continue;
    /** How far down from it the next thing is, there. */
    const deep = (off: number): number => {
      const { x, z } = middle.clone().addScaledVector(way, off);
      const below = [...boxes].filter(([other, { max, min }]) => other !== mesh && max.y < box.min.y + TOUCH && x > min.x && x < max.x && z > min.z && z < max.z).map(([, { max }]) => max.y);
      return Math.min(Math.max(0, box.min.y - Math.max(ground ?? -Infinity, ...below)), 100);
    };
    snap(mesh.geometry, wide, { long, up, down: -Math.sign(ways[up].y), at, turns: ([-1, 1] as const).map((out) => {
      const edges = stands.map(([from, to]) => (out < 0 ? to : from)).filter((edge) => (edge - at) * out >= -1e-9).map((edge) => Math.abs(edge - at));
      // What stands on something comes down where it broke. What stood out past it all goes down at its far end.
      return edges.length ? { edge: at + out * Math.min(...edges), far: Math.min(...edges), out, deep: deep(at) } : { edge: at, far: half - out * at, out: -out, deep: deep(out * (half - 0.001)) };
    }) });
  }
}

/** One of its two parts: the edge it turns over, how far from there its falling end is and which way that is not, and how far that can fall. */
interface Turn {
  edge: number;
  far: number;
  out: number;
  deep: number;
}
interface Snap {
  /** Which of its own ways is along it, and which is up, and whether down is more or less of that. */
  long: number;
  up: number;
  down: number;
  /** Where it breaks, along it from its middle. */
  at: number;
  turns: Turn[];
}

/** Break it there. All in metres, in its own ways. */
export function snap(geometry: BufferGeometry, wide: Vector3, { long, up, down, at, turns: said }: Snap): void {
  const worn = wornOf(geometry);
  const plain = (worn.plain ??= new BufferGeometry().copy(geometry));
  const { parts: whole } = (plain.userData = { ...plain.userData });
  plain.computeBoundingBox();
  const [low, high] = [plain.boundingBox!.min.clone().multiply(wide), plain.boundingBox!.max.clone().multiply(wide)];
  const middle = (low.getComponent(long) + high.getComponent(long)) / 2;
  const [across, other] = [up, 3 - long - up];
  const end = (p: Vector3) => middle + at + RAGGED * (uneven(new Vector3().setComponent(across, p.getComponent(across)).setComponent(other, p.getComponent(other)).addScalar(at)) - 1);
  const before = { ...geometry.attributes };
  const { index } = geometry;
  for (const [name, many] of [['flesh', 1], ['worn', 3]] as const) if (!geometry.getAttribute(name)) geometry.setAttribute(name, new Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * many), many));
  const { sides, write, all } = sidesIn(geometry, wide);
  const small = finer(sides, (place, far) => far > FINE && Math.abs(place.getComponent(long) - middle - at) < 2 * RAGGED + far / 2);
  // Each side goes to one part, and one that lies over the break is cut there.
  const parts: Point[][] = [[], []];
  const rim: [Vector3, Vector3][] = [];
  const crosses = new Map<Point, Map<Point, Point>>();
  /** How far its corner has crumbled there. */
  const crumbled = (p: Vector3): number[] => (worn.at?.(p.clone().divide(wide)) ?? new Vector3()).toArray();
  const off = (p: Point) => p.at.getComponent(long) - middle - at;
  const cross = (a: Point, b: Point): Point => {
    const made = crosses.get(a)?.get(b) ?? crosses.get(b)?.get(a);
    if (made) return made;
    const k = off(a) / (off(a) - off(b));
    const one = { at: a.at.clone().lerp(b.at, k), rest: a.rest.map((n, i) => n + (b.rest[i] - n) * k) };
    one.rest.splice(-3, 3, ...crumbled(one.at));
    if (!crosses.has(a)) crosses.set(a, new Map());
    crosses.get(a)!.set(b, one);
    return one;
  };
  for (let i = 0; i < small.length; i += 3) {
    const side = small.slice(i, i + 3);
    const is = side.map((p) => (off(p) < 0 ? 0 : 1));
    const k = is.findIndex((one, n) => one !== is[(n + 1) % 3] && one !== is[(n + 2) % 3]);
    if (k < 0) { parts[is[0]].push(...side); continue; }
    const [a, b, c] = [side[k], side[(k + 1) % 3], side[(k + 2) % 3]];
    const [ab, ac] = [cross(a, b), cross(a, c)];
    parts[is[k]].push(a, ab, ac);
    parts[1 - is[k]].push(ab, b, c, ab, c, ac);
    rim.push(is[k] ? [ac.at, ab.at] : [ab.at, ac.at]);
  }
  // The two broken ends, inside that rim.
  const name = (p: Vector3) => `${Math.round(p.getComponent(across) * 1e6)},${Math.round(p.getComponent(other) * 1e6)}`;
  const next = new Map(rim.filter(([a, b]) => name(a) !== name(b)).map(([a, b]) => [name(a), b]));
  const rings: Vector3[][] = [];
  while (next.size) {
    const ring: Vector3[] = [];
    for (let to = next.keys().next().value as string; next.has(to); ) { const p = next.get(to)!; next.delete(to); ring.push(p); to = name(p); }
    if (ring.length > 2) rings.push(ring);
  }
  // In rings from there to its middle, each of fewer places. So one with a deep piece cut out of it is filled in there.
  const outline = rings.sort((a, b) => b.length - a.length)[0] ?? [];
  const centre = outline.reduce((sum, p) => sum.addScaledVector(p, 1 / outline.length), new Vector3());
  const steps = Math.ceil((high.getComponent(up) - low.getComponent(up)) / 2 / FINE);
  const faces: Vector3[][] = [];
  const facing = new Map<Vector3, Vector3>();
  for (let n = 0, ring = outline; n < steps && ring.length; n++) {
    const skip = ring.reduce((sum, p, k) => sum + p.distanceTo(ring[(k + 1) % ring.length]), 0) / ring.length < FINE / 2 && ring.length > 12 ? 2 : 1;
    const inner = ring.filter((_, k) => k % skip === 0).map((p) => p.clone().lerp(centre, 1 / (steps - n)));
    ring.forEach((p, k) => {
      const [after, here, there] = [ring[(k + 1) % ring.length], inner[Math.floor(k / skip)], inner[Math.floor(((k + 1) % ring.length) / skip)]];
      faces.push([p, after, there], ...(here === there ? [] : [[p, there, here]]));
    });
    ring = inner;
  }
  // All face the way the whole of it does, for the rim goes back and forth a little.
  const outs = faces.map(([a, b, c]) => b.clone().sub(a).cross(c.clone().sub(a)));
  const back = outs.reduce((sum, out) => sum + out.getComponent(long), 0) < 0;
  faces.forEach((face, i) => {
    if (back) (face.reverse(), outs[i].negate());
    for (const p of face) facing.set(p, (facing.get(p) ?? new Vector3()).add(outs[i]));
  });
  for (const part of [0, 1]) {
    const mine = new Map([...facing].map(([p, out]) => [p, { at: p, rest: all.flatMap(({ name: what, many }) => (what === 'normal' ? out.clone().multiplyScalar(part ? -1 : 1).multiply(wide).normalize().toArray() : what === 'flesh' ? [2] : what === 'worn' ? crumbled(p) : (Array(many).fill(0) as number[]))) }]));
    for (const face of faces) parts[part].push(...(part ? [...face].reverse() : face).map((p) => mine.get(p)!));
  }
  // Broken straight so far. Now what is next to there goes in or out, so it is ragged and nothing of it is turned over.
  for (const p of new Set([...parts[0], ...parts[1]].map((one) => one.at))) {
    const near = 1 - Math.abs(p.getComponent(long) - middle - at) / RAGGED / 2;
    if (near > 0) p.setComponent(long, p.getComponent(long) + (end(p) - middle - at) * near);
  }
  const first = new Set(parts[0]);
  // A place on the rim belongs to both, and each has its own.
  const own = new Map<Point, Point>();
  const every = write([...parts[0], ...parts[1].map((p) => (first.has(p) ? (own.has(p) ? own : own.set(p, { ...p })).get(p)! : p))]);
  const rest = every.map(({ at: p }) => p.clone());
  const [normals, lost] = (['normal', 'worn'] as const).map((what) => Array.from({ length: rest.length }, (_, i) => new Vector3().fromBufferAttribute(geometry.getAttribute(what), i)));
  const corners = new Map<string, Vector3>();
  const old = plain.getAttribute('position');
  for (let i = 0; i < old.count; i++) { const p = new Vector3().fromBufferAttribute(old, i).multiply(wide); corners.set(p.toArray().map((n) => n.toFixed(5)).join(), p); }
  const hulls = [0, 1].map((part) => [...corners.values()].map((p) => (p.getComponent(long) < middle + at === (part === 0) ? p : p.clone().setComponent(long, middle + at))));

  const bottom = (down > 0 ? high : low).getComponent(up);
  const tall = high.getComponent(up) - low.getComponent(up);
  /** How each part has turned, how fast, and where its edge is. */
  const turns = said.map((one, part) => ({ ...one, edge: middle + one.edge, angle: 0, speed: 0, stands: one.out === (part ? 1 : -1) }));
  /** They would be in each other's way at the top, so each slips out along itself. */
  const slips = ({ far, angle, stands }: (typeof turns)[number]) => Math.max(0, +stands * (tall * Math.tan(angle) - far * (1 / Math.cos(angle) - 1)));
  /** How far down the longest of its splinters is. */
  const drops = (one: (typeof turns)[number]) => (one.far + +one.stands * 0.8 * RAGGED - slips(one)) * Math.sin(one.angle);
  const turn = (p: Vector3, part: number, place = true): Vector3 => {
    const one = turns[part];
    const [cos, sin, slip] = [Math.cos(one.angle), Math.sin(one.angle), slips(one)];
    // Towards the break, and up.
    const [x, y] = place ? [(one.edge - p.getComponent(long)) * one.out - slip, (p.getComponent(up) - bottom) * -down] : [-p.getComponent(long) * one.out, p.getComponent(up) * -down];
    const [to, high1] = [x * cos + y * sin, y * cos - x * sin];
    return p.clone().setComponent(long, place ? one.edge - to * one.out : -to * one.out).setComponent(up, place ? bottom - high1 * down : -high1 * down);
  };
  const partOf = (p: Vector3) => (p.getComponent(long) < end(p) ? 0 : 1);
  const mine = new Set(parts[0]).size;
  const draw = () => {
    const [position, normal, gone, broke] = (['position', 'normal', 'worn', 'broke'] as const).map((what) => geometry.getAttribute(what) as BufferAttribute);
    rest.forEach((p, i) => {
      const part = i < mine ? 0 : 1;
      const now = turn(p, part).divide(wide);
      position.setXYZ(i, ...now.toArray());
      broke.setXYZ(i, ...p.clone().divide(wide).sub(now).toArray());
      normal.setXYZ(i, ...turn(normals[i].clone().divide(wide), part, false).multiply(wide).normalize().toArray());
      gone.setXYZ(i, ...turn(lost[i].clone().multiply(wide), part, false).divide(wide).toArray());
    });
    for (const one of [position, normal, gone, broke]) one.needsUpdate = true;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    plain.userData.parts = hulls.map((hull, part) => hull.flatMap((p) => turn(p, part).divide(wide).toArray()));
  };
  geometry.setAttribute('broke', new Float32BufferAttribute(new Float32Array(rest.length * 3), 3));
  worn.broke = {
    times: 1,
    now: (place) => { const p = place.clone().multiply(wide); return turn(p, partOf(p)).divide(wide); },
    move: (seconds) => {
      let moved = false;
      for (const one of turns) {
        if (one.far < 1e-6 || one.speed < 0) continue;
        moved = true;
        // As a rod that hangs on its end.
        one.speed += ((1.5 * GRAVITY * Math.cos(one.angle)) / one.far) * seconds;
        const was = one.angle;
        one.angle = Math.min(STEEP, was + one.speed * seconds);
        if (drops(one) < one.deep && one.angle < STEEP) continue;
        // Just as far as it can go.
        let [less, more] = [was, one.angle];
        for (let i = 0; i < 30 && drops(one) >= one.deep; i++) {
          one.angle = (less + more) / 2;
          if (drops(one) < one.deep) less = one.angle;
          else more = one.angle;
          one.angle = more;
        }
        one.speed = -1;
      }
      if (moved) (draw(), worn.broke!.times++);
      return moved;
    },
    mend: () => {
      for (const what of Object.keys(geometry.attributes)) geometry.deleteAttribute(what);
      for (const [what, one] of Object.entries(before)) geometry.setAttribute(what, one);
      geometry.setIndex(index);
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      plain.userData.parts = whole;
      delete worn.broke;
    },
  };
  draw();
}
