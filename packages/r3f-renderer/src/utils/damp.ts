/**
 * How damp the air is. Water goes from where there is more vapour to where there is less: right at wet skin
 * there is as much as air that warm can hold, and in the room `humidity` percent of what the room's can. So
 * water dries and is cooled by it, and on what is cold enough the air leaves dew, and heat with it.
 */
import type { Air } from './heat';

/**
 * Pascals of vapour that go with a degree of warmth: air carries both off in step. So the watts a degree takes
 * from a side, divided by this, are the watts that a pascal takes from it.
 */
const STEP = 66;

/** The most vapour that air can hold at that warmth, in pascals: the weather services' formula. */
export const fullAt = (degrees: number) => 611.2 * Math.exp((17.62 * degrees) / (243.12 + degrees));

/** The joules that dry a kilo of water that warm. */
export const driesWith = (degrees: number) => 2_501_000 - 2361 * degrees;

/** What damp does to a square metre, as if other air touched it: how warm that is, and its watts for each degree. */
export interface Damp {
  now: number;
  each: number;
}

/**
 * For a side that warm, which air takes `carries` watts a degree from. Nothing for a dry side that the air
 * leaves no dew on, and for air that nothing is said of.
 */
export function dampOn(degrees: number, wet: boolean, carries: number, { humidity, temperature }: Air): Damp | undefined {
  if (humidity === undefined || degrees < -200) return undefined;
  const at = Math.min(degrees, 100);
  const more = fullAt(at) - (humidity / 100) * fullAt(Math.min(temperature, 100));
  if (!wet && more >= 0) return undefined;
  // How much more the skin holds for a degree. Along that line it goes for this short step.
  const slope = (fullAt(at) * 17.62 * 243.12) / (243.12 + at) ** 2;
  return { now: degrees - more / slope, each: (carries / STEP) * slope };
}

/** How a material takes up water, as core's material-registry.ts has it. */
export interface Drinks {
  /** Kilograms of water in a kilo of it when it is soaked. */
  most: number;
  /** How fast what its walls hold comes out through it at 20 °C, in square metres a second. */
  lets: number;
}
/** Kilograms of water that the walls of a kilo of wood hold. What is over stands free in its pores. */
export const WALLS = 0.3;
/** Kilograms of water that a kilo of wood takes from air that damp and has in it when it is called dry, at 20 °C. */
export function heldAt(humidity: number): number {
  const wet = (0.8186 * humidity) / 100;
  const [one, two] = [5.961 * wet, 15.54 * wet * wet];
  return 0.04734 * (wet / (1 - wet) + (one + 2 * two) / (1 + one + two));
}
/** How fast that comes out, in square metres a second. A guess. */
const FREE = 1e-9;

/**
 * How wet the side is of something that has `water` kilograms in each of its own, 1 to 0. The air takes from
 * there what comes out to there. So thick wood is soon dry outside, and dries on at the speed of its inside.
 */
export function leavesAt(degrees: number, water: number, { sizes, whole, side, blown }: { sizes: number[]; whole: number; side: number; blown: number }, { lets, weighs }: Drinks & { weighs: number }, air: Air): number {
  // Over 100 °C its steam drives itself out.
  if (degrees >= 100) return 1;
  const takes = (Math.max(0, fullAt(degrees) - ((air.humidity ?? 0) / 100) * fullAt(Math.min(air.temperature, 100))) * blown) / STEP / driesWith(degrees);
  // The slowest way that a block evens out, which is soon the only one left.
  const way = Math.PI ** 2 * sizes.reduce((sum, wide) => sum + 1 / Math.max(wide, 1e-4) ** 2, 0);
  const warmer = fullAt(degrees) / fullAt(20);
  const comes = (way * warmer * (lets * Math.min(water, WALLS) + FREE * Math.max(0, water - WALLS)) * weighs * whole) / side;
  return comes ? comes / (comes + takes) : 0;
}
