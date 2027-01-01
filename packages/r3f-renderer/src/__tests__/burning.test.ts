/** Wood chars and burns. What is expected here is worked out from the physics by hand. */
import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, Mesh, MeshPhysicalMaterial, Scene, Sprite, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function thing(words: string, at: Three, size: Three): Mesh {
  const read = parseHolo(`composition "S" { object "It" { geometry: "box" ${words} } }`);
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { props } = all(new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node).find(({ id }) => id === 'It')!;
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial({ color: '#888888' }));
  mesh.userData = { body: bodyOf(props), warmth: warmthOf(props) };
  mesh.position.set(...at);
  mesh.scale.set(...size);
  return mesh;
}
const scene = (...things: Mesh[]) => new Scene().add(...things);
const AIR: Air = { temperature: 20, clock: 1 };
/** `seconds` of the scene's own time. */
function run(root: Scene, seconds: number, heat = new Heat(), air = AIR): Heat {
  for (let done = 0; done < seconds - 1e-6; done += 0.1 * air.clock) heat.update(root, 0.1, air);
  return heat;
}
const boxOf = (one: Mesh) => (one.updateWorldMatrix(true, false), new Box3().setFromObject(one));
const sizeOf = (one: Mesh) => boxOf(one).getSize(new Vector3());
const flamesOf = (heat: Heat) => {
  const all: Sprite[] = [];
  heat.group.traverse((one) => void ((one as Sprite).isSprite && all.push(one as Sprite)));
  return all;
};
const STICK = (at = 400, words = '', stands: Three = [0, 0.015, 0], size: Three = [0.2, 0.03, 0.03]) => thing(`material: "wood" temperature: ${at} ${words}`, stands, size);
const colourOf = (one: Mesh) => (one.material as MeshPhysicalMaterial).color;
/** 0.65 mm a minute goes from every side. */
const less = (metres: number, minutes: number) => metres - (2 * 0.65 * minutes) / 1000;

