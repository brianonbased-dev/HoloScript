/**
 * Walking about in a scene, and things in it falling. Real three.js shapes put together the way
 * MeshNode does, and the real house physics; only the drawing and the browser are left out.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  BoxGeometry, BufferGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, PerspectiveCamera,
  PlaneGeometry, Scene, SphereGeometry, Vector3,
} from 'three';
import { bodyOf, drawnBodies } from '../utils/sceneBodies';
import { Falling } from '../utils/falling';
import { EYES, WIDE, Walker } from '../utils/walker';
import { WALK_AROUND, type SceneWay } from '@holoscript/core/compiler/scene-render-helpers';
import { walkAround } from '../utils/walkAround';
import { liveOn } from '../components/SceneBodies';
import { HoloHollowBoxGeometry } from '../utils/hollowBox';

type Three = [number, number, number];
/** A Way with these moves in it. */
const wayWith = (...moves: string[]): SceneWay => ({ ...WALK_AROUND, moves: moves.map((name) => ({ name, label: name, icon: name })) });
const FALLS = { rigidBody: { type: 'dynamic' } };
const SHAPES = {
  box: () => new BoxGeometry(1, 1, 1),
  sphere: () => new SphereGeometry(0.5, 32, 32),
  cylinder: () => new CylinderGeometry(0.5, 0.5, 1, 32),
  cone: () => new ConeGeometry(0.5, 1, 32),
  plane: () => new PlaneGeometry(1, 1),
  hollow: () => new HoloHollowBoxGeometry(1, [0.1, 0.1, 0.1], 'top') as BufferGeometry,
};
/** A thing, as MeshNode draws it: a group that holds the mesh and its parts. */
function thing(shape: keyof typeof SHAPES, position: Three, scale: Three, props: object = {}, rotation: Three = [0, 0, 0]) {
  const holder = new Group();
  const mesh = new Mesh(SHAPES[shape]());
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  mesh.rotation.set(...rotation);
  mesh.userData = { nodeId: shape, body: bodyOf(props as Record<string, unknown>) };
  holder.add(mesh);
  return holder;
}
const FLAT: Three = [-Math.PI / 2, 0, 0];
const sand = () => thing('box', [0, -0.25, 0], [20, 0.5, 20]);
const world = (...things: Group[]) => new Scene().add(...things);
/** Where the mesh in a holder is now, to a millimetre. */
const at = (holder: Group): Three => {
  const p = (holder.children[0] as Mesh).getWorldPosition(new Vector3());
  return p.toArray().map((n) => Math.round(n * 1000) / 1000 + 0) as Three;
};
function after(seconds: number, root: Scene, falling = new Falling()) {
  for (let i = 0; i < seconds * 60; i++) falling.update(root, 1 / 60);
  return falling;
}
/** Somebody standing at x, z who walks that way for a while. */
function walk(root: Scene, from: Three, way: [number, number], metres = 6) {
  const walker = new Walker();
  walker.see(root);
  walker.feet.set(...from);
  let highest = 0;
  for (let gone = 0; gone < metres; gone += 0.04) {
    walker.walk(way[0] * 0.04, way[1] * 0.04);
    walker.settle(1 / 60);
    highest = Math.max(highest, walker.feet.y);
  }
  for (let i = 0; i < 120; i++) walker.settle(1 / 60);
  return { x: walker.feet.x, y: walker.feet.y, z: walker.feet.z, highest, walker };
}

describe('what is solid and what falls', () => {
  it.each([
    [{}, true, false],
    [{ rigidBody: { type: 'fixed' } }, true, false],
    [FALLS, true, true],
    [{ physics: true }, true, true],
    [{ physics: 'dynamic' }, true, true],
    [{ physics: { mass: 2 } }, true, true],
    [{ physics: { type: 'static' } }, true, false],
    [{ rigidBody: { type: 'static' } }, true, false],
    [{ rigidBody: { type: 'dynamic', static: true } }, true, false],
    [{ rigidBody: { type: 'dynamic', gravity: false } }, true, false],
    [{ physics: false }, false, false],
    [{ rigidBody: { type: 'fixed', _arg0: false } }, false, false],
    [{ rigidBody: { type: 'fixed', enabled: false } }, false, false],
    [{ ...FALLS, animate: 'spin' }, true, false],
  ])('%j', (props, solid, falls) => {
    expect(bodyOf(props as Record<string, unknown>)).toMatchObject({ solid, falls });
  });

  it('nonsense is not taken as a number', () => {
    expect(bodyOf({ rigidBody: { type: 'dynamic', mass: 'heavy', friction: NaN, restitution: 7 } })).toMatchObject({ mass: 1, friction: 0.5, bounce: 0.95 });
    expect(bodyOf({ rigidBody: { type: 'dynamic', mass: -3 } }).mass).toBeGreaterThan(0);
  });

  it('leaves out what is hidden, what is not a thing in the scene, and the parts of what falls', () => {
    const palm = sand();
    palm.add(thing('box', [0, 1, 0], [1, 1, 1]));
    const nut = thing('sphere', [0, 5, 0], [1, 1, 1], FALLS);
    nut.add(thing('box', [0, 5, 0], [1, 1, 1]));
    const hidden = thing('box', [0, 0, 0], [1, 1, 1]);
    hidden.visible = false;
    const root = world(palm, nut, hidden).add(new Mesh(new SphereGeometry(500)));
    expect(drawnBodies(root).map((b) => b.mesh.userData.nodeId)).toEqual(['box', 'box', 'sphere']);
  });
});

