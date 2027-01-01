/** What saves a phone work: things that lie still rest, and it makes ready for rot before it shows. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhysicsWorldImpl } from '@holoscript/engine/physics';
import { BoxGeometry, Group, Mesh, MeshPhysicalMaterial, Scene, SphereGeometry, Vector3, type Object3D } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { Falling } from '../utils/falling';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf } from '../utils/heat';

type Three = [number, number, number];
function thing(shape: 'box' | 'sphere', at: Three, size: Three, falls = false, material = new MeshPhysicalMaterial()): Group {
  const mesh = new Mesh(shape === 'box' ? new BoxGeometry(1, 1, 1) : new SphereGeometry(0.5, 32, 32), material);
  mesh.position.set(...at);
  mesh.scale.set(...size);
  mesh.userData = { nodeId: 'It', body: bodyOf(falls ? { rigidBody: { type: 'dynamic' } } : {}) };
  return new Group().add(mesh) as Group;
}
const high = (one: Object3D) => one.children[0].getWorldPosition(new Vector3()).y;

describe('what falls', () => {
  afterEach(() => void vi.restoreAllMocks());
  /** A ball and a box let go above a floor, and how many steps the physics makes from then on. */
  function room() {
    const floor = thing('box', [0, -0.25, 0], [4, 0.5, 4]);
    const [ball, box] = [thing('sphere', [0, 1, 0], [0.1, 0.1, 0.1], true), thing('box', [0.5, 1, 0], [0.1, 0.1, 0.1], true)];
    const root = new Scene().add(floor, ball, box) as Scene;
    const falling = new Falling();
    const made = vi.spyOn(PhysicsWorldImpl.prototype, 'step');
    const on = (seconds: number) => {
      made.mockClear();
      for (let i = 0; i < seconds * 60; i++) falling.update(root, 1 / 60);
      return made.mock.calls.length;
    };
    return { root, floor, ball, box, falling, on };
  }
  it('lands, lies there, and is soon no more work', () => {
    const { ball, box, on } = room();
    expect(on(1)).toBeGreaterThan(170);
    on(4);
    expect(on(5)).toBe(0);
    expect(high(ball)).toBeCloseTo(0.05, 2);
    expect(high(box)).toBeCloseTo(0.05, 2);
  });
  it('round things wedged together do not go on turning against each other', () => {
    const { root, on } = room();
    // In a square box of 13 cm, where five balls of 7 cm lie on each other.
    const walls = [[-0.09, 0], [0.09, 0], [0, -0.09], [0, 0.09]].map(([x, z]) => thing('box', [1 + x, 0.15, z], [x ? 0.05 : 0.23, 0.3, x ? 0.13 : 0.05]));
    const balls = [0.05, 0.13, 0.21, 0.29, 0.37].map((y, i) => thing('sphere', [1 + 0.03 * Math.cos(i * 2), y, 0.03 * Math.sin(i * 2)], [0.07, 0.07, 0.07], true));
    root.add(...walls, ...balls);
    on(4);
    const before = balls.map(({ quaternion }) => quaternion.clone());
    on(3);
    expect(Math.max(...balls.map(high))).toBeGreaterThan(0.07);
    balls.forEach(({ quaternion }, i) => expect(quaternion.angleTo(before[i])).toBeLessThan(1e-6));
  });
  it('is not at rest while it falls a long way, or rolls', () => {
    const { ball, falling, on } = room();
    ball.children[0].position.y = 60;
    on(3);
    expect(high(ball)).toBeLessThan(40);
    expect(on(1)).toBeGreaterThan(170);
    on(8);
    expect(on(1)).toBe(0);
    falling.push([-0.1, 0, 0], 1.7, 0.1, [1, 0]);
    expect(on(0.5)).toBeGreaterThan(85);
  });
  it('goes on when what it lies on is taken away, or something is put there', () => {
    const { root, floor, ball, on } = room();
    on(5);
    root.add(thing('sphere', [0, 1, 0], [0.1, 0.1, 0.1], true));
    expect(on(1)).toBeGreaterThan(170);
    on(6);
    expect(on(1)).toBe(0);
    floor.children[0].position.y -= 1;
    on(3);
    expect(high(ball)).toBeLessThan(-0.9);
  });
  it('goes on when wind gets to it', () => {
    const { root, ball, on } = room();
    const fan = thing('box', [-0.5, 0.2, 0], [0.1, 0.3, 0.3]);
    root.add(fan);
    on(5);
    expect(on(1)).toBe(0);
    fan.userData = { wind: { speed: 30, reach: 3, falloff: undefined, way: new Vector3(1, 0, 0) } };
    on(2);
    expect(ball.children[0].getWorldPosition(new Vector3()).x).toBeGreaterThan(0.05);
  });
});

describe('before rot shows', () => {
  const AIR = { temperature: 20, humidity: 90, clock: 1000, asked: true };
  function shelf(...materials: string[]) {
    const [root, heat] = [new Scene(), new Heat()];
    for (const [i, name] of materials.entries()) {
      const all = (node: any): any[] => [node, ...(node.children ?? []).flatMap(all)];
      const { ast } = parseHolo(`composition "S" { object "It" { geometry: "sphere" material: "${name}" } }`);
      const { props } = all(new SceneIRCompiler().compileComposition(ast!)).find(({ id }) => id === 'It');
      const surface = new MeshPhysicalMaterial();
      surface.customProgramCacheKey = () => name;
      const one = thing('sphere', [i * 0.3, 0, 0], [0.08, 0.08, 0.08], false, surface).children[0];
      one.userData = { nodeId: `It ${i}`, body: bodyOf(props), warmth: warmthOf(props) };
      root.add(one);
    }
    heat.update(root, 0.1, AIR);
    return { root, heat };
  }
  const keys = (group?: Group) => group?.children.map((one) => ((one as Mesh).material as MeshPhysicalMaterial).customProgramCacheKey());
  it('each kind of skin is given once, and threads with wood', () => {
    const { heat } = shelf('apple', 'apple', 'orange', 'wood', 'iron');
    expect(keys(heat.soon())).toEqual(['rot apple', 'rot orange', 'rot wood', 'threads']);
    expect(heat.soon()).toBeUndefined();
  });
  it('the thing itself is as it was, and another surface is given anew', () => {
    const { root, heat } = shelf('apple');
    heat.soon();
    const mesh = root.children[0] as Mesh<SphereGeometry, MeshPhysicalMaterial>;
    expect(mesh.material.customProgramCacheKey()).toBe('apple');
    mesh.material = Object.assign(new MeshPhysicalMaterial(), { customProgramCacheKey: () => 'other' });
    heat.update(root, 0.1, AIR);
    expect(keys(heat.soon())).toEqual(['rot other']);
  });
  it('they are thrown away when all rests', () => {
    const { heat } = shelf('apple');
    const gone = vi.fn();
    (heat.soon()!.children[0] as Mesh<SphereGeometry, MeshPhysicalMaterial>).material.addEventListener('dispose', gone);
    heat.stop();
    expect(gone).toHaveBeenCalledOnce();
  });
});
