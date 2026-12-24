/** What the window says can be done in it: only what works now, in the same words everywhere. */
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, Mesh, PerspectiveCamera } from 'three';
import type { R3FNode } from '@holoscript/core';
import { answering } from '../components/SceneControls';
import { answersInView, controlsNow, doorAhead, stillSaid, type Moment } from '../utils/controls';
import { shapeLabel, shapesNow, spotOf } from '../utils/controlShapes';
import type { Act } from '../utils/walkAround';

const said = (now: Partial<Moment>) =>
  controlsNow({ hand: 'touch', walking: false, focused: true, reacts: null, door: null, ...now }).map(({ how }) => how);

describe('the words', () => {
  it('are for the hand in use, looking or walking', () => {
    expect(said({})).toEqual(['Drag sideways', 'Pinch']);
    expect(said({ walking: true })).toEqual(['Push up', 'Push sideways', 'Second finger']);
    expect(said({ hand: 'keys' })).toEqual(['Drag', '+ and −']);
    expect(said({ hand: 'keys', walking: true })).toEqual(['↑ ↓', '← →', 'Drag', 'Esc']);
  });
  it('name no key while the scene does not have the keyboard, but how to give it', () => {
    expect(said({ hand: 'keys', focused: false })).toEqual(['Drag', 'Click the scene']);
    expect(said({ hand: 'keys', walking: true, focused: false })).toEqual(['Drag', 'Esc', 'Click the scene']);
    expect(said({ focused: false })).toEqual(said({}));
  });
  it('speak of what answers, and of a door only to somebody walking', () => {
    expect(said({ reacts: 'click' }).at(-1)).toBe('Tap');
    expect(said({ reacts: 'hover' }).at(-1)).toBe('Hold');
    expect(said({ hand: 'keys', reacts: 'click' }).at(-1)).toBe('Click');
    expect(said({ hand: 'keys', reacts: 'hover' }).at(-1)).toBe('Point');
    expect(controlsNow({ hand: 'touch', walking: true, focused: true, reacts: null, door: 'Forest' }).at(-1)).toMatchObject({ how: 'Go through the door', does: 'Forest' });
    expect(said({ door: 'Forest' })).toEqual(said({}));
  });
});

/** Somebody at the middle, facing -z. */
function eyes() {
  const camera = new PerspectiveCamera(60, 1, 0.05, 1000);
  camera.position.set(0, 1.6, 0);
  camera.updateMatrixWorld();
  return camera;
}
function block(key: string, x: number, y: number, z: number, size = 0.5) {
  const mesh = new Mesh(new BoxGeometry(size, size, size));
  mesh.position.set(x, y, z);
  mesh.userData.sceneKey = key;
  return mesh;
}
const seen = (walking: boolean, ...things: Mesh[]) => {
  const root = new Group().add(...things);
  root.updateMatrixWorld(true);
  return answersInView(root, eyes(), walking, new Map([['click', 'click'], ['hover', 'hover']]));
};

describe('what answers', () => {
  it('counts when it is on the screen and near enough', () => {
    expect(seen(true, block('click', 0, 1.6, -5))).toBe('click');
    expect(seen(true, block('other', 0, 1.6, -5))).toBeNull();
    expect(seen(true, block('click', 0, 1.6, 5))).toBeNull();
    expect(seen(true, block('click', 9, 1.6, -5))).toBeNull();
    expect(seen(true, block('click', 0, 1.6, -30))).toBeNull();
    expect(seen(false, block('click', 0, 1.6, -30))).toBe('click');
  });
  it('does not count behind something else, or while it is hidden', () => {
    expect(seen(true, block('click', 0, 1.6, -5), block('wall', 0, 1.6, -3, 2))).toBeNull();
    const hidden = block('click', 0, 1.6, -5);
    hidden.visible = false;
    expect(seen(true, hidden)).toBeNull();
  });
  it('a click is spoken of before pointing', () => {
    expect(seen(true, block('hover', 0.6, 1.6, -3), block('click', -0.6, 1.6, -5))).toBe('click');
    expect(seen(true, block('hover', 0.6, 1.6, -3))).toBe('hover');
  });
  it('is read from the scene, and a part answers with the thing it is part of', () => {
    const node = (whenThen?: unknown, children: R3FNode[] = []) => ({ type: 'mesh', props: {}, children, whenThen }) as unknown as R3FNode;
    const root = { type: 'group', props: {}, children: [node(), node([{ on: 'click', then: [] }], [node()]), node([{ on: 'hover_enter', then: [] }])] } as unknown as R3FNode;
    expect([...answering(root)]).toEqual([['1', 'click'], ['1.0', 'click'], ['2', 'hover']]);
  });
});