describe('burning', () => {
  it('goes 0.65 mm a minute from every side, so a stick gets thin and stays long, on the same foot', () => {
    const stick = STICK();
    const heat = run(scene(stick), 600);
    const { x, y, z } = sizeOf(stick);
    expect(y).toBeCloseTo(less(0.03, 10), 3);
    expect(z).toBeCloseTo(y, 6);
    expect(x).toBeCloseTo(less(0.2, 10), 3);
    expect(heat.left(stick)! / ((less(0.03, 10) ** 2 * less(0.2, 10)) / (0.2 * 0.03 ** 2))).toBeCloseTo(1, 1);
    expect(boxOf(stick).min.y).toBeCloseTo(0, 4);
  });
  it('goes as far with a fast clock', () => {
    const left = (clock: number) => {
      const stick = STICK();
      return run(scene(stick), 600, new Heat(), { ...AIR, clock }).left(stick)!;
    };
    expect(Math.abs(left(60) - left(1))).toBeLessThan(0.04);
  });
  it('lying askew it gets thin too, and comes down with what holds it', () => {
    const stick = STICK(400, '', [0, 0.1, 0]);
    stick.rotation.set(0, 0.6, Math.PI / 2);
    stick.updateWorldMatrix(true, false);
    const { y } = boxOf(stick).min;
    run(scene(stick), 600);
    expect(stick.scale.x).toBeCloseTo(less(0.2, 10), 3);
    expect(boxOf(stick).min.y).toBeCloseTo(y, 4);
  });
  it('does not begin below 350, and warming does not use it up', () => {
    const stick = STICK(20, '', [0, 0.015, 0]);
    const heat = run(scene(stick, thing('material: "steel" temperature: 340 stays_at: true', [0, -0.05, 0], [1, 0.1, 1])), 20_000, new Heat(), { temperature: 340, clock: 100 });
    expect(heat.of(stick)).toBeGreaterThan(330);
    expect([heat.left(stick), flamesOf(heat).length]).toEqual([1, 0]);
  });
  it('keeps itself hot, and flames stand over it until all of it is gone', () => {
    const stick = STICK(360);
    const root = scene(stick);
    const heat = run(root, 300);
    expect(heat.of(stick)).toBeGreaterThan(380);
    expect(heat.of(stick)).toBeLessThan(450);
    expect(flamesOf(heat).length).toBeGreaterThan(3);
    for (const flame of flamesOf(heat)) expect(flame.position.y).toBeGreaterThan(0);
    run(root, 1500, heat);
    expect([heat.left(stick), stick.visible, heat.group.children.length]).toEqual([0, false, 0]);
    heat.stop();
    expect([stick.visible, stick.scale.y, stick.position.y]).toEqual([true, 0.03, 0.015]);
  });
  it('goes out between cold steel, and stays black', () => {
    const board = STICK(400, '', [0, 0.005, 0], [0.3, 0.01, 0.3]);
    const plate = (y: number) => thing('material: "steel" temperature: 20 stays_at: true', [0, y, 0], [0.4, 0.1, 0.4]);
    const heat = run(scene(board, plate(-0.05), plate(0.06)), 600);
    expect(heat.of(board)).toBeLessThan(100);
    expect(heat.left(board)).toBeGreaterThan(0.5);
    expect(flamesOf(heat)).toHaveLength(0);
    expect(colourOf(board).r).toBeLessThan(0.1);
  });
  it('gets darker from 250 on, is drawn by itself, and has its colour back when it stops', () => {
    const [cool, warm, hot] = [200, 300, 360].map((at, i) => STICK(at, 'stays_at: true', [0, i, 0]));
    const was = colourOf(cool).r;
    const root = scene(cool, warm, hot);
    const heat = run(root, 0.1);
    expect(colourOf(cool).r).toBe(was);
    expect(colourOf(warm).r).toBeLessThan(was);
    expect(colourOf(hot).r).toBeLessThan(colourOf(warm).r);
    expect([cool, warm].map((one) => !!(one.material as MeshPhysicalMaterial).userData.glows)).toEqual([false, true]);
    heat.stop();
    expect([warm, hot].map((one) => colourOf(one).r)).toEqual([was, was]);
  });
  it('a colour given to it while it is black is its own from then on', () => {
    const stick = STICK(400, 'stays_at: true');
    const heat = run(scene(stick), 0.1);
    colourOf(stick).set(0, 1, 0);
    run(scene(stick), 0.2, heat);
    expect(colourOf(stick).g).toBeLessThan(0.1);
    heat.stop();
    expect(colourOf(stick).g).toBe(1);
  });
  it('a fire that is kept is never used up', () => {
    const fire = STICK(600, 'stays_at: true');
    const heat = run(scene(fire), 4000, new Heat(), { ...AIR, clock: 10 });
    expect([heat.left(fire), heat.of(fire)]).toEqual([1, 600]);
    expect(flamesOf(heat).length).toBeGreaterThan(3);
  });
  it('stopped while it burns, no flame stays behind', () => {
    const heat = run(scene(STICK()), 1);
    expect(flamesOf(heat).length).toBeGreaterThan(3);
    heat.stop();
    expect(heat.group.children).toHaveLength(0);
  });
  it('steel that hot does not burn', () => {
    const steel = thing('material: "steel" temperature: 600 stays_at: true', [0, 0, 0], [0.1, 0.1, 0.1]);
    const heat = run(scene(steel), 60);
    expect([heat.left(steel), flamesOf(heat).length]).toEqual([1, 0]);
  });
});

describe('what stands in the flames', () => {
  const POT = (x: number, y: number) => thing('material: "steel" temperature: 20', [x, y, 0], [0.2, 0.02, 0.2]);
  it('gets hot without touching, and what is beside or far above does not', () => {
    const [over, beside, far] = [POT(0, 0.1), POT(0.5, 0.1), POT(0, 1)];
    const heat = run(scene(STICK(400, 'stays_at: true'), over, beside, far), 300);
    // From below 70 cm² of it, by 50 watts a square metre for each of 780 degrees at first, into 6.28 kg of steel.
    expect(heat.of(over)! - 20).toBeGreaterThan(((0.007 * 50 * 720 * 300) / (6.28 * 490)) * 0.9);
    expect(heat.of(over)! - 20).toBeLessThan(((0.007 * 50 * 780 * 300) / (6.28 * 490)) * 4);
    for (const one of [beside, far]) expect(heat.of(one)! - 20).toBeLessThan((heat.of(over)! - 20) / 5);
  });
  it('is heated all round when the flames are wider than it', () => {
    const twig = STICK(20, '', [0, 0.1, 0], [0.1, 0.01, 0.01]);
    const heat = run(scene(STICK(600, 'stays_at: true', [0, 0.015, 0], [0.3, 0.03, 0.3]), twig), 1);
    // In a second, 50 watts a square metre and degree, and up to half of what the fire sends out, into the outer half of the wood.
    const by = (watts: number) => watts / ((0.00001 / 2 / 0.0042) * 750 * 1700);
    expect(heat.side(twig)! - 20).toBeGreaterThan(by(50 * 780) * 0.75);
    expect(heat.side(twig)! - 20).toBeLessThan(by(50 * 780 + 25_400 / 2));
  });
  it('catches fire when it is wood, and not without the fire', () => {
    const twig = STICK(20, '', [0, 0.06, 0], [0.2, 0.004, 0.02]);
    const heat = run(scene(STICK(600, 'stays_at: true', [0, 0.015, 0], [0.2, 0.03, 0.2]), twig), 600);
    expect(heat.left(twig)).toBeLessThan(1);
    const alone = STICK(20, '', [0, 0.06, 0], [0.2, 0.004, 0.02]);
    expect(run(scene(alone), 600).left(alone)).toBe(1);
  });
});

