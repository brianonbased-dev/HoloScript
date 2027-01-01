/**
 * A scene says which planet it is on, and day, night and seasons follow (docs/proposals/planet.md).
 *
 *   environment { planet: "earth"  latitude: 33  start: "2027-06-21 12:00" }
 *   environment { planet: { day: 30  gravity: 3.7 }  latitude: 50 }
 *
 * This reads those words, says what is wrong with them, and works out where the sun is. Only plain sums:
 * no three.js, no clock of the machine's, no chance. East is +x, up is +y, north is -z.
 */
import type { HoloComposition } from '../parser/HoloCompositionTypes';

/** The facts of a planet. `day` is in hours, noon to noon; `year` in its own days; `sunlight` and `air` against Earth's. */
export interface PlanetFacts {
  day: number;
  year: number;
  tilt: number;
  gravity: number;
  sunlight: number;
  air: number;
}
/** A planet, and where on it and when the scene opens. */
export interface ScenePlanet extends PlanetFacts {
  /** Degrees from the equator, south is a minus. */
  latitude: number;
  /** How much of the year has gone since 20 March, 0 to 1, at the noon of the day the scene opens on. */
  season: number;
  /** What the clock face says when the scene opens. 12 is always noon, however long the day is. */
  hour: number;
}

/**
 * The planets there are by name. Looked up on 2026-12-31: the Moon's 29.53 days from noon to noon, its tilt of 1.54 and its
 * gravity; Mars' day of 24 h 39 min 35 s, its tilt and its gravity. Worked out from those: the Moon's year (365.26 / 29.53)
 * and Mars' (686.98 Earth days are 668.6 of its own, which is what stands here and not the 687 that tables print), and
 * Mars' sunlight (1 / 1.524 squared, by how far it is from the sun). Mars' air is a round guess: hundredths of Earth's.
 */
export const PLANETS: Readonly<Record<string, PlanetFacts>> = Object.freeze({
  earth: { day: 24, year: 365.25, tilt: 23.44, gravity: 9.81, sunlight: 1, air: 1 },
  moon: { day: 708.7, year: 12.37, tilt: 1.5, gravity: 1.62, sunlight: 1, air: 0 },
  mars: { day: 24.66, year: 668.6, tilt: 25.2, gravity: 3.71, sunlight: 0.43, air: 0.01 },
});

/** Taken when a scene with a planet does not say. At the equator there would be hardly a season to see. */
const LATITUDE = 45;
const [SPRING, NOON] = [Date.UTC(2027, 2, 20), 12];
const DAY = 86_400_000;
/** A date's place in the year goes by Earth's calendar on every planet: 21 June is midsummer in the north of each. */
const CALENDAR = 365.25;

const WORDS = Object.keys(PLANETS.earth) as (keyof PlanetFacts)[];
/** What each may be, and how to say so. */
const MAY_BE: Record<keyof PlanetFacts | 'latitude', { fits: (n: number) => boolean; says: string }> = {
  day: { fits: (n) => n > 0, says: 'more than 0: the hours from one noon to the next' },
  year: { fits: (n) => n > 0, says: 'more than 0: how many of its own days one trip round its sun takes' },
  tilt: { fits: (n) => n >= 0 && n <= 90, says: 'from 0 to 90 degrees' },
  gravity: { fits: (n) => n >= 0, says: '0 or more, in metres a second each second' },
  sunlight: { fits: (n) => n >= 0, says: '0 or more: Earth has 1' },
  air: { fits: (n) => n >= 0, says: '0 or more: Earth has 1, and 0 is none' },
  latitude: { fits: (n) => n >= -90 && n <= 90, says: 'from -90 to 90 degrees: south is a minus' },
};
const right = (word: keyof typeof MAY_BE, value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && MAY_BE[word].fits(value);
const isBlock = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value) && !('__ref' in value);
const own = (table: object, key: string) => Object.prototype.hasOwnProperty.call(table, key);

/** The date and hour of "2027-06-21 12:00", or undefined. */
function momentOf(value: unknown): { season: number; hour: number } | undefined {
  const parts = typeof value === 'string' && /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d))?$/.exec(value.trim());
  if (!parts) return undefined;
  const [year, month, date, hours, minutes] = parts.slice(1).map((one) => (one === undefined ? undefined : Number(one)));
  const day = new Date(Date.UTC(year!, month! - 1, date!));
  if (day.getUTCMonth() !== month! - 1 || day.getUTCDate() !== date! || (hours ?? 0) > 23 || (minutes ?? 0) > 59) return undefined;
  // Every year is laid over the same one, so that a date has one season whatever the year.
  const gone = (Date.UTC(2027, month! - 1, Math.min(date!, month === 2 ? 28 : 31)) - SPRING) / DAY / CALENDAR;
  return { season: gone - Math.floor(gone), hour: hours === undefined ? NOON : hours + minutes! / 60 };
}

