/**
 * Things have a temperature. What is expected here is worked out from the physics by hand,
 * not read back from what the code gives.
 */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, PlaneGeometry, Scene, SphereGeometry, type BufferGeometry } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { airOf, glowOf, Heat, warmthOf, type Air } from '../utils/heat';
import { DrawnTogether } from '../utils/drawnTogether';

type Said = Record<string, unknown>;
type Three = [number, number, number];
interface Node { id?: string; type: string; props: Said; children?: Node[] }

const compile = (text: string) => {
  const read = parseHolo(`composition "S" { ${text} }`);
  expect(read.errors ?? []).toEqual([]);
  return new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node;
};
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const propsOf = (words: string) => all(compile(`object "It" { geometry: "box" ${words} }`)).find(({ id }) => id === 'It')!.props;

/** A thing as MeshNode draws it. */
function thing(words: string, at: Three, size: Three, shape: BufferGeometry = new BoxGeometry(1, 1, 1)): Mesh {
  const mesh = new Mesh(shape, new MeshPhysicalMaterial({ color: '#888888' }));
  const props = propsOf(words);
  mesh.userData = { body: bodyOf(props), warmth: warmthOf(props) };
  mesh.position.set(...at);
  mesh.scale.set(...size);
  return mesh;
}
const CUBE: Three = [0.05, 0.05, 0.05];
const AIR: Air = { temperature: 20, clock: 1 };
function run(root: Scene, seconds: number, air = AIR, heat = new Heat(), step = 0.1): Heat {
  for (let done = 0; done < seconds - 1e-9; done += step) heat.update(root, step, air);
  return heat;
}
const scene = (...things: (Mesh | Group)[]) => new Scene().add(...things);
const joules = (mass: number, each: number, by: number) => mass * each * by;

describe('the words', () => {
  it('how warm a thing is, and that it stays so, come through', () => {
    expect(warmthOf(propsOf('temperature: 400 stays_at: true material: "steel"'))).toEqual({ temperature: 400, stays: true, glows: true, stiff: 2e11, weighs: 7850, conductivity: 50, holds: 7850 * 490 });
    expect(warmthOf(propsOf('temperature: -5'))).toMatchObject({ temperature: -5, stays: false });
    expect(warmthOf(propsOf(''))).toMatchObject({ temperature: null, stays: false });
  });
  it.each([['skybox: "studio"'], ['skybox: "nowhere"'], ['shadows: true'], ['']])('the air and the clock come through beside: %s', (beside) => {
    const node = all(compile(`environment { ${beside} temperature: 5 humidity: 30 clock: 60 }`)).find(({ type }) => type === 'Environment')!;
    expect(airOf(node.props)).toEqual({ temperature: 5, clock: 60, humidity: 30, asked: true });
  });
  it('without them the air is 20 and time is real', () => {
    expect(airOf()).toEqual({ temperature: 20, clock: 1, humidity: 50 });
    expect(airOf({ temperature: 'hot', clock: NaN, humidity: 'wet' })).toEqual({ temperature: 20, clock: 1, humidity: 50 });
    expect(airOf({ clock: -5 }).clock).toBe(0);
    expect([airOf({ humidity: -5 }).humidity, airOf({ humidity: 180 }).humidity]).toEqual([0, 100]);
  });
  it('nothing is colder than cold can be', () => {
    expect(warmthOf({ temperature: -900 }).temperature).toBe(-273.15);
    expect(warmthOf({ temperature: 'hot' }).temperature).toBe(null);
  });
  it('what says nothing sensible of what it is made of is as a plastic', () => {
    expect(warmthOf({ madeOf: { density: 'heavy', conductivity: NaN } })).toMatchObject({ conductivity: 0.2, holds: 1050 * 1500 });
  });
});

