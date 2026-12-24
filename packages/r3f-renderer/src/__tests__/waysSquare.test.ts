// @vitest-environment jsdom
/**
 * Many Ways (docs/proposals/ways.md): checks 8, 11, 12 and 15 of the controls design, in a world
 * that uses every view, every move, a thing to steer, things to ride and a Way to earn. The page
 * and the three.js scene are real; only the drawing is left out. The browser runs do the rest.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, SphereGeometry, Vector3 } from 'three';
import type { SceneWay } from '@holoscript/core/compiler/scene-render-helpers';
import { liveOn } from '../components/SceneBodies';
import { BLEND, Being } from '../utils/being';
import { resetBindings } from '../utils/bindings';
import type { Insets } from '../utils/controlShapes';
import { ControlsOverlay } from '../utils/controlsOverlay';
import { Falling } from '../utils/falling';
import { bodyOf } from '../utils/sceneBodies';
import { EYES, Walker } from '../utils/walker';
import { walkAround } from '../utils/walkAround';
import { MOST, WaysMenu } from '../utils/waysMenu';
import { WINDOW_CAN, wayIn, waysIn } from '../utils/ways';

const move = (name: string, label: string, icon = name) => ({ name, label, icon });
const way = (name: string, more: Partial<SceneWay>): SceneWay => ({ name, icon: 'star', body: null, view: { kind: 'overview', also: [] }, moves: [], ...more });
const WALK = way('Walk', {
  body: { control: 'drive' },
  view: { kind: 'first_person', also: ['third_person'] },
  moves: [move('walk', 'Walk'), move('run', 'Run'), move('jump', 'Jump'), move('crouch', 'Crouch'), move('prone', 'Lie down'), move('fly', 'Fly'), move('interact', 'Use', 'hand')],
});
const RIDE = way('Ride along', { body: { of_any: '@viewable', control: 'ride' }, view: { kind: 'inside', also: ['third_person', 'first_person', 'overview'] } });
const TOUR = way('Look over it', { view: { kind: 'overview', also: ['free'] } });
const GULL = way('Be the gull', { body: { of: 'Gull', control: 'drive' }, view: { kind: 'third_person', also: ['first_person', 'overview'] }, moves: [move('walk', 'Hop'), move('fly', 'Fly')] });
const WAYS = [WALK, RIDE, TOUR, GULL];
const LOCKED: SceneWay = { ...GULL, lockedUntil: { how: 'reach', what: 'Jar' } };

const SCREENS: [string, number, number, Insets][] = [
  ['small phone', 360, 780, { top: 24, right: 0, bottom: 24, left: 0 }],
  ['small phone sideways', 780, 360, { top: 0, right: 24, bottom: 21, left: 24 }],
  ['phone', 390, 844, { top: 47, right: 0, bottom: 34, left: 0 }],
  ['phone sideways', 844, 390, { top: 0, right: 47, bottom: 21, left: 47 }],
  ['tablet', 1024, 1366, { top: 24, right: 0, bottom: 20, left: 0 }],
  ['desktop', 1280, 800, { top: 0, right: 0, bottom: 0, left: 0 }],
];
const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
let done: (() => void)[] = [];

beforeEach(() => {
  done.forEach((one) => one());
  done = [];
  document.body.replaceChildren();
  resetBindings();
  localStorage.clear();
  vi.useRealTimers();
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { getGamepads: () => [], vibrate: () => true }));
});

/** A thing as MeshNode draws it: what holds it, and its mesh. */
function put(root: Group | Scene, name: string, at: [number, number, number], size: number | [number, number, number], props: Record<string, unknown> = {}, ball = false) {
  const mesh = new Mesh(ball ? new SphereGeometry(0.5, 16, 12) : new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  mesh.position.set(...at);
  typeof size === 'number' ? mesh.scale.setScalar(size) : mesh.scale.set(...size);
  Object.assign(mesh.userData, { nodeId: name, sceneKey: String(root.children.length), body: bodyOf(props), viewable: props.viewable });
  root.add(new Group().add(mesh));
  return mesh;
}

/** The world, somebody in it, and the square, the way SceneControls has them. */
function visit(ways: SceneWay[] = WAYS, { width = 390, height = 844, insets = NONE, calm = true, start = ways[0] } = {}) {
  const holder = document.createElement('div');
  const canvas = document.createElement('canvas');
  holder.append(canvas);
  document.body.append(holder);
  Object.defineProperties(canvas, { clientWidth: { value: width }, clientHeight: { value: height } });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width, height }) as DOMRect;
  canvas.setPointerCapture = () => undefined;
  const scene = new Scene();
  const root = new Group();
  scene.add(root);
  put(root, 'Floor', [0, -0.5, 0], [60, 1, 60]);
  const nut = put(root, 'Nut', [2, 3, -4], 0.4, { viewable: { inside: [0, 0.05, 0] }, rigidBody: { mass: 1 } }, true);
  const jar = put(root, 'Jar', [-2, 0.5, -6], 1, { viewable: {} });
  const gull = put(root, 'Gull', [3, 0.25, -7], 0.5);
  put(root, 'Post', [0, 1, -9], [0.3, 2, 0.3]);
  root.updateMatrixWorld(true);
  const walker = new Walker();
  walker.see(root);
  walker.start([0, EYES, 0], [0, EYES, -5]);
  const hands = walkAround(canvas, start);
  const being = new Being(root, hands, walker, { ways, start }, new Set(), () => calm);
  const camera = new PerspectiveCamera(70, width / height, 0.05, 1000);
  const overlay = new ControlsOverlay(canvas, hands, () => undefined);
  const menu = new WaysMenu(overlay.root, canvas, being, () => camera, scene);
  const falling = new Falling();
  const draw = () => menu.draw({ hand: hands.hand, pad: 'xbox', insets });
  const live = (seconds: number) => {
    for (let i = 0; i < Math.max(1, Math.round(seconds * 60)); i++) {
      liveOn(root, 1 / 60, falling, { walker, hands, camera, being });
      camera.updateMatrixWorld(true);
      for (const what of hands.asked()) menu.ask(what);
      being.unlock();
      menu.follow(camera);
    }
    draw();
  };
  live(0.05);
  done.push(() => {
    menu.remove();
    hands.stop();
  });
  const find = (what: string) => overlay.root.querySelector<HTMLElement>(what);
  const tile = (name: string) => Array.from(overlay.root.querySelectorAll<HTMLElement>('[data-way],[data-place]')).find(({ dataset }) => (dataset.way ?? dataset.place) === name);
  const tap = (element: HTMLElement | null | undefined) => {
    expect(element, 'something to press').toBeTruthy();
    for (const type of ['pointerdown', 'pointerup', 'click']) element!.dispatchEvent(pointer(type, 0, 0));
    draw();
  };
  const key = (which: string, on: EventTarget = canvas) => {
    on.dispatchEvent(new KeyboardEvent('keydown', { key: which, bubbles: true, cancelable: true }));
    on.dispatchEvent(new KeyboardEvent('keyup', { key: which, bubbles: true }));
    live(0.02);
  };
  const seen = (at: Vector3): [number, number] => {
    const on = at.clone().project(camera);
    return [((on.x + 1) / 2) * width, ((1 - on.y) / 2) * height];
  };
  const touch = (x: number, y: number) => {
    for (const type of ['pointerdown', 'pointerup', 'click']) canvas.dispatchEvent(pointer(type, x, y));
    draw();
  };
  const drag = (name: string, x: number, y: number, during?: () => void) => {
    const from = tile(name)!;
    from.dispatchEvent(pointer('pointerdown', 5, 5));
    from.dispatchEvent(pointer('pointermove', 40, 40));
    from.dispatchEvent(pointer('pointermove', x, y));
    during?.();
    from.dispatchEvent(pointer('pointerup', x, y));
    from.dispatchEvent(pointer('click', x, y));
    draw();
  };
  return { scene, root, canvas, hands, being, camera, menu, walker, nut, jar, gull, live, draw, find, tile, tap, key, seen, touch, drag, overlay, square: () => find('[data-ways-square]'), back: () => find('[data-ways-home]') };
}
type Visit = ReturnType<typeof visit>;
const pointer = (type: string, x: number, y: number) => Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, detail: 1 }), { pointerId: 3, pointerType: 'touch' });
const pad = (...down: number[]) => vi.stubGlobal('navigator', { vibrate: () => true, getGamepads: () => [{ id: 'pad', connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })) }] });
const at = (v: Visit) => v.camera.position.clone();
const facing = (v: Visit) => v.camera.getWorldDirection(new Vector3());

