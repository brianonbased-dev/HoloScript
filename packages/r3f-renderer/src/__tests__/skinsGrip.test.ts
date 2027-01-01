/** Round things hold on to what they touch by their skin. */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, Quaternion, Scene, SphereGeometry, Vector3, type Object3D } from 'three';
import { Falling } from '../utils/falling';
import { bodyOf } from '../utils/sceneBodies';

type Three = [number, number, number];
const thing = (shape: 'box' | 'sphere', at: Three, size: number | Three, body: Record<string, unknown> = {}): Group => {
  const mesh = new Mesh(shape === 'box' ? new BoxGeometry(1, 1, 1) : new SphereGeometry(0.5, 32, 32));
  mesh.position.set(...at);
  mesh.scale.set(...(typeof size === 'number' ? ([size, size, size] as Three) : size));
  mesh.userData = { nodeId: 'It', body: bodyOf(body) };
  return new Group().add(mesh) as Group;
};
const falls = (friction = 0.5, mass = 0.2) => ({ rigidBody: { type: 'dynamic', friction, mass } });
const floor = (friction = 1) => thing('box', [0, -0.25, 0], [20, 0.5, 20], { rigidBody: { type: 'static', friction } });
const at = (one: Object3D) => one.children[0].getWorldPosition(new Vector3());
interface Inside { ids: string[] }
function run(...all: Group[]) {
  const root = new Scene().add(...all) as Scene;
  const falling = new Falling();
  falling.update(root, 1 / 60);
  const inside = falling as unknown as { things: Map<Object3D, Inside>; world: { setLinearVelocity(id: string, way: Three): void; setAngularVelocity(id: string, way: Three): void; getBody(id: string): { linearVelocity: Three; angularVelocity: Three } } };
  const of = (one: Group) => [...inside.things.entries()].find(([mesh]) => mesh === one.children[0])![1];
  return {
    whirl: (one: Group) => new Vector3(...inside.world.getBody(of(one).ids[0]).angularVelocity),
    turn: (one: Group, way: Three) => inside.world.setAngularVelocity(of(one).ids[0], way),
    send: (one: Group, way: Three) => inside.world.setLinearVelocity(of(one).ids[0], way),
    fast: (one: Group) => new Vector3(...inside.world.getBody(of(one).ids[0]).linearVelocity),
    on: (seconds: number) => { for (let i = 0; i < seconds * 60; i++) falling.update(root, 1 / 60); },
  };
}

describe('the skin of a ball', () => {
  // A full ball sent off without turning slips until it rolls, with 5/7 of its speed left, after 2 v / (7 µ g).
  it('slips, and then rolls with five sevenths of its speed', () => {
    const ball = thing('sphere', [0, 0.05, 0], 0.1, falls(0.2));
    const { send, on, whirl, fast } = run(floor(), ball);
    on(0.3);
    send(ball, [2, 0, 0]);
    on(2 / (7 * 0.2 * 9.81) * 2 * 0.5);
    expect(-whirl(ball).z * 0.05).toBeLessThan(0.75 * fast(ball).x);
    on(0.2);
    expect(-whirl(ball).z * 0.05).toBeCloseTo(fast(ball).x, 1);
    // What slows a rolling one by itself goes off that.
    expect(fast(ball).x).toBeLessThan(2 * (5 / 7));
    expect(fast(ball).x).toBeGreaterThan(2 * (5 / 7) - 0.35 - 0.4 * 0.8);
  });
  it('by what it is made of and what it is on: the smoother of the two', () => {
    const turns = (mine: number, its: number) => {
      const ball = thing('sphere', [0, 0.05, 0], 0.1, falls(mine));
      const { send, on, whirl } = run(floor(its), ball);
      on(0.3);
      send(ball, [2, 0, 0]);
      on(0.05);
      return -whirl(ball).z;
    };
    expect(turns(0.02, 1)).toBeLessThan(turns(0.4, 1) / 10);
    expect(turns(1, 0.02)).toBeCloseTo(turns(0.02, 1), 3);
  });
  it('one that turns drags the next round the other way, and turns less itself', () => {
    const [low, high] = [thing('sphere', [0, 0.05, 0], 0.1, falls()), thing('sphere', [0, 0.1499, 0], 0.1, falls())];
    const { whirl, turn, on } = run(floor(0), low, high);
    on(0.1);
    turn(high, [20, 0, 0]);
    on(0.05);
    expect(whirl(low).x).toBeLessThan(-0.5);
    expect(whirl(high).x).toBeLessThan(19);
    expect(whirl(high).x).toBeGreaterThan(0);
  });
  it('goes on turning in the air, as it was', () => {
    const ball = thing('sphere', [0, 50, 0], 0.1, falls());
    const { whirl, turn, on } = run(floor(), ball);
    turn(ball, [0, 3, 0]);
    const before = ball.quaternion.clone();
    on(0.5);
    expect(whirl(ball).distanceTo(new Vector3(0, 3, 0))).toBeLessThan(0.03);
    expect(ball.quaternion.angleTo(before)).toBeCloseTo(1.5, 1);
    expect(ball.quaternion.clone().multiply(before.invert()).angleTo(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 1.5))).toBeLessThan(0.1);
  });
  it('one that turns on the spot comes to rest, and where it was', () => {
    const ball = thing('sphere', [0, 0.05, 0], 0.1, falls());
    const { whirl, turn, on } = run(floor(), ball);
    on(0.1);
    turn(ball, [0, 10, 0]);
    on(4);
    expect(whirl(ball).length()).toBeLessThan(0.01);
    expect(at(ball).setY(0).length()).toBeLessThan(0.001);
  });
  it('pushes what it goes along as much as that holds it back', () => {
    // On ice, so that nothing else has a say: what the one loses the other gets.
    const box = thing('box', [0, 0.05, 0], [0.6, 0.1, 0.6], falls(0.5, 1));
    const ball = thing('sphere', [0, 0.1499, 0], 0.1, falls());
    const { send, on, fast } = run(floor(0), box, ball);
    on(0.1);
    send(ball, [1, 0, 0]);
    on(0.05);
    expect(fast(box).x).toBeGreaterThan(0.02);
    expect(fast(box).x + 0.2 * fast(ball).x).toBeLessThan(0.201);
    expect(fast(box).x + 0.2 * fast(ball).x).toBeGreaterThan(0.17);
  });
  it('ice on its own melted water hardly holds on, and dry ice holds as it says', () => {
    const slides = (left: number) => {
      const ice = thing('box', [0, 0.05, 0], 0.1, falls(0.3));
      Object.assign(ice.children[0].userData, { left, warmth: { melts: true } });
      const { send, on } = run(floor(), ice);
      on(0.2);
      send(ice, [1, 0, 0]);
      on(1);
      return at(ice).x;
    };
    // v t - µ g t² / 2, with µ = 0.02, and v² / (2 µ g) with 0.3.
    expect(slides(0.9)).toBeCloseTo(1 - 0.01 * 9.81, 1);
    expect(slides(1)).toBeCloseTo(1 / (0.6 * 9.81), 1);
  });
});
