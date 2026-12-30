/**
 * SceneAnimation: what an `animation` written on an object means, in one place.
 *
 *   object "Lamp" {
 *     geometry: "sphere"
 *     animation "glow" {
 *       property: "emissiveIntensity"
 *       from: 0.2
 *       to: 1
 *       duration: 2000
 *       loop: infinite
 *     }
 *   }
 *
 * docs/guides/animations.md is the reader's version. The one-word motions (`animate: "spin"`) are in
 * SceneMotion.ts. Pure maths: safe in a browser.
 */
import { applyEasing } from '../runtime/easing';
import { readSceneMotion } from './SceneMotion';

export type AnimationValue = number | number[] | string;

export interface AnimationTrack {
  /** `position`, `rotation.y`, `scale`, `opacity`, `color`, `emissive` or `emissiveIntensity`. */
  property: string;
  /** In order. `at` is the part of one run, from 0 to 1. */
  keys: { at: number; value: AnimationValue }[];
}

export interface SceneAnimation {
  name: string;
  tracks: AnimationTrack[];
  /** How long one run takes, and how long it waits first. */
  seconds: number;
  delay: number;
  /** How many runs. Infinity goes on for ever. */
  runs: number;
  /** Every second run goes backwards. */
  backAndForth: boolean;
  easing: string;
  /** Plays by itself when the scene begins. One that does not waits until a step starts it. */
  starts: boolean;
}

type Words = Record<string, unknown>;
/** What the object says of itself: its own position, colour and so on. */
type Own = (property: string) => unknown;

const isWords = (value: unknown): value is Words =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const AXES = ['x', 'y', 'z'];
const PLACES = ['position', 'rotation', 'scale'];
const LOOKS = ['opacity', 'color', 'emissive', 'emissiveIntensity'];
/** At most this many flashes a second, whatever the scene says: more can bring on seizures. */
const MOST_FLASHES = 3;

/** `rotation_y`, `material.emissive_intensity`: the ways our scenes write one name. */
function plainName(written: unknown): string | null {
  if (typeof written !== 'string') return null;
  const name = written
    .trim()
    .replace(/^material\./, '')
    .replace(/_([xyz])$/, '.$1')
    .replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
  const [place, axis, more] = name.split('.');
  if (PLACES.includes(place) && !more && (axis === undefined || AXES.includes(axis))) return name;
  return LOOKS.includes(name) ? name : null;
}

/** A number under 50 is seconds, and from 50 on milliseconds. `"2s"` and `"500ms"` say which. */
function inSeconds(value: unknown): number | null {
  if (typeof value === 'string') {
    const said = /^\s*(\d*\.?\d+)\s*(ms|s)?\s*$/.exec(value);
    if (!said) return null;
    if (said[2]) return Number(said[1]) / (said[2] === 'ms' ? 1000 : 1);
    value = Number(said[1]);
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return value < 50 ? value : value / 1000;
}

/** `"${this.position[1] + 0.1}"`: a value of the object itself, with something added or taken off. */
const OF_ITSELF =
  /^\s*(?:\$\{)?\s*this\.(position|rotation|scale)(?:\[([0-2])\]|\.([xyz]))\s*(?:([+-])\s*(\d*\.?\d+))?\s*\}?\s*$/;

function readValue(value: unknown, own: Own): AnimationValue | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) {
    const read = value.map((item) => readValue(item, own));
    return read.length === 3 && read.every((item) => typeof item === 'number')
      ? (read as number[])
      : null;
  }
  if (typeof value !== 'string') return null;
  const itself = OF_ITSELF.exec(value);
  if (!itself) {
    return value.trim() !== '' && Number.isFinite(Number(value)) ? Number(value) : value;
  }
  const [, place, index, axis, sign, more] = itself;
  const at = index !== undefined ? Number(index) : AXES.indexOf(axis);
  const here = ownValue(`${place}.${AXES[at]}`, own);
  if (typeof here !== 'number') return null;
  return here + (sign === '-' ? -1 : 1) * Number(more ?? 0);
}