/** What only that view can show. A view that is said to be there and is not cannot pass. */
const LOOKS: Record<string, (v: Visit) => void> = {
  first_person: (v) => {
    v.being.enter(WALK);
    v.live(0.1);
    expect(at(v).distanceTo(v.walker.feet.clone().setY(v.walker.feet.y + EYES))).toBeLessThan(0.01);
    expect(v.being.figure.group.visible).toBe(false);
  },
  third_person: (v) => {
    v.being.enter(WALK);
    v.being.nextView();
    v.live(0.1);
    const behind = at(v).sub(v.walker.feet);
    expect(behind.z).toBeGreaterThan(2);
    expect(v.being.figure.group.visible).toBe(true);
    const on = v.walker.feet.clone().setY(1).project(v.camera);
    expect(Math.abs(on.x)).toBeLessThan(0.5);
    expect(Math.abs(on.y)).toBeLessThan(1);
  },
  overview: (v) => {
    v.being.enter(TOUR);
    v.live(0.1);
    for (const thing of [v.nut, v.jar, v.gull]) {
      const on = thing.getWorldPosition(new Vector3()).project(v.camera);
      expect(Math.max(Math.abs(on.x), Math.abs(on.y)), 'all of it is in the picture').toBeLessThan(1);
    }
    expect(at(v).y).toBeGreaterThan(3);
  },
  inside: (v) => {
    v.being.enter(RIDE, { thing: v.being.things().find(({ name }) => name === 'Nut') });
    v.live(0.1);
    expect(at(v).distanceTo(v.nut.getWorldPosition(new Vector3()).add(new Vector3(0, 0.05, 0)))).toBeLessThan(0.02);
  },
  free: (v) => {
    v.being.enter(TOUR);
    v.live(0.1);
    v.being.nextView();
    const before = at(v);
    v.canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    v.live(1);
    expect(at(v).sub(before).dot(facing(v))).toBeGreaterThan(4);
    v.canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    v.canvas.dispatchEvent(new KeyboardEvent('keydown', { key: ' ' }));
    const low = at(v).y;
    v.live(0.5);
    expect(at(v).y).toBeGreaterThan(low + 2);
  },
};

