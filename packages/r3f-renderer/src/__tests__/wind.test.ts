/** Blown air carries heat, and bends steam and flames. What is expected is worked out by hand from the physics. */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, Scene, Sprite, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { windOf } from '../utils/wind';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
/** From the words of a scene, in a holder of its own as the window has it. */
function thing(words: string, at: Three, size: Three): Mesh {
  const read = parseHolo(`composition "S" { object "It" { ${words} } }`);
  expect(read.errors ?? []).toEqual([]);
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { props } = all(new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node).find(({ id }) => id === 'It')!;
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial());
  mesh.userData = { body: bodyOf(props), warmth: warmthOf(props) };
  mesh.position.set(...at);
  mesh.scale.set(...size);
  const holder = new Group().add(mesh);
  holder.userData = { wind: windOf(props) };
  return mesh;
}
const scene = (...things: Mesh[]) => {
  const root = new Scene().add(...things.map(({ parent }) => parent!));
  root.updateMatrixWorld(true);
  return root;
};
const CUBE: Three = [0.04, 0.04, 0.04];
/** Its mouth is at x = -0.1 and it blows along x. */
const blower = (said = 'strength: 20', words = '', { y = 0.02, z = 0, wide = 0.1 } = {}) =>
  thing(`@wind(direction: [1, 0, 0], ${said}) ${words}`, [-0.15, y, z], [0.1, wide, wide]);
const STILL: Air = { temperature: 20, clock: 1 };
function warm(root: Scene, seconds: number, air = STILL, heat = new Heat()): Heat {
  for (let done = 0; done < seconds - 1e-6; done += 0.1 * air.clock) heat.update(root, 0.1, air);
  return heat;
}
const degrees = (one: Mesh, seconds: number, ...rest: Mesh[]) => warm(scene(one, ...rest), seconds, { ...STILL, clock: seconds > 1000 ? 100 : 1 }).of(one)!;
const steel = (at = 100, where: Three = [0, 0.02, 0]) => thing(`material: "steel" temperature: ${at}`, where, CUBE);

describe('wind carries heat', () => {
  // 3.4 √(20 / 0.04) W/m²K over its 0.0096 m², besides still air and light.
  const watts = 3.4 * Math.sqrt(20 / 0.04) * 0.0096;
  const holds = warmthOf({ madeOf: { density: 7850, specificHeat: 490, conductivity: 45 } }).holds * 0.04 ** 3;
  it('as much as the rule for a ball says', () => {
    const still = degrees(steel(), 60);
    const windy = degrees(steel(), 60, blower());
    const real = Math.log((still - 20) / (windy - 20)) / 60;
    const said = thing('material: "steel"', [0, 0, 0], CUBE).userData.warmth.holds * 0.04 ** 3;
    expect(real / (watts / said)).toBeCloseTo(1, 2);
    expect(holds).toBeGreaterThan(0);
  });
  it('from the thing that blows, if that is warm, and never past it', () => {
    const cold = steel(20);
    expect(degrees(cold, 20_000, blower('strength: 20', 'temperature: 100 stays_at: true'))).toBeGreaterThan(80);
    expect(degrees(steel(20), 20_000, blower('strength: 20', 'temperature: 100 stays_at: true'))).toBeLessThan(100);
    expect(degrees(steel(20), 600, blower())).toBeCloseTo(20, 6);
  });
  it('and is as warm as the air by the time a wind that fades is gone', () => {
    const at = (said: string) => degrees(steel(20), 300, blower(`strength: 20, ${said}`, 'temperature: 100 stays_at: true'));
    const [whole, half, slow] = [at('radius: 0.16'), at('radius: 0.16, falloff: "linear"'), at('radius: 0.16, falloff: "quadratic"')];
    expect(half).toBeGreaterThan(20.5);
    expect(half).toBeLessThan(slow);
    expect(slow).toBeLessThan(whole);
    expect(at('radius: 0.05')).toBeCloseTo(degrees(steel(20), 300, blower('strength: 0.0', 'temperature: 100 stays_at: true')), 6);
  });
  it('and is less warm where it is slower, having mixed with the air', () => {
    // At about half its reach it goes half as fast, and is half as much warmer than the air.
    const is = degrees(steel(20), 20_000, blower('strength: 20, radius: 0.16, falloff: "linear"', 'temperature: 100 stays_at: true'));
    const kept = 1 - (0.08 - 0.0025) / 0.16; // things are felt 2.5 mm off
    const gets = 3.4 * Math.sqrt((20 * kept) / 0.04) * (20 + 80 * kept - is);
    const gives = 5 * (is - 20) + 0.9 * 5.67e-8 * ((is + 273.15) ** 4 - 293.15 ** 4);
    expect(gets / gives).toBeCloseTo(1, 1);
  });
  it('melts ice many times sooner than still air as warm', () => {
    const left = (...rest: Mesh[]) => {
      const ice = thing('material: "ice" temperature: 0', [0, 0.02, 0], CUBE);
      return 1 - warm(scene(ice, ...rest), 120, { temperature: 60, clock: 10 }).left(ice)!;
    };
    expect(left(blower()) / left()).toBeGreaterThan(5);
  });
  it('only to what it reaches, and only as much of it', () => {
    const still = degrees(steel(), 60);
    const rate = (...rest: Mesh[]) => Math.log((still - 20) / (degrees(steel(), 60, ...rest) - 20));
    const full = rate(blower());
    expect(rate(blower('strength: 20', '', { z: 0.2 }))).toBeCloseTo(0, 6);
    expect(rate(thing('@wind(direction: [-1, 0, 0], strength: 20)', [-0.15, 0.02, 0], [0.1, 0.1, 0.1]))).toBeCloseTo(0, 6);
    expect(rate(blower('strength: 20', '', { z: 0.0564 })) / full).toBeCloseTo(0.5, 1);
    expect(rate(blower('strength: 20, radius: 0.07'))).toBeCloseTo(0, 6); // it stands 0.08 from it
    const fan = (way: number) => thing(`@wind(direction: [${way}, 0, 0], strength: 20)`, [0.03, 0.02, 0], [0.005, 0.1, 0.1]);
    const behind = rate(fan(1));
    expect(rate(fan(-1)) / behind).toBeGreaterThan(10);
    const wall = (where: Three) => thing('temperature: 20', where, [0.005, 0.1, 0.1]);
    expect(rate(blower(), wall([-0.06, 0.02, 0]))).toBeCloseTo(0, 2);
    expect(rate(blower(), wall([0.06, 0.02, 0])) / full).toBeCloseTo(1, 1);
  });
  it('does not blow a fire out', () => {
    const stick = () => thing('material: "wood" temperature: 400', [0, 0.015, 0], [0.1, 0.03, 0.03]);
    const [one, other] = [stick(), stick()];
    const [windy, still] = [warm(scene(one, blower()), 120), warm(scene(other), 120)];
    expect(windy.left(one)).toBeCloseTo(still.left(other)!, 6);
    expect(windy.side(one)! / still.side(other)!).toBeCloseTo(1, 2);
  });
});