describe('the air', () => {
  it('a warm thing cools as Newton and Stefan say', () => {
    // Steel, 5 cm: 0.98125 kg, 0.015 m². Two close temperatures, so the two laws are one number.
    const cube = thing('material: "steel" temperature: 30', [0, 1, 0], CUBE);
    const h = 5 + 0.9 * 5.67e-8 * 4 * 297.5 ** 3;
    const expected = 20 + 10 * Math.exp((-h * 0.015 * 1800) / (0.98125 * 490));
    expect(run(scene(cube), 1800).of(cube)).toBeCloseTo(expected, 1);
  });
  it('red-hot, it loses far more by its light than to the air', () => {
    const cube = thing('material: "steel" temperature: 900', [0, 1, 0], CUBE);
    const watts = 0.015 * (5 * 880 + 0.9 * 5.67e-8 * (1173.15 ** 4 - 293.15 ** 4));
    expect(900 - run(scene(cube), 1).of(cube)!).toBeCloseTo(watts / (0.98125 * 490), 1);
  });
  it('a cold thing warms, and stops at the warmth of the air', () => {
    const ice = thing('material: "ice" temperature: -20', [0, 1, 0], CUBE);
    const heat = run(scene(ice), 60, { temperature: 20, clock: 60 });
    expect(heat.of(ice)).toBeGreaterThan(-20);
    expect(run(scene(ice), 60, { temperature: 20, clock: 100_000 }, heat).of(ice)).toBeCloseTo(20, 3);
  });
  it('a big thing keeps warm longer than a small one', () => {
    const [small, big] = [thing('material: "stone" temperature: 80', [0, 1, 0], CUBE), thing('material: "stone" temperature: 80', [3, 1, 0], [0.5, 0.5, 0.5])];
    const heat = run(scene(small, big), 600);
    expect(heat.of(big)! - heat.of(small)!).toBeGreaterThan(10);
  });
  it('the clock makes it go faster and changes nothing else', () => {
    const cube = () => thing('material: "steel" temperature: 90', [0, 1, 0], CUBE);
    const [slow, fast] = [cube(), cube()];
    const real = run(scene(slow), 600).of(slow)!;
    expect(run(scene(fast), 10, { temperature: 20, clock: 60 }).of(fast)).toBeCloseTo(real, 1);
    const still = cube();
    expect(run(scene(still), 10, { temperature: 20, clock: 0 }).of(still)).toBe(90);
  });
});

