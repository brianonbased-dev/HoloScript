/**
 * The starter's physics must be right, not just look right: each test checks
 * the simulation against the textbook answer for the same situation.
 */
import { describe, it, expect } from 'vitest';

type Vec3 = [number, number, number];
interface Shape {
  shape: 'box' | 'sphere';
  radius?: number;
  half?: Vec3;
  offset: Vec3;
}
interface World {
  addBody(opts: {
    id: string;
    shape: Shape;
    position: Vec3;
    mass?: number;
    restitution?: number;
    friction?: number;
    useGravity?: boolean;
  }): unknown;
  positionOf(id: string): Vec3;
  velocityOf(id: string): Vec3;
  hold(id: string, position: Vec3, dt: number): void;
  release(id: string, velocity?: Vec3): void;
  step(dt: number): void;
}
interface PhysicsModule {
  FIXED_STEP: number;
  createWorld(opts?: { gravity?: number }): World;
  shapeFor(geometry: string, scale?: number | Vec3, rotation?: Vec3): Shape;
}

const STARTER = new URL('../templates/_starter-three/starter/', import.meta.url);
const physics = (await import(new URL('physics.js', STARTER).href)) as PhysicsModule;
const { createWorld, shapeFor, FIXED_STEP } = physics;

const G = 9.81;

/** A 20 m × 20 m floor whose top face is at y = 0, laid out like the starter scenes. */
function floor(world: World): void {
  world.addBody({
    id: 'floor',
    shape: shapeFor('plane', [20, 20, 1], [-90, 0, 0]),
    position: [0, 0, 0],
  });
}

function run(world: World, seconds: number, each?: (t: number) => void): void {
  const steps = Math.round(seconds / FIXED_STEP);
  for (let i = 1; i <= steps; i++) {
    world.step(FIXED_STEP);
    each?.(i * FIXED_STEP);
  }
}

describe('starter physics: collision shapes', () => {
  it('lays a rotated plane flat, as a slab whose top face is at the plane', () => {
    const s = shapeFor('plane', [20, 20, 1], [-90, 0, 0]);
    expect(s.shape).toBe('box');
    expect(s.half![0]).toBeCloseTo(10);
    expect(s.half![1]).toBeCloseTo(0.5);
    expect(s.half![2]).toBeCloseTo(10);
    expect(s.offset[1]).toBeCloseTo(-0.5); // top face = offset + half = 0
  });

  it('keeps an unrotated plane upright, with its slab behind the visible face', () => {
    const s = shapeFor('plane', [20, 8, 1], [0, 0, 0]);
    expect(s.half).toEqual([10, 4, 0.5]);
    expect(s.offset).toEqual([0, 0, -0.5]);
  });

  it('turns a box 90° by swapping its sizes', () => {
    const s = shapeFor('cube', [4, 1, 2], [0, 90, 0]);
    expect(s.half![0]).toBeCloseTo(1);
    expect(s.half![1]).toBeCloseTo(0.5);
    expect(s.half![2]).toBeCloseTo(2);
  });

  it('uses a true sphere for an evenly scaled sphere', () => {
    expect(shapeFor('sphere', [0.3, 0.3, 0.3])).toEqual({
      shape: 'sphere',
      radius: 0.15,
      offset: [0, 0, 0],
    });
  });
});

