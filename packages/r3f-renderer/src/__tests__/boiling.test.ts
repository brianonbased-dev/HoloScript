/** Water boils away. What is expected here is worked out from the physics by hand. */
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
const AIR: Air = { temperature: 100, clock: 1 };
/** `seconds` of the scene's own time. */
function run(root: Scene, seconds: number, heat = new Heat(), air = AIR): Heat {
  for (let done = 0; done < seconds - 1e-6; done += 0.1 * air.clock) heat.update(root, 0.1, air);
  return heat;
}
const boxOf = (one: Mesh) => (one.updateWorldMatrix(true, false), new Box3().setFromObject(one));
const sizeOf = (one: Mesh) => boxOf(one).getSize(new Vector3());
const poolOf = (heat: Heat) => heat.group.children.find((one) => (one as Mesh).isMesh) as Mesh | undefined;
const steamOf = (heat: Heat) => {
  const all: Sprite[] = [];
  heat.group.traverse((one) => void ((one as Sprite).isSprite && all.push(one as Sprite)));
  return all;
};
const WATER = (at = 100, size: Three = [0.1, 0.1, 0.1], stands: Three = [0, 0.05, 0]) => thing(`material: "water" temperature: ${at}`, stands, size);
const STOVE = (at: number) => thing(`material: "steel" temperature: ${at} stays_at: true`, [0, -0.05, 0], [2, 0.1, 2]);
/** Its foot, with the hand's breadth it touches with, by 2000 watts a square metre for each degree. */
const WATTS = 0.105 ** 2 * 2000 * 20;

describe('boiling', () => {
  it('takes 2256 kJ a kilo, and it gets no warmer while it lasts', () => {
    const water = WATER();
    const heat = run(scene(water, STOVE(120)), 200);
    expect(heat.of(water)).toBeCloseTo(100, 6);
    expect(1 - heat.left(water)!).toBeCloseTo((WATTS * 200) / 2_256_000, 4);
  });
  it('from cold it takes the 4186 J that a kilo and a degree take first', () => {
    const water = WATER(90);
    const air = { temperature: 95, clock: 1 };
    const heat = run(scene(water, STOVE(120)), 60, new Heat(), air);
    expect(heat.left(water)).toBe(1);
    expect(heat.of(water)! - 90).toBeCloseTo((0.105 ** 2 * 2000 * 27 * 60) / 4186, 0);
  });
  it('at 95 it does not boil, however long', () => {
    const water = WATER(20);
    const heat = run(scene(water, STOVE(95)), 40_000, new Heat(), { temperature: 95, clock: 100 });
    expect([heat.left(water), steamOf(heat).length]).toEqual([1, 0]);
    expect(heat.of(water)).toBeCloseTo(95, 1);
  });
  it('its level falls, and it stays as wide and on the same foot', () => {
    const water = WATER();
    const heat = run(scene(water, STOVE(200)), 600);
    const left = heat.left(water)!;
    expect(left).toBeLessThan(0.7);
    expect(left).toBeGreaterThan(0.2);
    const { x, y, z } = sizeOf(water);
    expect([x, z]).toEqual([expect.closeTo(0.1, 6), expect.closeTo(0.1, 6)]);
    expect(Math.abs(y / 0.1 - left)).toBeLessThan(0.011);
    expect(boxOf(water).min.y).toBeCloseTo(0, 6);
  });
  it('lying on its side its level falls too, not its length', () => {
    const water = WATER(100, [0.1, 0.3, 0.1]);
    water.rotation.z = Math.PI / 2;
    const heat = run(scene(water, STOVE(200)), 300);
    expect(heat.left(water)).toBeLessThan(0.9);
    expect(sizeOf(water).x).toBeCloseTo(0.3, 6);
    expect(sizeOf(water).y).toBeLessThan(0.095);
  });
  it('all of it goes, and leaves nothing behind', () => {
    const water = WATER();
    const root = scene(water, STOVE(300));
    const heat = run(root, 4000, new Heat(), { ...AIR, clock: 10 });
    expect([heat.left(water), water.visible, heat.group.children.length]).toEqual([0, false, 0]);
    heat.stop();
    expect([water.visible, water.scale.y, water.position.y]).toEqual([true, 0.1, 0.05]);
  });
  it('steam rises while it boils, and only then', () => {
    const water = WATER(99);
    const root = scene(water, STOVE(200));
    const heat = run(root, 0.2);
    expect(steamOf(heat)).toHaveLength(0);
    run(root, 30, heat);
    const [puff] = steamOf(heat).sort((a, b) => a.position.y - b.position.y);
    const [low, thick] = [puff.position.y, puff.scale.x];
    expect(low).toBeGreaterThanOrEqual(boxOf(water).max.y - 0.01);
    heat.update(root, 0.05, AIR);
    expect(puff.position.y).toBeGreaterThan(low);
    expect(puff.scale.x).toBeGreaterThan(thick);
    heat.stop();
    expect(heat.group.children).toHaveLength(0);
  });
  it('water that is kept at a warmth does not run out', () => {
    const water = thing('material: "water" temperature: 100 stays_at: true', [0, 0.05, 0], [0.1, 0.1, 0.1]);
    expect(run(scene(water, STOVE(300)), 600).left(water)).toBe(1);
  });
});

