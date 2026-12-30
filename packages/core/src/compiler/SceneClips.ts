/**
 * SceneClips: how things move, worked out for a file. A page can work out each picture as it comes,
 * but a glTF or USD file holds moments and what is true at each, and a player goes in a straight
 * line from one to the next.
 *
 * Everything that moves by itself is one clip, because most viewers play only the first one. It is
 * played over and over, so it ends as it begins: it is as long as fits a whole number of runs of
 * each movement. Where nothing under a minute fits, some go a little faster or slower.
 * An animation that waits for a click ("open") is a clip of its own, named after thing and animation.
 *
 * SceneAnimation.ts and SceneMotion.ts say what the movements are.
 */
import type { HoloObjectDecl } from '../parser/HoloCompositionTypes';
import { lightNumbers, screenNumber } from './colorNumbers';
import {
  animatedWord,
  readSceneAnimations,
  sceneAnimationValues,
  type AnimationValue,
  type SceneAnimation,
} from './SceneAnimation';
import { readSceneMotion, sceneMotionPose, type SceneMotion } from './SceneMotion';

type Three = [number, number, number];

/** Seconds, in order, and the numbers at each. */
export interface ClipTrack {
  times: number[];
  values: number[][];
}
/**
 * `rotation` is in degrees. `turn` (about y) and `lean` (about z) come on top, from outside.
 * Colours are amounts of light, as files hold them. `dim` is how much of the opacity is left.
 */
export type ClipProperty =
  | 'position'
  | 'rotation'
  | 'scale'
  | 'turn'
  | 'lean'
  | 'color'
  | 'opacity'
  | 'dim'
  | 'emissive'
  | 'emissiveIntensity';
export type ClipTracks = Partial<Record<ClipProperty, ClipTrack>>;

export interface Moves {
  animations: SceneAnimation[];
  motion: SceneMotion | null;
  /** Marked `@motion_reduced`: what a click starts goes straight to its end. */
  still: boolean;
}
export type Rest = Record<'position' | 'rotation' | 'scale', Three> &
  Partial<Record<ClipProperty, number[]>>;
export interface MovingThing<T> {
  of: T;
  name: string;
  moves: Moves;
  /** How the scene has it: its place, and those looks that are to change. */
  rest: Rest;
}
export interface SceneClip<T> {
  name: string;
  seconds: number;
  things: { of: T; tracks: ClipTracks }[];
}

/** What moves a thing or a group, or null when nothing does. Templates are filled in before. */
export function readMoves(
  thing: Partial<Pick<HoloObjectDecl, 'traits' | 'directives'>> & {
    properties?: { key: string; value: unknown }[];
  }
): Moves | null {
  const said = Object.fromEntries((thing.properties ?? []).map(({ key, value }) => [key, value]));
  const traits = thing.traits ?? [];
  const still = traits.some(({ name }) => name === 'motion_reduced');
  const animated = traits.find(({ name }) => name === 'animated')?.config;
  const words = said.animate === undefined ? { ...said, ...animatedWord(animated) } : said;
  const motion = still ? null : readSceneMotion(words);
  const animations = readSceneAnimations(thing);
  const moving = motion && motion.speed !== 0 ? motion : null;
  return animations.length || moving ? { animations, motion: moving, still } : null;
}

/** Does anything change this about the thing, now or after a click? */
export const changes = (moves: Moves | null, ...places: string[]): boolean =>
  !!moves?.animations.some(({ tracks }) =>
    tracks.some(({ property }) => places.includes(property.split('.')[0]))
  ) ||
  (places.includes('scale') && /^(?:pulse|grow-shrink)$/.test(moves?.motion?.kind ?? '')) ||
  (places.includes('opacity') && moves?.motion?.kind === 'flicker');

const PI = Math.PI;
/** After how long a motion of speed 1 is where it began. */
const ONCE_ROUND: Record<SceneMotion['kind'], number> = {
  bounce: 1,
  spin: PI,
  sway: PI,
  float: PI,
  oscillate: PI,
  pulse: (2 * PI) / 3,
  'grow-shrink': 2 * PI,
  flicker: 10 * PI,
};