describe('check 15: a view the window says it has is there', () => {
  it.each(WINDOW_CAN.views.map((view) => [view]))('%s', (view) => {
    expect(LOOKS[view], 'somebody has to say what it looks like').toBeDefined();
    LOOKS[view](visit());
  });
  it('one it has not is shown greyed, with why, and cannot be entered', () => {
    const odd = way('Backwards', { view: { kind: 'sideways' as never, also: [] } });
    const swims = way('Dive', { body: { control: 'drive' }, view: { kind: 'first_person', also: [] }, moves: [move('swim', 'Swim')] });
    const v = visit([WALK, odd, swims]);
    v.tap(v.square());
    for (const [name, why] of [['Backwards', /cannot show the sideways view/], ['Dive', /cannot do this yet: swim/]] as const) {
      expect(v.tile(name)!.getAttribute('aria-disabled')).toBe('true');
      v.tap(v.tile(name));
      expect(v.find('[data-ways-said]')!.textContent).toMatch(why);
      expect(v.being.way).toBe(WALK);
    }
  });
});

describe('check 8: one action goes back, from every Way and every view of it', () => {
  const places = WAYS.slice(1).flatMap((one) => [one.view.kind, ...one.view.also].map((view, i) => [`${one.name}, ${view}`, one, i] as const));
  const HOW: Record<string, (v: Visit) => void> = {
    'the Back button': (v) => v.tap(v.back()),
    Backspace: (v) => v.key('Backspace'),
    Esc: (v) => v.key('Escape'),
    'Esc, with the keyboard on a button': (v) => v.key('Escape', v.square()!),
    'a gamepad': (v) => {
      pad(5);
      v.live(0.05);
    },
  };
  for (const [how, act] of Object.entries(HOW))
    it.each(places)(`${how}: %s`, (_name, one, times) => {
      const v = visit();
      v.walker.feet.set(1, 0, 2);
      v.live(0.1);
      expect(v.back()).toBeNull();
      expect(v.being.enter(one)).toBe(true);
      for (let i = 0; i < times; i++) v.being.nextView();
      v.live(0.3);
      expect(v.back(), 'the way back is on the screen').not.toBeNull();
      act(v);
      v.live(0.1);
      expect(v.being.way).toBe(WALK);
      expect(at(v).distanceTo(new Vector3(1, EYES, 2))).toBeLessThan(0.01);
      expect(v.back()).toBeNull();
    });
  it('a fixed view has a way back too', () => {
    const v = visit();
    v.being.enter(TOUR, { spot: new Vector3(4, 0, 4) });
    v.live(0.1);
    v.tap(v.back());
    expect(v.being.way).toBe(WALK);
  });
  it('Esc is for the page when they are themselves, and for writing where somebody writes', () => {
    const v = visit();
    const page = vi.fn();
    addEventListener('keydown', page);
    v.key('Escape');
    expect(page).toHaveBeenCalledTimes(1);
    const box = document.createElement('textarea');
    document.body.append(box);
    v.being.enter(TOUR);
    v.key('Escape', box);
    expect(v.being.way).toBe(TOUR);
    removeEventListener('keydown', page);
  });
  it('when the browser lets go of the mouse on Esc, that is the one action', () => {
    const v = visit();
    v.being.enter(RIDE);
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    document.dispatchEvent(new Event('pointerlockchange'));
    expect(v.being.way).toBe(WALK);
  });
});