describe('steam and flames in the wind', () => {
  const puffs = (words: string, ...rest: Mesh[]) => {
    const pot = thing(words, [0, 0.05, 0], [0.1, 0.1, 0.1]);
    const heat = warm(scene(pot, ...rest), 3);
    const all: Sprite[] = [];
    heat.group.traverse((one) => void ((one as Sprite).isSprite && all.push(one as Sprite)));
    return all;
  };
  const middle = (all: Sprite[]) => all.reduce((sum, { position }) => sum + position.x, 0) / all.length;
  const highest = (all: Sprite[]) => Math.max(...all.map(({ position }) => position.y));
  const over = (strength: number) => thing(`@wind(direction: [1, 0, 0], strength: ${strength})`, [-0.4, 0.2, 0], [0.1, 0.4, 0.4]);
  const POT = 'material: "water" temperature: 100';
  const LOG = 'material: "wood" temperature: 500';
  it('steam goes along with it and is soon gone', () => {
    const [still, windy] = [puffs(POT, thing('material: "steel" temperature: 300 stays_at: true', [0, -0.05, 0], [0.2, 0.1, 0.2])), puffs(POT, thing('material: "steel" temperature: 300 stays_at: true', [0, -0.05, 0], [0.2, 0.1, 0.2]), over(3))];
    expect(still.length).toBe(12);
    expect(middle(windy) - middle(still)).toBeGreaterThan(1);
    const seen = (all: Sprite[]) => all.reduce((sum, { scale }) => sum + scale.x ** 2, 0);
    expect(seen(windy)).toBeLessThan(seen(still) / 5);
  });
  it('flames lean over and stay as long', () => {
    const [still, windy] = [puffs(LOG), puffs(LOG, over(5))];
    expect(middle(windy) - middle(still)).toBeGreaterThan(0.05);
    expect(highest(windy)).toBeLessThan(highest(still) - 0.1);
    const long = (all: Sprite[]) => Math.max(...all.map(({ position: { x, y } }) => Math.hypot(x, y - 0.1)));
    expect(long(windy)).toBeCloseTo(long(still), 1);
  });
  it('neither does where something shelters them', () => {
    const wall = thing('temperature: 20', [-0.2, 0.3, 0], [0.02, 0.6, 0.6]);
    expect(middle(puffs(LOG, over(5), wall))).toBeCloseTo(middle(puffs(LOG)), 6);
  });
});

describe('what the ability says', () => {
  it('and what it does not say is as in the language', () => {
    expect(windOf({ wind: {} })).toMatchObject({ speed: 5, reach: 100, way: { x: 1, y: 0, z: 0 } });
    expect(windOf({ wind: { direction: [0, 0, -2], strength: 3, radius: 1 } })).toMatchObject({ speed: 3, reach: 1, way: { x: 0, z: -1 } });
    expect([{}, { wind: { strength: 0 } }, { wind: { direction: [0, 0, 0] } }, { wind: true }].map((props) => windOf(props))).toEqual([undefined, undefined, undefined, undefined]);
  });
});
