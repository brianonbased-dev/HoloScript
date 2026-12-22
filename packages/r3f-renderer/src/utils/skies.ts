/**
 * Skies made here, from a few colours. drei's own come as picture files from another site; a page
 * that shows a stranger's scene must not fetch any.
 */
import {
  DataTexture,
  EquirectangularReflectionMapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
} from 'three';

/**
 * Colours from straight up (0), to the horizon, to straight down (1). The horizon is at 0.62, below
 * eye level: Studio's window looks down at a scene, and with a level horizon it showed only ground.
 */
type Sky = { stops: ReadonlyArray<readonly [at: number, colour: string]>; stars?: boolean };

const SKIES = {
  night: { stops: [[0, '#02040f'], [0.5, '#0b1437'], [0.62, '#1d2a55'], [0.66, '#0a0f24'], [1, '#05070f']], stars: true },
  sunset: { stops: [[0, '#27355f'], [0.4, '#7d5a86'], [0.54, '#f08a5d'], [0.62, '#ffd08a'], [0.66, '#6b4a4a'], [1, '#2e2530']] },
  dawn: { stops: [[0, '#6f93c4'], [0.44, '#c3b3d0'], [0.62, '#ffd9c7'], [0.66, '#8d8791'], [1, '#55525c']] },
  overcast: { stops: [[0, '#9aa3ad'], [0.62, '#d5d9dd'], [0.66, '#8b9096'], [1, '#6b7076']] },
  studio: { stops: [[0, '#ffffff'], [0.4, '#f1f1f3'], [0.62, '#dcdce0'], [0.8, '#a9a9b0'], [1, '#8a8a92']] },
  day: { stops: [[0, '#2f78c8'], [0.44, '#7db4e6'], [0.62, '#dcecf8'], [0.66, '#a7b0a4'], [1, '#7c8578']] },
} satisfies Record<string, Sky>;
export type SkyName = keyof typeof SKIES;

/** The words a sky's name can hold, first match wins ("concert_hall_night" is a night). */
export const SKY_WORDS: ReadonlyArray<readonly [word: string, sky: SkyName]> = [
  ['night', 'night'], ['space', 'night'], ['nebula', 'night'], ['stars', 'night'], ['midnight', 'night'],
  ['sunset', 'sunset'], ['dusk', 'sunset'], ['evening', 'sunset'],
  ['dawn', 'dawn'], ['sunrise', 'dawn'], ['morning', 'dawn'],
  ['overcast', 'overcast'], ['cloudy', 'overcast'], ['storm', 'overcast'], ['stormy', 'overcast'],
  ['studio', 'studio'], ['showroom', 'studio'], ['gallery', 'studio'], ['white', 'studio'],
  ['day', 'day'], ['daylight', 'day'], ['noon', 'day'], ['clear', 'day'], ['sunny', 'day'], ['blue', 'day'],
  ['gradient', 'day'], ['sky', 'day'], ['default', 'day'],
];

/** The sky a name asks for, or null for a name that is not one (or a picture file). */
export function skyNamed(name: unknown): SkyName | null {
  if (typeof name !== 'string' || /[./]/.test(name)) return null;
  const parts = name.toLowerCase().split(/[^a-z]+/);
  return SKY_WORDS.find(([word]) => parts.includes(word))?.[1] ?? null;
}

function channels(colour: string): [number, number, number] {
  const n = parseInt(colour.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The picture of a sky, all the way round. */
export function skyPixels(name: SkyName): { data: Uint8Array<ArrayBuffer>; width: number; height: number } {
  const sky: Sky = SKIES[name];
  const height = sky.stars ? 1024 : 256;
  // three.js makes reflections a quarter as wide as this: any narrower and metal comes out black.
  const width = height * 2;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const at = 1 - (y + 0.5) / height; // rows go up; 0 is straight up
    const next = Math.max(1, sky.stops.findIndex(([stop]) => stop >= at));
    const [from, a] = sky.stops[next - 1];
    const [to, b] = sky.stops[next];
    const part = Math.min(1, Math.max(0, (at - from) / (to - from)));
    const [low, high] = [channels(a), channels(b)];
    const colour = low.map((c, i) => Math.round(c + (high[i] - c) * part));
    const row = y * width * 4;
    data.set([...colour, 255], row);
    for (let done = 4; done < width * 4; done *= 2) data.copyWithin(row + done, row, row + Math.min(done, width * 4 - done));
  }
  if (sky.stars) {
    // The same stars every time. Placed by height so they do not crowd at the top.
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 1500; i++) {
      const up = Math.asin(random() * 1.3 - 0.3) / Math.PI + 0.5;
      const spot = (Math.min(height - 2, Math.floor(up * height)) * width + Math.floor(random() * (width - 1))) * 4;
      const bright = 130 + Math.floor(random() * 125);
      for (const next of [0, 4, width * 4, width * 4 + 4]) data.set([bright, bright, bright, 255], spot + next);
    }
  }
  return { data, width, height };
}

export function skyTexture(name: SkyName): DataTexture {
  const { data, width, height } = skyPixels(name);
  const texture = new DataTexture(data, width, height);
  texture.mapping = EquirectangularReflectionMapping;
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