/** A clip is not made longer than this to fit everything in, or than four times what takes longest. */
const LONGEST_SECONDS = 60;
/** As near as this is as good as a fit. */
const NEAR_ENOUGH = 0.005;
/** Between an end and a jump back to the start. */
const JUMP = 0.001;
/** Just before and just after a moment. */
const HAIR = 1e-9;
const MOST_MOMENTS = 5000;

const roundTime = (animation: SceneAnimation) =>
  animation.seconds * (animation.backAndForth ? 2 : 1);
const endOf = (animation: SceneAnimation) => animation.delay + animation.seconds * animation.runs;
const fitting = (length: number, period: number) =>
  (Math.max(1, Math.round(length / period)) * period) / length;

function clipLength(periods: number[], end: number): number {
  const longest = Math.max(0, ...periods);
  if (!longest) return end;
  const first = Math.max(1, Math.ceil(end / longest - HAIR));
  const most = Math.max(LONGEST_SECONDS, 4 * longest);
  let best = { length: first * longest, off: Infinity };
  for (let n = first; n === first || n * longest <= most; n++) {
    const length = n * longest;
    const off = Math.max(...periods.map((period) => Math.abs(fitting(length, period) - 1)));
    if (off < best.off - HAIR) best = { length, off };
    if (off <= NEAR_ENOUGH) break;
  }
  return best.length;
}

/** How many straight pieces a curve is made of, from one written step to the next. */
const piecesOf = (animation: SceneAnimation, property: string): number =>
  /bounce|elastic/.test(animation.easing)
    ? 32
    : animation.easing !== 'linear'
      ? 12
      : property === 'color' || property === 'emissive'
        ? 8
        : 1;

/** The moments at which the line of one property bends. */
function bends(animation: SceneAnimation, property: string, length: number): number[] {
  const { seconds, runs, delay, backAndForth } = animation;
  const pieces = piecesOf(animation, property);
  const parts = [0, 1];
  for (const track of animation.tracks) {
    if (track.property !== property) continue;
    track.keys.forEach(({ at }, i) => {
      const next = track.keys[i + 1]?.at ?? at;
      for (let j = 0; j < pieces; j++) parts.push(at + ((next - at) * j) / pieces);
    });
  }
  const forEver = runs === Infinity;
  const tempo = forEver ? fitting(length, roundTime(animation)) : 1;
  const [from, to] = forEver
    ? [Math.floor(-delay / seconds), Math.ceil((length * tempo - delay) / seconds)]
    : [0, Math.ceil(runs)];
  if ((to - from) * parts.length > MOST_MOMENTS) return evenly(length, MOST_MOMENTS);
  const found: number[] = [];
  for (let run = from; run < to; run++) {
    // From -1 on, which is an odd one too.
    const back = backAndForth && Math.abs(run) % 2 === 1;
    for (const part of parts) {
      const at = run + (back ? 1 - part : part);
      found.push((delay + Math.min(at, runs) * seconds) / tempo);
    }
  }
  return found;
}
const evenly = (length: number, pieces: number): number[] =>
  Array.from({ length: pieces + 1 }, (_, i) => (length * i) / pieces);

function motionBends(motion: SceneMotion, length: number): number[] {
  const round = ONCE_ROUND[motion.kind] / Math.abs(motion.speed);
  const pieces = motion.kind === 'spin' ? 1 : motion.kind === 'flicker' ? 240 : 24;
  return evenly(length, Math.min(MOST_MOMENTS, Math.round(length / round) * pieces));
}

const AXES = ['x', 'y', 'z'];
/** What the scene leaves out. A colour is white. */
const UNSAID: Partial<Record<ClipProperty, number[]>> = {
  opacity: [1],
  emissive: [0, 0, 0],
  emissiveIntensity: [1],
};
type Said = Map<ClipProperty, number[]>;