/** The planet an `environment` says it is on, with what it leaves unsaid filled in. Undefined when it says none, or none there is. */
export function planetOf(said: Readonly<Record<string, unknown>>): ScenePlanet | undefined {
  const { planet, latitude, start } = said;
  let facts: PlanetFacts;
  if (typeof planet === 'string' && own(PLANETS, planet)) facts = PLANETS[planet];
  else if (isBlock(planet)) facts = { ...PLANETS.earth, ...Object.fromEntries(WORDS.filter((word) => right(word, planet[word])).map((word) => [word, planet[word]])) };
  else return undefined;
  return { ...facts, latitude: right('latitude', latitude) ? latitude : LATITUDE, ...(momentOf(start) ?? { season: 0, hour: NOON }) };
}

export interface PlanetMistake {
  /** The word it is about, as it is written. */
  property: string;
  value: unknown;
  message: string;
  hint: string;
}

/** What is wrong with what an `environment` says of its planet, one for each. Nothing at all in a scene with no planet. */
export function planetMistakes(said: Readonly<Record<string, unknown>>): PlanetMistake[] {
  if (said.planet === undefined) return [];
  const found: PlanetMistake[] = [];
  const names = Object.keys(PLANETS).join(', ');
  const wrong = (property: string, value: unknown, message: string, hint: string) => void found.push({ property, value, message, hint });
  const { planet } = said;
  const check = (word: keyof typeof MAY_BE, value: unknown) => {
    if (!right(word, value)) wrong(word, value, `"${word}" is ${JSON.stringify(value)} and has to be a number ${MAY_BE[word].says}`, `Write ${word}: with a number ${MAY_BE[word].says}.`);
  };
  if (typeof planet === 'string') {
    if (!own(PLANETS, planet)) wrong('planet', planet, `There is no planet ${JSON.stringify(planet)}. The ones there are: ${names}`, `Write one of ${names}, or planet: { } with what differs from Earth.`);
  } else if (isBlock(planet))
    for (const [word, value] of Object.entries(planet)) {
      if ((WORDS as string[]).includes(word)) check(word as keyof PlanetFacts, value);
      else if (word === 'latitude' || word === 'start') wrong(word, value, `"${word}" is about the scene and not about its planet`, `Write ${word}: beside planet and not inside it.`);
      else wrong(word, value, `"${word}" is not one of a planet's words. They are: ${WORDS.join(', ')}`, `Take ${word} out of planet.`);
    }
  else wrong('planet', planet, `"planet" is ${JSON.stringify(planet)} and has to be a name or { }. The names there are: ${names}`, `Write one of ${names}, or planet: { } with what differs from Earth.`);
  // Said twice, one of the two would win without a word.
  for (const word of WORDS) if (said[word] !== undefined) wrong(word, said[word], `"${word}" is a fact of the planet and stands outside it, where nothing reads it`, `Write it inside: planet: { ${word}: ${JSON.stringify(said[word])} }.`);
  if (said.latitude !== undefined) check('latitude', said.latitude);
  if (said.start !== undefined && !momentOf(said.start)) wrong('start', said.start, `"start" is ${JSON.stringify(said.start)} and has to be a date and an hour, as "2027-06-21 12:00"`, 'Write start: "2027-06-21 12:00".');
  return found;
}

const ROUND = 2 * Math.PI;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

export interface Sun {
  /** Degrees above the ground. Below it is a minus. */
  height: number;
  /** Where it is seen: one long, east +x, up +y, south +z. */
  towards: [number, number, number];
  /** What the clock face says, 0 to 24. */
  hour: number;
}

/** Where the sun is, `hours` after the scene opened. The trip round it is taken as a circle. */
export function sunAt(planet: ScenePlanet, hours: number): Sun {
  const days = hours / planet.day;
  const face = planet.hour / 24 + days;
  const turn = ROUND * (face - 0.5);
  // The season is the date's at noon, and goes on from there with the hours.
  const lean = Math.asin(Math.sin(radians(planet.tilt)) * Math.sin(ROUND * (planet.season + (face - 0.5) / planet.year)));
  const [up, over] = [Math.sin(radians(planet.latitude)), Math.cos(radians(planet.latitude))];
  const y = up * Math.sin(lean) + over * Math.cos(lean) * Math.cos(turn);
  // Before noon it stands in the east.
  const x = -Math.cos(lean) * Math.sin(turn);
  const z = up * Math.cos(lean) * Math.cos(turn) - over * Math.sin(lean);
  return { height: (Math.asin(Math.min(1, Math.max(-1, y))) * 180) / Math.PI, towards: [x, y, z], hour: (face - Math.floor(face)) * 24 };
}

/** What to tell someone whose scene loses its planet. Only `r3f`, which Studio draws from, has the sun go round. One sentence, or none. */
export function lostPlanets(composition: HoloComposition, target: string): string[] {
  if (target === 'r3f') return [];
  const says = (one: unknown): boolean => {
    if (!one || typeof one !== 'object') return false;
    const { type, key } = one as { type?: string; key?: string };
    return (type === 'EnvironmentProperty' && key === 'planet') || Object.values(one).some(says);
  };
  return says(composition) ? [`The planet is lost: ${target} does not know "planet", so this scene has no day, night or seasons there.`] : [];
}
