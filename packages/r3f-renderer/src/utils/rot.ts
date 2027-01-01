/**
 * How fruit rots and dries out. It shares with melting that a count is kept of how much is left. What moves
 * each count is its own (docs/proposals/decay.md):
 *
 *   warmth     how long the fruit waits before it rots, how fast its spot then spreads, and how fast its own
 *              enzymes cut the glue between its cells, which makes it soft. An apple first waits for its own gas
 *              Where its cells are broken, what is in them meets air and goes brown (oxidation), faster when warm
 *   humidity   how fast water goes out through the skin. It does nothing to the rot until the fruit is so dry
 *              that its water is held too fast by what is dissolved in it. Then the rot stops where it is
 *
 * No two are alike. What each has of its own is drawn from its name and never from chance, so a bowl is the
 * same whenever it is opened, and one more apple changes no other.
 */
import { BufferGeometry, Vector3, Vector4, type IUniform, type Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import { fullAt, heldAt, WALLS } from './damp';
import { FLESH } from './seeds';
import { heartOf } from './skins';
import { WORN, wornOf } from './worn';

/**
 * As the compiler sends it, from its table of materials (core's material-registry.ts). A pair is a middle one,
 * and how many times more or less two in three stay within.
 */
export interface Rots {
  waits: readonly [number, number];
  spreads: readonly [number, number];
  between: readonly [number, number, number];
  freezes: number;
  skin: readonly [number, number];
  water: number;
  wrinkles?: readonly [number, number];
  softens?: readonly [number, number];
  gas?: { starts: readonly [number, number]; warmer: number; leaves: number };
  browns?: readonly [number, number];
  bruises?: number;
  dissolved: number;
  needs: number;
  moulds?: readonly number[];
  catches?: number;
  bare?: boolean;
  damper?: number;
  eats?: readonly [number, number];
}

/** What one has of its own. */
export interface Own {
  waits: number;
  spreads: number;
  /** Through each square metre. */
  skin: number;
  wrinkles: number;
  softens: number;
  /** Seconds at 20 °C until its own gas takes hold, if it makes any. */
  starts?: number;
  /** The gas inside it, in millionths of the air there. */
  gas?: number;
  /** Without one it shows no browning. */
  browns?: number;
  /** Without one no rot goes through it. */
  eats?: number;
  /** Which way its spot is from its middle, if it has no cut. */
  way: Vector3;
  /** Which rot it gets, and it is only a look: 0 is firm and brown, 1 blue mould, 2 grey mould, on an orange 3 green and 4 blue, on bread 5, in many spots, and on wood and paper 6. */
  mould: number;
  /** From 0 to 1: the less, the sooner it takes over the rot of one it touches. */
  touched: number;
  /** Where in the pattern its folds and patches are cut from, so that no two have the same. */
  pattern: number;
}

export interface Rotting extends Own {
  /** How much of its waiting is over, 0 to 1. A cut one does not wait, or not as long. */
  waited: number;
  /** How far the rot has gone from where it began, in metres. */
  spot: number;
  /** The share of its first weight that has dried out of it. */
  dried: number;
  /** How much of the glue between its cells is not cut, 1 to 0. */
  glue: number;
  /** The share of its weight that rot has eaten, where it goes through. */
  eaten?: number;
  /** Where threads of the fungus came into it from something else, and how far they have got (threads.ts). */
  reached?: { from: Vector3; far: number };
  /** How brown its open side is, 0 to 1. */
  brown?: number;
  /** The gas of other fruit round it, in millionths of the air. */
  near?: number;
  /** Where it was hit, from its middle and in its own numbers, how far round that it is broken in metres, and how brown there. */
  bruises?: { at: Vector3; wide: number; brown: number }[];
}

/** Numbers from 0 to 1 that are always the same for the same name. */
export function drawnFrom(name: string): () => number {
  let at = 2166136261;
  for (let i = 0; i < name.length; i++) at = Math.imul(at ^ name.charCodeAt(i), 16777619);
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let n = Math.imul(at ^ (at >>> 15), 1 | at);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * The gas in an apple, in millionths of the air in it: when picked, when it takes hold, and at its most. It makes
 * more of what makes it, so it is next to nothing for days and then everywhere.
 */
const GAS = { fresh: 0.05, half: 1, most: 200 };
/** How fast its glue is cut without any gas, next to with plenty. The little in a fresh one adds as much again. */
const WITHOUT = 1 / 30;

/** How much gas that one sends out, next to the most. */
export const gasShare = (gas: number): number => gas / GAS.most;

/** Make gas for `works` seconds at 20 °C. It gives back how strongly the gas pulled meanwhile, 0 to 1. */
function gasOn(one: Rotting, works: number): number {
  const { half, most, fresh } = GAS;
  const grows = (Math.log(half / fresh) / one.starts!) * works;
  const few = most / one.gas! - 1;
  one.gas = most / (1 + few * Math.exp(-grows));
  if (grows < 1e-9) return one.gas / (one.gas + half);
  const all = most + half;
  return (most / all) * (1 + Math.log((all + half * few * Math.exp(-grows)) / (all + half * few)) / grows);
}

export function ownOf(name: string, { waits, spreads, skin, wrinkles = [Infinity, 1], softens = [Infinity, 1], gas, browns, eats, moulds = [0.63, 0.91] }: Rots): Own {
  // Each thing is drawn from a name of its own, so that one more thing to draw changes none of the others.
  const share = (what: string) => drawnFrom(`${name}/${what}`)();
  // Most are near the middle one, and few are far from it. None is further than two in a hundred are.
  const from = (what: string, [middle, apart]: readonly [number, number]) =>
    middle * apart ** Math.min(Math.max(Math.sqrt(-2 * Math.log(1 - share(what))) * Math.cos(2 * Math.PI * share(`${what} 2`)), -2.3), 2.3);
  // Rot gets in at the stem, at the other end, or anywhere. How often each is a guess.
  const [end, up, round, kind] = [share('end'), share('up'), share('round') * 2 * Math.PI, share('mould')];
  const height = end < 0.35 ? 0.9 + 0.1 * up : end < 0.6 ? -0.9 - 0.1 * up : up * 1.8 - 0.9;
  const out = Math.sqrt(1 - height * height);
  return {
    waits: from('waits', waits), spreads: from('spreads', spreads), skin: from('skin', skin), wrinkles: from('wrinkles', wrinkles), softens: from('softens', softens),
    ...(gas && { starts: from('starts', gas.starts), gas: GAS.fresh }),
    ...(browns && { browns: from('browns', browns) }),
    ...(eats && { eats: from('eats', eats) }),
    way: new Vector3(out * Math.cos(round), height, out * Math.sin(round)),
    mould: moulds.filter((upTo) => kind >= upTo).length, // of a hundred apples lost in store: 62, 27 and 9
    touched: share('touched'),
    pattern: share('pattern') * 50,
  };
}

/** Whether that kind of fruit can get that rot. */
export const gets = (mould: number, { moulds = [0.63, 0.91] }: Rots): boolean => mould <= moulds.length && (moulds[mould] ?? 1) > (moulds[mould - 1] ?? 0);

/**
 * How many times as fast its waiting goes with that much gas of other fruit round it. Of 23 kinds that do not ripen by
 * it, each kept as much shorter for each ten times more: on average 1.6 times as long at 0.005 as at 0.1. No more is
 * counted than at 1, though it was measured to 10. How an apple keeps was measured among apples, so that has it already.
 */
export const hurriedBy = (near: number, { gas, bare }: Rots): number => (gas || bare ? 1 : 1 / (1 - 0.288 * Math.log10(Math.min(Math.max(near, 0.005), 1) / 0.005)));

/** How long a cut one waits: not at all, or until what fell in the cut takes hold. One that keeps well holds that off longer too. */
export const waitsCut = (own: Own, { waits, catches = 0 }: Rots): number => (catches * own.waits) / waits[0];

/** How fast its spot spreads when it is that warm, next to its fastest. */
export function spreadAt(degrees: number, [none, best, stops]: Rots['between']): number {
  if (degrees <= none || degrees >= stops) return 0;
  return degrees < best ? ((degrees - none) / (best - none)) ** 2 : (stops - degrees) / (stops - best);
}

/** The share of its waiting that is over in a second at that warmth. */
export const waitsAt = (degrees: number, { between, freezes }: Rots, own: Own) =>
  degrees <= freezes || degrees >= between[2] ? 0 : 2 ** ((degrees - 20) / 10) / own.waits;

/** How fast its own enzymes work at that warmth, next to 20 °C. Warmer than 40 °C is no faster. */
export const worksAt = (degrees: number, { freezes }: Rots, warmer = 2) => (degrees <= freezes ? 0 : warmer ** ((Math.min(degrees, 40) - 20) / 10));

/** Under whole skin little air gets to it: hours pass before a bruise shows, and a cut side is brown by then. */
const UNDER_SKIN = 1 / 4;
export const MOST_BRUISES = 4;

/** It was hit there, `radius` being its size: what breaks is a cap of it, and more of it when it is soft. Of too many the smallest is forgotten. */
export function bruise(one: Rotting, { bruises }: Rots, at: Vector3, joules: number, radius: number): void {
  if (!bruises || !one.glue) return;
  const broken = (bruises * joules) / one.glue;
  const wide = Math.min(radius, ((4 * radius * broken) / Math.PI) ** 0.25);
  one.bruises = [...(one.bruises ?? []), { at, wide, brown: 0 }].sort((a, b) => b.wide - a.wide).slice(0, MOST_BRUISES);
}

/** How free its water is, 1 for pure water: the share of its molecules, in the juice that is left, that are water. */
export function freeOf(dried: number, { water, dissolved }: Rots): number {
  const left = water - dried;
  return left / (left + dissolved * water);
}

/**
 * Move on by `time` seconds in which it is that warm. `skin` is how many square metres it has for each kilogram, and
 * `across` how wide it is. However it is cut into steps, the same comes out, but for how much of its skin is rotten:
 * that is as it was when the step began. `soak` is of what is wet: how wet its side is next to a pool, and how many
 * kilograms of water each of its own has.
 */
export function rotOn(one: Rotting, rots: Rots, time: number, degrees: number, air: { temperature: number; humidity?: number }, skin: number, across = Infinity, soak = { damp: 0, water: 0 }): void {
  const { water, dissolved, needs } = rots;
  const wet = !water ? time : dryOn(one, rots, time, degrees, air, skin * (rots.bare ? 1 : leakier(one, across)), water - (dissolved * water * needs) / (1 - needs));
  // Enzymes need water that is free as well. That they stop where mould does is a guess.
  const works = worksAt(degrees, rots) * wet;
  // How damp the side is that mould lives on. Skin keeps it wet. With none it is as damp as the air, or if it is wet inside
  // between the two. That it is halfway is a guess.
  const dry = (air.humidity ?? (water ? 100 : 0)) / 100;
  // With water standing in it mould lives between its pages and in its cracks, whatever its side is like: a guess.
  const stands = soak.water > WALLS;
  const round = stands ? 1 : dry + (1 - dry) * soak.damp;
  const side = !rots.bare ? 1 : water ? (freeOf(one.dried, rots) + round) / 2 : round;
  const [grows, sooner] = [side < needs ? 0 : wet, side ** (rots.damper ?? 0) * (stands ? STANDS : 1)];
  // There is never less in it than round it.
  if (one.gas) one.gas = Math.max(one.gas, one.near ?? 0);
  const pull = one.starts ? WITHOUT + (1 - WITHOUT) * gasOn(one, works) : 1;
  const leaves = Math.min(one.glue, rots.gas?.leaves ?? 0);
  one.glue = leaves + (one.glue - leaves) * 0.5 ** ((worksAt(degrees, rots, rots.gas?.warmer) * wet * pull) / one.softens);
  if (one.browns) {
    const browner = (brown: number, share: number) => 1 - (1 - brown) * 0.5 ** ((share * works) / one.browns!);
    if (one.brown !== undefined) one.brown = browner(one.brown, 1);
    for (const hurt of one.bruises ?? []) hurt.brown = browner(hurt.brown, UNDER_SKIN);
  }
  const each = waitsAt(degrees, rots, one) * hurriedBy(one.near ?? 0, rots) * sooner;
  const left = one.waited < 1 ? (each ? Math.max(0, grows - (1 - one.waited) / each) : 0) : grows;
  one.waited = Math.min(1, one.waited + each * grows);
  one.spot += one.spreads * spreadAt(degrees, rots.between) * left * sooner;
  // What eats wood through takes hold as mould does, and only where the walls of its cells are full of water. Threads
  // that came in from elsewhere do not wait, and live in wood a little drier.
  if (one.eats && soak.water + heldAt(air.humidity ?? 0) > (one.reached ? LIVES : WALLS)) one.eaten = Math.min(MOST_EATEN, (one.eaten ?? 0) + one.eats * eatsAt(degrees) * (one.reached ? time : left));
}

/** How many times as soon mould comes where water stands on it: wet paper has it after two or three days. */
const STANDS = 2.1;
/** The water, for each of its own weight, that wood has to hold for a fungus to live on in it. */
const LIVES = 0.25;
/** Brown rot leaves what makes wood brown, and that is a third of it. */
export const MOST_EATEN = 0.65;
/** How fast brown rot eats at that warmth, next to 20 °C: by the slope for each degree that was measured on pine. It lives to 40 °C. */
export const eatsAt = (degrees: number) => (degrees <= 0 || degrees >= 40 ? 0 : ((2.1 + 0.14 * Math.min(degrees, 30)) / 4.9) * Math.min(1, (40 - degrees) / 10));

/** Rot opens the skin. Then it lets through what a strawberry's does when that is scraped open, whatever it is of: kg/m² s Pa at 20 °C. */
const OPEN = 2.6 * 1.7e-9;
/** How many times as much its skin lets through as when all of it was sound: a cap of a ball is as much of it as its width squared. */
export function leakier({ spot, skin }: Pick<Rotting, 'spot' | 'skin'>, across: number): number {
  return 1 + (Math.max(1, OPEN / skin) - 1) * Math.min(1, spot / across) ** 2;
}

/** The water that leaves it in that time. It gives back how much of the time less than `enough` had dried out of it. */
function dryOn(one: Rotting, { water, dissolved }: Rots, time: number, degrees: number, air: { temperature: number; humidity?: number }, skin: number, enough: number): number {
  const wet = one.dried < enough ? time : 0;
  if (air.humidity === undefined) return wet;
  const outside = (air.humidity / 100) * fullAt(Math.min(air.temperature, 100));
  const pascals = fullAt(Math.min(degrees, 100)) - outside;
  // It dries until the air holds as much as its juice gives off, and takes no water in: skin lets next to none through that way.
  const most = water - (dissolved * water * outside) / pascals;
  if (pascals <= 0 || most <= one.dried) return wet;
  // Skin lets twice as much through for each 20 °C warmer.
  const goes = one.skin * skin * 2 ** ((degrees - 20) / 20) * pascals;
  const before = most - one.dried;
  one.dried = most - before * Math.exp((-goes * time) / water);
  return most > enough ? Math.min(wet, Math.max(0, (Math.log(before / (most - enough)) * water) / goes)) : wet;
}

/** Of a ball that wide, how much is further than `spot` from a place on its skin. */
export function soundOf(radius: number, spot: number): number {
  const far = Math.min(Math.max(spot / (2 * radius), 0), 1);
  return 1 - 4 * far ** 3 + 3 * far ** 4;
}

/** Where the rot begins, from the middle of the thing's own numbers: on the skin its own way, or in its cut. */
export function beginsAt({ geometry, scale }: Mesh, way: Vector3, cut?: readonly number[]): Vector3 {
  const at = geometry.getAttribute('position');
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const [middle, one, best] = [geometry.boundingBox!.getCenter(new Vector3()), new Vector3(), new Vector3()];
  const aim = cut && new Vector3().fromArray(cut).divide(scale);
  let most = -Infinity;
  for (let i = 0; i < at.count; i++) {
    one.fromBufferAttribute(at, i);
    const near = aim ? -one.clone().sub(aim).multiply(scale).length() : one.clone().sub(middle).normalize().dot(way);
    if (near > most) (best.copy(one), (most = near));
  }
  return best;
}

interface Told {
  rotFrom: IUniform<Vector3>;
  rotWide: IUniform<Vector3>;
  rotDown: IUniform<Vector3>;
  rotAcross: IUniform<number>;
  /** How far the spot goes, how soft it is, how dry, and how folded. The last three from 0 to 1. */
  rotSpot: IUniform<number>;
  /** Half of how big it is each way. */
  rotAbout: IUniform<Vector3>;
  rotSoft: IUniform<number>;
  rotDry: IUniform<number>;
  rotFolds: IUniform<number>;
  rotMould: IUniform<number>;
  rotPattern: IUniform<number>;
  /** How much of it rot has eaten, 0 to 1 for the most it can. */
  rotEaten: IUniform<number>;
  /** From where, and how far round that. */
  rotReach: IUniform<Vector4>;
  /** The middle of the tree it was sawn from, how far that is, and which way it is long. */
  rotHeart: IUniform<Vector4>;
  wornBy: IUniform<number>;
  /** How brown its open side is, less than 0 when none shows. Then each bruise: where, how wide, and how brown. */
  rotBrown: IUniform<number>;
  rotHurt: IUniform<Vector4[]>;
  rotHurts: IUniform<Vector4>;
}
interface Look {
  told: Told;
  before: Pick<MeshPhysicalMaterial, 'onBeforeCompile' | 'customProgramCacheKey'>;
}

const NUMBERS = /* glsl */ `
uniform vec3 rotFrom; uniform vec3 rotWide; uniform vec3 rotDown; uniform vec3 rotAbout;
uniform float rotAcross; uniform float rotSpot; uniform float rotSoft; uniform float rotDry; uniform float rotFolds; uniform float rotMould; uniform float rotPattern; uniform float rotEaten; uniform vec4 rotReach; uniform vec4 rotHeart;
uniform float rotBrown; uniform vec4 rotHurt[4]; uniform vec4 rotHurts;
varying vec3 vRotAt; varying float vFlesh; varying float vRotWorn;
`;
/** Soft, it sags onto what it stands on and gets wider there. Over the oldest of the rot it sinks in. */
const SAGS = /* glsl */ `
#include <begin_vertex>
{
  vRotAt = (position + broke) * rotWide;
  vFlesh = flesh;
  float high = 0.5 * rotAcross - dot(vRotAt, rotDown);
  vec3 to = vRotAt + rotDown * high * 0.22 * rotSoft;
  to += (vRotAt - rotDown * dot(vRotAt, rotDown)) * 0.1 * rotSoft * (1.0 - min(1.0, high / rotAcross));
  to *= 1.0 - 0.07 * rotSoft * smoothstep(0.0, 0.5 * rotAcross, rotSpot - distance(vRotAt, rotFrom)) * (1.0 - smoothstep(0.0, 0.35 * rotAcross, distance(vRotAt, rotFrom)));
  // Where the fungus has not come nothing has crumbled.
  vRotWorn = wornBy * smoothstep(0.0, 0.05, rotReach.w - distance(vRotAt, rotReach.xyz));
  transformed = to / rotWide - broke + worn * vRotWorn;
  vRotWorn *= length(worn * rotWide);
}
`;
const HEAD = /* glsl */ `
${NUMBERS}
float rotDice(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
// The eight corners round it by rotDice, worked out four at a time.
float rotNoise(vec3 p) {
  p += rotPattern * vec3(1.0, 1.37, 0.73);
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec3 a = fract(i * 0.3183099 + 0.1) * 17.0, b = fract((i + 1.0) * 0.3183099 + 0.1) * 17.0;
  vec4 x = vec4(a.x, b.x, a.x, b.x), y = vec4(a.y, a.y, b.y, b.y), xy = x * y, sum = x + y;
  vec4 four = mix(fract(xy * a.z * (sum + a.z)), fract(xy * b.z * (sum + b.z)), f.z);
  vec2 two = mix(four.xz, four.yw, f.x);
  return mix(two.x, two.y, f.y);
}
// Rounded folds with narrow creases between them, from the top down, as skin goes when it is slack.
float rotPuff(float n) { n = min(1.0, abs(2.0 * n - 1.0) * 1.5); return 1.0 - n * n; }
// A dot asks for these more than once, and each is worked out one time.
float rotFoldIs = -1.0, rotGoneIs = -1.0, rotFurIs = -1.0, rotSpeckIs = -1.0;
float rotFold() {
  if (rotFolds <= 0.0 || rotFoldIs >= 0.0) return abs(rotFoldIs);
  vec3 q = vRotAt / max(rotAcross, 1e-6);
  q.xz += 0.12 * rotNoise(q * 4.0 + 9.0);
  return rotFoldIs = 0.62 * rotPuff(rotNoise(q * vec3(9.0, 1.8, 9.0) + 20.0)) + 0.38 * rotPuff(rotNoise(q * vec3(18.0, 3.4, 18.0) + 24.0));
}
/** How far it is eaten there, in patches. It is seen when a tenth of its weight is gone, and all of it is brown at a half. */
float rotGone() {
  if (rotEaten <= 0.0) return 0.0;
  if (rotGoneIs < 0.0) rotGoneIs = clamp(2.2 * rotEaten - 0.45 * rotNoise(vRotAt * 14.0), 0.0, 1.0) * smoothstep(0.0, 0.05, rotReach.w - distance(vRotAt, rotReach.xyz));
  return rotGoneIs;
}
float rotSpeck() { return rotSpeckIs < 0.0 ? rotSpeckIs = rotNoise(vRotAt / rotAcross * 90.0) : rotSpeckIs; }
float rotNear = -1.0;
float rotOff() {
  if (rotNear >= 0.0) return rotNear;
  rotNear = distance(vRotAt, rotFrom);
  // On bread more spots come after the first, each a little later.
  if (rotMould > 4.5) for (int i = 1; i < 9; i++) {
    vec3 by = vec3(float(i) * 7.1, rotPattern, float(i) * 3.3);
    vec3 at = vec3(rotDice(by), rotDice(by + 5.0), rotDice(by + 9.0)) - 0.5;
    rotNear = min(rotNear, distance(vRotAt, at * 2.0 * rotAbout) + 0.02 * float(i) * rotAcross);
  }
  return rotNear += (rotNoise(vRotAt / rotAcross * 6.0) - 0.5) * 0.14 * rotAcross * min(1.0, rotSpot / (0.1 * rotAcross));
}
// Eaten wood shrinks, and cracks: along the rings of its tree, across them, and across the grain. No two pieces are as big,
// and no crack is straight. 1 in the middle of one.
float rotCrack = -1.0;
float rotCracks() {
  if (rotCrack >= 0.0) return rotCrack;
  vec3 face = normalize(cross(dFdx(vRotAt), dFdy(vRotAt)));
  float here = rotGone();
  if (here <= 0.12) return rotCrack = 0.0;
  // How far out in the tree, how far round it, and how far along.
  vec3 p = rotHeart.w < 0.5 ? vRotAt.yzx : rotHeart.w < 1.5 ? vRotAt.xzy : vRotAt;
  face = rotHeart.w < 0.5 ? face.yzx : rotHeart.w < 1.5 ? face.xzy : face;
  vec2 to = p.xy - rotHeart.xy;
  float size = clamp(0.16 * rotAcross, 0.006, 0.03);
  vec2 away = to / max(length(to), 1e-4);
  p = vec3(length(to), atan(to.y, to.x) * rotHeart.z, p.z) / size;
  p += 1.1 * (vec3(rotNoise(p * 0.8), rotNoise(p * 0.8 + 17.0), rotNoise(p * 0.8 + 31.0)) - 0.5);
  float rough = rotNoise(p * 4.5) - 0.5, fine = rotNoise(p * 15.0) - 0.5;
  p += 0.22 * vec3(rough, -rough, rough) + 0.07 * vec3(fine, fine, -fine);
  // As bricks lie, each row beside the last begins elsewhere.
  float row = floor(p.y);
  p.x = p.x * 0.8 + 3.0 * rotDice(vec3(row, 3.0, 1.0));
  float ring = floor(p.x);
  p.z = p.z / (0.8 + 0.9 * rotDice(vec3(row, ring, 5.0))) + 7.0 * rotDice(vec3(row, ring, 9.0));
  vec3 off = abs(fract(p + 0.5) - 0.5), edge = floor(p + 0.5);
  // Some open early and wide, others late or hardly.
  vec3 late = vec3(rotDice(vec3(edge.x, row, 21.0)), 0.7 * rotDice(vec3(edge.y, 4.0, 33.0)), 0.6 * rotDice(vec3(edge.z, ring, row + 47.0)));
  vec3 wide = (0.03 + 0.13 * here) * (1.25 - late) * (1.0 + 1.2 * rough);
  // One that lies nearly along this side would be a wide black patch on it.
  vec3 steep = vec3(dot(face.xy, away), dot(face.xy, vec2(-away.y, away.x)), face.z);
  wide *= sqrt(max(1.0 - steep * steep, 0.0)) + 0.02;
  vec3 open = smoothstep(0.12 + 0.4 * late, 0.4 + 0.6 * late, vec3(here)) * (1.0 - smoothstep(0.25 * wide, wide, off));
  return rotCrack = max(open.x, max(open.y, open.z));
}
float rotOpen() { return rotBrown < 0.0 ? 0.0 : step(0.5, vFlesh); }
float rotBad() { return rotSpot > 0.0 ? smoothstep(-0.01 * rotAcross, 0.012 * rotAcross, rotSpot - rotOff()) : 0.0; }
/** How far behind the edge of the rot, as a share of how wide the fruit is. */
float rotBehind() { return (rotSpot - rotOff()) / rotAcross; }
float rotFurOf() {
  if (rotMould < 0.5) return 0.0;
  // On wood and paper small specks all over it, in patches, and more of them the longer it has been there.
  // Not where it was cut: that was inside.
  if (rotMould > 5.5) return vFlesh > 0.5 ? 0.0 : 0.85 * (1.0 - 0.75 * smoothstep(0.1, 0.6, rotGone())) * smoothstep(0.0, 0.14, 0.45 * rotNoise(vRotAt * 190.0) + 0.3 * rotNoise(vRotAt * 75.0) + 0.25 * rotNoise(vRotAt * 480.0)
    + 0.45 * rotNoise(vRotAt * 17.0) - 1.12 + 0.6 * min(1.0, rotSpot / 0.03));
  if (rotMould > 4.5) return smoothstep(0.0, 0.03, rotBehind() + 0.02 * rotNoise(vRotAt / rotAcross * 60.0));
  // On an orange it leaves nothing bare.
  if (rotMould > 2.5) return smoothstep(0.1, 0.16, rotBehind() + 0.04 * rotNoise(vRotAt / rotAcross * 40.0));
  float old = smoothstep(0.1, 0.45, (rotSpot - rotOff()) / rotAcross);
  return old * smoothstep(0.5, 0.62, rotNoise(vRotAt / rotAcross * 7.0 + 54.0) + 0.12 * rotNoise(vRotAt / rotAcross * 60.0) + 0.1 * old);
}
float rotFur() { return rotFurIs < 0.0 ? rotFurIs = rotFurOf() : rotFurIs; }
`;
const COLOUR = /* glsl */ `
#include <color_fragment>
{
  float bad = rotBad(), old = clamp((rotSpot - rotOff()) / (0.5 * rotAcross), 0.0, 1.0), fold = rotFold();
  // Under the skin a bruise is a soft-edged shadow. An open side is pale, and goes brown.
  float open = rotOpen();
  for (int i = 0; i < 4; i++) if (rotHurts[i] > 0.0) {
    float far = distance(vRotAt, rotHurt[i].xyz) + (rotNoise(vRotAt / rotAcross * 9.0) - 0.5) * 0.4 * rotHurt[i].w;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.055, 0.016), 0.8 * rotHurts[i] * (1.0 - smoothstep(0.6, 1.05, far / max(rotHurt[i].w, 1e-6))));
  }
  if (rotBrown >= 0.0) {
    float patchy = 1.0 - pow(clamp(1.0 - rotBrown, 0.0, 1.0), 0.7 + 0.45 * rotNoise(vRotAt / rotAcross * 5.0) + 0.2 * rotNoise(vRotAt / rotAcross * 40.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.85, 0.76, 0.49), vec3(0.33, 0.16, 0.05), patchy), open);
  }
  // Old skin goes dull, and darker down in the folds.
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.036, 0.01), 0.35 * rotFolds);
  // Lighter where it is new, darker where it is old. A firm rot has rings.
  vec3 fresh = rotMould < 0.5 ? vec3(0.36, 0.176, 0.058) : rotMould < 1.5 ? vec3(0.50, 0.27, 0.096) : vec3(0.38, 0.21, 0.10);
  vec3 aged = rotMould < 0.5 ? vec3(0.109, 0.036, 0.01) : rotMould < 1.5 ? vec3(0.25, 0.096, 0.026) : vec3(0.176, 0.084, 0.036);
  vec3 brown = mix(fresh, aged, old);
  if (rotMould < 0.5) brown *= 1.0 - 0.3 * smoothstep(0.0, 0.15, old) * (1.0 - smoothstep(0.3, 0.8, old)) * (0.5 + 0.5 * cos(rotOff() / rotAcross * 60.0));
  // An orange's peel goes soft and wet, and keeps some of its colour.
  if (rotMould > 2.5) brown = mix(diffuseColor.rgb * 0.75, vec3(0.42, 0.17, 0.03), 0.5);
  brown = mix(brown, vec3(0.035, 0.013, 0.006), 0.8 * rotDry * old);
  if (rotMould > 4.5) brown = diffuseColor.rgb * (rotMould > 5.5 ? 1.0 : 0.9); // mould lies on these, and they do not go brown
  diffuseColor.rgb = mix(diffuseColor.rgb, brown, bad * 0.96);
  // Rot that goes through wood takes what is pale, and leaves what is brown.
  float eaten = rotGone();
  if (eaten > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.045, 0.016) * (0.7 + 0.6 * rotNoise(vRotAt * vec3(60.0, 160.0, 160.0))), 0.9 * smoothstep(0.0, 0.7, eaten));
  diffuseColor.rgb *= 1.0 - 0.85 * rotCracks();
  // Mould comes white, and turns blue-green or grey.
  float speck = 0.75 + 0.5 * rotSpeck();
  vec3 fur = mix(vec3(0.72, 0.72, 0.64), rotMould < 1.5 ? vec3(0.17, 0.28, 0.23) : vec3(0.27, 0.24, 0.19), smoothstep(0.35, 0.8, old));
  // On an orange a wide white band and then green dust, or a narrow one and then blue.
  if (rotMould > 2.5) fur = rotMould < 3.5
    ? mix(vec3(0.8, 0.79, 0.71), vec3(0.17, 0.215, 0.075), smoothstep(0.36, 0.5, rotBehind() + 0.1 * rotNoise(vRotAt / rotAcross * 12.0)))
    : mix(vec3(0.8, 0.79, 0.71), vec3(0.13, 0.23, 0.26), smoothstep(0.2, 0.28, rotBehind() + 0.05 * rotNoise(vRotAt / rotAcross * 12.0)));
  if (rotMould > 5.5) fur = vec3(0.05, 0.06, 0.042);
  else if (rotMould > 4.5) fur = mix(vec3(0.8, 0.8, 0.74), vec3(0.11, 0.2, 0.15), smoothstep(0.035, 0.07, rotBehind()));
  diffuseColor.rgb = mix(diffuseColor.rgb, fur * speck, rotFur() * 0.92);
  diffuseColor.rgb *= 1.0 - 0.5 * rotFolds * (1.0 - fold);
}
`;
const DULL = /* glsl */ `
#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.85, max(max(rotOpen(), min(1.0, 3.0 * rotFolds)), max(rotBad() * (rotMould < 0.5 ? 0.9 : 0.4), rotFur())));
`;
const BUMPS = /* glsl */ `
#include <normal_fragment_maps>
{
  float high = rotMould > 5.5 ? 0.0002 * rotFur() - 0.0015 * rotCracks() : rotAcross * (0.055 * rotFolds * rotFold() + 0.02 * rotFur() * (0.6 + 0.4 * rotSpeck()) - 0.012 * rotBad());
  vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition);
  // What has crumbled is as it lies now.
  if (vRotWorn > 0.0) normal = normalize(mix(normal, normalize(cross(dx, dy)), smoothstep(0.0, 0.0006, vRotWorn)));
  vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1);
  normal = normalize(abs(det) * normal + sign(det) * (dFdx(high) * r1 + dFdy(high) * r2));
}
`;
/** The wet shine that is on a fresh one goes too. */
const SHINE = /* glsl */ `
#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  material.clearcoat *= 1.0 - max(max(rotOpen(), min(1.0, 2.0 * rotFolds)), rotBad());
#endif
`;

/** Its surface shows how it goes, from now on by the numbers that come back. All with the same skin are drawn by the same program. */
export function showsRot(surface: MeshPhysicalMaterial, { from, wide, mould, pattern }: Pick<Own, 'mould' | 'pattern'> & { from: Vector3; wide: Vector3 }, across: number, about = new Vector3().setScalar(across / 2), { geometry, userData }: Pick<Mesh, 'geometry' | 'userData'> = { geometry: new BufferGeometry(), userData: {} }): Look {
  const { onBeforeCompile, customProgramCacheKey } = surface;
  const none = () => ({ value: 0 });
  const told: Told = {
    rotFrom: { value: from.clone().multiply(wide) }, rotWide: { value: wide.clone() }, rotDown: { value: new Vector3(0, -1, 0) }, rotAbout: { value: about },
    rotAcross: { value: across }, rotSpot: none(), rotSoft: none(), rotDry: none(), rotFolds: none(), rotMould: { value: mould }, rotPattern: { value: pattern }, rotEaten: none(), rotReach: { value: new Vector4(0, 0, 0, 1e6) }, rotHeart: { value: heartOf(String(userData.nodeId ?? ''), wide, surface.customProgramCacheKey().startsWith('log'), across) }, wornBy: wornOf(geometry).wornBy,
    rotBrown: { value: -1 }, rotHurt: { value: Array.from({ length: MOST_BRUISES }, () => new Vector4(0, 0, 0, 0)) }, rotHurts: { value: new Vector4(0, 0, 0, 0) },
  };
  const key = `rot ${surface.customProgramCacheKey()}`;
  surface.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(surface, shader, renderer);
    Object.assign(shader.uniforms, told);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${FLESH}\n${WORN}\n${NUMBERS}`).replace('#include <begin_vertex>', SAGS);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <color_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', DULL)
      .replace('#include <normal_fragment_maps>', BUMPS)
      .replace('#include <lights_physical_fragment>', SHINE);
  };
  surface.customProgramCacheKey = () => key;
  surface.userData.glows = true; // so it is drawn by itself (drawnTogether.ts)
  surface.needsUpdate = true;
  return { told, before: { onBeforeCompile, customProgramCacheKey } };
}

/** How folded its skin is, 0 to 1. The first folds show when as much is gone as it says, and they go on getting deeper. */
export const foldedAt = ({ dried, wrinkles }: Pick<Rotting, 'dried' | 'wrinkles'>) => Math.min(Math.max((dried - 0.7 * wrinkles) / 0.3, 0), 1) ** 0.8;

/** Its name with those of all it is in, so that the same apple is found again. */
export function nameOf(mesh: Object3D): string {
  const names: string[] = [];
  for (let at: Object3D | null = mesh; at; at = at.parent) if (typeof at.userData.nodeId === 'string') names.push(at.userData.nodeId);
  return names.join(' in ');
}