describe('a log', () => {
  /** Thick, cold inside, and its side just lit. */
  const LOG = (x: number, y = 0.04) => STICK(20, '', [x, y, 0], [0.08, 0.08, 0.4]);
  const lit = (logs: Mesh[], air = AIR) => {
    const [root, heat] = [scene(...logs), new Heat()];
    // A big flame under all of them for five minutes, and then none.
    const torch = thing('material: "wood" temperature: 600 stays_at: true', [0, -0.1, 0], [0.6, 0.1, 0.6]);
    run(root.add(torch), 300, heat, air);
    expect(logs.every((log) => heat.side(log)! > 350)).toBe(true);
    root.remove(torch);
    return { root, heat };
  };
  it.each([1, 60, 300, 1000])('by itself goes out, with a clock of %i', (clock) => {
    const log = LOG(0);
    const { root, heat } = lit([log], { ...AIR, clock });
    expect(colourOf(log).r).toBeLessThan(0.1);
    expect(heat.of(log)).toBeLessThan(200);
    run(root, 900, heat, { ...AIR, clock });
    expect(heat.side(log)).toBeLessThan(330);
    expect(heat.left(log)).toBeGreaterThan(0.75);
    expect(flamesOf(heat)).toHaveLength(0);
  });
  it.each([1, 60, 300, 1000])('burns on beside two others, with a clock of %i', (clock) => {
    const logs = [LOG(-0.1), LOG(0.1), LOG(0, 0.13)];
    const { root, heat } = lit(logs, { ...AIR, clock });
    run(root, 900, heat, { ...AIR, clock });
    for (const log of logs) expect(heat.side(log)).toBeGreaterThan(350);
  });
  it('catches in a flame within a minute or two, while its middle is still cool', () => {
    const log = LOG(0);
    const heat = new Heat();
    const root = scene(log, thing('material: "wood" temperature: 600 stays_at: true', [0, -0.1, 0], [0.6, 0.1, 0.6]));
    let seconds = 0;
    while (heat.left(log) !== undefined ? heat.left(log) === 1 && seconds < 600 : true) (run(root, 1, heat), seconds++);
    expect(seconds).toBeGreaterThan(5);
    expect(seconds).toBeLessThan(120);
    expect(heat.of(log)).toBeLessThan(60);
  });
});

describe('a fire that burns out', () => {
  // What weighs next to nothing once got all the light there was, and was millions of degrees a moment later.
  it('does not make a splinter hotter than itself', () => {
    const splinter = STICK(20, '', [0.12, 0, 0], [0.00002, 0.1, 0.1]);
    const root = scene(splinter, STICK(600, 'stays_at: true', [0, 0, 0], [0.1, 0.1, 0.1]));
    const heat = new Heat();
    for (let i = 0; i < 5; i++) {
      heat.update(root, 0.1, { ...AIR, clock: 60 });
      expect(heat.side(splinter)).toBeLessThan(700);
    }
    expect(heat.side(splinter)).toBeGreaterThan(150);
  });
  it.each([['5 mm off cold steel, to the last splinter', -0.055], ['lying on it, until that puts it out', -0.05]])('leaves everything as warm as it can be, %s', (_, high) => {
    const sticks = Array.from({ length: 8 }, (_, i) => STICK(420, '', [0, 0.01 + 0.03 * (i % 2), i * 0.04], [0.26, 0.012, 0.03]));
    const [ground, log] = [thing('material: "steel" temperature: 20', [0, high, 0], [2, 0.1, 2]), STICK(20, '', [0, 0.12, 0.14], [0.36, 0.09, 0.09])];
    const [root, heat] = [scene(ground, log, ...sticks), new Heat()];
    for (let i = 0; i < 200; i++) {
      heat.update(root, 0.1, { ...AIR, clock: 60 });
      for (const one of [ground, log, ...sticks]) {
        if (heat.of(one) === undefined) continue;
        expect(heat.side(one)).toBeGreaterThan(19.9);
        expect(heat.side(one)).toBeLessThan(1000);
      }
    }
    // The lower ones lie on the steel, and thin wood passes heat to it well.
    sticks.forEach((one, i) => (high === -0.05 && i % 2 === 0 ? expect(Math.abs(heat.left(one)! - 0.19)).toBeLessThan(0.06) : expect(heat.left(one)).toBe(0)));
    expect(heat.of(ground)).toBeLessThan(100);
  });
});

