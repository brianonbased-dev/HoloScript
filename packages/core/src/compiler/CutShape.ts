/**
 * `cut` takes one shape out of another:
 *
 *   object "Jar" {
 *     geometry: "cylinder" radiusTop: 0.054 radiusBottom: 0.042 height: 0.147
 *     cut { geometry: "cylinder" radiusTop: 0.049 radiusBottom: 0.039 height: 0.142 position: [0, 0.0025, 0] }
 *   }
 *
 * A cut is placed from the middle of the thing and turns with it, and its numbers are metres
 * whatever the thing's `scale`. One that ends exactly at the surface opens it.
 *
 * Both shapes must bulge outwards everywhere, and that is what keeps this short and exact: a shape
 * like that is a list of flat sides with all of it behind each one, so what is left of a face is
 * found by trimming it at each side in turn. Safe in a browser, and no three.js.
 */
type Three = [number, number, number];
type Said = Record<string, unknown>;
/** A corner of a side, and which way the surface faces there, for a round look. */
interface Corner {
  at: Three;
  up: Three;
}
/** A flat side: `out` points away from the solid, and `far` is how far along it the side lies. */
interface Side {
  corners: Corner[];
  out: Three;
  far: number;
}
export interface CutThing {
  positions: number[];
  normals: number[];
  indices: number[];
  /** How many of its corners are of its own faces. The rest, after those, are where something was cut out. */
  outer: number;
  /** The same thing as solid pieces without a dent, the corners of each, for bumping into. */
  parts: number[][];
}

/** The most cuts in one thing. A scene can come from a stranger. */
export const MOST_CUTS = 24;
const ROUND = 32;
const BALLS: unknown[] = ['sphere', 'orb', 'capsule'];

const each = (a: Three, to: (n: number, k: number) => number) =>
  [to(a[0], 0), to(a[1], 1), to(a[2], 2)] as Three;
const dot = (a: Three, b: Three) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Three) => {
  const long = Math.sqrt(dot(a, a)) || 1;
  return each(a, (n) => n / long);
};
const between = (a: Three, b: Three, t: number) => each(a, (n, k) => n + (b[k] - n) * t);
const flip = ({ corners, out, far }: Side): Side => ({
  corners: [...corners].reverse().map(({ at, up }) => ({ at, up: each(up, (n) => -n) })),
  out: each(out, (n) => -n),
  far: -far,
});

function side(corners: Corner[]): Side {
  const out: Three = [0, 0, 0];
  corners.forEach(({ at: a }, i) => {
    const { at: b } = corners[(i + 1) % corners.length];
    const [ax, ay, az, bx, by, bz] = [...a, ...b];
    out[0] += (ay - by) * (az + bz);
    out[1] += (az - bz) * (ax + bx);
    out[2] += (ax - bx) * (ay + by);
  });
  const way = unit(out);
  return { corners, out: way, far: corners.reduce((sum, { at }) => sum + dot(way, at), 0) / corners.length };
}

/** How high a ring is, how wide, and how far its surface faces outwards and up. */
type Ring = [y: number, r: number, outwards: number, up: number];

/** A shape that is round about its middle, from the top down: bands between two rings, and an end where it is flat. */
function turned(bands: [Ring, Ring][], sides: number): Side[] {
  const corner = ([y, r, o, u]: Ring, k: number): Corner => {
    const [x, z] = [Math.sin((k / sides) * 2 * Math.PI), Math.cos((k / sides) * 2 * Math.PI)];
    return { at: [r * x, y, r * z], up: unit([o * x, u, o * z]) };
  };
  const all = Array.from({ length: sides }, (_, k) => k);
  const end = ([y, r]: Ring, up: number) => (r ? [side(all.map((k) => corner([y, r, 0, up], up * k)))] : []);
  const band = ([top, low]: [Ring, Ring]) =>
    all.map((k) => side([...(top[1] ? [corner(top, k)] : []), corner(low, k), ...(low[1] ? [corner(low, k + 1)] : []), corner(top, k + 1)]));
  return [...end(bands[0][0], 1), ...bands.flatMap(band), ...end(bands[bands.length - 1][1], -1)];
}

/** Narrower at one end or not. */
function tapered(top: number, bottom: number, height: number, sides: number): Side[] | null {
  if (!(top >= 0 && bottom >= 0 && top + bottom > 0 && height > 0 && Number.isFinite(top + bottom + height))) return null;
  const lean = (bottom - top) / height;
  return turned([[[height / 2, top, 1, lean], [-height / 2, bottom, 1, lean]]], Math.min(64, Math.max(3, Math.round(sides))));
}

/** A ball, or one parted in the middle by `long`. */
function ball(radius: number, long: number, steps: number, sides: number): Side[] | null {
  if (!(radius > 0 && Number.isFinite(radius))) return null;
  const ring = (i: number, half: number): Ring => {
    const [o, u] = [Math.sin((i / steps) * Math.PI), Math.cos((i / steps) * Math.PI)];
    return [radius * u + half * long, i % steps ? radius * o : 0, o, u];
  };
  const bands = Array.from({ length: steps }, (_, i): [Ring, Ring] => (i < steps / 2 ? [ring(i, 0.5), ring(i + 1, 0.5)] : [ring(i, -0.5), ring(i + 1, -0.5)]));
  if (long) bands.splice(steps / 2, 0, [ring(steps / 2, 0.5), ring(steps / 2, -0.5)]);
  return turned(bands, sides);
}

