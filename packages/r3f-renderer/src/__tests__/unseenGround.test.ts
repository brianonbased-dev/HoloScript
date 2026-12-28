/**
 * A scene with nothing to stand on: what falls lands on a ground that cannot be seen, the one the
 * visitor walks on, and the opening view shows it there. Real shapes and the real house physics.
 */
import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, BufferGeometry, Group, Mesh, MeshBasicMaterial, Scene, SphereGeometry } from 'three';
import { bodyOf } from '../utils/sceneBodies';
import { Falling } from '../utils/falling';
import { thingsIn } from '../utils/openingView';
import { Walker } from '../utils/walker';

type Three = [number, number, number];
const FALLS = { rigidBody: { type: 'dynamic' } };
/** A thing one wide, as MeshNode draws it: a group that holds the mesh. */
function thing(shape: 'box' | 'sphere', position: Three, props: object = {}, scale: Three = [1, 1, 1]) {
  const geometry: BufferGeometry = shape === 'box' ? new BoxGeometry(1, 1, 1) : new SphereGeometry(0.5, 32, 32);
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.userData = { nodeId: shape, body: bodyOf(props as Record<string, unknown>) };
  return new Group().add(mesh);
}
const world = (...things: Group[]) => new Scene().add(...things);
const foot = (one: Group) => new Box3().setFromObject(one, true).min.y;
function after(seconds: number, root: Scene, falling = new Falling()) {
  for (let i = 0; i < seconds * 60; i++) falling.update(root, 1 / 60);
  return falling;
}
/** How high somebody stands in it. */
function feet(root: Scene): number {
  const walker = new Walker();
  walker.see(root);
  walker.start([0, 2, 6], [0, 0, 0]);
  return walker.feet.y;
}

describe('a scene with no ground', () => {
  it('the first lesson: a cube on its own stays in the picture', () => {
    const cube = thing('box', [0, 0, 0], FALLS);
    const falling = after(10, world(cube));
    expect(falling.falling).toHaveLength(1);
    expect(foot(cube)).toBeCloseTo(-0.5, 2);
  });

  it('the falling lesson: a cube at 5 falls, and lands at 0', () => {
    const cube = thing('box', [0, 5, 0], FALLS);
    const root = world(cube);
    const falling = after(0.5, root);
    expect(foot(cube)).toBeLessThan(4);
    expect(foot(cube)).toBeGreaterThan(2);
    after(5, root, falling);
    expect(foot(cube)).toBeCloseTo(0, 2);
  });

  it('a ball that falls off a small table lands by its legs', () => {
    const ball = thing('sphere', [0.55, 2, 0], FALLS, [0.4, 0.4, 0.4]);
    const root = world(thing('box', [0, 0.5, 0]), ball);
    after(8, root);
    expect(foot(ball)).toBeCloseTo(0, 1);
  });

  it('far from the middle of the scene there is ground too', () => {
    const crate = thing('box', [-2500, 3, 900], FALLS);
    after(6, world(thing('box', [0, 0.5, 0]), crate));
    expect(foot(crate)).toBeCloseTo(0, 1);
  });

  it('it reaches under something added later, far away', () => {
    const root = world(thing('box', [0, 0.5, 0], FALLS));
    const falling = after(1, root);
    const crate = thing('box', [900, 3, 0], FALLS);
    root.add(crate);
    after(6, root, falling);
    expect(foot(crate)).toBeCloseTo(0, 1);
  });

  it('nothing starts under it', () => {
    const low = thing('box', [3, -4, 0], FALLS);
    const high = thing('box', [0, 2, 0], FALLS);
    after(6, world(thing('box', [-3, 0.5, 0]), low, high));
    expect(foot(low)).toBeCloseTo(-4.5, 2);
    expect(foot(high)).toBeCloseTo(-4.5, 1);
  });

  it('the visitor stands level with what has landed, before it lands and after', () => {
    for (const y of [0, 5]) {
      const cube = thing('box', [0, y, 0], FALLS);
      const root = world(cube);
      const ground = Math.min(0, y - 0.5);
      expect(feet(root)).toBeCloseTo(ground, 5);
      after(6, root);
      expect(foot(cube)).toBeCloseTo(ground, 2);
      expect(feet(root)).toBeCloseTo(ground, 5);
    }
  });

  it('the opening view has in it where the thing lands', () => {
    const [cube] = thingsIn(world(thing('box', [0, 5, 0], FALLS)));
    expect([cube.box.min.y, cube.box.max.y]).toEqual([0, 5.5]);
    const [still] = thingsIn(world(thing('box', [0, 0, 0], FALLS)));
    expect([still.box.min.y, still.box.max.y]).toEqual([-0.5, 0.5]);
  });

  it('does not bob with a thing that moves by itself, but does follow a change to the scene', () => {
    const buoy = thing('box', [0, 0, 0]);
    const moves = new Group().add(buoy);
    moves.userData = { moves: true };
    const cube = thing('box', [3, 2, 0], FALLS);
    const root = world(moves, cube);
    const falling = after(4, root);
    expect(foot(cube)).toBeCloseTo(-0.5, 2);
    moves.position.y = 0.4;
    after(1, root, falling);
    expect(foot(cube)).toBeCloseTo(-0.5, 2);
    // Taken out, there is nothing left but the cube, which starts above 0.
    root.remove(moves);
    after(4, root, falling);
    expect(foot(cube)).toBeCloseTo(0, 1);
  });

  it('is taken away when the scene gets a ground of its own', () => {
    const cube = thing('box', [30, 2, 0], FALLS);
    const root = world(cube);
    const falling = after(4, root);
    expect(foot(cube)).toBeCloseTo(0, 2);
    root.add(thing('box', [0, 0, 0], {}, [10, 0.5, 10]));
    after(4, root, falling);
    expect(foot(cube)).toBeLessThan(-5);
  });
});

it('in a scene with a ground, the edge of it is an edge', () => {
  const cube = thing('box', [30, 2, 0], FALLS);
  const root = world(thing('box', [0, 0, 0], {}, [10, 0.5, 10]), cube);
  expect(after(8, root).falling).toHaveLength(0);
});
