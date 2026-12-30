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
    expect(heat.of(over)! - 20).toBeLessThan(((0.007 * 50 * 780 * 300) / (6.28 * 490)) * 1.3);
    expect([heat.of(beside), heat.of(far)]).toEqual([expect.closeTo(20, 6), expect.closeTo(20, 6)]);
  });
  it('is heated all round when the flames are wider than it', () => {
    const twig = STICK(20, '', [0, 0.1, 0], [0.1, 0.01, 0.01]);
    const heat = run(scene(STICK(600, 'stays_at: true', [0, 0.015, 0], [0.3, 0.03, 0.3]), twig), 5);
    // 42 cm² of side, by 50 watts a square metre and degree, into 7.5 g of wood.
    expect((heat.of(twig)! - 20) / ((0.0042 * 50 * 760 * 5) / (0.0075 * 1700))).toBeCloseTo(1, 0.9);
    expect(heat.of(twig)! - 20).toBeGreaterThan(50);
  });
  it('catches fire when it is wood, and not without the fire', () => {
    const twig = STICK(20, '', [0, 0.06, 0], [0.2, 0.004, 0.02]);
    const heat = run(scene(STICK(600, 'stays_at: true', [0, 0.015, 0], [0.2, 0.03, 0.2]), twig), 600);
    expect(heat.left(twig)).toBeLessThan(1);
    const alone = STICK(20, '', [0, 0.06, 0], [0.2, 0.004, 0.02]);
    expect(run(scene(alone), 600).left(alone)).toBe(1);
  });
});
