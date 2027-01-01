/**
 * How warm it is on a planet: sunlight warms the ground, the ground warms the air, and both give it back to the sky.
 * Three stores of heat for a square metre, each with its own time: the ground's skin (hours), the air over it
 * (hours) and what lies under and around (months). Worked out from the planet's own facts. No weather yet: no wind,
 * cloud or rain, and nothing here says "forecast".
 *
 * TAKEN FROM PUBLISHED SUMS (from memory, not looked up again): 1361 W on a square metre above the air at Earth;
 * grey air, where the ground gives off 1 / (1 + 0.75 x thickness) of what a bare one would; Budyko's 3.8 W for each
 * degree that comes in from the rest of the planet; how fast soil and moondust take in heat.
 * FITTED: how thick the air is, how much of it a day warms, how strongly it mixes, how much sea and soil a season
 * warms. They were chosen from 432 sets so that June and December at 33 north both come out inside the ranges
 * agreed in docs/proposals/planet.md, which are San Diego's and Phoenix's records. So those two months do not prove
 * it: other places and months, that it was not fitted to, have still to be tried. A coast and a desert are one
 * place here until there is a word for water.
 */
import { sunAt, type ScenePlanet } from '@holoscript/core/compiler/scene-render-helpers';

const SUN = 1361;
const SIGMA = 5.670374e-8;
const ZERO = 273.15;
/** How thick grey air is on Earth. */
const THICK = 0.91;
/** Watts a degree, a square metre: from the rest of the planet, from the ground to its air, and by mixing with what lies around. */
const FROM_AFAR = 3.8;
const TO_AIR = 20;
const MIXES = 20;
/** Joules a degree, a square metre: the air a day warms, and the sea and soil a season does. */
const AIR = 2e5;
const SEASON = 1e8;
/** Of its sunlight, what bare dust and what a planet with air sends straight back. */
const [DUST, CLOUDED] = [0.11, 0.3];
/** What holds back the warmth of soil, and of dust with no air in it (J/m2/K/s^0.5). */
const [SOIL, BARE] = [1500, 50];
/** Steps in a day, never shorter than this many seconds. */
const STEPS = 144;
const SHORTEST = 60;
/** Before a scene opens, this many days are run in long steps and then a few in short ones, so that it opens in its season. */
const [LONG, LONG_STEPS, SHORT] = [800, 12, 5];

export interface Warmths {
  /** All in degrees Celsius. With no air, `air` is the ground's. */
  ground: number;
  air: number;
  deep: number;
}
/** What came in, went out and is still there since the books were opened: joules a square metre. */
export interface Books {
  sun: number;
  sky: number;
  afar: number;
  kept: number;
}

const NOTHING: Readonly<Books> = { sun: 0, sky: 0, afar: 0, kept: 0 };

export class PlanetWarmth {
  /** The ground's skin, the air over it, and what lies under and around, in kelvin: now, and a step ago. */
  private now: [ground: number, air: number, deep: number];
  private was: [number, number, number];
  /** Steps since the scene opened. */
  private step = 0;
  private readonly seconds: number;
  books: Books = { ...NOTHING };
  private readonly holds: [number, number, number];
  /** Of what a black ground would send to the sky, how much gets out. */
  private readonly out: number;
  /** Watts taken in from a sun straight above. */
  private readonly takes: number;
  private readonly down: number;
  private readonly over: number;
  private readonly mixes: number;
  private readonly away: number;
  /** How warm the planet is as a whole. */
  private readonly rest: number;

  constructor(private readonly planet: ScenePlanet) {
    const { day, year, air, sunlight } = planet;
    const [long, full] = [day * 3600, Math.min(1, air)];
    this.seconds = Math.max(SHORTEST, long / STEPS);
    this.out = 1 / (1 + 0.75 * THICK * air);
    this.takes = SUN * sunlight * (1 - (DUST + (CLOUDED - DUST) * Math.min(1, air * 10)));
    [this.over, this.mixes, this.away] = [TO_AIR * full, MIXES * full, FROM_AFAR * air];
    // Gas in the gaps of the ground carries heat down.
    const soil = BARE + (SOIL - BARE) * full ** 0.4;
    this.down = soil * Math.sqrt(Math.PI / long);
    this.holds = [soil * Math.sqrt(long / Math.PI), AIR * air, soil * Math.sqrt((long * year) / Math.PI) + SEASON * full];
    // The planet as a whole takes in a quarter of what falls on it square.
    this.rest = (this.takes / 4 / (SIGMA * this.out)) ** 0.25;
    this.now = this.was = [this.rest, this.rest, this.rest];
    for (let i = -LONG * LONG_STEPS; i < 0; i++) this.on(((i / LONG_STEPS - SHORT) * long), long / LONG_STEPS);
    for (let i = -SHORT * STEPS; i < 0; i++) this.on((i / STEPS) * long, long / STEPS);
    this.books = { ...NOTHING };
  }

  /**
   * One step, from so many seconds after the opening. Each flow is taken as it is at the end of the step, which
   * holds however long the step is, and is booked as it was moved.
   */
  private on(from: number, seconds: number): void {
    const { holds, down, over, mixes, away, rest } = this;
    const [g, a, d] = this.now;
    const sun = Math.max(0, sunAt(this.planet, (from + seconds / 2) / 3600).towards[1]) * this.takes;
    const sent = this.out * SIGMA * g ** 4;
    const more = (4 * sent) / g; // what a degree more sends to the sky
    const [G, A, D] = holds.map((one) => one / seconds);
    // Three balances with three unknowns. The air and the deep are written by the ground, and then it is found.
    const [airAll, deepAll] = [A + over + mixes + away, D + down + mixes];
    const both = airAll * deepAll - mixes * mixes;
    const airless = !airAll;
    const [airHad, deepHad] = [A * a + away * rest, D * d];
    const [airHas, airBy] = airless ? [0, 0] : [(deepAll * airHad + mixes * deepHad) / both, (deepAll * over + mixes * down) / both];
    const [deepHas, deepBy] = airless ? [deepHad / deepAll, down / deepAll] : [(airAll * deepHad + mixes * airHad) / both, (airAll * down + mixes * over) / both];
    const ground = (G * g + sun - sent + more * g + over * airHas + down * deepHas) / (G + more + over * (1 - airBy) + down * (1 - deepBy));
    const [air, deep] = [airless ? ground : airHas + airBy * ground, deepHas + deepBy * ground];
    this.books.sun += sun * seconds;
    this.books.sky += (sent + more * (ground - g)) * seconds;
    this.books.afar += away * (rest - air) * seconds;
    this.books.kept += holds[0] * (ground - g) + holds[1] * (air - a) + holds[2] * (deep - d);
    this.was = this.now;
    this.now = [ground, air, deep];
  }

  /** How warm it is `hours` after the scene opened. Only ever asked forwards. The same however often it is asked. */
  at(hours: number): Warmths {
    const steps = (hours * 3600) / this.seconds;
    while (this.step < steps) this.on(this.step++ * this.seconds, this.seconds);
    const part = this.step ? steps - (this.step - 1) : 1;
    const [ground, air, deep] = this.now.map((now, i) => this.was[i] + (now - this.was[i]) * part - ZERO);
    return { ground, air, deep };
  }
}