describe('check 11: the square has the Ways the world declares, and no other', () => {
  const names = (v: Visit) => Array.from(v.overlay.root.querySelectorAll<HTMLElement>('[data-way]')).map(({ dataset }) => dataset.way).filter((name) => name !== '⌖');
  it('all of them, in their order, with a mark on the one they are in', () => {
    const v = visit();
    v.tap(v.square());
    expect(names(v)).toEqual(WAYS.map(({ name }) => name));
    expect(v.tile('Walk')!.getAttribute('aria-current')).toBe('true');
    expect(v.tile('Walk')!.querySelector('i svg')).not.toBeNull();
    expect(v.overlay.root.querySelectorAll('[aria-current]')).toHaveLength(1);
  });
  it('is not there when there is nothing to choose', () => {
    for (const ways of [[WALK], []]) {
      const v = visit(ways, { start: WALK });
      expect(v.square()).toBeNull();
      v.key('q');
      expect(v.menu.open).toBeNull();
    }
    expect(waysIn({}).ways).toEqual([]);
  });
  it('with more than fit the ring, one tile opens all of them', () => {
    const many = [...WAYS, ...Array.from({ length: 6 }, (_, i) => way(`Tour ${i}`, {}))];
    const v = visit(many);
    v.tap(v.square());
    expect(names(v)).toEqual([...many.slice(0, MOST).map(({ name }) => name), '…']);
    v.tap(v.tile('…'));
    expect(names(v)).toEqual(many.map(({ name }) => name));
    v.tap(v.tile('Tour 5'));
    expect(v.being.way.name).toBe('Tour 5');
  });
  it('a world behind a door has the same ones, but for those that need a thing only the first has', () => {
    const first = { ways: [...WAYS, LOCKED], startWay: 'Walk' };
    expect(waysIn({}, first)).toEqual({ ways: [WALK, TOUR], start: WALK });
    expect(waysIn({ ways: [TOUR] }, first)).toEqual({ ways: [TOUR], start: TOUR });
  });
  it('a locked one is there with why, cannot be entered, and opens once it is earned', () => {
    const v = visit([WALK, TOUR, LOCKED]);
    v.tap(v.square());
    expect(v.tile('Be the gull')!.getAttribute('aria-disabled')).toBe('true');
    expect(v.tile('Be the gull')!.getAttribute('aria-label')).toBe('Be the gull, locked: Go to the jar first');
    v.tap(v.tile('Be the gull'));
    expect(v.find('[data-ways-said]')!.textContent).toBe('Go to the jar first');
    expect([v.being.way, v.being.enter(LOCKED)]).toEqual([WALK, false]);
    v.menu.close();
    v.walker.feet.set(-2, 0, -4.6);
    v.live(0.1);
    v.tap(v.square());
    expect(v.tile('Be the gull')!.hasAttribute('aria-disabled')).toBe(false);
    v.tap(v.tile('Be the gull'));
    expect(v.being.way).toBe(LOCKED);
  });
  it('one is earned by using a thing, or by a move', () => {
    const v = visit([WALK, { ...TOUR, lockedUntil: { how: 'use', what: 'Jar' } }, { ...GULL, lockedUntil: { how: 'move', what: 'jump' } }]);
    const shut = () => v.being.ways.map((one) => v.being.shut(one)?.why ?? null);
    expect(shut()).toEqual([null, 'Use the jar first', 'Do this first: Jump']);
    v.being.use('Jar');
    v.key(' ');
    v.live(0.2);
    expect(shut()).toEqual([null, null, null]);
  });
});

