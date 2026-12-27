/** Doors between worlds: which worlds a scene holds, going through a door, and where one comes out. */
import { describe, expect, it } from 'vitest';
import { Group, Vector3 } from 'three';
import type { R3FNode } from '@holoscript/core';
import { renderSceneIRNode } from '../components/HoloSceneIRRenderer';
import { Doorways, comeOut, sameWorld, worldsOf } from '../utils/doors';

type Three = [number, number, number];
const OPENING = { width: 1.3, bottom: -1.2, top: 1.05 };
function world(...doors: { to: string; at: Three; turn?: number; size?: number }[]): Group {
  const root = new Group();
  for (const { to, at, turn = 0, size = 1 } of doors) {
    const door = new Group();
    door.position.set(...at);
    door.rotation.y = (turn * Math.PI) / 180;
    door.scale.setScalar(size);
    door.userData.door = { to, ...OPENING };
    root.add(door);
  }
  return root;
}
/** Walks in a straight line and says which door they went through, if any. */
function walk(root: Group, from: Three, to: Three, doorways = new Doorways()): string | null {
  let through: string | null = null;
  for (let i = 0; i <= 100; i++) through ??= doorways.through(root, new Vector3(...from).lerp(new Vector3(...to), i / 100));
  return through;
}

describe('the worlds in a scene', () => {
  const node = (type: string, id: string, children: R3FNode[] = []): R3FNode => ({ type, id, props: {}, children });

  it('are the scene itself, without the others, and then each other one', () => {
    const scene = node('group', 'Beach', [node('mesh', 'Sand'), node('World', 'Forest', [node('mesh', 'Tree')])]);
    const [beach, forest] = worldsOf(scene);
    expect(beach.children!.map((c) => c.id)).toEqual(['Sand']);
    expect(forest).toMatchObject({ type: 'group', id: 'Forest', children: [{ id: 'Tree' }] });
    expect(scene.children).toHaveLength(2);
  });

  it('a scene with one world is that world, the very same', () => {
    const scene = node('group', 'Beach', [node('mesh', 'Sand')]);
    expect(worldsOf(scene)).toEqual([scene]);
    expect(worldsOf(scene)[0]).toBe(scene);
  });

  it('are found by name however it is capitalised', () => {
    expect(sameWorld('Forest', ' forest')).toBe(true);
    expect(sameWorld('Forest', 'Forests')).toBe(false);
  });
});

describe('going through a door', () => {
  const door = world({ to: 'Forest', at: [2, 1.2, -3] });

  it('takes them there, from the front and from behind', () => {
    expect(walk(door, [2, 0, 0], [2, 0, -4])).toBe('Forest');
    expect(walk(door, [2, 0, -6], [2, 0, -2])).toBe('Forest');
  });
  it('walking past it, over it or up to it does not', () => {
    expect(walk(door, [0, 0, -3.1], [0, 0, 3])).toBeNull();
    expect(walk(door, [2.8, 0, 0], [2.8, 0, -6])).toBeNull();
    expect(walk(door, [2, 3, 0], [2, 3, -6])).toBeNull();
    expect(walk(door, [2, -2, 0], [2, -2, -6])).toBeNull();
    expect(walk(door, [2, 0, 0], [2, 0, -2.6])).toBeNull();
  });
  it('works turned, and larger: how near counts in metres', () => {
    expect(walk(world({ to: 'Side', at: [0, 1.2, 0], turn: 90 }), [3, 0, 0], [-1, 0, 0])).toBe('Side');
    const big = world({ to: 'Big', at: [0, 3.6, 0], size: 3 });
    expect(walk(big, [1.5, 0, 3], [1.5, 0, 0])).toBe('Big');
    expect(walk(big, [0, 0, 3], [0, 0, 0.5])).toBeNull();
  });
  it('happens once, and someone who starts in a doorway has to leave it first', () => {
    const doorways = new Doorways();
    expect(walk(door, [2, 0, -3], [2, 0, -3], doorways)).toBeNull();
    expect(walk(door, [2, 0, -3], [2, 0, 0], doorways)).toBeNull();
    expect(walk(door, [2, 0, 0], [2, 0, -3], doorways)).toBe('Forest');
    expect(walk(door, [2, 0, -3], [2, 0, -3], doorways)).toBeNull();
  });
  it('a door that leads nowhere does nothing', () => {
    expect(walk(world({ to: '', at: [0, 1.2, 0] }), [0, 0, 2], [0, 0, -2])).toBeNull();
  });
});

describe('the doorway as it is drawn', () => {
  it('has no lines round it: a part with no name of its own is not the selected one', () => {
    const drawn = (id: string | undefined, selectedId?: string | null) =>
      (renderSceneIRNode({ type: 'mesh', id, props: { hsType: 'cube' } }, { selectedId }).props as { isSelected: boolean }).isSelected;
    expect([drawn(undefined), drawn(undefined, null), drawn('Post'), drawn('Post', 'Post')]).toEqual([false, false, false, true]);
  });
});

describe('coming out', () => {
  it('is in front of the door that leads back, clear of it, facing away from it', () => {
    const root = world({ to: 'Cave', at: [9, 1.2, 9] }, { to: 'beach', at: [0, 1.2, 7], turn: 180 });
    const { at, towards } = comeOut(root, 'Beach')!;
    expect(at.toArray().map((n) => +n.toFixed(6) + 0)).toEqual([0, 0, 6]);
    expect(towards.z).toBeLessThan(at.z - 1);
    const doorways = new Doorways();
    expect([doorways.through(root, at), doorways.through(root, at)]).toEqual([null, null]);
  });
  it('is nowhere in particular when no door leads back', () => {
    expect(comeOut(world({ to: 'Cave', at: [0, 1.2, 0] }), 'Beach')).toBeNull();
  });
});
