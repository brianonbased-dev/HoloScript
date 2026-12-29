/**
 * What a still thing is, whichever target draws it: the contract of this slice.
 *
 * No layer in the compilers says what a scene means; each target reads the declaration for itself.
 * These facts are that meaning for still things. Each target has a reader that works them out from
 * what the target wrote, so two targets can be held against each other. The space is right-handed,
 * Y is up, and a length of 1 is one metre.
 */

export type Vec3 = [number, number, number];

/** A placement: the three sides a thing's own axes become, and where its middle is. */
export interface Placement {
  axes: [Vec3, Vec3, Vec3];
  middle: Vec3;
}

export interface ThingFacts {
  shape: string;
  /** In the world, after every thing it stands in. The axes are as long as the shape is wide. */
  placed: Placement;
  colour: Vec3;
  roughness: number;
  metalness: number;
}

/** The things a target draws, by the name written in the scene. */
export type Reading = Map<string, ThingFacts>;

/** The output holds something its reader does not know, so nothing can be said about it. */
export class UnreadableOutput extends Error {}

export const NOT_MOVED: Placement = {
  axes: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  middle: [0, 0, 0],
};

const along = ({ axes }: Placement, v: Vec3): Vec3 =>
  [0, 1, 2].map((i) => axes[0][i] * v[0] + axes[1][i] * v[1] + axes[2][i] * v[2]) as Vec3;

const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** `inner`, for a thing that stands in `outer`. */
export function within(outer: Placement, inner: Placement): Placement {
  return {
    axes: inner.axes.map((axis) => along(outer, axis)) as Placement['axes'],
    middle: plus(outer.middle, along(outer, inner.middle)),
  };
}

/** A placement with each of its own axes made longer. */
export function stretched({ axes, middle }: Placement, by: Vec3): Placement {
  return {
    axes: axes.map((axis, i) => axis.map((n) => n * by[i])) as Placement['axes'],
    middle,
  };
}

export type Fact =
  'there' | 'shape' | 'place' | 'size' | 'turn' | 'colour' | 'roughness' | 'metalness';

export interface Difference {
  thing: string;
  fact: Fact;
  /** What each target shows, in words. */
  shows: [string, string];
}

/** The looks a scene may leave open. A target may then choose its own. */
export type Look = 'colour' | 'roughness' | 'metalness';

const near = (a: number, b: number, by = 1e-4) => Math.abs(a - b) <= by * Math.max(1, Math.abs(a));
const alike = (a: Vec3, b: Vec3, by?: number) => a.every((n, i) => near(n, b[i], by));

/** Half a step of the 255 that a colour written as #rrggbb has. */
const COLOUR_STEP = 0.5 / 255;

const round = (n: number) => String(Number(n.toFixed(3)) + 0);
const say = (v: Vec3) => v.map(round).join(', ');
const lengths = ({ axes }: Placement) => axes.map((axis) => Math.hypot(...axis)) as Vec3;
const directions = (placed: Placement) =>
  placed.axes.map((axis, i) => {
    const long = lengths(placed)[i];
    return axis.map((n) => (long ? n / long : 0));
  }) as Placement['axes'];

/** Where two readings of one scene part. `written` says which looks the scene gives each thing. */
export function differences(
  one: Reading,
  other: Reading,
  written: Map<string, Set<Look>>
): Difference[] {
  const found: Difference[] = [];
  for (const thing of new Set([...written.keys(), ...one.keys(), ...other.keys()])) {
    const [a, b] = [one.get(thing), other.get(thing)];
    const differ = (fact: Fact, x: string, y: string) => found.push({ thing, fact, shows: [x, y] });
    if (!a || !b) {
      // Neither showing it is no agreement either: the scene says it is there.
      differ('there', a ? 'shown' : 'not shown', b ? 'shown' : 'not shown');
      continue;
    }
    if (a.shape !== b.shape) differ('shape', a.shape, b.shape);
    if (!alike(a.placed.middle, b.placed.middle)) {
      differ('place', say(a.placed.middle), say(b.placed.middle));
    }
    const [long, wide] = [lengths(a.placed), lengths(b.placed)];
    if (!alike(long, wide)) differ('size', say(long), say(wide));
    const [turned, as] = [directions(a.placed), directions(b.placed)];
    // A side with no length, the height of a plane, still points somewhere, but shows nothing.
    if (turned.some((axis, i) => long[i] && wide[i] && !alike(axis, as[i]))) {
      const way = (axes: Placement['axes']) => axes.map((axis) => `(${say(axis)})`).join(' ');
      differ('turn', way(turned), way(as));
    }
    const looks = written.get(thing);
    if (looks?.has('colour') && !alike(a.colour, b.colour, COLOUR_STEP)) {
      differ('colour', say(a.colour), say(b.colour));
    }
    for (const look of ['roughness', 'metalness'] as const) {
      if (looks?.has(look) && !near(a[look], b[look])) differ(look, round(a[look]), round(b[look]));
    }
  }
  return found;
}