describe('check 12: a Way goes where it fits', () => {
  const lit = { 'Ride along': ['Nut', 'Jar'], 'Be the gull': ['Gull'], 'Look over it': ['Nut', 'Jar'], Walk: [] };
  it.each(Object.entries(lit))('dragging "%s" lights only what it fits', (name, things) => {
    const v = visit();
    v.live(2);
    v.tap(v.square());
    v.drag(name, 200, 300, () => {
      expect(v.menu.lighting.names).toEqual(things);
      const shown = v.menu.lighting.group.children.filter((one) => (one as Mesh).isMesh && one.visible && one.matrixAutoUpdate === false);
      expect(shown).toHaveLength(things.length * 2);
    });
    expect(v.menu.lighting.names.length === 0 || v.menu.open === 'place').toBe(true);
  });
  const ends = (v: Visit) => ({ way: v.being.way.name, view: v.being.view, thing: v.being.thing?.name ?? null, at: at(v).toArray().map((n) => Math.round(n * 100) / 100 + 0) });
  const targets: [string, string, (v: Visit) => Vector3][] = [
    ['Ride along', 'the jar', (v) => v.jar.getWorldPosition(new Vector3())],
    ['Ride along', 'the nut', (v) => v.nut.getWorldPosition(new Vector3())],
    ['Be the gull', 'the gull', (v) => v.gull.getWorldPosition(new Vector3())],
    ['Look over it', 'the jar', (v) => v.jar.getWorldPosition(new Vector3())],
    ['Look over it', 'a spot', () => new Vector3(0.6, 0, -4)],
    ['Walk', 'a spot', () => new Vector3(-0.8, 0, -3)],
  ];
  it.each(targets)('"%s" onto %s: a tap and a tap is the same as a drag', (name, _what, where) => {
    const result = (by: 'drag' | 'taps') => {
      const v = visit(WAYS, { width: 844, height: 844 });
      v.live(2);
      const before = ends(v);
      const [x, y] = v.seen(where(v));
      v.tap(v.square());
      if (by === 'drag') v.drag(name, x, y);
      else {
        v.tap(v.tile('⌖'));
        v.tap(v.tile(name));
        expect(v.menu.open).toBe('place');
        v.touch(x, y);
      }
      v.live(0.1);
      expect(v.menu.open).toBeNull();
      expect(ends(v)).not.toEqual(before);
      return ends(v);
    };
    expect(result('taps')).toEqual(result('drag'));
  });
  it('a Way for several things asks which, and each has a button as well', () => {
    const v = visit();
    v.tap(v.square());
    v.tap(v.tile('Ride along'));
    expect([v.menu.open, v.menu.lighting.names]).toEqual(['place', ['Nut', 'Jar']]);
    v.tap(v.tile('jar'));
    expect([v.being.way.name, v.being.thing!.name, v.menu.lighting.names]).toEqual(['Ride along', 'Jar', []]);
  });
  it('let go of beside everything, nothing is lost: it asks where', () => {
    const v = visit();
    v.live(2);
    v.tap(v.square());
    v.drag('Ride along', 10, 20);
    expect([v.being.way, v.menu.open]).toEqual([WALK, 'place']);
    v.key('Escape');
    expect([v.being.way, v.menu.open]).toEqual([WALK, null]);
  });
  it('resting on a thing shows the Ways that fit it', () => {
    vi.useFakeTimers();
    const v = visit(WAYS, { width: 844, height: 844 });
    const [x, y] = v.seen(v.gull.getWorldPosition(new Vector3()));
    v.canvas.dispatchEvent(pointer('pointerdown', x, y));
    vi.advanceTimersByTime(600);
    v.draw();
    expect(Array.from(v.overlay.root.querySelectorAll<HTMLElement>('[data-way]')).map(({ dataset }) => dataset.way)).toEqual(['Be the gull']);
    v.canvas.dispatchEvent(pointer('pointerup', x, y));
    v.tap(v.tile('Be the gull'));
    expect(v.being.thing!.name).toBe('Gull');
  });
});