describe('falling', () => {
  it('a dropped coconut lands on the sand, and not in it or over it', () => {
    const nut = thing('sphere', [1, 3, 2], [0.4, 0.4, 0.4], FALLS);
    const root = world(sand(), nut);
    const falling = after(0.4, root);
    expect(at(nut)[1]).toBeLessThan(2.9);
    expect(at(nut)[1]).toBeGreaterThan(1);
    after(3, root, falling);
    expect(at(nut)[1]).toBeGreaterThan(0.18);
    expect(at(nut)[1]).toBeLessThan(0.21);
    expect([at(nut)[0], at(nut)[2]]).toEqual([1, 2]);
    falling.stop();
  });

  it.each([
    ['box', [0.6, 0.6, 0.6], 0.3],
    ['cylinder', [0.6, 0.6, 0.6], 0.3],
    ['cone', [1, 2, 1], 1],
    ['sphere', [0.8, 0.4, 0.6], 0.2],
  ] as const)('a %s of %j lands with its foot on the ground', (shape, scale, half) => {
    const it = thing(shape, [0, 4, 0], [...scale], FALLS);
    after(3, world(sand(), it));
    expect(at(it)[1]).toBeGreaterThan(half - 0.03);
    expect(at(it)[1]).toBeLessThan(half + 0.01);
  });

  // Half of 9.81 times the time squared, whatever the ball and however fast the screen.
  it.each([30, 60, 120, 144])('falls as far as a real thing does, at %i frames a second', (rate) => {
    const [small, big] = [thing('sphere', [0, 10, 0], [0.1, 0.1, 0.1], FALLS), thing('sphere', [5, 10, 0], [1, 1, 1], { rigidBody: { type: 'dynamic', mass: 40 } })];
    const [root, falling] = [world(sand(), small, big), new Falling()];
    for (let frame = 1; frame <= rate; frame++) {
      falling.update(root, 1 / rate);
      const time = frame / rate;
      if (time !== 0.5 && time !== 1) continue;
      for (const ball of [small, big]) expect(at(ball)[1]).toBeCloseTo(10 - (9.81 * time * time) / 2, 2);
    }
  });

  it('lands on a flat plane, from very high too', () => {
    const nut = thing('sphere', [0, 40, 0], [0.1, 0.1, 0.1], FALLS);
    after(6, world(thing('plane', [0, 0, 0], [20, 20, 1], {}, FLAT), nut));
    expect(at(nut)[1]).toBeGreaterThan(0.03);
    expect(at(nut)[1]).toBeLessThan(0.06);
  });

  it('a tiny shell from very high does not go through a thin board or a plane', () => {
    const [a, b] = [thing('sphere', [0, 40, 0], [0.05, 0.05, 0.05], FALLS), thing('sphere', [9, 40.02, 0], [0.05, 0.05, 0.05], FALLS)];
    after(8, world(thing('box', [0, 0, 0], [4, 0.1, 4]), thing('plane', [9, 0, 0], [4, 4, 1], {}, FLAT), a, b));
    expect(at(a)[1]).toBeGreaterThan(0.05);
    expect(at(b)[1]).toBeGreaterThan(0);
  });

  it('lands on a table, and in a hollow box and not on top of it', () => {
    const [a, b] = [thing('box', [0, 3, 0], [0.2, 0.2, 0.2], FALLS), thing('sphere', [5, 3, 0], [0.4, 0.4, 0.4], FALLS)];
    after(3, world(sand(), thing('box', [0, 0.5, 0], [2, 1, 2]), thing('hollow', [5, 0.5, 0], [1, 1, 1]), a, b));
    expect(at(a)[1]).toBeCloseTo(1.1, 1);
    expect(at(b)[1]).toBeCloseTo(0.3, 1);
  });

  it('falls through what it is told is not there', () => {
    const nut = thing('sphere', [0, 3, 0], [0.4, 0.4, 0.4], FALLS);
    after(3, world(sand(), thing('box', [0, 1, 0], [4, 0.2, 4], { physics: false }), nut));
    expect(at(nut)[1]).toBeCloseTo(0.2, 1);
  });

  it('a bouncy ball comes back up and a dull one does not', () => {
    const top = (restitution: number) => {
      const ball = thing('sphere', [0, 2, 0], [0.4, 0.4, 0.4], { rigidBody: { type: 'dynamic', restitution } });
      const root = world(sand(), ball);
      const falling = after(0.75, root);
      let highest = 0;
      for (let i = 0; i < 60; i++) {
        falling.update(root, 1 / 60);
        highest = Math.max(highest, at(ball)[1]);
      }
      return highest;
    };
    expect(top(0.8)).toBeGreaterThan(0.9);
    expect(top(0)).toBeLessThan(0.25);
  });

  it('two things land on each other and neither sinks in', () => {
    const [a, b] = [thing('box', [0, 1, 0], [1, 1, 1], FALLS), thing('box', [0.1, 3, 0], [1, 1, 1], FALLS)];
    after(4, world(sand(), a, b));
    expect(at(a)[1]).toBeCloseTo(0.5, 1);
    expect(at(b)[1]).toBeCloseTo(1.5, 1);
  });

  it('a pushed ball rolls, turning as it goes, and stops; a pushed box slides less far', () => {
    const gone = (shape: 'sphere' | 'box') => {
      const it = thing(shape, [0, 0.2, 0], [0.4, 0.4, 0.4], FALLS);
      const root = world(sand(), it);
      const falling = after(1, root);
      falling.push([-0.45, 0, 0], 1.7, 0.3, [2.5, 0]);
      after(0.1, root, falling);
      const turned = it.quaternion.w;
      after(12, root, falling);
      const x = at(it)[0];
      after(1, root, falling);
      return { x, turned, still: at(it)[0] === x, up: at(it)[1] };
    };
    const [ball, box] = [gone('sphere'), gone('box')];
    expect(ball.turned).toBeLessThan(0.95);
    expect(ball.x).toBeGreaterThan(1.5);
    expect(ball.x).toBeLessThan(9);
    expect(ball.still).toBe(true);
    expect(box.turned).toBe(1);
    expect(box.x).toBeGreaterThan(0.1);
    expect(box.x).toBeLessThan(ball.x / 2);
  });

  it('inside a turned and moved group it still falls down', () => {
    const nut = thing('sphere', [1, 3, 0], [0.4, 0.4, 0.4], FALLS);
    const group = new Group().add(nut);
    group.position.set(2, 1, 0);
    group.rotation.set(0, 0, Math.PI / 6);
    const root = new Scene().add(sand(), group);
    root.updateMatrixWorld(true);
    const [x] = at(nut);
    after(3, root);
    expect(at(nut)[0]).toBeCloseTo(x, 2);
    expect(at(nut)[1]).toBeCloseTo(0.2, 1);
  });

  it('starts again from a new place the scene gives it, and falls when its table goes', () => {
    const nut = thing('sphere', [0, 1.4, 0], [0.4, 0.4, 0.4], FALLS);
    const table = thing('box', [0, 0.5, 0], [1, 1, 1]);
    const root = world(sand(), table, nut);
    const falling = after(3, root);
    expect(at(nut)[1]).toBeCloseTo(1.2, 1);
    root.remove(table);
    after(2, root, falling);
    expect(at(nut)[1]).toBeCloseTo(0.2, 1);
    (nut.children[0] as Mesh).position.set(3, 2, 0);
    falling.update(root, 1 / 60);
    expect(at(nut)[0]).toBe(3);
    expect(at(nut)[1]).toBeGreaterThan(1.9);
  });

  it('lets go of what falls out of the scene, and puts everything back when it stops', () => {
    const nut = thing('sphere', [30, 3, 0], [0.4, 0.4, 0.4], FALLS);
    const root = world(sand(), nut);
    const falling = after(8, root);
    expect(falling.falling).toHaveLength(0);
    expect(falling.update(root, 1 / 60)).toBe(false);
    falling.stop();
    expect(at(nut)).toEqual([30, 3, 0]);
  });
});