describe('the door ahead', () => {
  const door = (to: string, x: number, z: number) => {
    const at = new Group();
    at.position.set(x, 1.2, z);
    at.userData.door = { to, width: 1.3, bottom: -1.2, top: 1.05 };
    return at;
  };
  const ahead = (...doors: Group[]) => {
    const root = new Group().add(...doors);
    root.updateMatrixWorld(true);
    return doorAhead(root, eyes(), (to) => to !== 'Nowhere');
  };
  it('is the nearest one they face, that leads somewhere', () => {
    expect(ahead(door('Far', 0, -5), door('Near', 0.5, -3))).toBe('Near');
    expect(ahead(door('Behind', 0, 3))).toBeNull();
    expect(ahead(door('Aside', 4, -1))).toBeNull();
    expect(ahead(door('Away', 0, -9))).toBeNull();
    expect(ahead(door('Nowhere', 0, -3))).toBeNull();
  });
});

describe('more ways to move', () => {
  const ALL = new Set<Act>(['jump', 'crouch', 'prone', 'fly']);
  const does = (now: Partial<Moment>) =>
    controlsNow({ hand: 'keys', walking: true, focused: true, reacts: null, door: null, ...now }).slice(4).map((one) => `${one.how}: ${one.does}`);

  it('are said only where the scene allows them, and as they are now', () => {
    expect(does({})).toEqual([]);
    expect(does({ may: new Set<Act>(['jump']) })).toEqual(['Space: jump']);
    expect(does({ may: ALL })).toEqual(['Space: jump', 'C: crouch', 'X: lie down', 'F: fly']);
    expect(does({ may: ALL, pose: 'prone' })).toEqual(['C: crouch', 'X: stand up', 'F: fly']);
    expect(does({ may: ALL, flying: true })).toEqual(['Space: go up', 'C: go down', 'F: stop flying']);
    expect(controlsNow({ hand: 'touch', walking: false, focused: true, reacts: null, door: null, may: ALL })).toHaveLength(2);
  });
  it('have a shape each, flying swapping some for up and down', () => {
    expect(shapesNow(new Set(), false)).toEqual(['walk']);
    expect(shapesNow(ALL, false)).toEqual(['walk', 'jump', 'crouch', 'prone', 'fly']);
    expect(shapesNow(ALL, true)).toEqual(['walk', 'up', 'down', 'fly']);
  });
  it('a key is written on its shape for those who use keys, a name only where words are wanted', () => {
    expect([shapeLabel('jump', 'keys', false), shapeLabel('jump', 'touch', false), shapeLabel('jump', 'touch', true), shapeLabel('jump', 'keys', true)]).toEqual(['Space', '', 'jump', 'Space jump']);
  });
  it('fit the glass of a small phone without touching each other', () => {
    const [wide, high] = [320, 380];
    const spots = [0, 1, 2, 3, 4].map((place) => spotOf(place, wide, high));
    for (const { x, y, half } of spots) {
      expect(x - half >= 0 && x + half <= wide && y - half >= 0 && y + half <= high).toBe(true);
      for (const other of spots) if (other.x !== x || other.y !== y) expect(Math.hypot(other.x - x, other.y - y)).toBeGreaterThan(1.7 * (half + other.half)); // the dark plate behind each
    }
  });
});

describe('how long it is said', () => {
  const list = controlsNow({ hand: 'keys', walking: true, focused: true, reacts: null, door: null });
  const ids = (...rest: Parameters<typeof stillSaid> extends [unknown, ...infer R] ? R : never) => stillSaid(list, ...rest).map(({ id }) => id);
  it('always, for so many seconds, or until each has been used', () => {
    expect(ids('always', new Set(['walk']), 999)).toEqual(['walk', 'turn', 'look', 'stop']);
    expect(ids(5, new Set(), 4)).toHaveLength(4);
    expect(ids(5, new Set(), 5)).toEqual([]);
    expect(ids('used', new Set(['walk']), 999)).toEqual(['turn', 'look', 'stop']);
    expect(ids('used', new Set(['walk', 'turn', 'look']), 1)).toEqual([]);
  });
  it('words that are pressed stay, since there is nothing else to press', () => {
    const touch = controlsNow({ hand: 'touch', walking: true, focused: true, reacts: null, door: null, may: new Set<Act>(['jump']) });
    expect(stillSaid(touch, 'used', new Set(['walk', 'turn', 'look', 'jump']), 1).map(({ id }) => id)).toEqual(['jump']);
    expect(stillSaid(touch, 3, new Set(), 9).map(({ id }) => id)).toEqual(['jump']);
  });
});
