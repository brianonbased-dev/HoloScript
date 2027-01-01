/** Blown air pushes and turns what falls. What is expected is worked out by hand from the physics. */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, Scene, SphereGeometry, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Falling } from '../utils/falling';
import { Heat, warmthOf } from '../utils/heat';
import { windOf } from '../utils/wind';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
/** From the words of a scene, in a holder of its own as the window has it. */
function thing(words: string, at: Three, size: Three | number): Mesh {
  const read = parseHolo(`composition "S" { object "It" { ${words} } }`);
  expect(read.errors ?? []).toEqual([]);
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { props } = all(new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node).find(({ id }) => id === 'It')!;
  const mesh = new Mesh(typeof size === 'number' ? new SphereGeometry(size, 24, 16) : new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial());
  mesh.userData = { body: bodyOf(props), warmth: warmthOf(props) };
  mesh.position.set(...at);
  if (typeof size !== 'number') mesh.scale.set(...size);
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
/** After it has fallen and been blown on for so long: how far, and how far round to the left. */
function blown(seconds: number, one: Mesh, ...rest: Mesh[]) {
  const root = scene(one, ...rest);
  const from = one.getWorldPosition(new Vector3());
  const falling = new Falling();
  let round = 0;
  let last = 0;
  for (let i = 0; i < seconds * 60; i++) {
    falling.update(root, 1 / 60);
    const q = one.parent!.quaternion;
    const now = 2 * Math.atan2(q.y, q.w);
    round += Math.atan2(Math.sin(now - last), Math.cos(now - last));
    last = now;
  }
  const { x, y, z } = one.getWorldPosition(new Vector3()).sub(from);
  return { x, y, z, round, falling };
}
const slippery = (words = '', where: Three = [0, 0.02, 0]) => thing(`@physics(mass: 0.06, friction: 0.01) ${words}`, where, CUBE);
const floor = () => thing('@collidable', [0, -0.5, 0], [20, 1, 20]);

describe('wind pushes', () => {
  // Half of 1.2 kg/m³ × 20² × 0.0016 m² = 0.384 N on 60 grams, less what holds it.
  it('by the weight of the air, its speed and the side it hits', () => {
    const { x, y, z, round } = blown(0.5, slippery(), floor(), blower());
    let [far, fast] = [0, 0];
    for (let i = 0; i < 500; i++) [fast, far] = [fast + ((0.384 / 0.06) * (1 - fast / 20) ** 2 - 0.01 * 9.81) / 1000, far + fast / 1000];
    expect(x / far).toBeCloseTo(1, 1);
    expect([Math.abs(y) < 0.002, Math.abs(z) < 1e-6, Math.abs(round) < 1e-6]).toEqual([true, true, true]);
  });
  // Of what pushes a full ball that rolls, two parts in seven go into turning it.
  it('a ball half as hard, and it rolls', () => {
    const { x } = blown(0.2, thing('@physics(mass: 0.06)', [0, 0.02, 0], 0.02), floor(), blower());
    expect(x / (0.5 * (((0.384 * 0.5 * Math.PI) / 4 / 0.06) * (5 / 7) - 0.35) * 0.2 ** 2)).toBeGreaterThan(0.8);
    expect(x / (0.5 * (((0.384 * 0.5 * Math.PI) / 4 / 0.06) * (5 / 7) - 0.35) * 0.2 ** 2)).toBeLessThan(1.2);
  });
  it('not at all what holds on harder, however long', () => {
    const { x, round } = blown(5, thing('@physics(mass: 0.3, friction: 0.5)', [0, 0.02, 0], CUBE), floor(), blower());
    expect([Math.abs(x) < 1e-3, Math.abs(round) < 1e-3]).toEqual([true, true]);
  });
  it('nothing past its own speed', () => {
    const one = slippery();
    const { x } = blown(4, one, floor(), blower('strength: 3'));
    expect(x).toBeGreaterThan(0.2);
    expect(x).toBeLessThan(12);
  });
  it('what stands behind something only when that is gone', () => {
    const wall = thing('', [-0.05, 0.05, 0], [0.01, 0.1, 0.2]);
    const one = slippery();
    const root = scene(one, floor(), blower(), wall);
    const falling = new Falling();
    const run = () => { for (let i = 0; i < 30; i++) falling.update(root, 1 / 60); return one.getWorldPosition(new Vector3()).x; };
    expect(Math.abs(run())).toBeLessThan(1e-4);
    wall.visible = false;
    expect(run()).toBeGreaterThan(0.05);
  });
});

describe('wind turns', () => {
  const edge = (z: number, seconds = 0.15) => blown(seconds, slippery(), floor(), blower('strength: 20', '', { z, wide: 0.05 }));
  it('what it hits on one side, the way that side is pushed', () => {
    // At its left as the wind goes (z < 0) it is pushed along x: it turns to the right, seen from above.
    const [left, right] = [edge(-0.03).round, edge(0.03).round];
    expect(right).toBeGreaterThan(0.1);
    expect(left).toBeCloseTo(-right, 2);
  });
  it('and it comes to rest when the wind stops', () => {
    const one = slippery();
    const root = scene(one, floor(), blower('strength: 20', '', { z: 0.03, wide: 0.05 }));
    const falling = new Falling();
    const spin = () => falling.falling[0].spin;
    for (let i = 0; i < 10; i++) falling.update(root, 1 / 60);
    root.children[2].visible = false;
    // It is felt for up to 0.05 seconds more.
    for (let i = 0; i < 4; i++) falling.update(root, 1 / 60);
    const fast = spin();
    for (let i = 0; i < 30; i++) falling.update(root, 1 / 60);
    // 3 × 0.54 × 0.01 × 9.81 / 0.0283 = 5.6 less each second
    expect((fast - spin()) / (5.62 * 0.5)).toBeCloseTo(1, 1);
    for (let i = 0; i < 600; i++) falling.update(root, 1 / 60);
    expect(spin()).toBe(0);
    falling.stop();
    expect(one.parent!.quaternion.w).toBe(1);
  });
  it('and it bumps as it is turned', () => {
    // The end that is not blown on swings back against a post, which pushes all of it along.
    const plank = () => thing('@physics(mass: 0.06, friction: 0.01)', [0, 0.02, 0], [0.04, 0.04, 0.2]);
    const far = (...post: Mesh[]) => blown(0.25, plank(), floor(), blower('strength: 20', '', { z: 0.08, wide: 0.05 }), ...post).x;
    expect(far(thing('', [-0.035, 0.1, -0.08], [0.02, 0.2, 0.02])) - far()).toBeGreaterThan(0.01);
  });
  it('and pushes a last sliver, which weighs nothing, no faster than it blows', () => {
    const sliver = thing('@physics(mass: 0.001, friction: 0.01)', [0, 0.02, 0], CUBE);
    const { falling } = blown(0.1, sliver, blower('strength: 100', '', { z: 0.03, wide: 0.05 }));
    const { spin, round, body } = falling.falling[0];
    body.mass = 1e-9;
    falling.update(sliver.parent!.parent!, 1 / 60);
    expect(Math.abs(falling.falling[0].spin) * Math.sqrt(round)).toBeLessThan(100 / 3 + 1e-6);
    expect(Number.isFinite(spin)).toBe(true);
    const before = sliver.getWorldPosition(new Vector3()).x;
    falling.update(sliver.parent!.parent!, 1 / 60);
    expect(sliver.getWorldPosition(new Vector3()).x - before).toBeLessThan(101 / 60);
  });
  it('ice that has begun to melt, where cold ice stays', () => {
    const run = (at: number) => {
      const ice = thing(`material: "ice" temperature: ${at} @physics`, [0, 0.02, 0], CUBE);
      const root = scene(ice, thing('material: "stone" temperature: -20 stays_at: true', [0, -0.5, 0], [20, 1, 20]), blower('strength: 7', `temperature: ${at < 0 ? -20 : 100} stays_at: true`, { z: 0.03, wide: 0.06 }));
      const [heat, falling] = [new Heat(), new Falling()];
      let [most, before] = [0, 0];
      for (let i = 0; i < 300; i++) {
        falling.update(root, 1 / 60);
        heat.update(root, 1 / 60, { temperature: at < 0 ? -20 : 20, clock: 60 });
        const spin = Math.abs(falling.falling[0]?.spin ?? 0);
        most = Math.max(most, spin);
        // It goes on turning as it gets smaller.
        if (before > 0.5) expect(spin).toBeGreaterThan(before / 2);
        before = spin;
      }
      return most;
    };
    expect(run(-20)).toBe(0);
    expect(run(0)).toBeGreaterThan(0.5);
  });
});