/** What moves the thing says at one moment of the clip. What it does not say is as the scene has it. */
function momentOf(
  { moves: { motion }, rest }: MovingThing<unknown>,
  playing: SceneAnimation[],
  length: number,
  time: number
): Said {
  const said: Said = new Map();
  for (const animation of playing) {
    const { delay, runs } = animation;
    let now;
    if (runs === Infinity) {
      // The clip goes round for ever, so it is as it will be when everything has begun.
      const round = roundTime(animation);
      const at = (((time * fitting(length, round) - delay) % round) + round) % round;
      now = sceneAnimationValues({ ...animation, delay: 0 }, at);
    } else now = sceneAnimationValues(animation, time);
    for (const [property, value] of now?.values ?? []) put(said, property, value, rest);
  }
  if (!motion) return said;
  const round = ONCE_ROUND[motion.kind] / Math.abs(motion.speed);
  const pose = sceneMotionPose(motion, time * motion.speed * fitting(length, round));
  const { kind } = motion;
  if (kind === 'spin') said.set('turn', [(pose.turnY * 180) / PI]);
  if (kind === 'sway') said.set('lean', [(pose.leanZ * 180) / PI]);
  if (pose.grow !== undefined)
    said.set(
      'scale',
      (said.get('scale') ?? rest.scale).map((n) => n * (1 + pose.grow!))
    );
  if (pose.dim !== undefined) said.set('dim', [1 - pose.dim]);
  if (kind === 'bounce' || kind === 'float' || kind === 'oscillate' || kind === 'sway') {
    const [x, y, z] = said.get('position') ?? rest.position;
    said.set('position', [x + pose.x, y + pose.y, z]);
  }
  return said;
}