describe('without a finger', () => {
  it('V and a gamepad go to the next view of the Way', () => {
    const v = visit();
    v.key('v');
    expect(v.being.view).toBe('third_person');
    pad(4);
    v.live(0.05);
    expect(v.being.view).toBe('first_person');
  });
  it('Q opens it and a number picks', () => {
    const v = visit();
    v.hands.hand = 'keys';
    v.key('q');
    expect(v.menu.open).toBe('ring');
    expect(document.activeElement).toBe(v.tile('Walk'));
    v.key('4', document.activeElement!);
    expect(v.being.way).toBe(GULL);
    expect(document.activeElement).toBe(v.canvas);
  });
  it('a gamepad opens it, goes along it and picks, and nobody walks or jumps meanwhile', () => {
    const v = visit();
    const press = (button: number) => {
      pad(button);
      v.live(0.05);
      pad();
      v.live(0.05);
    };
    press(3);
    expect(v.menu.open).toBe('ring');
    press(15);
    press(15);
    expect(document.activeElement).toBe(v.tile('Look over it'));
    press(0);
    v.live(0.1);
    expect([v.being.way.name, v.walker.feet.y]).toEqual(['Look over it', 0]);
  });
});

describe('it is big enough, on the screen and clear of itself', () => {
  it.each(SCREENS)('%s', (_name, width, height, insets) => {
    for (const count of [2, 3, 4, 5]) {
      const ways = [...WAYS, way('One more', {})].slice(0, count);
      const v = visit(ways, { width, height, insets });
      v.tap(v.square());
      const boxes = Array.from(v.overlay.root.querySelectorAll<HTMLElement>('[data-ways-ring] [data-way]')).map((one) => ({ name: one.dataset.way, x: parseFloat(one.style.left), y: parseFloat(one.style.top), w: 72, h: 56 + (one.dataset.way === '⌖' || one.dataset.way === '…' ? 18 : 36) }));
      expect(boxes).toHaveLength(Math.min(count, MOST) + (count > MOST ? 1 : 0) + 1);
      for (const one of boxes) {
        expect(one.x, one.name).toBeGreaterThanOrEqual(insets.left + 8);
        expect(one.y, one.name).toBeGreaterThanOrEqual(insets.top + 8);
        expect(one.x + one.w, one.name).toBeLessThanOrEqual(width - insets.right - 8);
        expect(one.y + one.h, one.name).toBeLessThanOrEqual(height - insets.bottom);
        for (const other of boxes) {
          if (other === one) continue;
          const gap = Math.max(other.x - one.x - one.w, one.x - other.x - other.w, other.y - one.y - one.h, one.y - other.y - other.h);
          expect(gap, `${count}: ${one.name} by ${other.name}`).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });
});

describe('being somebody else', () => {
  it('the view goes over to them in a moment, or at once with less motion', () => {
    for (const calm of [false, true]) {
      const v = visit(WAYS, { calm });
      const from = at(v);
      v.being.enter(TOUR);
      v.live(BLEND / 2);
      const half = at(v);
      v.live(BLEND);
      const all = at(v).distanceTo(from);
      const part = half.distanceTo(from) / all;
      if (calm) expect(part).toBeCloseTo(1);
      else expect(part > 0.2 && part < 0.8, String(part)).toBe(true);
    }
  });
  it('what is ridden is followed as it falls, and falls as it did', () => {
    const v = visit();
    v.being.enter(RIDE, { thing: v.being.things().find(({ name }) => name === 'Nut') });
    v.live(0.05);
    const high = at(v).y;
    v.live(3);
    expect([high > 2, at(v).y < 0.5]).toEqual([true, true]);
    expect(v.walker.feet.toArray()).toEqual([0, 0, 0]);
    expect(v.being.figure.group.visible).toBe(true);
  });
  it('what is steered walks at its own size, and stays where it was left', () => {
    const v = visit();
    v.being.enter(GULL);
    v.live(0.1);
    const from = v.gull.getWorldPosition(new Vector3());
    v.canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    v.live(1);
    v.canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    const to = v.gull.getWorldPosition(new Vector3());
    expect(to.distanceTo(from)).toBeGreaterThan(0.8);
    expect(to.y).toBeCloseTo(0.25, 1);
    v.being.home();
    v.live(0.5);
    expect(v.gull.getWorldPosition(new Vector3()).distanceTo(to)).toBeLessThan(0.01);
    v.being.stop();
    v.root.updateMatrixWorld(true);
    expect(v.gull.getWorldPosition(new Vector3()).distanceTo(from)).toBeLessThan(0.01);
  });
  it('something that falls can be steered as well, and falls again from where it was left', () => {
    const steer = way('Be the nut', { body: { of: 'Nut', control: 'drive' }, view: { kind: 'third_person', also: [] }, moves: [move('walk', 'Roll')] });
    const v = visit([WALK, steer]);
    v.live(3);
    v.being.enter(steer);
    v.live(0.1);
    const from = v.nut.getWorldPosition(new Vector3());
    v.canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }));
    v.live(1.5);
    v.canvas.dispatchEvent(new KeyboardEvent('keyup', { key: 'w' }));
    const to = v.nut.getWorldPosition(new Vector3());
    expect(to.distanceTo(from)).toBeGreaterThan(0.8);
    v.being.home();
    v.live(0.5);
    expect(v.nut.getWorldPosition(new Vector3()).distanceTo(to)).toBeLessThan(0.1);
  });
  it('looking over it all is from as near as fits: long flat ground is not one of the things', () => {
    const v = visit();
    v.live(3);
    v.being.enter(TOUR);
    v.live(0.1);
    const near = at(v);
    v.being.home();
    put(v.root, 'Slope', [0, -1, -34], [60, 1, 8]);
    v.root.updateMatrixWorld(true);
    v.being.enter(TOUR);
    v.live(0.1);
    expect(at(v).distanceTo(near)).toBeLessThan(0.01);
  });
  it('from behind, no wall comes between them and the view', () => {
    const v = visit();
    put(v.root, 'Wall', [0, 2, 1.5], [6, 4, 0.2]);
    v.root.updateMatrixWorld(true);
    v.being.nextView();
    v.live(0.2);
    expect(at(v).z).toBeLessThan(1.4);
    expect(at(v).z).toBeGreaterThan(0.3);
  });
  it('the view comes nearer by the wheel, keys and two fingers, and never through', () => {
    const v = visit();
    v.being.enter(TOUR);
    v.live(0.1);
    const far = () => at(v).distanceTo(new Vector3(0.5, 1, -6));
    const before = far();
    v.canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, cancelable: true }));
    v.live(0.02);
    const wheel = far();
    v.key('+');
    const keys = far();
    for (const [id, x] of [[1, 100], [2, 200]]) v.canvas.dispatchEvent(Object.assign(pointer('pointerdown', x, 300), { pointerId: id }));
    v.canvas.dispatchEvent(Object.assign(pointer('pointermove', 260, 300), { pointerId: 2 }));
    v.live(0.02);
    expect([wheel < before, keys < wheel, far() < keys]).toEqual([true, true, true]);
    for (let i = 0; i < 40; i++) v.key('+');
    expect(far()).toBeGreaterThan(1);
  });
  it('a changed list of Ways leaves them where they are, unless their Way is gone', () => {
    const v = visit();
    v.being.enter(RIDE, { thing: v.being.things().find(({ name }) => name === 'Jar') });
    v.being.setWays({ ways: [...WAYS, way('New', {})], start: WALK });
    expect([v.being.way.name, v.being.thing?.name]).toEqual(['Ride along', 'Jar']);
    v.being.setWays({ ways: [WALK, TOUR], start: WALK });
    expect([v.being.way.name, wayIn({ ways: [WALK] })]).toEqual(['Walk', WALK]);
  });
});