describe('walking', () => {
  it('walks on the sand at eye height, and stops at the edge of it', () => {
    const { x, y, walker } = walk(world(sand()), [0, 0, 0], [1, 0], 30);
    expect(y).toBeCloseTo(0, 3);
    expect(walker.eyes).toBeCloseTo(EYES, 2);
    expect(x).toBeGreaterThan(9.5);
    expect(x).toBeLessThan(10.2);
  });

  it.each([
    ['a trunk, head on', 'cylinder', [3, 1.5, 0], [0.4, 3, 0.4], 0.2],
    ['a wall', 'box', [3, 1, 0], [0.2, 2, 30], 0.1],
    ['a thin pole', 'cylinder', [3, 1, 0], [0.04, 2, 0.04], 0.02],
    ['a boulder', 'sphere', [3, 0.5, 0], [2, 2, 2], 0.8],
  ] as const)('cannot walk through %s', (_what, shape, place, scale, near) => {
    const root = world(sand(), thing(shape, [...place], [...scale]));
    const walker = new Walker();
    walker.see(root);
    let nearest = Infinity;
    for (const aside of [0, 0.013, -0.05, 0.11, 0.2]) {
      walker.feet.set(0, 0, aside);
      for (let i = 0; i < 100; i++) {
        walker.walk(0.04, 0);
        walker.settle(1 / 60);
        nearest = Math.min(nearest, Math.hypot(walker.feet.x - 3, shape === 'box' ? 0 : walker.feet.z));
      }
    }
    expect(nearest).toBeGreaterThan(near + WIDE * 0.6);
  });

  it('a wall drawn only on its front stops them from the back too', () => {
    for (const turned of [Math.PI / 2, -Math.PI / 2])
      expect(walk(world(sand(), thing('plane', [3, 1, 0], [30, 2, 1], {}, [0, turned, 0])), [0, 0, 0], [1, 0]).x).toBeLessThan(2.8);
  });

  it('slides along a slanting wall instead of sticking to it', () => {
    const { x, z } = walk(world(sand(), thing('box', [3, 1, 0], [0.2, 2, 8], {}, [0, 0.6, 0])), [0, 0, 0], [1, 0]);
    expect(Math.abs(z)).toBeGreaterThan(0.8);
    expect(x).toBeGreaterThan(2.7);
  });

  it('steps up a stair, not onto a table, and comes down again', () => {
    const over = walk(world(sand(), thing('box', [3, 0.15, 0], [2, 0.3, 4])), [0, 0, 0], [1, 0]);
    expect(over.highest).toBeCloseTo(0.3, 2);
    expect(over.x).toBeGreaterThan(5.5);
    expect(over.y).toBeCloseTo(0, 2);
    expect(walk(world(sand(), thing('box', [3, 0.4, 0], [2, 0.8, 4])), [0, 0, 0], [1, 0]).x).toBeLessThan(1.8);
  });

  it('does not climb what is knee high', () => {
    expect(walk(world(sand(), thing('box', [3, 0.25, 0], [2, 0.5, 4])), [0, 0, 0], [1, 0]).highest).toBeLessThan(0.01);
  });

  it('close up against a wall they still cannot step through it', () => {
    const root = world(sand(), thing('box', [0.15, 1, 0], [0.02, 2, 30]));
    expect(walk(root, [0, 0, 0], [1, 0], 3).x).toBeLessThan(0.14);
    expect(walk(root, [0, 0, 0], [-1, 0], 3).x).toBeLessThan(-2);
  });

  it('walks up a gentle slope and not up a cliff', () => {
    const slope = (turn: number) => world(sand(), thing('box', [5, 0.2, 0], [8, 0.2, 6], {}, [0, 0, turn]));
    expect(walk(slope(0.25), [-1, 0, 0], [1, 0], 9).highest).toBeGreaterThan(0.7);
    expect(walk(world(sand(), thing('box', [4, 0, 0], [4, 4, 6], {}, [0, 0, 1.2])), [-1, 0, 0], [1, 0], 8).highest).toBeLessThan(0.4);
  });

  it('wades into water that is not solid, down the sand under it', () => {
    const beach = thing('box', [0, -0.5, 0], [30, 0.5, 10], {}, [0, 0, -0.1]);
    const sea = (props: object) => thing('box', [10, -0.9, 0], [16, 0.2, 10], props);
    const start: Three = [0, -0.249, 0];
    const wading = walk(world(beach, sea({ physics: false })), start, [1, 0], 11);
    expect(wading.x).toBeGreaterThan(10.5);
    expect(wading.y).toBeLessThan(-1.2);
    expect(walk(world(beach, sea({})), start, [1, 0], 11).y).toBeCloseTo(-0.8, 1);
  });

  it('will not go under what is too low for them', () => {
    expect(walk(world(sand(), thing('box', [3, 1.4, 0], [2, 0.2, 4])), [0, 0, 0], [1, 0]).x).toBeLessThan(2);
    expect(walk(world(sand(), thing('box', [3, 2.4, 0], [2, 0.2, 4])), [0, 0, 0], [1, 0]).x).toBeGreaterThan(5.5);
  });

  it('starts on the ground, clear of things, near where the scene is looked at from', () => {
    const start = (root: Scene, from: Three) => {
      const walker = new Walker();
      root.updateMatrixWorld(true);
      walker.see(root);
      walker.start(from, [0, 1, 0]);
      return walker.feet.toArray().map((n) => Math.round(n * 100) / 100 + 0);
    };
    expect(start(world(sand()), [0, 3, 8])).toEqual([0, 0, 8]);
    const [, y, z] = start(world(sand()), [0, 6, 14]); // from outside the sand
    expect(y).toBe(0);
    expect(z).toBeLessThan(10.1);
    expect(z).toBeGreaterThan(9);
    // Under a roof it stands on the floor, and not where a pillar is.
    const [x2, y2, z2] = start(world(sand(), thing('box', [0, 3, 0], [20, 0.2, 20]), thing('cylinder', [0, 1.4, 5], [1, 2.8, 1])), [0, 2, 5]);
    expect(y2).toBe(0);
    expect(Math.hypot(x2, z2 - 5)).toBeGreaterThan(0.75);
  });

  it('in a scene with no ground they still walk', () => {
    const walker = new Walker();
    walker.see(new Scene());
    walker.start([0, 2, 5], [0, 0, 0]);
    walker.walk(0, -1);
    expect(walker.feet.toArray().map((n) => Math.round(n * 100) / 100 + 0)).toEqual([0, 0, 4]);
  });

  it('round a ball with no ground under it they walk level with its foot, not on top of it', () => {
    const walker = new Walker();
    const root = world(thing('sphere', [0, 1, 0], [1, 1, 1]));
    root.updateMatrixWorld(true);
    walker.see(root);
    walker.start([0, 2, 5], [0, 1, 0]);
    expect(walker.feet.toArray()).toEqual([0, 0.5, 5]);
    walker.walk(0.5, -10);
    walker.settle(1 / 60);
    expect(walker.feet.y).toBeCloseTo(0.5, 5);
    expect(Math.hypot(walker.feet.x, walker.feet.z)).toBeGreaterThan(0.7);
  });

  it('can get out when something comes to stand where they are', () => {
    const root = world(sand(), thing('box', [0, 1, 0], [0.5, 2, 0.5]));
    expect(walk(root, [0, 0, 0], [1, 0], 3).x).toBeGreaterThan(2);
  });
});

