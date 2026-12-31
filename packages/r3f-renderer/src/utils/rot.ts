/**
 * How fruit rots and dries out. It shares with melting that a count is kept of how much is left. What moves
 * each count is its own (docs/proposals/decay.md):
 *
 *   warmth     how long the fruit waits before it rots, and how fast its spot then spreads
 *   humidity   how fast water goes out through the skin. It does nothing to the rot
 *
 * No two are alike. What each has of its own is drawn from its name and never from chance, so a bowl is the
 * same whenever it is opened, and one more apple changes no other.
 */
import type { Object3D } from 'three';
import { fullAt } from './damp';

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
}

/** What one has of its own. */
export interface Own {
  waits: number;
  spreads: number;
  /** Through each square metre. */
  skin: number;
}

export interface Rotting extends Own {
  /** How much of its waiting is over, 0 to 1. A cut one does not wait. */
  waited: number;
  /** How far the rot has gone from where it began, in metres. */
  spot: number;
  /** The share of its first weight that has dried out of it. */
  dried: number;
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

export function ownOf(name: string, { waits, spreads, skin }: Rots): Own {
  // Each thing is drawn from a name of its own, so that one more thing to draw changes none of the others.
  const share = (what: string) => drawnFrom(`${name}/${what}`)();
  // Most are near the middle one, and few are far from it. None is further than two in a hundred are.
  const from = (what: string, [middle, apart]: readonly [number, number]) =>
    middle * apart ** Math.min(Math.max(Math.sqrt(-2 * Math.log(1 - share(what))) * Math.cos(2 * Math.PI * share(`${what} 2`)), -2.3), 2.3);
  return { waits: from('waits', waits), spreads: from('spreads', spreads), skin: from('skin', skin) };
}

/** How fast its spot spreads when it is that warm, next to its fastest. */
export function spreadAt(degrees: number, [none, best, stops]: Rots['between']): number {
  if (degrees <= none || degrees >= stops) return 0;
  return degrees < best ? ((degrees - none) / (best - none)) ** 2 : (stops - degrees) / (stops - best);
}

/** The share of its waiting that is over in a second at that warmth. */
export const waitsAt = (degrees: number, { between, freezes }: Rots, own: Own) =>
  degrees <= freezes || degrees >= between[2] ? 0 : 2 ** ((degrees - 20) / 10) / own.waits;

/**
 * Move on by `time` seconds in which it is that warm. `skin` is how many square metres it has for each kilogram.
 * However it is cut into steps, the same comes out.
 */
export function rotOn(one: Rotting, rots: Rots, time: number, degrees: number, air: { temperature: number; humidity?: number }, skin: number): void {
  const each = waitsAt(degrees, rots, one);
  const left = one.waited < 1 ? (each ? Math.max(0, time - (1 - one.waited) / each) : 0) : time;
  one.waited = Math.min(1, one.waited + each * time);
  one.spot += one.spreads * spreadAt(degrees, rots.between) * left;
  if (air.humidity === undefined) return;
  // It takes no water in: skin lets next to none through that way.
  const pascals = Math.max(0, fullAt(Math.min(degrees, 100)) - (air.humidity / 100) * fullAt(Math.min(air.temperature, 100)));
  // Skin lets twice as much through for each 20 °C warmer.
  const goes = one.skin * skin * 2 ** ((degrees - 20) / 20) * pascals;
  one.dried = rots.water - (rots.water - one.dried) * Math.exp((-goes * time) / rots.water);
}

/** Of a ball that wide, how much is further than `spot` from a place on its skin. */
export function soundOf(radius: number, spot: number): number {
  const far = Math.min(Math.max(spot / (2 * radius), 0), 1);
  return 1 - 4 * far ** 3 + 3 * far ** 4;
}

/** Its name with those of all it is in, so that the same apple is found again. */
export function nameOf(mesh: Object3D): string {
  const names: string[] = [];
  for (let at: Object3D | null = mesh; at; at = at.parent) if (typeof at.userData.nodeId === 'string') names.push(at.userData.nodeId);
  return names.join(' in ');
}
