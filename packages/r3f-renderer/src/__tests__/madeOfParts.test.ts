/**
 * A thing that is only a name for its parts together, as "street lamp" is: nothing is drawn for
 * the name, and it lands and is bumped into by its parts. Shapes put together as MeshNode does.
 */
import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene, SphereGeometry } from 'three';
import { bodyOf } from '../utils/sceneBodies';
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
  it('the opening view has it where it lands', () => {
    const root = world(lamp([0, 5, 0]));
    root.updateMatrixWorld(true);
    expect(Math.min(...thingsIn(root).map(({ box }) => box.min.y))).toBeCloseTo(0, 5);
    expect(openingView(root, { position: [0, 2, 5], lookAt: [0, 0, 0] }, { fov: 50, aspect: 0.5, near: 0.1, far: 1000 })).not.toBeNull();
  });
});