/** Where the object is before anything moves it. */
function ownValue(property: string, own: Own): AnimationValue | null {
  const [place, axis] = property.split('.');
  const said = own(place);
  if (!PLACES.includes(place)) {
    if (typeof said === 'number' || typeof said === 'string') return said;
    return place === 'opacity' ? 1 : place === 'emissiveIntensity' ? 0 : null;
  }
  const rest = place === 'scale' ? 1 : 0;
  const all = AXES.map((name, i) => {
    const part = Array.isArray(said)
      ? said[i]
      : isWords(said)
        ? said[name]
        : place === 'scale'
          ? said
          : rest;
    return typeof part === 'number' && Number.isFinite(part) ? part : rest;
  });
  return axis ? all[AXES.indexOf(axis)] : all;
}

/** One number for a size means the same on every side; for the rest a value must fit its property. */
function fits(property: string, value: AnimationValue | null): AnimationValue | null {
  if (value === null) return null;
  const [place, axis] = property.split('.');
  if (property === 'color' || property === 'emissive')
    return typeof value === 'string' ? value : null;
  if (PLACES.includes(place) && !axis) {
    if (place === 'scale' && typeof value === 'number') return [value, value, value];
    return Array.isArray(value) ? value : null;
  }
  return typeof value === 'number' ? value : null;
}

interface Steps {
  tracks: Map<string, { at: number; value: AnimationValue }[]>;
  /** The time of the last step, when the steps are written as times and not as parts. */
  seconds: number | null;
}

/** `0%: { … }`, `{ time: 300, value: 8 }`, `{ time: 1, position: [0, 1, 0] }` or `[0.3, 0.5]`. */
function readSteps(written: unknown, property: string | null, own: Own): Steps | null {
  const steps: { at: number; says: [string, unknown][] }[] = [];
  let parts = false;
  if (isWords(written)) {
    for (const [key, says] of Object.entries(written)) {
      const part =
        key === 'from' ? 0 : key === 'to' ? 100 : Number(/^([\d.]+)%$/.exec(key)?.[1] ?? NaN);
      if (Number.isNaN(part) || !isWords(says)) return null;
      steps.push({ at: part / 100, says: Object.entries(says) });
    }
    parts = true;
  } else if (Array.isArray(written)) {
    for (const step of written) {
      const pair = Array.isArray(step);
      const { time, t, at, value, ...rest } = (
        pair ? { t: step[0], value: step[1] } : step
      ) as Words;
      const when = time ?? t ?? at;
      if (typeof when !== 'number' || when < 0) return null;
      if (time === undefined) parts = true;
      steps.push({
        at: when,
        says: value !== undefined && property ? [[property, value]] : Object.entries(rest),
      });
    }
  }
  if (steps.length < 2) return null;
  steps.sort((a, b) => a.at - b.at);
  const last = steps[steps.length - 1].at;
  if (last <= 0) return null;
  parts &&= last <= 1;

  const tracks: Steps['tracks'] = new Map();
  for (const { at, says } of steps) {
    for (const [name, value] of says) {
      const known = plainName(name);
      const read = known && fits(known, readValue(value, own));
      if (!known || read === null) continue;
      const keys = tracks.get(known as string) ?? [];
      keys.push({ at: parts ? at : at / last, value: read as AnimationValue });
      tracks.set(known as string, keys);
    }
  }
  return { tracks, seconds: parts ? null : inSeconds(last) };
}

/** A turn that ends facing the way it began: a wheel goes round and round, it does not turn back. */
function wholeTurns({ property, keys }: AnimationTrack): boolean {
  if (!property.startsWith('rotation')) return false;
  const [from, to] = [keys[0].value, keys[keys.length - 1].value].map((value) => [value].flat());
  const by = to.map((angle, i) => Number(angle) - Number(from[i]));
  return by.some((angle) => angle !== 0) && by.every((angle) => angle % 360 === 0);
}

/** How often a look goes one way and back in one run. Half of it when only the next run comes back. */
function flashes({ property, keys }: AnimationTrack, backAndForth: boolean): number {
  if (!LOOKS.includes(property)) return 0;
  let ways = 0;
  let going = 0;
  for (let i = 1; i < keys.length; i++) {
    const [before, now] = [keys[i - 1].value, keys[i].value];
    // Colours have no up and down, so every change is a new way.
    const way =
      typeof now === 'number'
        ? Math.sign(now - (before as number))
        : now === before
          ? 0
          : -going || 1;
    if (way !== 0 && way !== going) ways++;
    if (way !== 0) going = way;
  }
  return backAndForth ? ways / 2 : Math.ceil(ways / 2);
}

