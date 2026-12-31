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
