/** Things melt. What is expected here is worked out from the physics by hand. */
import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, Group, Mesh, MeshPhysicalMaterial, Scene, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { Falling } from '../utils/falling';
import { DrawnTogether } from '../utils/drawnTogether';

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
const scene = (...things: (Mesh | Group)[]) => new Scene().add(...things);
const AIR: Air = { temperature: 20, clock: 60 };
/** `seconds` of the scene's own time. */
function run(root: Scene, seconds: number, heat = new Heat(), air = AIR): Heat {
  for (let done = 0; done < seconds; done += 0.1 * air.clock) heat.update(root, 0.1, air);
  return heat;
}
const boxOf = (one: Mesh) => (one.updateWorldMatrix(true, false), new Box3().setFromObject(one));
const poolOf = (heat: Heat) => heat.group.children[0] as Mesh;
const wide = (one: Mesh) => boxOf(one).getSize(new Vector3()).x;

const ICE = 'material: "ice" temperature: 0';
const CUBE: Three = [0.03, 0.03, 0.03];
const FLOOR = () => thing('material: "wood" temperature: 0 stays_at: true', [0, -0.05, 0], [2, 0.1, 2]);
const STOVE = (at = 200) => thing(`material: "steel" temperature: ${at} stays_at: true`, [0, -0.05, 0], [2, 0.1, 2]);

describe('melting', () => {
  it('ice in a room takes the hours it takes, on air alone', () => {
    // Its sides shrink with it, so 1 - left^(1/3) grows evenly: density x 334 kJ x half its width / (watts a m²) is all of it.
    const watts = (5 + 0.9 * 5.67e-8 * (293.15 ** 2 + 273.15 ** 2) * (293.15 + 273.15)) * 20;
    const whole = (917 * 334_000 * 0.015) / watts;
    expect(whole / 3600).toBeGreaterThan(6);
    const cube = thing(ICE, [0, 1, 0], CUBE);
    const heat = run(scene(cube), whole / 2);
    expect(Math.cbrt(heat.left(cube)!)).toBeCloseTo(0.5, 1);
    expect(heat.of(cube)).toBe(0);
    run(scene(cube), whole * 0.4, heat);
    expect(heat.left(cube)).toBeGreaterThan(0);
    run(scene(cube), whole * 0.15, heat);
    expect(cube.visible).toBe(false);
  });
  it('what stays_at a warmth never melts', () => {
    const cubes = [thing('material: "ice" temperature: 0 stays_at: true', [0, 0.015, 0], CUBE), thing('material: "copper" temperature: 1500 stays_at: true', [0.5, 0.015, 0], CUBE)];
    const heat = run(scene(...cubes, STOVE()), 600);
    for (const cube of cubes) expect([heat.left(cube), cube.visible, cube.scale.y]).toEqual([1, true, 0.03]);
  });
  it.each([['gold', 1064], ['copper', 1085]])('%s melts at %i, and not below', (stuff, at) => {
    const says = (warm: number) => thing(`material: "${stuff}" temperature: ${warm}`, [0, 1, 0], CUBE);
    const [under, over] = [says(at - 5), says(at)];
    const hot = { temperature: at - 1, clock: 60 };
    expect(run(scene(under), 7200, new Heat(), hot).left(under)).toBe(1);
    const heat = run(scene(over), 7200, new Heat(), { temperature: at + 200, clock: 60 });
    expect(heat.left(over)).toBeLessThan(1);
  });
  it('steel, plastic and glass do not', () => {
    for (const stuff of ['steel', 'plastic', 'glass']) {
      const one = thing(`material: "${stuff}" temperature: 2000`, [0, 1, 0], CUBE);
      const heat = run(scene(one), 600);
      expect([heat.left(one), wide(one).toFixed(4), heat.group.children.length]).toEqual([1, '0.0300', 0]);
    }
  });
  it('said to be warmer than it can be, it has begun to melt', () => {
    const cube = thing('material: "ice" temperature: 20', [0, 1, 0], CUBE);
    const heat = new Heat();
    heat.update(scene(cube), 0.1, { temperature: 0, clock: 1e-6 });
    expect(heat.of(cube)).toBeCloseTo(0, 3);
    expect(heat.left(cube)).toBeCloseTo(1 - (2050 * 20) / 334_000, 3);
  });
  it('out in the cold it stops, and stays as small as it got', () => {
    const cube = thing(ICE, [0, 0.015, 0], CUBE);
    const root = scene(cube, STOVE());
    const heat = run(root, 30);
    const left = heat.left(cube)!;
    expect(left).toBeGreaterThan(0.05);
    expect(left).toBeLessThan(0.95);
    root.remove(root.children[1]);
    run(root, 9000, heat, { temperature: -20, clock: 60 });
    expect(heat.of(cube)).toBeCloseTo(-20, 0);
    expect(heat.left(cube)).toBeCloseTo(left, 2);
  });
  it('in one long step as in many short ones, no heat is lost at the end', () => {
    const cube = thing(ICE, [0, 1, 0], CUBE);
    const heat = new Heat();
    heat.update(scene(cube), 1, { temperature: 20, clock: 1e6 });
    expect(heat.left(cube)).toBe(0);
    // From so cold to so hot at once: 600 degrees of 2050 J a kilo came in, and melting took 334 kJ of it.
    const cold = thing('material: "ice" temperature: -200', [0, 1, 0], CUBE);
    const once = new Heat();
    once.update(scene(cold), 1, { temperature: 400, clock: 1e6 });
    expect(once.left(cold)).toBe(0);
    expect(once.of(cold)).toBeCloseTo(400 - 334_000 / 2050, 1);
  });
});