/** How long one run takes, made longer where it would flash too fast. */
function safeSeconds(
  seconds: number,
  tracks: AnimationTrack[],
  runs: number,
  backAndForth: boolean
): number {
  const most = Math.max(...tracks.map((track) => flashes(track, backAndForth)));
  // One change, once, is no flashing.
  return runs > 1 || most > 1 ? Math.max(seconds, most / MOST_FLASHES) : seconds;
}

/** `autoplay` or `auto_play`, as it is written. */
const says = (written: unknown, yes: boolean): boolean =>
  isWords(written) && (written.autoplay === yes || written.auto_play === yes);

/** Something else says when it moves, or it is told not to start by itself. */
const waits = (written: Words): boolean =>
  says(written, false) ||
  Object.keys(written).some((word) =>
    /^(?:driver|driven_by_event|enabled_when|play_on_.+|trigger.*)$/.test(word)
  );

/** One written animation, or null when it moves nothing we know. */
export function readSceneAnimation(
  written: unknown,
  own: Own = () => undefined,
  name = ''
): SceneAnimation | null {
  if (!isWords(written)) return null;

  const property = plainName(written.property);
  let length = inSeconds(written.duration);
  const tracks: AnimationTrack[] = [];
  const stepped = written.keyframes !== undefined;
  if (stepped) {
    const steps = readSteps(written.keyframes, property, own);
    if (!steps) return null;
    length ??= steps.seconds;
    for (const [known, keys] of steps.tracks) {
      if (keys.length > 1) tracks.push({ property: known, keys });
    }
  } else if (property) {
    const start = written.from ?? written.start;
    const from = fits(
      property,
      start === undefined ? ownValue(property, own) : readValue(start, own)
    );
    const to = fits(property, readValue(written.to ?? written.end, own));
    if (from !== null && to !== null) {
      tracks.push({
        property,
        keys: [
          { at: 0, value: from },
          { at: 1, value: to },
        ],
      });
    }
  }
  if (tracks.length === 0) return null;

  const { loop, speed } = written;
  const runs =
    loop === true || (typeof loop === 'string' && /^infinit[ey]$/i.test(loop))
      ? Infinity
      : typeof loop === 'number' && loop > 0
        ? loop
        : 1;
  // Steps say the whole way there and back. From one end to the other says one way.
  const back =
    typeof written.yoyo === 'boolean'
      ? written.yoyo
      : typeof written.direction === 'string'
        ? written.direction === 'alternate'
        : null;
  const backAndForth = runs > 1 && (back ?? (!stepped && !tracks.some(wholeTurns)));

  let seconds = length || 1;
  if (typeof speed === 'number' && speed > 0) seconds /= speed;
  return {
    name,
    tracks,
    seconds: safeSeconds(seconds, tracks, runs, backAndForth),
    delay: inSeconds(written.delay) ?? 0,
    runs,
    backAndForth,
    easing: typeof written.easing === 'string' ? written.easing : 'linear',
    starts: !waits(written),
  };
}

interface Written {
  properties?: unknown;
  directives?: unknown;
  traits?: unknown;
}
const listOf = (value: unknown): Words[] => (Array.isArray(value) ? value.filter(isWords) : []);

/**
 * Every animation an object has. It has those of its template too, and one of its own with the same
 * name takes the template's place. With `auto_play: "idle"` only that one starts by itself. Without
 * it those that loop do, and those with no name. One with a name that plays once ("open", "jump")
 * waits, unless it says `autoplay: true`.
 */