/** The sides of a shape, the size the window draws it (r3f-renderer getGeometry). `rough` has fewer, for bumping into. */
function sidesOf(shape: unknown, said: Said, rough: boolean): Side[] | null {
  const number = (word: string, or: number) => (typeof said[word] === 'number' ? (said[word] as number) : or);
  const size = number('size', 1) || 1;
  const radius = number('radius', size / 2);
  const height = number('height', size);
  switch (shape) {
    case 'cube':
    case 'box': {
      // Four sides, a quarter turned, each as wide as the box.
      const box = tapered((size * Math.SQRT2) / 2, (size * Math.SQRT2) / 2, size, 4);
      return box && placed(box, [1, 1, 1], [0, 45, 0], [0, 0, 0]).map((one) => ({ ...one, corners: one.corners.map(({ at }) => ({ at, up: one.out })) }));
    }
    case 'sphere':
    case 'orb':
      return ball(radius, 0, rough ? 8 : ROUND, rough ? 12 : ROUND);
    case 'capsule':
      return ball(size * 0.3, size * 0.5, 8, rough ? 12 : 16);
    case 'cylinder':
      return tapered(number('radiusTop', radius), number('radiusBottom', radius), height, number('radialSegments', ROUND));
    case 'cone':
      return tapered(0, radius, height, number('radialSegments', ROUND));
    case 'pyramid':
      return tapered(0, size / 2, size, 4);
    default:
      return null;
  }
}

/** The same shape made bigger, turned (in degrees, about z, then y, then x, as three.js does) and moved. */
function placed(sides: Side[], size: Three, turn: Three, move: Three): Side[] {
  const [[a, b], [c, d], [e, f]] = turn.map((n) => [Math.cos((n * Math.PI) / 180), Math.sin((n * Math.PI) / 180)]);
  const turnIt = ([x, y, z]: Three): Three => {
    const [x1, y1] = [e * x - f * y, f * x + e * y];
    const [x2, z2] = [c * x1 + d * z, c * z - d * x1];
    return [x2, a * y1 - b * z2, b * y1 + a * z2];
  };
  const put = ({ at, up }: Corner): Corner => ({
    at: each(turnIt(each(at, (n, k) => n * size[k])), (n, k) => n + move[k]),
    up: unit(turnIt(each(up, (n, k) => n / size[k]))),
  });
  return sides.map(({ corners }) => side(corners.map(put)));
}

/** What of a face is behind this side and what is past it. Neither when it lies in it. */
function trim(face: Side, by: Side, near: number): { behind?: Side; past?: Side } {
  let [high, low] = [false, false];
  for (const { at } of face.corners) {
    const n = dot(by.out, at) - by.far;
    high ||= n > near;
    low ||= n < -near;
  }
  // Most faces are all on one side.
  if (!high || !low) return low ? { behind: face } : high ? { past: face } : {};
  const how = face.corners.map(({ at }) => dot(by.out, at) - by.far);
  const halves: [Corner[], Corner[]] = [[], []];
  face.corners.forEach((a, i) => {
    const j = (i + 1) % how.length;
    if (how[i] <= near) halves[0].push(a);
    if (how[i] >= -near) halves[1].push(a);
    if (Math.min(how[i], how[j]) >= -near || Math.max(how[i], how[j]) <= near) return;
    const [b, t] = [face.corners[j], how[i] / (how[i] - how[j])];
    for (const half of halves) half.push({ at: between(a.at, b.at, t), up: between(a.up, b.up, t) });
  });
  return { behind: { ...face, corners: halves[0] }, past: { ...face, corners: halves[1] } };
}

/** What of a face is outside a solid. `stays` says whether one that lies in a side of it does. */
function outside(face: Side, solid: Side[], near: number, stays: (same: boolean) => boolean): Side[] {
  const left: Side[] = [];
  let rest = face;
  for (const by of solid) {
    const { behind, past } = trim(rest, by, near);
    if (!behind && (past || stays(dot(face.out, by.out) > 0))) return [face];
    if (past) left.push(past);
    rest = behind ?? rest;
  }
  return left;
}

function inside(face: Side, solid: Side[], near: number): Side[] {
  let rest: Side | undefined = face;
  for (const by of solid) if (rest) rest = trim(rest, by, near).behind;
  return rest ? [rest] : [];
}