describe('how it looks', () => {
  it('it gets smaller on its foot, alike every way', () => {
    const cube = thing(ICE, [0.2, 0.015, 0.1], CUBE);
    const heat = run(scene(cube, STOVE()), 40);
    const { min, max } = boxOf(cube);
    const size = max.clone().sub(min);
    expect(size.x).toBeLessThan(0.029);
    expect(size.x / 0.03).toBeCloseTo(Math.cbrt(heat.left(cube)!), 1);
    expect(size.y).toBeCloseTo(size.x, 6);
    expect(min.y).toBeCloseTo(0, 4);
    expect((min.x + max.x) / 2).toBeCloseTo(0.2, 6);
  });
  it('all its water lies round it, 3 mm deep', () => {
    const cube = thing(ICE, [0, 0.015, 0], CUBE);
    const heat = run(scene(cube, STOVE(90)), 1500); // on a hotter one it would boil away
    expect(heat.left(cube)).toBe(0);
    // 27 cm³ of ice is 24.8 g, so 24.8 cm³ of water.
    expect(wide(poolOf(heat))).toBeCloseTo(2 * Math.sqrt((0.03 ** 3 * 0.917) / (Math.PI * 0.003)), 3);
    expect(boxOf(poolOf(heat)).min.y).toBeCloseTo(0, 3);
  });
  it('on a small plate no more than the plate holds stays, and in the air none', () => {
    const cube = thing(ICE, [0, 0.015, 0], CUBE);
    const heat = run(scene(cube, thing('material: "steel" temperature: 90 stays_at: true', [0, -0.05, 0], [0.05, 0.1, 0.05])), 1500);
    expect(wide(poolOf(heat))).toBeCloseTo(0.05, 2);
    const high = thing(ICE, [0, 1, 0], CUBE);
    const other = run(scene(high, FLOOR()), 40_000);
    expect(other.left(high)).toBe(0);
    expect(other.group.children).toHaveLength(0);
  });
  it('stopped, or changed by the scene, it is whole again where it was', () => {
    const cube = thing(ICE, [0, 0.015, 0], CUBE);
    const root = scene(cube, STOVE());
    const heat = run(root, 600);
    expect(cube.visible).toBe(false);
    heat.stop();
    expect([cube.visible, cube.position.toArray(), cube.scale.toArray(), heat.group.children.length]).toEqual([true, [0, 0.015, 0], CUBE, 0]);
    expect(cube.userData.left).toBeUndefined();
    run(root, 30, heat);
    cube.position.set(0.5, 0.015, 0);
    heat.update(root, 0.1, { ...AIR, clock: 0 });
    expect(heat.left(cube)).toBe(1);
    expect([cube.position.x, cube.scale.x]).toEqual([0.5, 0.03]);
  });
  it('drawn with others like it, it goes by itself when it has melted', () => {
    const [near, far] = [thing(ICE, [0, 0.015, 0], CUBE), thing(ICE, [0, 3, 0], CUBE)];
    far.geometry = near.geometry;
    const third = thing(ICE, [1, 3, 0], CUBE);
    third.geometry = near.geometry;
    const root = scene(near, far, third, STOVE());
    const together = new DrawnTogether(() => root);
    together.gather();
    const count = () => (together.group.children as unknown as { count: number }[]).reduce((sum, one) => sum + one.count, 0);
    expect(count()).toBe(4); // the stove is a grey box as well
    run(root, 600);
    (together as unknown as { follow(): void }).follow();
    expect(count()).toBe(3);
  });
});

describe('with things that fall', () => {
  const holds = (mesh: Mesh) => new Group().add(mesh);
  it('what lies on the ice comes down with it, and is not thrown back up', () => {
    const block = thing(ICE, [0, 0.05, 0], [0.1, 0.1, 0.1]);
    const coin = thing('material: "wood" temperature: 0 @physics', [0, 0.11, 0], [0.06, 0.02, 0.06]);
    const root = scene(block, holds(coin), STOVE(400));
    const [heat, falling] = [new Heat(), new Falling()];
    let last = Infinity;
    for (let i = 0; i < 1500; i++) {
      falling.update(root, 1 / 60);
      heat.update(root, 1 / 60, AIR);
      const foot = boxOf(coin).min.y;
      expect(foot).toBeLessThan(last + 0.003);
      last = Math.min(last, foot);
    }
    expect(last).toBeLessThan(0.07);
  });
  it('ice that fell melts where it landed', () => {
    const cube = thing(`${ICE} @physics`, [0, 0.5, 0], [0.1, 0.1, 0.1]);
    const root = scene(holds(cube), STOVE(400));
    const [heat, falling] = [new Heat(), new Falling()];
    for (let i = 0; i < 300; i++) {
      falling.update(root, 1 / 60);
      heat.update(root, 1 / 60, AIR);
      if (i > 60) expect(boxOf(cube).min.y).toBeLessThan(0.01); // it does not fall again each time it is smaller
    }
    expect(heat.left(cube)).toBeLessThan(0.95);
    expect(heat.left(cube)).toBeGreaterThan(0);
    expect(boxOf(cube).min.y).toBeCloseTo(0, 2);
  });
});