export function readSceneAnimations(
  object: Written,
  template?: Written | null,
  onSkipped?: (name: string) => void
): SceneAnimation[] {
  const both = [template ?? {}, object];
  const said = new Map(
    both.flatMap((one) => listOf(one.properties)).map(({ key, value }) => [key, value])
  );
  const own: Own = (property) => said.get(property);
  const traits = both.flatMap((one) => listOf(one.traits));
  const still = traits.some(({ name }) => name === 'motion_reduced');

  const written = new Map<string, unknown>();
  for (const one of both) {
    for (const { type, name, body } of listOf(one.directives)) {
      if (type === 'animation') written.set(String(name), body);
    }
    for (const { key, value } of listOf(one.properties)) {
      if (key === 'animation' && isWords(value)) written.set('', value);
    }
    for (const { name, config } of listOf(one.traits)) {
      if (name === 'animated' && isWords(config) && 'property' in config)
        written.set('@animated', config);
    }
  }

  const controls = traits.filter(({ name }) => name === 'animated').map(({ config }) => config);
  const control = Object.assign({}, ...controls.filter(isWords)) as Words;
  const only = own('auto_play') ?? control.auto_play;
  // On a trait that moves nothing itself, `speed` is how fast the others go.
  const ofAll = 'property' in control || animatedWord(control) ? 1 : Number(control.speed ?? 1);
  const found: SceneAnimation[] = [];
  for (const [name, body] of written) {
    const animation = readSceneAnimation(body, own, name);
    if (animation) {
      const { tracks, runs, backAndForth } = animation;
      const seconds = animation.seconds / (ofAll > 0 ? ofAll : 1);
      const byItself =
        typeof only === 'string'
          ? name === only
          : runs > 1 || name === '' || name === '@animated' || says(body, true);
      found.push({
        ...animation,
        seconds: safeSeconds(seconds, tracks, runs, backAndForth),
        starts: !still && animation.starts && byItself,
      });
    } else if (isWords(body) && !waits(body) && ('property' in body || 'keyframes' in body)) {
      onSkipped?.(name);
    }
  }
  return found;
}

/**
 * `@animated(animation: "pulse", speed: 1.5)`: one of the words of `animate`, written on the trait. As
 * the words `animate` has, or null. The object's own `animate` comes first.
 */
export function animatedWord(config: unknown): Words | null {
  if (!isWords(config) || Object.keys(config).some((word) => /^(?:trigger|driven_by)/.test(word)))
    return null;
  const words = {
    animate: config.animation ?? config.type,
    animSpeed: config.speed,
    animAmplitude: config.amplitude,
  };
  return readSceneMotion(words) ? words : null;
}

/** Does a thing of this kind (`mesh`, `Text`, `group`) have what the animation changes? */
export function canAnimate(kind: string, property: string): boolean {
  if (kind === 'mesh') return true;
  const place = movesPlace(property);
  if (kind === 'Text') return place || property === 'color' || property === 'opacity';
  return kind === 'group' && place;
}

/** Is this where a thing is, how it is turned or how big it is, and not how it looks? */
export const movesPlace = (property: string): boolean => PLACES.includes(property.split('.')[0]);

/** No more animations than this are taken from one thing of a scene that came as data. */
const MOST_ANIMATIONS = 50;
const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * The animations of a scene that came as data: from a page, a file or a stranger. What is not one is
 * left out, and nothing may flash faster than it may in a scene read here. As text there is no
 * Infinity: `runs` is null there.
 */
export function checkSceneAnimations(given: unknown): SceneAnimation[] {
  return listOf(given)
    .slice(0, MOST_ANIMATIONS)
    .flatMap((one) => {
      const tracks = listOf(one.tracks).flatMap(({ property, keys }): AnimationTrack[] => {
        const known = plainName(property);
        if (!known) return [];
        const kept = listOf(keys).flatMap(({ at, value }) => {
          const read = fits(known, value as AnimationValue);
          const whole = [read].flat().every((n) => typeof n === 'string' || isNumber(n));
          const three = !Array.isArray(read) || read.length === 3;
          return read !== null && whole && three && isNumber(at) && at >= 0 && at <= 1
            ? [{ at, value: read }]
            : [];
        });
        kept.sort((a, b) => a.at - b.at);
        return kept.length > 1 ? [{ property: known, keys: kept }] : [];
      });
      const { name, seconds, delay, runs, backAndForth, easing, starts } = one;
      const times = runs === null || runs === Infinity ? Infinity : runs;
      if (!tracks.length || !isNumber(seconds) || seconds <= 0) return [];
      if (typeof times !== 'number' || !(times > 0)) return [];
      const back = backAndForth === true;
      return [
        {
          name: String(name ?? ''),
          tracks,
          seconds: safeSeconds(seconds, tracks, times, back),
          delay: isNumber(delay) ? Math.max(delay, 0) : 0,
          runs: times,
          backAndForth: back,
          easing: typeof easing === 'string' ? easing : 'linear',
          starts: starts === true,
        },
      ];
    });
}