function put(said: Said, property: string, value: AnimationValue, rest: Rest) {
  const [name, axis] = property.split('.') as [ClipProperty, string | undefined];
  if (name === 'color' || name === 'emissive') {
    said.set(name, lightNumbers(value) ?? [1, 1, 1]);
  } else if (axis) {
    const all = [...(said.get(name) ?? rest[name as 'position'])];
    all[AXES.indexOf(axis)] = value as number;
    said.set(name, all);
  } else said.set(name, [value].flat() as number[]);
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6 || 0;
const same = (a: number[], b: number[], by = 2e-6) => a.every((n, i) => Math.abs(n - b[i]) <= by);
const mix = (a: number[], b: number[], t: number) => a.map((n, i) => n + (b[i] - n) * t);

/** Takes out the moments that a straight line goes through anyway. */
function straightened({ times, values }: ClipTrack): ClipTrack {
  const kept = [0];
  for (let i = 1; i < times.length - 1; i++) {
    const last = kept[kept.length - 1];
    const goesThrough = (j: number) =>
      same(
        mix(values[last], values[i + 1], (times[j] - times[last]) / (times[i + 1] - times[last])),
        values[j],
        1e-5
      );
    // Those left out before it too, or a slow curve would be eaten away bit by bit.
    let straight = true;
    for (let j = i; j > last && straight; j--) straight = goesThrough(j);
    if (!straight) kept.push(i);
  }
  if (times.length > 1) kept.push(times.length - 1);
  return { times: kept.map((i) => times[i]), values: kept.map((i) => values[i]) };
}

function tracksOf(
  thing: MovingThing<unknown>,
  playing: SceneAnimation[],
  length: number
): ClipTracks {
  const { motion } = thing.moves;
  /** By the rounded time, but exact: a jump is seen only just before and just after it. */
  const moments = new Map<ClipProperty, Map<number, number>>();
  const add = (property: string, times: number[]) => {
    const name = property.split('.')[0] as ClipProperty;
    const all = moments.get(name) ?? new Map([0, length].map((time) => [round6(time), time]));
    for (const time of times)
      if (time > 0 && time < length && !all.has(round6(time))) all.set(round6(time), time);
    moments.set(name, all);
  };
  for (const animation of playing)
    for (const property of new Set(animation.tracks.map((track) => track.property)))
      add(property, bends(animation, property, length));
  if (motion) {
    const steps = motionBends(motion, length);
    for (const property of momentOf(thing, [], length, 0).keys()) add(property, steps);
  }

  const tracks: ClipTracks = {};
  for (const [property, times] of moments) {
    const at = (time: number) =>
      (
        momentOf(thing, playing, length, time).get(property) ??
        thing.rest[property] ??
        UNSAID[property] ?? [1, 1, 1]
      ).map(round6);
    const track: ClipTrack = { times: [], values: [] };
    const say = (time: number, value: number[]) => {
      track.times.push(round6(time));
      track.values.push(value);
    };
    for (const time of [...times.values()].sort((a, b) => a - b)) {
      const now = at(time + HAIR);
      const before = time > 0 ? at(time - HAIR) : now;
      // The last moment is the end of the round, and not the start of the next.
      if (time === length) say(time, before);
      else {
        const last = track.times[track.times.length - 1] ?? -Infinity;
        if (!same(before, now, 1e-4) && time - JUMP > last) say(time - JUMP, before);
        say(time, now);
      }
    }
    tracks[property] = straightened(track);
  }
  return tracks;
}

/** What a later one moves, an earlier one no longer does. */
function together(playing: SceneAnimation[]): SceneAnimation[] {
  const taken = new Set<string>();
  return [...playing]
    .reverse()
    .map((animation) => {
      const tracks = animation.tracks.filter(({ property }) => !taken.has(property));
      for (const { property } of tracks) taken.add(property);
      return { ...animation, tracks };
    })
    .filter(({ tracks }) => tracks.length)
    .reverse();
}

/** The clips of a scene: first what moves by itself, and then each thing that waits. */
export function sceneClips<T>(name: string, things: MovingThing<T>[]): SceneClip<T>[] {
  const clips: SceneClip<T>[] = [];
  const moving = things
    .map((thing) => ({
      thing,
      playing: together(thing.moves.animations.filter(({ starts }) => starts)),
    }))
    .filter(({ thing, playing }) => playing.length || thing.moves.motion);
  if (moving.length) {
    const all = moving.flatMap(({ playing }) => playing);
    const periods = [
      ...all.filter(({ runs }) => runs === Infinity).map(roundTime),
      ...moving.flatMap(({ thing: { moves } }) =>
        moves.motion ? [ONCE_ROUND[moves.motion.kind] / Math.abs(moves.motion.speed)] : []
      ),
    ];
    const end = Math.max(0, ...all.filter(({ runs }) => runs !== Infinity).map(endOf));
    const seconds = clipLength(periods, end);
    clips.push({
      name,
      seconds,
      things: moving.map(({ thing, playing }) => ({
        of: thing.of,
        tracks: tracksOf(thing, playing, seconds),
      })),
    });
  }
  for (const thing of things) {
    const alone = { ...thing, moves: { ...thing.moves, motion: null } };
    for (const animation of thing.moves.animations) {
      const forEver = animation.runs === Infinity;
      if (animation.starts || (forEver && thing.moves.still)) continue;
      const seconds = forEver ? roundTime(animation) : endOf(animation);
      let tracks = tracksOf(alone, [animation], seconds);
      if (thing.moves.still) tracks = mapTracks(tracks, atEnd);
      const own = /^@?(?:animated)?$/.test(animation.name) ? '' : `.${animation.name}`;
      clips.push({ name: thing.name + own, seconds, things: [{ of: thing.of, tracks }] });
    }
  }
  return clips;
}

const atEnd = ({ values }: ClipTrack): ClipTrack => ({
  times: [0],
  values: [values[values.length - 1]],
});
const mapTracks = (tracks: ClipTracks, make: (track: ClipTrack) => ClipTrack): ClipTracks =>
  Object.fromEntries(Object.entries(tracks).map(([property, track]) => [property, make(track)]));

function valueAt({ times, values }: ClipTrack, time: number): number[] {
  const next = times.findIndex((at) => at >= time);
  if (next === -1) return values[values.length - 1];
  if (next === 0 || times[next] === time) return values[next];
  return mix(
    values[next - 1],
    values[next],
    (time - times[next - 1]) / (times[next] - times[next - 1])
  );
}

/** Some tracks as one, for a file that keeps them in one place. What does not move is its numbers. */
export function joinTracks<P extends unknown[]>(
  parts: { [K in keyof P]: ClipTrack | number[] },
  make: (...values: { [K in keyof P]: number[] }) => number[]
): ClipTrack {
  const tracks = parts as (ClipTrack | number[])[];
  const times = [...new Set(tracks.flatMap((one) => (Array.isArray(one) ? [] : one.times)))].sort(
    (a, b) => a - b
  );
  return {
    times,
    values: times.map((time) =>
      make(
        ...(tracks.map((one) => (Array.isArray(one) ? one : valueAt(one, time))) as {
          [K in keyof P]: number[];
        })
      )
    ),
  };
}

/** A turn in degrees, about z, then y, then x (docs/guides/objects.md), as x, y, z and w. */
export function quaternionOf([a, b, c]: number[]): [number, number, number, number] {
  const [x, y, z] = [a, b, c].map((n) => (n * PI) / 360);
  const [cx, cy, cz] = [Math.cos(x), Math.cos(y), Math.cos(z)];
  const [sx, sy, sz] = [Math.sin(x), Math.sin(y), Math.sin(z)];
  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
}

/** In degrees, from one moment to the next. */
const LARGEST_TURN = 15;

/** The turn `inner`, and then `outer`. */
const turnedBy = ([a, b, c, d]: number[], [x, y, z, w]: number[]): number[] => [
  d * x + a * w + b * z - c * y,
  d * y - a * z + b * w + c * x,
  d * z + a * y - b * x + c * w,
  d * w - a * x - b * y - c * z,
];

/** Turns as a file holds them. Players take the short way round, so no step is a large one. */
export function turnTrack(
  ...parts: [ClipTrack | number[], ClipTrack | number[], ClipTrack | number[]]
): ClipTrack {
  const { times, values } = joinTracks(parts, (turn, about, lean) => [...turn, ...about, ...lean]);
  const track: ClipTrack = { times: [], values: [] };
  const say = (time: number, [x, y, z, about, lean]: number[]) => {
    let now = turnedBy(quaternionOf([0, about, 0]), quaternionOf([x, y, z]));
    now = turnedBy(quaternionOf([0, 0, lean]), now);
    const before = track.values[track.values.length - 1];
    // The same turn has two quaternions, and it has to be the one next to the last.
    if (before && now.reduce((sum, n, i) => sum + n * before[i], 0) < 0) now = now.map((n) => -n);
    track.times.push(time);
    track.values.push(now);
  };
  times.forEach((time, i) => {
    const next = values[i + 1];
    const far = next ? Math.max(...next.map((n, j) => Math.abs(n - values[i][j]))) : 0;
    // A jump is a jump.
    const steps = next && times[i + 1] - time > 0.0015 ? Math.ceil(far / LARGEST_TURN) || 1 : 1;
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      say(
        time + (t && (times[i + 1] - time) * t),
        values[i].map((n, k) => n + (t && (next[k] - n) * t))
      );
    }
  });
  return track;
}