describe('what melted', () => {
  const ICE = () => thing('material: "ice" temperature: 0', [0, 0.015, 0], [0.03, 0.03, 0.03]);
  it('boils away on a hot stove, and its pool gets smaller on the way', () => {
    const ice = ICE();
    const root = scene(ice, STOVE(250));
    const heat = new Heat();
    let most = 0;
    let shrank = 0;
    for (let i = 0; i < 6000 && !(heat.left(ice) === 0 && !poolOf(heat)); i++) {
      heat.update(root, 0.1, AIR);
      const wide = poolOf(heat)?.scale.x ?? 0;
      if (heat.left(ice) === 0 && wide && wide < most) shrank++;
      most = Math.max(most, wide);
      expect(heat.of(ice)).toBeLessThan(100.0001);
    }
    expect(heat.left(ice)).toBe(0);
    expect(poolOf(heat)).toBeUndefined();
    expect(shrank).toBeGreaterThan(5);
    run(root, 1, heat);
    expect([steamOf(heat).length, ice.visible]).toEqual([0, false]);
  });
  it('stays where it is not hot enough, and warms as water does', () => {
    const ice = ICE();
    const root = scene(ice, STOVE(90));
    const heat = run(root, 4000, new Heat(), { temperature: 80, clock: 10 });
    const { x } = poolOf(heat)!.scale;
    run(root, 20_000, heat, { temperature: 80, clock: 100 });
    expect(poolOf(heat)!.scale.x).toBe(x);
    expect(heat.of(ice)).toBeGreaterThan(80);
  });
  it('takes what water takes to get warmer, twice what the ice took', () => {
    const warmed = (times: number) => {
      const ice = ICE();
      const { boils } = ice.userData.warmth.melts;
      expect(boils.holds).toBe(4_186_000);
      boils.holds *= times;
      const root = scene(ice, STOVE(90));
      const heat = new Heat();
      while (heat.left(ice) !== 0) heat.update(root, 0.1, AIR);
      heat.update(root, 0.1, AIR); // from here on it is the pool
      const from = heat.of(ice)!;
      return run(root, 0.3, heat).of(ice)! - from;
    };
    expect(warmed(1) / warmed(2)).toBeGreaterThan(1.5);
  });
  it('of gold does not boil', () => {
    const gold = thing('material: "gold" temperature: 1060', [0, 0.015, 0], [0.03, 0.03, 0.03]);
    const heat = run(scene(gold, STOVE(1300)), 3000, new Heat(), { temperature: 1300, clock: 10 });
    expect(heat.left(gold)).toBe(0);
    expect([!!poolOf(heat), steamOf(heat).length]).toEqual([true, 0]);
  });
});