describe('touching', () => {
  /** Two cubes side by side, for so short a time that the air hardly counts. */
  const pair = (a: string, b: string, apart = 0) => [thing(a, [0, 1, 0], CUBE), thing(b, [0.05 + apart, 1, 0], CUBE)];
  it('heat that leaves one comes to the other, and none is made', () => {
    // What the air does to each is the same apart as together, so the difference is what went between them.
    const after = (apart: number) => {
      const [hot, cold] = pair('material: "copper" temperature: 100', 'material: "ice" temperature: 0', apart);
      const heat = run(scene(hot, cold), 5);
      // Ice at 0 gets no warmer: what comes to it melts it, at 334 kJ a kilo.
      const ice = 917 * 0.05 ** 3;
      expect(heat.of(cold)).toBe(0);
      return [joules(8960 * 0.05 ** 3, 385, heat.of(hot)!), joules(ice, 334_000, 1 - heat.left(cold)!)];
    };
    const [together, alone] = [after(0), after(1)];
    const [lost, got] = [alone[0] - together[0], together[1] - alone[1]];
    expect(lost).toBeGreaterThan(100);
    expect(Math.abs(lost - got) / lost).toBeLessThan(0.005);
  });
  it('they end at the same warmth, between the two and never past it', () => {
    const [hot, cold] = pair('material: "copper" temperature: 100', 'material: "copper" temperature: 40');
    const heat = new Heat();
    heat.update(scene(hot, cold), 0.1, { temperature: 70, clock: 100_000 });
    expect(heat.of(hot)).toBeCloseTo(70, 3);
    expect(heat.of(cold)).toBeCloseTo(70, 3);
  });
  // Harbor's probe of 2026-12-28. Straight sums would have both at 70 at once.
  it('a long step goes as far as many short ones would, and no further', () => {
    const [hot, cold] = pair('material: "copper" temperature: 100', 'material: "copper" temperature: 40');
    const heat = new Heat();
    heat.update(scene(hot, cold), 1, { temperature: 70, clock: 60 });
    // 0.05² / (1/2000 + 2 x 0.025/385) = 3.97 watts a degree, between two of 1.12 kg of 385 each.
    const expected = 70 + 30 * Math.exp((-3.97 * 60 * 2) / 431.2);
    expect(heat.of(hot)).toBeGreaterThan(expected - 1);
    expect(heat.of(hot)).toBeLessThan(expected + 0.5);
  });
  it('as much goes over as the two and the joint let through', () => {
    const [hot, cold] = pair('material: "steel" temperature: 100', 'material: "stone" temperature: 0');
    const wide = 0.05 ** 2;
    const watts = (100 * wide) / (0.025 / 50 + 1 / 2000 + 0.025 / 2.8);
    const took = joules(2600 * 0.05 ** 3, 790, run(scene(hot, cold), 1, { temperature: 0, clock: 1 }).of(cold)!);
    expect(took / watts).toBeGreaterThan(0.93);
    expect(took / watts).toBeLessThan(1.02);
  });
  it('on a hot stove copper is ahead of steel, steel of glass, and glass of wood', () => {
    const stove = thing('material: "steel" temperature: 200 stays_at: true', [0, 0.5, 0], [2, 1, 1]);
    const on = ['copper', 'steel', 'glass', 'wood'].map((stuff, i) => thing(`material: "${stuff}"`, [i * 0.3 - 0.5, 1.025, 0], CUBE));
    const heat = run(scene(stove, ...on), 30);
    const warm = on.map((one) => heat.of(one)!);
    expect([...warm].sort((a, b) => b - a)).toEqual(warm);
    // Copper: 0.05² / (1/2000 + 0.025/385) = 4.43 watts a degree, into 1.12 kg of 385 each.
    expect(warm[0]).toBeGreaterThan(20 + 180 * (1 - Math.exp((-4.43 * 30) / 431)) - 1.5);
    expect(warm[0]).toBeLessThan(20 + 180 * (1 - Math.exp((-4.43 * 30) / 431)) + 1.5);
    expect(warm[3]).toBeLessThan(21);
    expect(heat.of(stove)).toBe(200);
  });
  it('what stays hot is as hot at its side, however thick it is', () => {
    const on = (high: number) => {
      const cube = thing('material: "copper"', [0, 1.025, 0], CUBE);
      return run(scene(thing('material: "wood" temperature: 200 stays_at: true', [0, 1 - high / 2, 0], [1, high, 1]), cube), 5).of(cube)!;
    };
    expect(on(1)).toBeCloseTo(on(0.02), 0);
    expect(on(1)).toBeGreaterThan(25);
  });
  it('what does not touch gets nothing', () => {
    const [stove, cube] = pair('temperature: 400 stays_at: true', 'material: "copper"', 0.02);
    expect(run(scene(stove, cube), 60).of(cube)).toBe(20);
  });
  it('a turned thing touches where it is, not where a box round it would be', () => {
    const wall = thing('temperature: 400 stays_at: true', [0, 1, 0], [4, 2, 0.1]);
    wall.rotation.y = Math.PI / 4;
    const cube = thing('material: "copper"', [1, 1, 1], CUBE);
    expect(run(scene(wall, cube), 60).of(cube)).toBe(20);
  });
  it('a ball touches where it is round, and with less of itself than a box', () => {
    const plate = () => thing('temperature: 300 stays_at: true', [0, 0.5, 0], [2, 1, 2]);
    const ball = (at: Three) => thing('material: "steel"', at, [0.2, 0.2, 0.2], new SphereGeometry(0.5, 16, 16));
    const [round, square] = [ball([0, 1.1, 0]), thing('material: "steel"', [0, 1.1, 0], [0.2, 0.2, 0.2])];
    const [a, b] = [run(scene(plate(), round), 60).of(round)!, run(scene(plate(), square), 60).of(square)!];
    expect(a).toBeGreaterThan(20.5);
    expect(b - 20).toBeGreaterThan(3 * (a - 20));
    // Past the corner: the boxes round them meet, the ball does not reach.
    const beside = ball([1.09, 1.09, 0]);
    expect(run(scene(plate(), beside), 60).of(beside)).toBe(20);
    const [hot, near] = [thing('temperature: 300 stays_at: true', [0, 1, 0], [0.2, 0.2, 0.2], new SphereGeometry(0.5, 16, 16)), ball([0.18, 1.18, 0])];
    expect(run(scene(hot, near), 60).of(near)).toBe(20);
    near.position.set(0.2, 1, 0);
    expect(run(scene(hot, near), 60).of(near)).toBeGreaterThan(20);
  });
  /** The watts that go for each degree from what stays at 20.1 into a steel ball of 4 cm at 20. The air does not count yet. */
  const into = (other: Mesh, ball: Mesh) => ((run(scene(other, ball), 1).of(ball)! - 20) * (4 / 3) * Math.PI * 0.02 ** 3 * 7850 * 490) / 0.1;
  const steelBall = (at: Three, words = 'material: "steel"') => thing(words, at, [0.04, 0.04, 0.04], new SphereGeometry(0.5, 64, 64));
  // Each of these was worked out with the ball in 120,000 pieces: 0.0334 on a plate, 0.2263 on water and 0.0161 from ball to ball.
  it.each<[string, number, () => Mesh]>([
    ['on steel, at a spot and through the air round it', 0.0334, () => thing('material: "steel" temperature: 20.1 stays_at: true', [0, -0.05, 0], [1, 0.1, 1])],
    ['on water, and through the water round it', 0.2263, () => thing('material: "water" temperature: 20.1 stays_at: true', [0, -0.05, 0], [1, 0.1, 1])],
  ])('a ball gets its heat %s', (_, watts, under) => expect(Math.abs(into(under(), steelBall([0, 0.02, 0])) / watts - 1)).toBeLessThan(0.05));
  it('two balls side by side pass it on through one narrow gap', () => {
    const [hot, cold] = [steelBall([0, 1, 0], 'material: "steel" temperature: 20.1'), steelBall([0.04, 1, 0])];
    expect(Math.abs(into(hot, cold) / 0.0161 - 1)).toBeLessThan(0.1);
  });
  it('a ball in water takes its heat from all that is under', () => {
    const got = (deep: number) => into(thing('material: "water" temperature: 20.1 stays_at: true', [0, -0.05, 0], [1, 0.1, 1]), steelBall([0, 0.02 - deep, 0]));
    const each = (deep: number) => (2 * Math.PI * 0.02 * deep) / (1 / 2000 + 0.02 / 50);
    expect(got(0.01) / each(0.01)).toBeCloseTo(1, 1);
    expect(got(0.02) / each(0.02)).toBeCloseTo(1, 1);
  });
  it('a ball 6 mm off does not touch, and one 4 mm off does', () => {
    const plate = () => thing('temperature: 90 stays_at: true', [0, -0.05, 0], [1, 0.1, 1]);
    const [near, far] = [steelBall([0, 0.024, 0]), steelBall([0, 0.026, 0])];
    expect(run(scene(plate(), near), 60).of(near)).toBeGreaterThan(20);
    expect(run(scene(plate(), far), 60).of(far)).toBe(20);
    // Off a corner too, the plate's being at 0.5 and 0.
    const off = (gap: number) => steelBall([0.5 + (0.02 + gap) * Math.SQRT1_2, (0.02 + gap) * Math.SQRT1_2, 0]);
    const [close, apart] = [off(0.003), off(0.0065)];
    expect(run(scene(plate(), close), 60).of(close)).toBeGreaterThan(20);
    expect(run(scene(plate(), apart), 60).of(apart)).toBe(20);
  });
  it('a flat thing has some thickness: a wide ground hardly warms', () => {
    const ground = thing('material: "stone"', [0, 0, 0], [20, 20, 1], new PlaneGeometry(1, 1));
    ground.rotation.x = -Math.PI / 2;
    const hot = thing('material: "steel" temperature: 300', [0, 0.025, 0], CUBE);
    const heat = run(scene(ground, hot), 60);
    expect(heat.of(ground)! - 20).toBeLessThan(0.1);
    expect(heat.of(ground)).toBeGreaterThan(20);
  });
});