/**
 * What a line of a clip changes. `turn` is x, y, z and w. `color` is red, green, blue and how much
 * is seen, and `seen` that alone, for a thing whose colour stays. `glow` is red, green, blue and how
 * strong. Colours are as a screen has them.
 */
export type EngineLine = 'position' | 'turn' | 'scale' | 'color' | 'seen' | 'glow';
export interface EngineClip {
  name: string;
  seconds: number;
  /** It plays from the start. If not, it waits until the project starts it. */
  starts: boolean;
  /** It goes round for ever. If not, the thing stays how it is at the end. */
  loops: boolean;
  lines: { what: EngineLine; track: ClipTrack }[];
}

/** What cannot be in two clips that play at once: each writes all of it. */
const WRITTEN_WITH: Partial<Record<ClipProperty, ClipProperty>> = {
  turn: 'rotation',
  lean: 'rotation',
  opacity: 'color',
  dim: 'color',
  emissiveIntensity: 'emissive',
};

/**
 * The clips of one thing for a game engine, which plays many at once. So here a thing has its own,
 * with no other thing's times to fit in, and what it does once has one apart from what goes on for
 * ever. Where both change the same about it, they are one clip, which goes round.
 */
export function engineClips(thing: MovingThing<unknown>): EngineClip[] {
  const { moves, name, rest } = thing;
  const { animations, motion } = moves;
  const starting = together(animations.filter(({ starts }) => starts));
  const [forEver, once] = [true, false].map((ever) =>
    starting.filter(({ runs }) => (runs === Infinity) === ever)
  );
  const clipOf = (some: SceneAnimation[], of: SceneMotion | null) =>
    sceneClips(name, [{ ...thing, moves: { ...moves, animations: some, motion: of } }]);
  const written = (clips: SceneClip<unknown>[]) =>
    clips.flatMap(({ things }) =>
      (Object.keys(things[0].tracks) as ClipProperty[]).map((one) => WRITTEN_WITH[one] ?? one)
    );
  const goesOn = clipOf(forEver, motion);
  const ends = clipOf(once, null);
  const apart = !written(goesOn).some((one) => written(ends).includes(one));
  const clip = (loops: boolean, starts: boolean) => (one: SceneClip<unknown>) => ({
    name: one.name,
    seconds: one.seconds,
    starts,
    loops,
    lines: linesOf(one.things[0].tracks, rest),
  });
  const waiting = animations.filter(({ starts }) => !starts);
  return [
    ...(apart
      ? [...goesOn.map(clip(true, true)), ...ends.map(clip(false, true))]
      : clipOf(starting, motion).map(clip(true, true))),
    ...waiting.flatMap((one) => clipOf([one], null).map(clip(one.runs === Infinity, false))),
  ].filter(({ lines }) => lines.length);
}

