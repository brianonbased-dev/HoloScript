/** Colour arithmetic for sight checks: hex and RGB (0–255) to hue, saturation, value. */

export type RGB = readonly [number, number, number];

export interface HSV {
  /** Degrees, 0–360. Meaningless when saturation is 0. */
  h: number;
  /** 0–1. */
  s: number;
  /** 0–255, the brightest channel. */
  v: number;
}

export function hexToRgb(hex: string): RGB {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) throw new Error(`Not a colour: ${hex}`);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function toHsv([r, g, b]: RGB): HSV {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

/** Smallest angle between two hues, in degrees (0–180). */
export function hueDistance(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Median hue of a set of pixels, taken around the expected hue so 359° and 1° agree. */
export function medianHueError(pixels: readonly RGB[], expectedHue: number): number {
  return median(pixels.map((p) => hueDistance(toHsv(p).h, expectedHue)));
}