describe('what a scene can hold', () => {
  it('nothing is worked out where no temperature is said', () => {
    const [a, b] = [thing('material: "steel"', [0, 1, 0], CUBE), thing('stays_at: true', [0.05, 1, 0], CUBE)];
    expect(run(scene(a, b), 1, { temperature: 5, clock: 1 }).of(a)).toBeUndefined();
  });
  it('a thing with no shape of its own hands what it says to its parts, and a part may say otherwise', () => {
    const whole = new Group();
    whole.userData = { holds: bodyOf({}), warmth: warmthOf({ temperature: 90, stays_at: true }) };
    const [says, not] = [thing('temperature: 10', [0, 1, 0], CUBE), thing('', [1, 1, 0], CUBE)];
    whole.add(says, not);
    const heat = run(scene(whole), 1);
    expect(heat.of(not)).toBe(90);
    expect(heat.of(says)).toBeCloseTo(10, 0);
  });
  it('a part of a thing with a shape does not take what that says', () => {
    const pan = new Group().add(thing('temperature: 90', [0, 1, 0], CUBE), new Group().add(thing('', [1, 1, 0], CUBE)));
    const heat = run(scene(pan), 0.1);
    expect(heat.of(pan.children[1].children[0])).toBe(20);
  });
  it('it keeps its warmth when it moves, turns or grows, and starts again when the scene says another', () => {
    const cube = thing('material: "copper" temperature: 90', [0, 1, 0], CUBE);
    const root = scene(cube);
    const heat = run(root, 600);
    const now = heat.of(cube)!;
    expect(now).toBeLessThan(80);
    cube.position.x = 3;
    cube.rotation.set(1, 2, 3);
    cube.scale.setScalar(0.5);
    run(root, 0.1, AIR, heat);
    expect(heat.of(cube)).toBeCloseTo(now, 1);
    cube.userData = { ...cube.userData, warmth: warmthOf(propsOf('material: "copper" temperature: 200')) };
    run(root, 0.1, AIR, heat);
    expect(heat.of(cube)).toBeCloseTo(200, 0);
  });
  it('what is out of sight is let go of', () => {
    const cube = thing('temperature: 90', [0, 1, 0], CUBE);
    const other = thing('temperature: 90', [1, 1, 0], CUBE);
    const root = scene(cube, other);
    const heat = run(root, 1);
    cube.visible = false;
    expect(run(root, 0.1, AIR, heat).of(cube)).toBeUndefined();
  });
});