function linesOf(tracks: ClipTracks, rest: Rest): EngineClip['lines'] {
  const { position, rotation, turn, lean, scale, color, opacity, dim } = tracks;
  const { emissive, emissiveIntensity } = tracks;
  const lines: EngineClip['lines'] = [];
  const add = (what: EngineLine, track: ClipTrack | undefined) =>
    track && lines.push({ what, track });
  add('position', position);
  if (rotation || turn || lean)
    add('turn', turnTrack(rotation ?? rest.rotation, turn ?? [0], lean ?? [0]));
  add('scale', scale);
  const seen = [opacity ?? rest.opacity ?? [1], dim ?? [1]] as [number[], number[]];
  if (color)
    add(
      'color',
      joinTracks([color, ...seen], (rgb, [a], [b]) => [...rgb.map(screenNumber), a * b])
    );
  else if (opacity || dim)
    add(
      'seen',
      joinTracks(seen, ([a], [b]) => [a * b])
    );
  if (emissive || emissiveIntensity) {
    const glow: [ClipTrack | number[], ClipTrack | number[]] = [
      emissive ?? rest.emissive ?? [0, 0, 0],
      emissiveIntensity ?? rest.emissiveIntensity ?? [1],
    ];
    add(
      'glow',
      joinTracks(glow, (rgb, [strength]) => [...rgb.map(screenNumber), strength])
    );
  }
  return lines;
}

/** Can one see through the thing at some moment? An engine draws such things in another way. */
export const seenThrough = (clips: EngineClip[]): boolean =>
  clips.some(({ lines }) =>
    lines.some(
      ({ what, track: { values } }) =>
        (what === 'seen' || what === 'color') && values.some((value) => value[value.length - 1] < 1)
    )
  );

/** Does any of these clips change one of these? */
export const writes = (clips: EngineClip[], ...what: EngineLine[]): boolean =>
  clips.some(({ lines }) => lines.some((line) => what.includes(line.what)));

/** Does an animation place, turn or size the thing? A fall would then pull it two ways. */
export const placed = (clips: EngineClip[]): boolean => writes(clips, 'position', 'turn', 'scale');

/** How the scene has a thing, for `engineClips`. `size` is what the export gives it. */
export function restOf(properties: { key: string; value: unknown }[] | undefined, size: unknown) {
  const said = Object.fromEntries((properties ?? []).map(({ key, value }) => [key, value]));
  const look = (said.material && typeof said.material === 'object' ? said.material : {}) as Record<
    string,
    unknown
  >;
  const three = (value: unknown, unsaid: number): Three =>
    (Array.isArray(value) ? value : [value, value, value]).map((n) =>
      typeof n === 'number' ? n : unsaid
    ) as Three;
  const color = lightNumbers(said.color || look.color || look.baseColor);
  const emissive = lightNumbers(said.emissive ?? look.emissive);
  const one = (key: string) => {
    const value = said[key] ?? look[key];
    return typeof value === 'number' ? [value] : undefined;
  };
  const [opacity, emissiveIntensity] = [one('opacity'), one('emissiveIntensity')];
  return {
    position: three(said.position, 0),
    rotation: three(said.rotation, 0),
    scale: three(size, 1),
    ...(color && { color }),
    ...(emissive && { emissive }),
    ...(opacity && { opacity }),
    ...(emissiveIntensity && { emissiveIntensity }),
  } satisfies Rest;
}
