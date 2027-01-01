/**
 * What docs/proposals/planet.md and its four agreed answers say of the sun, the checker and the exports. The numbers
 * are the ones another AI family worked out and agreed to, and not what the code gave.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { validateCanonicalSource } from '../../validation/CanonicalSourceValidator';
import { ExportManager } from '../ExportManager';
import { SceneIRCompiler } from '../SceneIRCompiler';
import { PLANETS, lostPlanets, planetOf, sunAt, type ScenePlanet } from '../ScenePlanet';

const beach = (start = '2027-06-21 12:00', latitude = 33) => planetOf({ planet: 'earth', latitude, start })!;
const RUST = { day: 30, year: 200, tilt: 10, gravity: 3.7, sunlight: 0.43, air: 0.6 };
const rust = planetOf({ planet: RUST, latitude: 50, start: '2027-06-21 12:00' })!;
const high = (planet: ScenePlanet, hours: number) => sunAt(planet, hours).height;
/** What the clock face says when the sun comes up and when it goes down, on the day the scene opens at noon. */
function upAndDown(planet: ScenePlanet): [up: number, down: number] {
  const crosses = (from: number, to: number) => {
    const rises = high(planet, to) > high(planet, from);
    for (let i = 0; i < 40; i++) {
      const at = (from + to) / 2;
      if (high(planet, at) > 0 === rises) to = at;
      else from = at;
    }
    return sunAt(planet, from).hour;
  };
  return [crosses(-planet.day / 2, 0), crosses(0, planet.day / 2)];
}
const FIVE_MINUTES = 5 / 60;
const near = (got: number, right: number, off: number) => expect(Math.abs(got - right), `${got} is not within ${off} of ${right}`).toBeLessThanOrEqual(off);

describe('where the sun is', () => {
  it.each([
    ['2027-06-21 12:00', 80.4, -33.6, 4 + 55 / 60, 19 + 5 / 60],
    ['2027-03-20 12:00', 57, -57, 6, 18],
    ['2027-12-21 12:00', 33.6, -80.4, 7 + 5 / 60, 16 + 55 / 60],
  ])('on the beach on %s: noon %d, midnight %d', (start, noon, midnight, rises, sets) => {
    const planet = beach(start);
    near(high(planet, 0), noon, 0.5);
    near(high(planet, 12), midnight, 0.5);
    near(high(planet, 24), noon, 0.5);
    const [up, down] = upAndDown(planet);
    near(up, rises, FIVE_MINUTES);
    near(down, sets, FIVE_MINUTES);
  });
  it('comes up in the east and stands in the south at noon; south of the equator in the north', () => {
    const { towards } = sunAt(beach(), 0);
    [0, 0.986, 0.166].forEach((n, i) => near(towards[i], n, 0.01));
    expect(sunAt(beach(), -6).towards[0]).toBeGreaterThan(0.5);
    expect(sunAt(beach(), 6).towards[0]).toBeLessThan(-0.5);
    near(high(beach(undefined, -33), 0), 33.6, 0.5);
    expect(sunAt(beach(undefined, -33), 0).towards[2]).toBeLessThan(-0.5);
  });
  it('goes by the planet that is written: its day, its year and its tilt', () => {
    near(high(rust, 0), 50, 0.5);
    near(high(rust, 15), -30, 0.5);
    near(high(rust, 30), 50, 0.5);
    [[50, 39.7], [100, 30], [200, 50]].forEach(([days, right]) => near(high(rust, days * 30), right, 0.5));
    const [up, down] = upAndDown(rust);
    near(up, 5 + 11 / 60, FIVE_MINUTES);
    near(down, 18 + 49 / 60, FIVE_MINUTES);
    near(((down - up) / 24) * 30, 17 + 1 / 60, FIVE_MINUTES);
  });
  it('is as high over the Moon at noon as can be, and as low 354 hours later', () => {
    const moon = planetOf({ planet: 'moon', latitude: 0, start: '2027-03-20 12:00' })!;
    near(high(moon, 0), 90, 0.5);
    near(high(moon, 354.35), -90, 0.5);
  });
  it('is the same every time it is asked', () => {
    expect(sunAt(beach(), 1234.5)).toEqual(sunAt(beach(), 1234.5));
  });
});