describe('across the air', () => {
  const HOT = (at: number) => thing(`material: "steel" temperature: ${at} stays_at: true`, [0, 0, 0], [0.2, 0.2, 0.2]);
  const plate = (x: number) => thing('material: "copper" temperature: 20', [x, 0, 0], [0.01, 0.2, 0.2]);
  const warmed = (at: number, x: number) => {
    const one = plate(x);
    return run(scene(HOT(at), one), 60).of(one)! - 20;
  };
  it('what is hot warms what is near, less from further off, and much more when it is hotter', () => {
    expect(warmed(600, 0.4)).toBeGreaterThan(1);
    expect(warmed(600, 0.4) / warmed(600, 0.8)).toBeGreaterThan(2.5);
    // By the fourth power of the kelvins.
    expect(warmed(800, 0.8) / warmed(500, 0.8)).toBeCloseTo((1073 ** 4 - 293 ** 4) / (773 ** 4 - 293 ** 4), 0);
  });
  it('what touches it gets its heat by touching alone', () => {
    const one = thing('material: "plastic" temperature: 20', [0, 0.115, 0], [0.03, 0.03, 0.03]);
    const heat = run(scene(HOT(600), one), 10);
    expect((heat.of(one)! - 20) / (((0.03 ** 2 * 580) / (0.015 / 0.2 + 1 / 2000) * 10) / (0.03 ** 3 * 1050 * 1500))).toBeCloseTo(1, 1);
  });
  it('of what hangs over it that much is in its flames as lies over it', () => {
    const over = thing('material: "copper" temperature: 20', [0, 0.15, 0], [0.3, 0.01, 0.3]);
    const heat = run(scene(STICK(600, 'stays_at: true', [0, 0, 0], [0.1, 0.1, 0.1]), over), 10);
    const [fire, wide, share] = [0.1 ** 2, 2 * 0.3 ** 2 + 4 * 0.3 * 0.01, 1 / 9];
    // 50 watts a square metre for each degree, from flames of 800. Besides, it gets a quarter of what the wood gives, as light.
    const flames = 50 * (fire + share ** 2 * (wide - fire)) * 780;
    const light = 0.25 * (0.00065 / 60) * 750 * 12.5e6 * 6 * fire * (wide / 4 / (4 * Math.PI * 0.15 ** 2 + wide / 4));
    const got = ((heat.of(over)! - 20) * 0.3 * 0.3 * 0.01 * 8960 * 385) / 10;
    expect(Math.abs(got / (flames + light) - 1)).toBeLessThan(0.03);
  });
  it('a fire warms what is beside it by a quarter of what the wood gives', () => {
    const one = plate(0.8);
    const heat = run(scene(STICK(600, 'stays_at: true', [0, 0, 0], [0.1, 0.1, 0.1]), one), 10);
    const [fire, wide] = [6 * 0.1 ** 2, 2 * 0.2 ** 2 + 4 * 0.2 * 0.01];
    const watts = 0.25 * (0.00065 / 60) * 750 * 12.5e6 * fire * (wide / 4 / (4 * Math.PI * 0.8 ** 2));
    expect((heat.of(one)! - 20) / ((watts * 10) / (0.2 * 0.2 * 0.01 * 8960 * 385))).toBeCloseTo(1, 1);
  });
  it('all that is near gets no more than was sent', () => {
    const plates = Array.from({ length: 200 }, (_, i) => thing('material: "copper" temperature: 20', [Math.cos(i) * 0.3, Math.sin(i * 2) * 0.1, Math.sin(i) * 0.3], [0.15, 0.15, 0.01]));
    const heat = run(scene(HOT(600), ...plates), 1);
    const got = plates.reduce((sum, one) => sum + (heat.of(one)! - 20) * 0.15 * 0.15 * 0.01 * 8960 * 385, 0);
    const sent = 0.205 ** 2 * 6 * 0.9 * 5.67e-8 * (873.15 ** 4 - 293.15 ** 4);
    expect(got).toBeLessThan(sent);
    expect(got).toBeGreaterThan(sent * 0.5);
  });
});
