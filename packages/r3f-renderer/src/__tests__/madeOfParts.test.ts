/**
 * A thing that is only a name for its parts together, as "street lamp" is: nothing is drawn for
 * the name, and it lands and is bumped into by its parts. Shapes put together as MeshNode does.
 */
import { describe, expect, it, vi } from 'vitest';
import { Box3, BoxGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Scene, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry } from 'three';
import { bodyOf, cornersOf } from '../utils/sceneBodies';
import { Falling } from '../utils/falling';
import { openingView, thingsIn } from '../utils/openingView';
import { thingsIn as thingsForAgents } from '../utils/being';
import { Walker } from '../utils/walker';

type Three = [number, number, number];
const FALLS = { rigidBody: { type: 'dynamic' } };
function thing(position: Three, scale: Three = [1, 1, 1], props: object = {}, round = false) {
  const mesh = new Mesh(round ? new SphereGeometry(0.5, 24, 24) : new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.userData = { nodeId: 'part', body: bodyOf(props as Record<string, unknown>) };
  return new Group().add(mesh);
}
function made(position: Three, props: object, ...parts: Group[]) {
  const whole = new Group();
  whole.userData = { holds: bodyOf(props as Record<string, unknown>), nodeId: 'whole' };
  const inside = new Group().add(...parts);
  inside.position.set(...position);
  return whole.add(inside);
}
const world = (...things: Group[]) => new Scene().add(...things);
const foot = (one: Group) => new Box3().setFromObject(one, true).min.y;
function after(seconds: number, root: Scene, falling = new Falling()) {
  root.updateMatrixWorld(true);
  for (let i = 0; i < seconds * 60; i++) falling.update(root, 1 / 60);
  return falling;
}
const ground = () => thing([0, -0.5, 0], [30, 1, 30]);
/** A post 4 high whose foot is 0.3 under its middle, with an arm. */
const lamp = (at: Three) => made(at, FALLS, thing([0, 1.7, 0], [0.2, 4, 0.2]), thing([0.6, 3, 0], [1, 0.1, 0.1]));

describe('something made of parts', () => {
  it('falls as one piece, and lands on its lowest part', () => {
    const it = lamp([0, 5, 0]);
    const root = world(ground(), it);
    const falling = after(0.4, root);
    expect(foot(it)).toBeGreaterThan(2);
    expect(foot(it)).toBeLessThan(4.6);
    after(4, root, falling);
    expect(foot(it)).toBeCloseTo(0, 2);
    const [post, arm] = it.children[0].children as Group[];
    expect(new Box3().setFromObject(arm).min.y - new Box3().setFromObject(post).min.y).toBeCloseTo(3.25, 5);
  });
  it('stays where it is when it already stands', () => {
    const it = lamp([0, 0.3, 0]);
    after(3, world(ground(), it));
    expect(foot(it)).toBeCloseTo(0, 2);
  });
  it('with no ground it stands on the unseen one', () => {
    const it = lamp([0, 0, 0]);
    after(3, world(it));
    expect(foot(it)).toBeCloseTo(-0.3, 3);
  });
  it('comes to rest on a small thing under one part of it', () => {
    const it = made([0, 4, 0], FALLS, thing([0, 0, 0], [4, 0.2, 4]), thing([0, 1, 0]));
    after(4, world(ground(), thing([1.2, 0.5, 1.1], [0.2, 1, 0.2]), it));
    expect(foot(it)).toBeCloseTo(1, 2);
  });
  it('goes further down when what held it up is taken away', () => {
    const it = lamp([0, 5, 0]);
    const table = thing([0, 1, 0], [1, 2, 1]);
    const root = world(ground(), table, it);
    const falling = after(4, root);
    expect(foot(it)).toBeCloseTo(2, 2);
    root.remove(table);
    after(4, root, falling);
    expect(foot(it)).toBeCloseTo(0, 2);
    falling.stop();
    expect(foot(it)).toBeCloseTo(4.7, 3);
  });
  it('starts again from where the scene puts it next, higher or lower', () => {
    const it = lamp([0, 5, 0]);
    const root = world(ground(), it);
    const falling = after(3, root);
    for (const height of [2, 9]) {
      it.children[0].position.y = height;
      after(3, root, falling);
      expect(foot(it)).toBeCloseTo(0, 2);
    }
  });
  it('comes down with a part that turns by itself', () => {
    const fan = thing([0, 3, 0.3], [1, 0.1, 0.1]);
    fan.children[0].userData.moves = true;
    const it = made([0, 5, 0], FALLS, thing([0, 1.7, 0], [0.2, 4, 0.2]), fan);
    const root = world(ground(), it);
    const falling = new Falling();
    for (let i = 0; i < 180; i++) {
      fan.children[0].rotation.z += 0.1;
      after(1 / 60, root, falling);
    }
    expect(foot(it)).toBeCloseTo(0, 2);
  });
  it('is worked out when it starts, and not again', () => {
    const it = lamp([0, 5, 0]);
    const root = world(ground(), it);
    const make = vi.spyOn(Falling.prototype as unknown as { make: () => void }, 'make');
    const falling = after(0.1, root);
    expect(make).toHaveBeenCalledTimes(2);
    after(4, root, falling);
    expect(foot(it)).toBeCloseTo(0, 2);
    expect(make).toHaveBeenCalledTimes(2);
    make.mockRestore();
  });
  it('rests on a loose crate without pressing it into the floor', () => {
    const crate = thing([0, 3, 0], [1, 1, 1], FALLS);
    const it = made([0, 6, 0], FALLS, thing([0, 0, 0]));
    after(6, world(ground(), crate, it));
    expect(foot(crate)).toBeCloseTo(0, 2);
    expect(foot(it)).toBeCloseTo(1, 2);
  });
  it('a ring of it goes down over a post, and a sheet of it is no thicker than it looks', () => {
    const shaped = (geometry: BufferGeometry, y: number) => {
      const one = thing([0, y, 0]);
      (one.children[0] as Mesh).geometry = geometry;
      one.children[0].rotation.x = -Math.PI / 2;
      return one;
    };
    const ring = made([0, 3, 0], FALLS, shaped(new TorusGeometry(0.5, 0.15, 16, 48), 0));
    after(4, world(ground(), thing([0, 0.5, 0], [0.2, 1, 0.2]), ring));
    expect(foot(ring)).toBeCloseTo(0, 2);
    const roof = made([0, 3, 0], FALLS, shaped(new PlaneGeometry(2, 2), 0), shaped(new BoxGeometry(0.2, 0.2, 1), -0.5));
    after(4, world(ground(), roof));
    expect(foot(roof)).toBeCloseTo(0, 2);
  });
  it('a ring is taken in pieces that leave no gap', () => {
    const pieces = cornersOf(new TorusGeometry(0.5, 0.15, 8, 30), new Matrix4(), true, true);
    expect(pieces).toHaveLength(12);
    const spots = pieces.map((all) => new Set(Array.from({ length: all.length / 3 }, (_, i) => all.slice(i * 3, i * 3 + 3).map((n) => (n + 0).toFixed(3).replace('-0.000', '0.000')).join())));
    spots.forEach((one, i) => expect([...one].filter((at) => spots[(i + 1) % 12].has(at)).length).toBeGreaterThanOrEqual(8));
  });
  it('lands on its lowest part when the first is a ball, and does not bounce', () => {
    const it = made([0, 4, 0], FALLS, thing([0, 0, 0], [1, 1, 1], { rigidBody: { restitution: 0.9 } }, true), thing([0, -1, 0]));
    const root = world(ground(), it);
    const falling = after(1.2, root);
    for (let i = 0; i < 60; i++) {
      after(1 / 60, root, falling);
      expect(foot(it)).toBeCloseTo(0, 2);
    }
  });
  it('starts again when a part of it is moved or given another shape', () => {
    const it = lamp([0, 5, 0]);
    const root = world(ground(), it);
    const falling = after(3, root);
    const [post, arm] = (it.children[0].children as Group[]).map(({ children }) => children[0] as Mesh);
    arm.position.y = -2;
    after(3, root, falling);
    expect(foot(it)).toBeCloseTo(0, 2);
    expect(new Box3().setFromObject(post, true).min.y).toBeGreaterThan(1);
    arm.position.y = 3;
    after(3, root, falling);
    post.geometry = new BoxGeometry(1, 2, 1);
    after(3, root, falling);
    expect(foot(it)).toBeCloseTo(0, 2);
  });
  it('does not push back somebody who stands in the gap of it', () => {
    const it = made([0, 1, 0], FALLS, thing([0, 0, 0], [0.4, 2, 0.4]), thing([2, 0, 0], [0.4, 2, 0.4]));
    const falling = after(1, world(ground(), it));
    expect(falling.push([0.35, 0, 0], 1.7, 0.3, [0, 0])).toEqual([0, 0]);
  });
  /** A ball of 1 kg is pushed against its side for a second. */
  const hit = (mass: number) => {
    const it = made([0, 1, 0], { rigidBody: { type: 'dynamic', mass } }, thing([0, 0, 0], [1, 2, 1]));
    const ball = thing([-1.5, 0.3, 0], [0.6, 0.6, 0.6], FALLS, true);
    const root = world(ground(), it, ball);
    const falling = after(1, root);
    for (let i = 0; i < 60; i++) {
      falling.push([ball.children[0].getWorldPosition(new Vector3()).x - 0.4, 0, 0], 1.7, 0.3, [3, 0]);
      after(1 / 60, root, falling);
    }
    return [it, ball].map((one) => new Box3().setFromObject(one, true));
  };
  it('is not moved by a ball that hits its side, when it is heavy', () => {
    const [it, ball] = hit(5000);
    expect(it.min.x).toBeCloseTo(-0.5, 2);
    expect(ball.max.x).toBeLessThan(-0.45);
  });
  it('is moved by it when it weighs no more than the ball, and stays upright', () => {
    const [it, ball] = hit(1);
    expect(it.min.x).toBeGreaterThan(0);
    expect(it.max.y - it.min.y).toBeCloseTo(2, 2);
    expect(ball.max.x).toBeLessThan(it.min.x + 0.05);
  });
  it('a ball lands in the yard between its walls, not on top of them', () => {
    const wall = (x: number, z: number, along: boolean) => thing([x, 1.5, z], along ? [6, 3, 0.4] : [0.4, 3, 6]);
    const castle = made([0, 0, 0], FALLS, wall(0, -3, true), wall(0, 3, true), wall(-3, 0, false), wall(3, 0, false));
    const ball = thing([0, 6, 0], [0.4, 0.4, 0.4], FALLS, true);
    after(5, world(castle, ball));
    expect(foot(ball)).toBeCloseTo(0, 1);
  });
  it('a visitor is stopped by a wall of it, and walks through its gate', () => {
    const castle = made([0, 0, 0], FALLS, thing([-3, 1.5, 0], [4, 3, 0.4]), thing([3, 1.5, 0], [4, 3, 0.4]));
    const root = world(ground(), castle);
    after(1, root);
    const walk = (x: number) => {
      const walker = new Walker();
      walker.see(root);
      walker.feet.set(x, 0, 3);
      for (let i = 0; i < 150; i++) walker.walk(0, -0.04);
      return walker.feet.z;
    };
    expect(walk(3)).toBeGreaterThan(0.2);
    expect(walk(0)).toBeCloseTo(-3, 1);
  });
  it('is one thing to an agent, by its own name', () => {
    const it = lamp([0, 0.3, 0]);
    it.userData.sceneKey = '0';
    expect(thingsForAgents(world(it)).map(({ name, falls }) => [name, falls])).toEqual([['whole', true]]);
  });
  it('the opening view has it where it lands, on a ground that is drawn or not', () => {
    const lowest = (root: Scene) => Math.min(...thingsIn(root).filter(({ whole }) => whole).map(({ box }) => box.min.y));
    const root = world(lamp([0, 5, 0]));
    const onFloor = world(thing([0, 0.5, 0], [9, 1, 9]), lamp([0, 5, 0]));
    for (const one of [root, onFloor]) one.updateMatrixWorld(true);
    expect(lowest(root)).toBeCloseTo(0, 5);
    expect(lowest(onFloor)).toBeCloseTo(1, 5);
    expect(openingView(root, { position: [0, 2, 5], lookAt: [0, 0, 0] }, { fov: 50, aspect: 0.5, near: 0.1, far: 1000 })).not.toBeNull();
  });
});