describe('the glow', () => {
  const lightOf = (mesh: Mesh) => (mesh.material as MeshPhysicalMaterial).emissive;
  const hot = (degrees: number, words = '') => thing(`material: "steel" temperature: ${degrees} ${words}`, [0, 1, 0], CUBE);
  it('is dark at 500, a dull red at 650, and brighter and paler from there', () => {
    expect(glowOf(500).getHex()).toBe(0);
    const [dull, orange, pale] = [650, 1000, 2500].map(glowOf);
    expect(dull.r).toBeGreaterThan(0.05);
    expect(dull.r).toBeLessThan(0.3);
    expect(dull.g / dull.r).toBeLessThan(0.1);
    expect(orange.r).toBeGreaterThan(dull.r);
    expect(orange.g / orange.r).toBeGreaterThan(dull.g / dull.r);
    expect(orange.b / orange.r).toBeLessThan(0.05);
    expect(pale.g / pale.r).toBe(1);
    expect(pale.b / pale.r).toBeGreaterThan(0.2);
  });
  it('is seen on the thing, and goes out when it has cooled, leaving the light it had', () => {
    const cube = hot(900);
    const surface = cube.material as MeshPhysicalMaterial;
    surface.emissive.set(0, 0, 0.5);
    const heat = new Heat();
    run(scene(cube), 0.1, AIR, heat);
    expect(lightOf(cube).r).toBeGreaterThan(0.5);
    expect(lightOf(cube).b).toBeCloseTo(0.5, 2);
    run(scene(cube), 10, { temperature: 20, clock: 1000 }, heat);
    expect(heat.of(cube)).toBeLessThan(100);
    expect(lightOf(cube).toArray()).toEqual([0, 0, 0.5]);
  });
  it('goes when the scene is no longer live', () => {
    const cube = hot(900);
    const heat = run(scene(cube), 0.1);
    heat.stop();
    expect(lightOf(cube).getHex()).toBe(0);
  });
  // A flame has its colour from what burns in it. The glow here is that of something solid.
  describe('a flame keeps its own colour', () => {
    const flame = (words = '', p: Three = [0, 1, 0]) => thing(`color: "#2266ff" temperature: 1400 stays_at: true ${words}`, p, CUBE);
    const BLUE = [0, 0.2, 1];
    it.each(['', '@glowing', 'emissive: "#2266ff"', 'material: "glowing"'])('said as: %s', (words) => {
      const one = flame(words);
      lightOf(one).fromArray(BLUE);
      const heat = run(scene(one), 0.5);
      expect(lightOf(one).toArray()).toEqual(BLUE);
      expect((one.material as MeshPhysicalMaterial).userData.glows).toBeUndefined();
      expect(heat.of(one)).toBe(1400);
    });
    it('and heats what it touches, which does glow', () => {
      const [fire, steel] = [flame(), thing('material: "steel"', [CUBE[0], 1, 0], CUBE)];
      lightOf(fire).fromArray(BLUE);
      const heat = run(scene(fire, steel), 20, { temperature: 20, clock: 600 });
      expect(heat.of(steel)).toBeGreaterThan(600);
      expect(lightOf(steel).r).toBeGreaterThan(0);
      expect(lightOf(fire).toArray()).toEqual(BLUE);
    });
    it('also as a part of something made of steel', () => {
      const node = compile('object "Torch" { material: "steel" object "Pole" { geometry: "box" } object "Flame" { geometry: "sphere" color: "#2266ff" temperature: 1400 } }');
      const says = (name: string) => warmthOf(all(node).find(({ props, id }) => id === name || props.name === name)!.props).glows;
      expect(says('Flame')).toBe(false);
    });
    it('steel that is no longer said to be steel stops glowing', () => {
      const cube = hot(900, 'stays_at: true');
      const heat = run(scene(cube), 0.1);
      expect(lightOf(cube).r).toBeGreaterThan(0);
      cube.userData.warmth = warmthOf(propsOf('temperature: 900 stays_at: true'));
      run(scene(cube), 0.5, AIR, heat);
      expect(lightOf(cube).getHex()).toBe(0);
    });
  });
  it('a thing taken away while it glows, whose surface went first, is let go of', () => {
    const cube = hot(900);
    const root = scene(cube);
    const heat = run(root, 0.1);
    cube.material = new MeshBasicMaterial();
    root.remove(cube);
    expect(() => heat.stop()).not.toThrow();
  });
  it('a light given to it while it glows is its own from then on', () => {
    const cube = hot(900, 'stays_at: true');
    const heat = run(scene(cube), 0.1);
    lightOf(cube).set(0, 1, 0);
    run(scene(cube), 0.5, AIR, heat);
    expect(lightOf(cube).g).toBeCloseTo(1 + glowOf(900).g, 3);
    heat.stop();
    expect(lightOf(cube).toArray()).toEqual([0, 1, 0]);
  });
  it('one of two alike that begins to glow is drawn by itself', () => {
    const [one, other, third] = [hot(900), thing('material: "steel"', [1, 1, 0], CUBE), thing('material: "steel"', [2, 1, 0], CUBE)];
    const root = scene(one, other, third);
    const together = new DrawnTogether(() => root);
    together.gather();
    const seen = (mesh: Mesh) => (mesh.material as MeshPhysicalMaterial).visible;
    expect([one, other, third].map(seen)).toEqual([false, false, false]);
    run(root, 0.1);
    together.group.updateMatrixWorld();
    expect([one, other, third].map(seen)).toEqual([true, false, false]);
  });
});