function hand(yaw = 0) {
  const canvas = Object.assign(new EventTarget(), {
    style: { touchAction: 'pan-y' } as Record<string, string>,
    clientHeight: 400, tabIndex: -1, setPointerCapture: vi.fn(), setAttribute: vi.fn(), focus: vi.fn(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
  }) as any;
  const hands = walkAround(canvas, WALK_AROUND, yaw);
  const send = (type: string, more: object = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), more);
    canvas.dispatchEvent(event);
    return event;
  };
  const finger = (type: string, x: number, y: number, pointerId = 1, pointerType = 'touch') =>
    send(type, { clientX: x, clientY: y, pointerId, pointerType, button: 0 });
  const go = (seconds = 0.1) => hands.go(seconds).map((n) => Math.round(n * 100) / 100 + 0);
  return { canvas, hands, send, finger, go };
}

describe('the hands', () => {
  it.each([
    ['w', [0, -2.5]], ['ArrowUp', [0, -2.5]], ['s', [0, 2.5]], ['ArrowDown', [0, 2.5]], ['a', [-2.5, 0]], ['d', [2.5, 0]], ['W', [0, -2.5]],
  ])('holding %s goes %j, and letting go stops', (key, way) => {
    const { send, go } = hand();
    expect(send('keydown', { key }).defaultPrevented).toBe(true);
    expect(go()).toEqual(way);
    send('keyup', { key });
    expect(go()).toEqual([0, 0]);
  });

  it('forward is where they face, and two ways at once is no faster', () => {
    const { send, go } = hand(90);
    send('keydown', { key: 'w' });
    expect(go()).toEqual([-2.5, 0]);
    send('keydown', { key: 'd' });
    expect(Math.hypot(...(go() as [number, number]))).toBeCloseTo(2.5, 1);
  });

  it('left and right arrows turn', () => {
    const { send, hands } = hand();
    send('keydown', { key: 'ArrowLeft' });
    hands.go(0.5);
    expect(hands.yaw).toBe(50);
    send('keyup', { key: 'ArrowLeft' });
    send('keydown', { key: 'ArrowRight' });
    hands.go(1);
    expect(hands.yaw).toBe(-50);
  });

  it('leaves the browser its own keys, and forgets what is held when the page is left', () => {
    const { send, go } = hand();
    for (const more of [{ key: 'w', ctrlKey: true }, { key: 'Tab' }, { key: 'F5' }, { key: 'toString' }])
      expect(send('keydown', more).defaultPrevented).toBe(false);
    send('keydown', { key: 'w' });
    send('blur');
    expect(go()).toEqual([0, 0]);
  });

  it('a thumb on the left walks the way it is pushed, further is faster, and lifting it stops', () => {
    const { finger, go, hands } = hand();
    finger('pointerdown', 100, 300);
    expect(hands.stick).toEqual({ from: [100, 300], at: [100, 300] });
    finger('pointermove', 100, 265);
    expect(go()).toEqual([0, -1.25]);
    finger('pointermove', 100, 100);
    expect(go()).toEqual([0, -2.5]);
    finger('pointermove', 300, 300);
    expect(go()).toEqual([2.5, 0]);
    expect(hands.yaw).toBe(0);
    finger('pointerup', 300, 300);
    expect([go(), hands.stick]).toEqual([[0, 0], null]);
  });

  it('pushed right out for half a second it runs, until it is let back', () => {
    const { finger, go, hands } = hand();
    finger('pointerdown', 100, 300);
    finger('pointermove', 100, 240);
    go(0.4);
    expect(hands.running).toBe(false);
    go(0.2);
    expect(go()).toEqual([0, -5]);
    finger('pointermove', 100, 270);
    go();
    expect(hands.running).toBe(false);
  });

  it('Shift runs, standing up and on the ground', () => {
    const { send, go, hands } = hand();
    send('keydown', { key: 'Shift' });
    expect(go()).toEqual([0, 0]);
    send('keydown', { key: 'W' });
    expect(go()).toEqual([0, -5]);
    hands.pose = 'crouch';
    expect(go()).toEqual([0, -2.5]);
    hands.pose = 'stand';
    hands.flying = true;
    expect(go()).toEqual([0, -2.5]);
  });

  it('a finger on the right, high up, or a second one, looks without walking, and not over backwards', () => {
    for (const [x, y] of [[300, 300], [100, 50]]) {
      const { finger, go, hands } = hand();
      finger('pointerdown', x, y);
      finger('pointermove', x + 20, y + 40);
      expect(go()).toEqual([0, 0]);
      expect([hands.yaw, hands.pitch].map(Math.round)).toEqual([-6, -12]);
      finger('pointermove', x, 4000);
      expect(hands.pitch).toBe(-80);
    }
    const { finger, go, hands } = hand();
    finger('pointerdown', 100, 300, 1);
    finger('pointerdown', 150, 300, 2);
    finger('pointermove', 150, 340, 2);
    expect([go(), Math.round(hands.pitch)]).toEqual([[0, 0], -12]);
  });

  it('a tap is a click on what is there; the end of a push is not', () => {
    const { canvas, finger, send } = hand();
    const clicked = vi.fn();
    canvas.addEventListener('click', clicked);
    finger('pointerdown', 100, 100);
    finger('pointermove', 104, 103);
    finger('pointerup', 104, 103);
    send('click');
    expect(clicked).toHaveBeenCalledTimes(1);
    finger('pointerdown', 100, 100);
    finger('pointermove', 100, 60);
    finger('pointerup', 100, 60);
    send('click');
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it('takes the finger only while it runs', () => {
    const { canvas, hands, send, go } = hand();
    expect(canvas.style.touchAction).toBe('none');
    expect(canvas.focus).toHaveBeenCalled();
    hands.stop();
    expect(canvas.style.touchAction).toBe('pan-y');
    send('keydown', { key: 'w' });
    expect(go()).toEqual([0, 0]);
  });
});

describe('all of it at once', () => {
  function stroll(...things: Group[]) {
    const root = world(sand(), ...things);
    root.updateMatrixWorld(true);
    const walker = new Walker();
    walker.see(root);
    walker.start([0, 3, 5], [0, 1, 0]);
    const { hands, send } = hand();
    const [camera, falling] = [new PerspectiveCamera(), new Falling()];
    return { root, walker, hands, send, camera, falling, on: (seconds: number) => { for (let i = 0; i < seconds * 60; i++) liveOn(root, 1 / 60, falling, { walker, hands, camera }); } };
  }

  it('they see from eye height, the way they face', () => {
    const { camera, send, on } = stroll();
    send('keydown', { key: 'w' });
    on(1);
    expect(camera.position.y).toBeCloseTo(EYES, 2);
    expect(camera.position.z).toBeCloseTo(2.5, 1);
    expect(camera.getWorldDirection(new Vector3()).z).toBeCloseTo(-1);
  });

  it('walking into a coconut sends it off, and they do not pass through it or climb it', () => {
    const nut = thing('sphere', [0, 0.2, 2], [0.4, 0.4, 0.4], FALLS);
    const { walker, send, on } = stroll(nut);
    send('keydown', { key: 'w' });
    let highest = 0;
    let nearest = Infinity;
    for (let i = 0; i < 150; i++) {
      on(1 / 60);
      highest = Math.max(highest, walker.feet.y);
      nearest = Math.min(nearest, Math.hypot(at(nut)[0] - walker.feet.x, at(nut)[2] - walker.feet.z));
    }
    expect(at(nut)[2]).toBeLessThan(0);
    expect(highest).toBeLessThan(0.01);
    expect(nearest).toBeGreaterThan(0.4);
  });

  it('a boulder that fell in the way stays in the way', () => {
    const { walker, send, on } = stroll(thing('sphere', [0, 1, 2], [2, 2, 2], { rigidBody: { type: 'dynamic', mass: 50000 } }));
    send('keydown', { key: 'w' });
    on(1.5);
    expect(walker.feet.z).toBeGreaterThan(2.5);
  });

  it('a frame that took ten seconds moves nobody far', () => {
    const { root, walker, hands, send, camera, falling } = stroll();
    send('keydown', { key: 'w' });
    const before = walker.feet.z;
    liveOn(root, 10, falling, { walker, hands, camera });
    expect(before - walker.feet.z).toBeCloseTo(0.25);
  });
});

describe('more ways to move', () => {
  /** A low roof you cannot crouch under, and a crate no stair is as high as. */
  const roof = () => thing('box', [0, 0.8, 0], [4, 0.3, 1.2]);
  const crate = () => thing('box', [0, 0.4, 0], [2, 0.8, 2]);
  function visitor(...things: Group[]) {
    const root = world(sand(), ...things);
    root.updateMatrixWorld(true);
    const walker = new Walker();
    walker.see(root);
    walker.start([0, 3, 4], [0, 1, 0]);
    let highest = 0;
    const on = (seconds: number, z = 0, up = 0) => {
      for (let i = 0; i < seconds * 60; i++) {
        if (up) walker.climb(up / 60);
        walker.walk(0, z / 60);
        walker.settle(1 / 60);
        highest = Math.max(highest, walker.feet.y);
      }
    };
    return { walker, on, high: () => highest };
  }

  it('a jump is a metre high, comes down again, and starts only from the ground', () => {
    const { walker, on, high } = visitor();
    expect(walker.jump()).toBe(true);
    on(0.2);
    expect(walker.jump()).toBe(false);
    on(1.5);
    expect(high()).toBeGreaterThan(0.9);
    expect(high()).toBeLessThan(1.1);
    expect(walker.feet.y).toBeCloseTo(0);
    expect(walker.jump()).toBe(true);
  });
  it('a jump is as high on a slow phone as on a fast one', () => {
    for (const each of [1 / 120, 1 / 30, 1 / 12, 1 / 10]) {
      const { walker } = visitor();
      walker.jump();
      let highest = 0;
      for (let t = 0; t < 1; t += each) {
        walker.settle(each);
        highest = Math.max(highest, walker.feet.y);
      }
      expect(highest).toBeCloseTo(1, 1);
    }
  });
  it('a crate stops them until they jump onto it', () => {
    const { walker, on } = visitor(crate());
    on(3, -2);
    expect(walker.feet.z).toBeGreaterThan(1.25);
    walker.jump();
    on(1, -2);
    expect(walker.feet.y).toBeCloseTo(0.8);
  });
  it('a roof stops a jump', () => {
    const { walker, on, high } = visitor(thing('box', [0, 2.1, 4], [4, 0.2, 4]));
    walker.feet.set(0, 0, 4);
    walker.jump();
    on(1);
    expect(high()).toBeLessThan(0.31);
    expect(walker.feet.y).toBeCloseTo(0);
  });
  it('under the low roof there is room lying down, not standing or crouching, and none to get up', () => {
    const far = (pose: 'stand' | 'crouch' | 'prone') => {
      const { walker, on } = visitor(roof());
      walker.take(pose);
      on(5, -2);
      return walker.feet.z;
    };
    expect(far('stand')).toBeGreaterThan(0.8);
    expect(far('crouch')).toBeGreaterThan(0.8);
    expect(far('prone')).toBeLessThan(-0.8);
    const { walker, on } = visitor(roof());
    walker.take('prone');
    on(2, -2);
    expect(walker.take('stand')).toBe(false);
    expect(walker.fly(true)).toBe(false);
    expect(walker.jump()).toBe(false);
    expect(walker.pose).toBe('prone');
    on(2, -2);
    expect(walker.take('stand')).toBe(true);
  });
  it('the eyes come down with them, smoothly', () => {
    const { walker, on } = visitor();
    walker.take('prone');
    on(0.05);
    expect(walker.eyes).toBeGreaterThan(0.6);
    on(1);
    expect(walker.eyes).toBeCloseTo(0.4, 1);
    walker.take('stand');
    on(1);
    expect(walker.eyes).toBeCloseTo(EYES, 1);
  });
  it('flying stays up, goes over things, and ends on the ground or when they stop', () => {
    const { walker, on } = visitor(crate());
    walker.fly(true);
    on(1, 0, 3);
    const up = walker.feet.y;
    expect(up).toBeCloseTo(3, 1);
    on(2, -3);
    expect(walker.feet.y).toBeCloseTo(up);
    expect(walker.feet.z).toBeLessThan(-1.5);
    on(2, 0, -3);
    expect([walker.flying, Math.round(walker.feet.y * 100)]).toEqual([false, 0]);
    walker.fly(true);
    on(1, 0, 2);
    walker.fly(false);
    on(0.3);
    expect(walker.feet.y).toBeGreaterThan(1);
    on(1.5);
    expect(walker.feet.y).toBeCloseTo(0);
  });
  it('flying goes no higher than the sky allows, nor through a roof', () => {
    const open = visitor();
    open.walker.fly(true);
    open.on(20, 0, 3);
    expect(open.walker.feet.y).toBeLessThanOrEqual(30);
    expect(open.walker.feet.y).toBeGreaterThan(29);
    const under = visitor(thing('box', [0, 4, 4], [4, 0.2, 4]));
    under.walker.fly(true);
    under.on(5, 0, 3);
    expect(under.walker.feet.y).toBeLessThan(3.9 - 1.6);
  });

  function hand(...may: string[]) {
    const canvas = Object.assign(new EventTarget(), {
      style: {}, clientHeight: 400, setPointerCapture: vi.fn(), setAttribute: vi.fn(), focus: vi.fn(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }),
    }) as any;
    const hands = walkAround(canvas, wayWith('walk', ...may));
    const send = (type: string, more: object) => {
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { button: 0, pointerId: 1, pointerType: 'touch', clientX: 0, clientY: 0, repeat: false, ...more });
      canvas.dispatchEvent(event);
      return event;
    };
    return { hands, send, canvas };
  }
  it('keys ask only for what the scene allows, once for each press', () => {
    const { hands, send } = hand('jump');
    expect(send('keydown', { key: ' ' }).defaultPrevented).toBe(true);
    send('keydown', { key: ' ', repeat: true });
    send('keydown', { key: ' ' });
    expect(send('keydown', { key: 'f' }).defaultPrevented).toBe(false);
    expect(hands.asked()).toEqual(['jump']);
    expect(hands.asked()).toEqual([]);
  });
  it('flying, Space and C go up and down for as long as they are held', () => {
    const { hands, send } = hand('fly', 'jump');
    hands.flying = true;
    send('keydown', { key: ' ' });
    expect([hands.climb(), hands.asked()]).toEqual([1, []]);
    send('keyup', { key: ' ' });
    send('keydown', { key: 'c' });
    expect(hands.climb()).toBe(-1);
    hands.flying = false;
    expect(hands.climb()).toBe(0);
  });
  it('a button on the page is pressed and let go of by its own finger', () => {
    const { hands } = hand('jump', 'fly');
    hands.press('jump', 'a');
    hands.release('a');
    expect([hands.asked(), hands.asked()]).toEqual([['jump'], []]);
    hands.flying = true;
    hands.press('up', 'a');
    hands.press('down', 'b');
    hands.release('b');
    expect([hands.climb(), hands.asked()]).toEqual([1, []]);
    hands.release('a');
    expect(hands.climb()).toBe(0);
  });
  it('what is ahead is a step to jump onto, a gap to duck under, or neither', () => {
    const ahead = (...things: Group[]) => {
      const { walker } = visitor(...things);
      walker.feet.z = 2;
      return walker.ahead(0);
    };
    expect(ahead()).toBeNull();
    expect(ahead(crate())).toBe('step');
    expect(ahead(thing('box', [0, 1.4, 0], [4, 0.6, 2]))).toBe('low');
    expect(ahead(thing('box', [0, 2, 0], [4, 4, 2]))).toBeNull();
  });
});
