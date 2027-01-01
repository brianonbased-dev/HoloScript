/** With `contactPasses`, all touches in a heap agree, and things hold on by friction. */
import { describe, expect, it } from 'vitest';
import { PhysicsWorldImpl } from '../PhysicsWorldImpl';
import type { IVector3 } from '../PhysicsTypes';

const STEP = 1 / 180;
type Said = { at: IVector3; radius?: number; half?: IVector3; mass?: number; friction?: number; still?: boolean; restitution?: number };
function world(contactPasses: number | undefined, things: Record<string, Said>) {
  const one = new PhysicsWorldImpl({ gravity: [0, -9.81, 0], fixedTimestep: STEP, maxSubsteps: 1, contactSlop: 0.0005, contactPasses });
  for (const [id, { at, radius, half, mass = 1, friction = 0.5, still, restitution = 0 }] of Object.entries(things))
    one.createBody({
      id, type: still ? 'static' : 'dynamic', mass, linearDamping: 0, angularDamping: 0,
      shape: radius ? { type: 'sphere', radius } : { type: 'box', halfExtents: half! },
      transform: { position: at, rotation: [0, 0, 0, 1] },
      material: { friction, restitution },
    });
  const on = (seconds: number) => { for (let i = 0; i < seconds * 180; i++) one.step(STEP + 1e-9); };
  const v = (id: string) => one.getBody(id)!.linearVelocity as IVector3;
  const w = (id: string) => one.getBody(id)!.angularVelocity as IVector3;
  return { one, on, v, w };
}
const floor = (friction = 1): Said => ({ at: [0, -0.5, 0], half: [20, 0.5, 20], still: true, friction, restitution: 1 });

describe('contactPasses', () => {
  it('left out, a world has no friction, as it always was', () => {
    const { one, on, v, w } = world(undefined, { floor: floor(), ball: { at: [0, 0.05, 0], radius: 0.05 } });
    one.setLinearVelocity('ball', [1, 0, 0]);
    on(1);
    expect(v('ball')[0]).toBeCloseTo(1, 6);
    expect(w('ball')).toEqual([0, 0, 0]);
  });
  it('a full ball that slips comes to roll with five sevenths of its speed, and goes on so', () => {
    const { one, on, v, w } = world(10, { floor: floor(), ball: { at: [0, 0.05, 0], radius: 0.05, friction: 0.3 } });
    one.setLinearVelocity('ball', [2, 0, 0]);
    on(1);
    expect(v('ball')[0]).toBeCloseTo(10 / 7, 2);
    expect(-w('ball')[2] * 0.05).toBeCloseTo(10 / 7, 2);
    on(1);
    expect(v('ball')[0]).toBeCloseTo(10 / 7, 2);
  });
  it('it slows by the friction of the smoother while it slips', () => {
    for (const [mine, its] of [[0.1, 1], [1, 0.1]]) {
      const { one, on, v } = world(10, { floor: floor(its), ball: { at: [0, 0.05, 0], radius: 0.05, friction: mine } });
      one.setLinearVelocity('ball', [3, 0, 0]);
      on(0.5);
      expect(v('ball')[0]).toBeCloseTo(3 - 0.1 * 9.81 * 0.5, 1);
    }
  });
  it('a box slides as far as its friction lets it', () => {
    const { one, on, v } = world(10, { floor: floor(), box: { at: [0, 0.1, 0], half: [0.1, 0.1, 0.1], friction: 0.2 } });
    one.setLinearVelocity('box', [2, 0, 0]);
    on(5);
    expect(v('box')[0]).toBeCloseTo(0, 6);
    expect((one.getBody('box')!.position as IVector3)[0] / (4 / (2 * 0.2 * 9.81))).toBeCloseTo(1, 1);
  });
  it('a ball that turns on another drags it round the other way, and no push is made from nothing', () => {
    const { one, on, v, w } = world(10, { a: { at: [0, 0, 0], radius: 0.05 }, b: { at: [0.0999, 0, 0], radius: 0.05 } });
    one.setGravity([0, 0, 0]);
    one.setLinearVelocity('b', [-1, 0, 0]);
    one.setAngularVelocity('b', [0, 20, 0]);
    on(0.1);
    // As two wheels do.
    expect(w('a')[1]).toBeLessThan(-1);
    expect(w('b')[1]).toBeLessThan(19);
    for (const i of [0, 1, 2]) expect(v('a')[i] + v('b')[i]).toBeCloseTo(i ? 0 : -1, 9);
  });
  it('a heap in a pit comes to rest, where one pass leaves it trembling', () => {
    const walls = { left: { at: [-0.09, 0.3, 0], half: [0.025, 0.3, 0.1], still: true }, right: { at: [0.09, 0.3, 0], half: [0.025, 0.3, 0.1], still: true }, back: { at: [0, 0.3, -0.09], half: [0.1, 0.3, 0.025], still: true }, front: { at: [0, 0.3, 0.09], half: [0.1, 0.3, 0.025], still: true } } satisfies Record<string, Said>;
    const went = (passes?: number) => {
      const balls = Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`ball ${i}`, { at: [0.03 * Math.cos(2 * i), 0.05 + 0.08 * i, 0.03 * Math.sin(2 * i)], radius: 0.035, mass: 0.2 } as Said]));
      const { one, on } = world(passes, { floor: floor(), ...walls, ...balls });
      on(4);
      const at = () => Object.keys(balls).flatMap((id) => one.getBody(id)!.position as IVector3);
      let [sum, was] = [0, at()];
      for (let i = 0; i < 180; i++) { on(1 / 180); const now = at(); sum += now.reduce((all, n, j) => all + Math.abs(n - was[j]), 0); was = now; }
      return sum;
    };
    // All that the six went in the next second, in metres.
    expect(went(10)).toBeLessThan(0.02);
    expect(went()).toBeGreaterThan(1);
  });
  it('a bounce is as high as with one', () => {
    const high = (passes?: number) => {
      const { one, on } = world(passes, { floor: floor(0), ball: { at: [0, 1, 0], radius: 0.05, restitution: 0.8 } });
      on(0.437);
      let most = 0;
      for (let i = 0; i < 100; i++) { on(1 / 180); most = Math.max(most, (one.getBody('ball')!.position as IVector3)[1]); }
      return most;
    };
    expect(high(10)).toBeCloseTo(high(), 2);
    expect(high(10)).toBeGreaterThan(0.5);
  });
});