/** Both halves of a solid, each closed again where it was parted. */
function halves(solid: Side[], by: Side, near: number): { behind?: Side[]; past?: Side[] } {
  const all = solid.map((face) => trim(face, by, near));
  const [behind, past] = [all.flatMap((half) => half.behind ?? []), all.flatMap((half) => half.past ?? [])];
  if (!behind.length || !past.length) return { ...(behind.length && { behind: solid }), ...(past.length && { past: solid }) };
  const rim = past.flatMap(({ corners }) => corners).filter(({ at }) => Math.abs(dot(by.out, at) - by.far) <= 2 * near);
  const middle = each([0, 0, 0], (_, k) => rim.reduce((sum, { at }) => sum + at[k], 0) / rim.length);
  const from = ({ at }: Corner) => each(at, (n, k) => n - middle[k]);
  const across = unit(rim.map(from).sort((a, b) => dot(b, b) - dot(a, a))[0]);
  const along = each([0, 0, 0], (_, k) => by.out[(k + 1) % 3] * across[(k + 2) % 3] - by.out[(k + 2) % 3] * across[(k + 1) % 3]);
  const round = rim.map((one) => ({ one, angle: Math.atan2(dot(from(one), along), dot(from(one), across)) }));
  const lid: Side = { ...by, corners: round.sort((a, b) => a.angle - b.angle).map(({ one }) => one) };
  return { behind: [...behind, lid], past: [...past, flip(lid)] };
}

const three = (value: unknown, or: number): Three => {
  const all = value === undefined ? or : value;
  const said = Array.isArray(all) ? all : [all, all, all];
  return said.length === 3 && said.every((n) => Number.isFinite(n)) ? (said as Three) : [NaN, NaN, NaN];
};

/** The thing and what is taken from it, in metres. Null when one of them is no use. */
function solids(shape: unknown, said: Said, cuts: Said[], rough: boolean): Side[][] | null {
  const all = [{ ...said, geometry: shape, position: 0, rotation: 0 }, ...cuts].map((one: Said) => {
    const sides = sidesOf(one.geometry ?? 'cube', one, rough);
    const [size, turn, move] = [each(three(one.scale, 1), Math.abs), three(one.rotation, 0), three(one.position, 0)];
    return sides && [...size, ...turn, ...move].every(Number.isFinite) && !size.includes(0) ? placed(sides, size, turn, move) : null;
  });
  return all.includes(null) ? null : (all as Side[][]);
}

/** The thing with its cuts taken out, before its own `scale`. Null when it cannot be done, or nothing is left. */
export function cutThing(shape: unknown, said: Said, cuts: Said[]): CutThing | null {
  const fine = solids(shape, said, cuts, false);
  const rough = [shape, ...cuts.map((cut) => cut.geometry)].some((one) => BALLS.includes(one)) ? solids(shape, said, cuts, true) : fine;
  if (!fine || !rough) return null;
  const [body, ...cutters] = fine;
  const near = 1e-6 * Math.max(...body.flatMap(({ corners }) => corners.flatMap(({ at }) => at.map(Math.abs))));
  // Its own faces. One level with a side of a cut goes, so nothing thin is left there.
  let faces = body;
  for (const cutter of cutters) faces = faces.flatMap((face) => outside(face, cutter, near, (same) => !same));
  const outer = faces.reduce((sum, { corners }) => sum + corners.length, 0);
  // The new ones: each cut's own faces where they are in the thing, seen from the other side.
  cutters.forEach((cutter, i) => {
    let walls = cutter.flatMap((face) => inside(face, body, near));
    cutters.forEach((other, j) => {
      if (i !== j) walls = walls.flatMap((face) => outside(face, other, near, (same) => same && i < j));
    });
    faces = [...faces, ...walls.map(flip)];
  });
  if (!faces.length) return null;
  let pieces = [rough[0]];
  for (const cutter of rough.slice(1))
    pieces = pieces.flatMap((piece) => {
      const left: Side[][] = [];
      let rest = piece;
      for (const by of cutter) {
        const { behind, past } = halves(rest, by, near);
        if (!behind) return [piece];
        if (past) left.push(past);
        rest = behind;
      }
      return left;
    });
  const size = each(three(said.scale, 1), Math.abs);
  const own = (at: Three) => each(at, (n, k) => n / size[k]);
  const made: CutThing = { outer, positions: [], normals: [], indices: [], parts: pieces.map((piece) => piece.flatMap(({ corners }) => corners.flatMap(({ at }) => own(at)))) };
  for (const { corners } of faces) {
    const first = made.positions.length / 3;
    for (const { at, up } of corners) {
      made.positions.push(...own(at));
      made.normals.push(...unit(each(up, (n, k) => n * size[k])));
    }
    for (let i = 2; i < corners.length; i++) made.indices.push(first, first + i - 1, first + i);
  }
  return made;
}

/** The cuts a thing asks for that can be made, and how many cannot. */
export function readCuts(shape: unknown, said: Said, asked: Said[]): { cuts: Said[]; left: number } {
  if (!said.hollow && asked.length <= MOST_CUTS && cutThing(shape, said, asked)) return { cuts: asked, left: 0 };
  const cuts = said.hollow ? [] : asked.slice(0, MOST_CUTS).filter((cut) => cutThing(shape, said, [cut]));
  return cutThing(shape, said, cuts) ? { cuts, left: asked.length - cuts.length } : { cuts: [], left: asked.length };
}