const half = Math.PI / 2;
/** Each curve as it starts slowly. The other ways round are made from it. */
const STARTS: Record<string, (t: number) => number> = {
  quad: (t) => t * t,
  cubic: (t) => t ** 3,
  sine: (t) => 1 - Math.cos(t * half),
  back: (t) => 2.70158 * t ** 3 - 1.70158 * t * t,
  bounce: (t) => 1 - applyEasing(1 - t, 'bounce'),
  elastic: (t) =>
    t <= 0 || t >= 1 ? t : -(2 ** (10 * t - 10)) * Math.sin((t * 10 - 10.75) * ((2 * Math.PI) / 3)),
};

/** `easeInOutSine`, `ease-in-out-sine` and `ease_in_out_sine` are one name. */
export function easeAnimation(t: number, written: string): number {
  const name = written.toLowerCase().replace(/[-_\s]/g, '');
  if (name === 'ease') return easeAnimation(t, 'easeinout');
  // `sine` alone starts and ends slowly, and `sine_in_out` is `easeInOutSine`.
  const curve = /^(quad|cubic|sine|back)(inout|in|out)?$/.exec(name);
  if (curve) return easeAnimation(t, `ease${curve[2] ?? 'inout'}${curve[1]}`);
  const said = /^ease(inout|in|out)(\w*)$/.exec(name);
  if (!said) return applyEasing(t, name);
  const start = STARTS[said[2] || 'quad'];
  if (!start) return t;
  if (said[1] === 'in') return start(t);
  if (said[1] === 'out') return 1 - start(1 - t);
  return t < 0.5 ? start(2 * t) / 2 : 1 - start(2 - 2 * t) / 2;
}

const HEX = /^#([\da-f]{6}|[\da-f]{3})$/i;
function mixColors(from: string, to: string, t: number): string {
  const [a, b] = [from, to].map((color) => {
    const digits = HEX.exec(color)?.[1];
    if (!digits) return null;
    const six = digits.length === 3 ? digits.replace(/./g, '$&$&') : digits;
    return [0, 2, 4].map((i) => parseInt(six.slice(i, i + 2), 16));
  });
  // A colour by its name has no numbers here: it changes when the step is over.
  if (!a || !b) return t >= 1 ? to : from;
  const byte = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${a.map((n, i) => byte(n + (b[i] - n) * t)).join('')}`;
}

function between(from: AnimationValue, to: AnimationValue, t: number): AnimationValue {
  if (typeof from === 'number') return from + ((to as number) - from) * t;
  if (typeof from === 'string') return mixColors(from, to as string, t);
  return from.map((n, i) => n + ((to as number[])[i] - n) * t);
}

/** Every property an animation sets, `time` seconds after the scene began. Null while it waits. */
export function sceneAnimationValues(
  animation: SceneAnimation,
  time: number
): { values: [property: string, value: AnimationValue][]; over: boolean } | null {
  const since = time - animation.delay;
  if (since < 0) return null;
  const run = Math.min(since / animation.seconds, animation.runs);
  const over = run >= animation.runs;
  // The end of the last run is the end, not the start of a next one.
  const whole = over ? Math.ceil(run) - 1 : Math.floor(run);
  const part = run - whole;
  const at = animation.backAndForth && whole % 2 === 1 ? 1 - part : part;
  return {
    over,
    values: animation.tracks.map(({ property, keys }) => {
      const next = keys.findIndex((key) => key.at > at);
      if (next === 0) return [property, keys[0].value];
      if (next === -1) return [property, keys[keys.length - 1].value];
      const [a, b] = [keys[next - 1], keys[next]];
      const t = easeAnimation((at - a.at) / (b.at - a.at), animation.easing);
      return [property, between(a.value, b.value, t)];
    }),
  };
}
