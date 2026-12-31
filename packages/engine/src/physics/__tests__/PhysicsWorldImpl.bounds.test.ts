/**
 * How big a shape is, for finding what might touch it. Cones and convex shapes were all taken to
 * be 2 across, so things fell into the far parts of bigger ones, and a shape that is off to one
 * side of its own centre was missed.
 */
import { describe, expect, it } from 'vitest';
import { PhysicsWorldImpl } from '../PhysicsWorldImpl';
import type { CollisionShape, IVector3 } from '../PhysicsTypes';

/** The corners of a box, as a convex shape. */
function corners([x0, y0, z0]: IVector3, [x1, y1, z1]: IVector3): CollisionShape {
  const vertices: number[] = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) vertices.push(x, y, z);
  return { type: 'convex', vertices };
}

/** Drops a ball of radius 0.2 at x, over one fixed shape, and says how high it ends up. */
function restsAt(shape: CollisionShape, x: number, from: number): number {
  const world = new PhysicsWorldImpl({ gravity: [0, -9.81, 0], fixedTimestep: 1 / 120, maxSubsteps: 4 });
  const still = [0, 0, 0, 1] as [number, number, number, number];
  world.createBody({ id: 'fixed', type: 'static', shape, transform: { position: [0, 0, 0], rotation: still } });
  world.createBody({
    id: 'ball',
    type: 'dynamic',
    mass: 1,
    shape: { type: 'sphere', radius: 0.2 },
    transform: { position: [x, from, 0], rotation: still },
  });
  for (let i = 0; i < 180; i++) world.step(1 / 60);
  return world.getBody('ball')!.position[1];
}

describe('PhysicsWorldImpl: the size of cones and convex shapes', () => {
  it('a ball lands on the far part of a wide convex shape', () => {
    expect(restsAt(corners([-5, -0.25, -5], [5, 0.25, 5]), 4, 3)).toBeCloseTo(0.45, 1);
  });

  it('a ball lands on a convex shape that is off to one side of its centre', () => {
    expect(restsAt(corners([3, 0, -1], [5, 0.5, 1]), 4, 3)).toBeCloseTo(0.7, 1);
  });

  it('a ball falls past a convex shape it does not touch', () => {
    expect(restsAt(corners([3, 0, -1], [5, 0.5, 1]), 0, 3)).toBeLessThan(-10);
  });

  it('a ball meets the top of a tall cone before the middle of it', () => {
    const world = new PhysicsWorldImpl({ gravity: [0, -9.81, 0], fixedTimestep: 1 / 120, maxSubsteps: 4 });
    world.createBody({
      id: 'cone',
      type: 'static',
      shape: { type: 'cone', radius: 1, height: 6 },
      transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1] },
    });
    world.createBody({
      id: 'ball',
      type: 'dynamic',
      mass: 1,
      shape: { type: 'sphere', radius: 0.2 },
      transform: { position: [0, 4, 0], rotation: [0, 0, 0, 1] },
    });
    let met = 0;
    for (let i = 0; i < 120 && !met; i++) {
      world.step(1 / 60);
      if (world.getContacts().length) met = world.getBody('ball')!.position[1];
    }
    expect(met).toBeGreaterThan(2.9);
  });
});

describe('PhysicsWorldImpl: a convex shape that is turned', () => {
  // A plank 2 long, across x. Turned a quarter about its height it lies along z.
  const plank = corners([-1, -0.1, -0.1], [1, 0.1, 0.1]);
  const HALF = Math.SQRT1_2;
  const lands = (x: number, z: number, shape: CollisionShape, rotation: [number, number, number, number]) => {
    const world = new PhysicsWorldImpl({ gravity: [0, -9.81, 0], fixedTimestep: 1 / 120, maxSubsteps: 4 });
    world.createBody({ id: 'plank', type: 'static', shape, transform: { position: [0, 0, 0], rotation } });
    world.createBody({ id: 'ball', type: 'dynamic', mass: 1, shape: { type: 'sphere', radius: 0.05 }, transform: { position: [x, 0.5, z], rotation: [0, 0, 0, 1] } });
    for (let i = 0; i < 60; i++) world.step(1 / 60);
    return world.getBody('ball')!.position[1] > 0;
  };
  it.each([
    ['by itself', plank],
    ['as a piece of something', { type: 'compound', children: [{ shape: plank, offset: [0, 0, 0], rotation: [0, 0, 0, 1] }] } as CollisionShape],
  ])('holds things up where it is, and not where it was, %s', (_name, shape) => {
    expect([lands(0.8, 0, shape, [0, 0, 0, 1]), lands(0, 0.8, shape, [0, 0, 0, 1])]).toEqual([true, false]);
    expect([lands(0.8, 0, shape, [0, HALF, 0, HALF]), lands(0, 0.8, shape, [0, HALF, 0, HALF])]).toEqual([false, true]);
  });
  it('that is off to one side of its middle is turned about that middle', () => {
    const aside = corners([0.5, -0.1, -0.1], [1, 0.1, 0.1]);
    // A quarter to the left takes what lies along x to the far side, z below nothing.
    expect([lands(0, -0.75, aside, [0, HALF, 0, HALF]), lands(0, 0.75, aside, [0, HALF, 0, HALF]), lands(0.75, 0, aside, [0, HALF, 0, HALF])]).toEqual([true, false, false]);
  });
});