describe('what a scene says of its planet', () => {
  const read = (inside: string) => parseHolo(`composition "S" { environment { ${inside} } object "Box" { geometry: "box" } }`);
  it('has what it leaves unsaid from Earth, 45 degrees north and noon on 20 March', () => {
    expect(planetOf({ planet: {} })).toEqual({ ...PLANETS.earth, latitude: 45, season: 0, hour: 12 });
    expect(planetOf({ planet: { day: 30 } })).toMatchObject({ day: 30, gravity: 9.81 });
    expect(planetOf({ planet: 'earth', start: '2030-03-20 06:30' })).toMatchObject({ season: 0, hour: 6.5 });
    expect(planetOf({ latitude: 33 })).toBeUndefined();
  });
  it.each([
    ['planet: "erth"', 'earth, moon, mars'],
    ['planet: { day: 0 }', 'more than 0'],
    ['planet: { day: -5 }', 'more than 0'],
    ['planet: { year: 0 }', 'more than 0'],
    ['planet: { tilt: 120 }', 'from 0 to 90'],
    ['planet: "earth" latitude: 200', 'from -90 to 90'],
    ['planet: { gravity: -3 }', '0 or more'],
    ['planet: { sunlight: -1 }', '0 or more'],
    ['planet: { air: -1 }', '0 or more'],
    ['planet: "earth" start: "yesterday"', '2027-06-21 12:00'],
    ['planet: "earth" start: "2027-02-30 12:00"', '2027-06-21 12:00'],
    ['planet: { moons: 2 }', 'day, year, tilt, gravity, sunlight, air'],
    ['planet: "earth" day: 30', 'Write it inside: planet: { day: 30 }'],
    ['planet: "earth" gravity: 3', 'Write it inside: planet: { gravity: 3 }'],
    ['planet: "constructor"', 'earth, moon, mars'],
  ])('is refused by name when it is wrong: %s', (inside, allowed) => {
    // The last word that is written is the wrong one.
    const word = [...inside.matchAll(/(\w+): /g)].pop()![1];
    const { errors } = read(inside);
    expect(errors).toHaveLength(1);
    expect(`${errors[0].message} ${errors[0].suggestion}`).toContain(allowed);
    expect(errors[0].message).toContain(word);
    const source = `composition "S" { environment { ${inside} } }`;
    expect(validateCanonicalSource({ source, surface: 'holo' }).valid).toBe(false);
  });
  it('is not overruled by the gravity of a `world`, and that means what it did where there is no planet', () => {
    const both = parseHolo('composition "S" { world "W" { gravity: 3 } environment { planet: "earth" } }');
    expect(both.errors[0].message).toContain('"gravity"');
    expect(parseHolo('composition "S" { world "W" { gravity: 3 } environment { shadows: true } }').errors).toEqual([]);
    expect(read('gravity: 3').errors).toEqual([]);
  });
  it('is passed when it is right', () => {
    for (const inside of ['planet: "mars"', 'planet: { }', 'planet: { air: 0 gravity: 0 tilt: 90 } latitude: -90 start: "2028-02-29"']) expect(read(inside).errors).toEqual([]);
  });
  it('puts out the lamps that a scene without one is given, but not where it names a sky', () => {
    const lamps = (inside: string) => new SceneIRCompiler({}).compileComposition(read(inside).ast!).children!.filter(({ type }) => type.endsWith('Light')).length;
    expect(lamps('shadows: true')).toBe(2);
    expect(lamps('planet: "earth"')).toBe(0);
    expect(lamps('planet: "earth" skybox: "day"')).toBe(lamps('skybox: "day"'));
  });
});

describe('an export that cannot keep the planet', () => {
  const TARGETS = ['unity', 'godot', 'usd', 'usdz', 'urdf', 'sdf', 'mjcf', 'webgpu', 'visionos', 'openxr'] as const;
  it.each(TARGETS)('%s says so', async (target) => {
    const manager = new ExportManager({ useCircuitBreaker: false, useMemoryMonitoring: false });
    const ast = (inside: string) => parseHolo(`composition "S" { environment { ${inside} } object "Box" { geometry: "box" } }`).ast as HoloComposition;
    const { warnings } = await manager.export(target, ast('planet: "earth"'));
    expect(warnings).toContain(`The planet is lost: ${target} does not know "planet", so this scene has no day, night or seasons there.`);
    expect((await manager.export(target, ast('shadows: true'))).warnings.join()).not.toContain('planet');
  });
  it('Studio, which keeps it, says nothing', () => {
    expect(lostPlanets(parseHolo('composition "S" { environment { planet: "earth" } }').ast as HoloComposition, 'r3f')).toEqual([]);
  });
});