describe('starter physics: matches the textbook', () => {
  it('falls like y = h − ½·g·t² (to within the 1/120 s step)', () => {
    const world = createWorld();
    world.addBody({ id: 'ball', shape: shapeFor('sphere', 0.2), position: [0, 10, 0], mass: 1 });
    run(world, 1);
    const expected = 10 - 0.5 * G * 1 * 1;
    // Semi-implicit Euler is ahead by ½·g·t·dt = 0.041 m at t = 1 s.
    expect(Math.abs(world.positionOf('ball')[1] - expected)).toBeLessThan(0.05);
    expect(world.velocityOf('ball')[1]).toBeCloseTo(-G * 1, 6);
  });

  it('comes to rest sitting exactly on the floor (cube half-height 0.25 m)', () => {
    const world = createWorld();
    floor(world);
    world.addBody({
      id: 'cube',
      shape: shapeFor('cube', 0.5),
      position: [0, 1.5, -3],
      mass: 1,
      restitution: 0.6,
    });
    run(world, 4);
    const [, y] = world.positionOf('cube');
    expect(Math.abs(y - 0.25)).toBeLessThan(0.005);
    expect(Math.hypot(...world.velocityOf('cube'))).toBeLessThan(0.01);
  });

  it.each([0.6, 0.95])('bounces back to restitution² × the drop height (restitution %s)', (e) => {
    const world = createWorld();
    floor(world);
    const r = 0.1;
    const drop = 2; // bottom of the ball starts 2 m above the floor
    world.addBody({
      id: 'ball',
      shape: shapeFor('sphere', 2 * r),
      position: [0, drop + r, 0],
      mass: 1,
      restitution: e,
    });
    let hitFloor = false;
    let apex = 0;
    run(world, 2, () => {
      const [, y] = world.positionOf('ball');
      const vy = world.velocityOf('ball')[1];
      if (!hitFloor && vy > 0) hitFloor = true;
      if (hitFloor && vy >= 0) apex = Math.max(apex, y - r);
    });
    expect(hitFloor).toBe(true);
    const expected = e * e * drop; // 0.72 m and 1.805 m
    // Measured 0.35% and 0.26%. Without the bounce-timing correction in
    // physics.js the first case is 1.5% low, so a 1% bar catches its removal.
    expect(Math.abs(apex - expected) / expected).toBeLessThan(0.01);
  });

  it('conserves momentum and, at restitution 1, kinetic energy in a head-on hit', () => {
    const world = createWorld({ gravity: 0 });
    const m1 = 5;
    const m2 = 0.5;
    world.addBody({
      id: 'heavy',
      shape: shapeFor('sphere', 0.6),
      position: [-2, 0, 0],
      mass: m1,
      restitution: 1,
    });
    world.addBody({
      id: 'light',
      shape: shapeFor('sphere', 0.35),
      position: [0, 0, 0],
      mass: m2,
      restitution: 1,
    });
    world.release('heavy', [3, 0, 0]);
    const p0 = m1 * 3;
    const ke0 = 0.5 * m1 * 9;
    run(world, 1);
    const v1 = world.velocityOf('heavy')[0];
    const v2 = world.velocityOf('light')[0];
    expect(m1 * v1 + m2 * v2).toBeCloseTo(p0, 9);
    expect(Math.abs(0.5 * m1 * v1 * v1 + 0.5 * m2 * v2 * v2 - ke0) / ke0).toBeLessThan(0.01);
    // Textbook 1-D elastic result: v2' = 2·m1·u / (m1 + m2) = 5.4545 m/s.
    expect(Math.abs(v2 - (2 * m1 * 3) / (m1 + m2))).toBeLessThan(0.05);
  });

  it('settles a stack of three 0.8 m cubes at 0.4, 1.2 and 2.0 m', () => {
    const world = createWorld();
    floor(world);
    for (const [i, y] of [0.5, 1.3, 2.1].entries()) {
      world.addBody({
        id: `c${i}`,
        shape: shapeFor('cube', 0.8),
        position: [-3, y, -5],
        mass: 1,
        restitution: 0.2,
      });
    }
    run(world, 5);
    [0.4, 1.2, 2.0].forEach((expected, i) => {
      const [x, y, z] = world.positionOf(`c${i}`);
      expect(Math.abs(y - expected)).toBeLessThan(0.01);
      expect(Math.abs(x + 3)).toBeLessThan(0.01);
      expect(Math.abs(z + 5)).toBeLessThan(0.01);
    });
  });

  it('slows a sliding cube with friction at about μ·g', () => {
    const world = createWorld();
    floor(world);
    world.addBody({
      id: 'cube',
      shape: shapeFor('cube', 0.5),
      position: [0, 0.25, 0],
      mass: 1,
      friction: 0.5,
    });
    run(world, 0.2);
    world.release('cube', [4, 0, 0]);
    run(world, 0.5);
    const mu = Math.sqrt(0.5 * 0.5); // cube 0.5 with the floor's 0.5
    const expected = 4 - mu * G * 0.5;
    expect(Math.abs(world.velocityOf('cube')[0] - expected)).toBeLessThan(0.15);
  });

  it('keeps gravity off a held body and lets it fly at the release speed', () => {
    const world = createWorld();
    world.addBody({ id: 'cube', shape: shapeFor('cube', 0.5), position: [0, 2, 0], mass: 1 });
    world.hold('cube', [0, 2, 0], FIXED_STEP);
    run(world, 0.5);
    expect(world.positionOf('cube')).toEqual([0, 2, 0]);
    world.release('cube', [3, 4, 0]);
    run(world, 0.1);
    const [vx, vy] = world.velocityOf('cube');
    expect(vx).toBeCloseTo(3, 9);
    expect(vy).toBeCloseTo(4 - G * 0.1, 6);
  });

  it('turns off gravity for @physics(gravity: false)', () => {
    const world = createWorld();
    world.addBody({
      id: 'float',
      shape: shapeFor('cube', 1),
      position: [0, 3, 0],
      mass: 1,
      useGravity: false,
    });
    run(world, 1);
    expect(world.positionOf('float')).toEqual([0, 3, 0]);
  });
});
