// @vitest-environment jsdom
/**
 * The controls of a Way (docs/proposals/ways.md): checks 1 to 4, 6, 8 and 10 of the controls
 * design. Everything is measured on what is really on the page, against the Way itself, so a move
 * without a control, a hint, a key or an effect cannot pass. The browser runs do check 7.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Group, Mesh, PerspectiveCamera } from 'three';
import { WALK_AROUND, type SceneWay } from '@holoscript/core/compiler/scene-render-helpers';
import { liveOn } from '../components/SceneBodies';
import { bindingsFor, nameOf, padKind, rebind, resetBindings } from '../utils/bindings';
import { describeWay, helpRows, hintNow, wordsGone, type Now } from '../utils/controls';
import { EDGE, SIZE, placesFor, type Insets } from '../utils/controlShapes';
import { ControlsOverlay, type Shown } from '../utils/controlsOverlay';
import { Walker } from '../utils/walker';
import { walkAround, type Hand, type Hands } from '../utils/walkAround';
import { actionOf, controlsFor, wayIn, type Control, type Pose } from '../utils/ways';

const move = (name: string, label: string, icon = name, key?: string) => ({ name, label, icon, ...(key && { key }) });
/** Every move this window has, and two of the world's own. */
const EVERYTHING: SceneWay = {
  name: 'Do it all',
  icon: 'star',
  body: { control: 'drive' },
  view: { kind: 'first_person', also: [] },
  moves: [
    move('walk', 'Walk'), move('run', 'Run'), move('jump', 'Jump'), move('crouch', 'Crouch'), move('prone', 'Lie down'), move('fly', 'Fly'), move('interact', 'Use', 'hand'),
    move('knead', 'Knead', 'hands', 'k'), move('wave', 'Wave', 'hand', 'w'),
  ],
};
const DUCK: SceneWay = { ...EVERYTHING, name: 'Duck about', moves: [move('walk', 'Walk'), move('crouch', 'Duck')] };
const WAYS = [WALK_AROUND, DUCK, EVERYTHING];
const HANDS: Hand[] = ['touch', 'keys', 'pad'];
const SCREENS: [string, number, number, Insets][] = [
  ['small phone', 360, 780, { top: 24, right: 0, bottom: 24, left: 0 }],
  ['small phone sideways', 780, 360, { top: 0, right: 24, bottom: 21, left: 24 }],
  ['phone', 390, 844, { top: 47, right: 0, bottom: 34, left: 0 }],
  ['phone sideways', 844, 390, { top: 0, right: 47, bottom: 21, left: 47 }],
  ['tablet', 1024, 1366, { top: 24, right: 0, bottom: 20, left: 0 }],
  ['desktop', 1280, 800, { top: 0, right: 0, bottom: 0, left: 0 }],
];
const STATES: { flying: boolean; pose: Pose }[] = [{ flying: false, pose: 'stand' }, { flying: false, pose: 'crouch' }, { flying: false, pose: 'prone' }, { flying: true, pose: 'stand' }];

beforeEach(() => {
  document.body.replaceChildren();
  resetBindings();
  localStorage.clear();
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { getGamepads: () => [], vibrate: () => true }));
});

/** A scene window of some size, somebody in it, and the controls on it. */
function window_(way: SceneWay, width = 390, height = 844, insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }) {
  const holder = document.createElement('div');
  const canvas = document.createElement('canvas');
  holder.append(canvas);
  document.body.append(holder);
  Object.defineProperties(canvas, { clientWidth: { value: width }, clientHeight: { value: height } });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width, height }) as DOMRect;
  canvas.setPointerCapture = () => undefined;
  const hands = walkAround(canvas, way);
  const helped = vi.fn();
  const overlay = new ControlsOverlay(canvas, hands, helped);
  for (const side of ['top', 'right', 'bottom', 'left'] as const) overlay.root.style.setProperty(`--${side}`, `${insets[side]}px`);
  vi.spyOn(overlay as unknown as { insets: () => Insets }, 'insets').mockReturnValue(insets);
  const show = (hand: Hand, now = STATES[0], more: Partial<Shown> = {}) => {
    const controls = controlsFor(way, now);
    const bindings = hands.bindings;
    overlay.draw({
      hand, name: null, hint: null, help: null, shapes: false, aim: false, aside: null,
      controls: controls.map((one) => ({ ...one, key: hand === 'touch' ? '' : nameOf(bindings, actionOf(one.id), hand), words: true, aria: one.label })),
      ...more,
    });
    return controls;
  };
  const control = (id: string) => overlay.root.querySelector<HTMLElement>(`[data-control="${id}"]`);
  return { canvas, hands, overlay, show, control, helped };
}
const box = (element: HTMLElement) => {
  const [x, y, w, h] = ['left', 'top', 'width', 'height'].map((side) => parseFloat(element.style.getPropertyValue(side)));
  return { x, y, w, h };
};

describe('check 1: every move has a control, a keycap and a gamepad button', () => {
  it.each(WAYS.map((way) => [way.name, way] as const))('%s', (_name, way) => {
    const { show, control } = window_(way);
    for (const hand of HANDS) {
      const controls = show(hand);
      expect(controls.flatMap(({ moves }) => moves).sort()).toEqual(way.moves.map(({ name }) => name).sort());
      for (const one of controls) {
        // On a phone the stick runs as well.
        const element = control(hand === 'touch' && one.id === 'run' ? 'walk' : one.id);
        expect(element, `${hand} ${one.id}`).not.toBeNull();
        if (one.id !== 'run' || hand !== 'touch') expect(element!.textContent).toContain(one.label);
        if (hand !== 'touch') expect(element!.querySelector('kbd')?.textContent, `${hand} ${one.id}`).toBeTruthy();
      }
    }
  });
  it('no two moves share a key or a button, and a world cannot take a key people need', () => {
    const all = Object.values(bindingsFor(EVERYTHING));
    for (const part of ['keys', 'pad'] as const) {
      const used = all.flatMap((one) => one[part] as unknown[]);
      expect(new Set(used).size).toBe(used.length);
    }
    expect(bindingsFor(EVERYTHING).knead.keys).toEqual(['k']);
    expect(bindingsFor(EVERYTHING).wave.keys).not.toEqual(['w']);
  });
  it('a gamepad shows its own marks', () => {
    const bindings = bindingsFor(EVERYTHING);
    const jump = (id: string) => nameOf(bindings, 'jump', 'pad', padKind(id));
    expect([jump('Xbox Wireless Controller'), jump('DualSense (Vendor: 054c)'), jump('Pro Controller (Vendor: 057e)')]).toEqual(['A', '✕', 'B']);
  });
});

const EASY: Omit<Now, 'controls' | 'bindings'> = { hand: 'touch', learned: new Set(), idle: 0, focused: true, taken: false, walked: 1000, ahead: null, reach: null, door: null };
/** Everything the hints say, one after another, to somebody who does each thing as it is told. */
function told(way: SceneWay, hand: Hand, now = STATES[0]) {
  const learned = new Set<string>();
  const hints = [];
  for (let i = 0; i < 40; i++) {
    const hint = hintNow({ ...EASY, hand, learned, controls: controlsFor(way, now), bindings: bindingsFor(way), reach: 'the bell' });
    if (!hint) return hints;
    hints.push(hint);
    learned.add(hint.id);
  }
  throw new Error('the hints never end');
}

describe('check 2: every move has its label and icon in its hint', () => {
  it.each(HANDS)('for %s', (hand) => {
    for (const way of WAYS) {
      const hints = told(way, hand);
      expect(hints.slice(0, 2).map(({ id }) => id)).toEqual(['walk', 'look']);
      for (const { id, label, icon } of controlsFor(way, STATES[0])) {
        const hint = hints.find((one) => one.id === id);
        expect(label && icon, id).toBeTruthy();
        expect(hint, id).toBeDefined();
        expect(hint!.text).toContain(label);
        expect(hint!.icon).toBe(icon);
        expect(hint!.text).not.toMatch(/undefined|: *$|Press *$/);
      }
    }
  });
  it('comes when it is of use, one at a time', () => {
    const at = (more: Partial<Now>) => hintNow({ ...EASY, walked: 0, learned: new Set(['walk', 'look']), controls: controlsFor(EVERYTHING, STATES[0]), bindings: bindingsFor(EVERYTHING), ...more });
    expect(at({})).toBeNull();
    expect(at({ ahead: 'step' })!.text).toBe('Press Jump');
    expect(at({ ahead: 'low', hand: 'keys' })!.text).toBe('Press C: Crouch');
    expect(at({ reach: 'the bell' })!.text).toBe('Press Use: the bell');
    expect(at({ reach: 'the bell', hand: 'keys' })!.text).toBe('Press E: Use the bell');
    expect(at({ door: 'Forest' })!.text).toContain('Forest');
    expect(at({ idle: 9 })!.id).toBe('walk');
    expect(at({ hand: 'keys', focused: false })!.id).toBe('keys');
  });
  it('words go when they have been used, after a time, or never', () => {
    expect([wordsGone('used', 0, 99, 'touch'), wordsGone('used', 1, 0, 'touch'), wordsGone('used', 1, 0, 'keys'), wordsGone('used', 2, 0, 'keys')]).toEqual([false, true, false, true]);
    expect([wordsGone(5, 0, 4, 'keys'), wordsGone(5, 0, 5, 'keys'), wordsGone('always', 99, 999, 'keys')]).toEqual([false, true, false]);
  });
  it('on a phone the button stays when its word goes; a keycap goes whole', () => {
    const { show, control } = window_(EVERYTHING);
    const quiet = controlsFor(EVERYTHING, STATES[0]).map((one) => ({ ...one, key: 'K', words: false, aria: one.label }));
    show('touch', STATES[0], { controls: quiet });
    expect(control('jump')!.textContent).toBe('');
    expect(control('jump')!.getAttribute('aria-label')).toBe('Jump');
    show('keys', STATES[0], { controls: quiet });
    expect(control('jump')).toBeNull();
    expect(control('help')).not.toBeNull();
  });
});

describe('check 3: every control is big enough, in the safe area, and clear of the others', () => {
  const least = (id: string, hand: Hand) => (id === 'help' ? 48 : hand === 'touch' && id === 'walk' ? 128 : 72);
  for (const [name, width, height, insets] of SCREENS)
    it(name, () => {
      for (const way of WAYS)
        for (const now of STATES)
          for (const hand of HANDS) {
            const { overlay, show } = window_(way, width, height, insets);
            show(hand, now);
            const all = Array.from(overlay.root.querySelectorAll<HTMLElement>('[data-control]')).map((element) => ({ id: element.dataset.control!, ...box(element) }));
            for (const one of all) {
              const where = `${hand} ${one.id}`;
              expect(Math.min(one.w, one.h), where).toBeGreaterThanOrEqual(least(one.id, hand));
              expect(one.x, where).toBeGreaterThanOrEqual(insets.left + EDGE);
              expect(one.y, where).toBeGreaterThanOrEqual(insets.top + EDGE);
              expect(one.x + one.w, where).toBeLessThanOrEqual(width - insets.right - EDGE);
              expect(one.y + one.h, where).toBeLessThanOrEqual(height - insets.bottom - EDGE);
              for (const other of all) {
                if (other === one) continue;
                const [dx, dy] = [Math.max(other.x - one.x - one.w, one.x - other.x - other.w), Math.max(other.y - one.y - one.h, one.y - other.y - other.h)];
                expect(Math.max(dx, dy), `${where} by ${other.id}`).toBeGreaterThanOrEqual(hand === 'touch' ? 16 : 8);
              }
            }
          }
    });
  it('the main one is the biggest, under the right thumb, and it is Jump', () => {
    const places = placesFor(controlsFor(EVERYTHING, STATES[0]), 'touch', 390, 844);
    expect(places.find(({ id }) => id === 'jump')).toEqual({ id: 'jump', x: 390 - 16 - 96, y: 844 - 16 - 96, size: SIZE.main });
  });
});

/** Somebody on a wide floor, at 60 pictures a second. */
function visitor(way: SceneWay) {
  const all = window_(way);
  const floor = new Mesh(new BoxGeometry(200, 1, 200));
  floor.position.y = -0.5;
  floor.userData.sceneKey = '0';
  const root = new Group().add(floor);
  root.updateMatrixWorld(true);
  const walker = new Walker();
  walker.see(root);
  walker.start([0, 1, 0], [0, 1, -5]);
  const camera = new PerspectiveCamera();
  const live = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) liveOn(root, 1 / 60, null, { walker, hands: all.hands, camera });
  };
  live(0.1);
  return { ...all, walker, live };
}
type Visitor = ReturnType<typeof visitor>;
/** Did the body do it? Each is something that can only be so once it has. */
const CHANGED: Record<string, (v: Visitor) => boolean> = {
  walk: ({ walker }) => walker.feet.z < -0.5,
  run: ({ walker, hands }) => hands.running && walker.feet.z < -0.5,
  jump: ({ walker }) => walker.feet.y > 0.3,
  stance: ({ walker }) => walker.pose === 'crouch',
  fly: ({ walker }) => walker.flying,
  up: ({ walker }) => walker.feet.y > 1,
  down: ({ walker }) => !walker.flying && walker.feet.y < 0.01,
};
/** What is for the page to do: it is asked for once. */
const asksFor = (v: Visitor, id: string) => v.hands.asked().filter((what) => what === id).length === 1;

type Does = (v: Visitor, id: string, hold: (is: boolean) => void) => void;
const key = (v: Visitor, type: string, which: string) => v.canvas.dispatchEvent(new KeyboardEvent(type, { key: which, bubbles: true, cancelable: true }));
const finger = (v: Visitor, on: HTMLElement, type: string, x: number, y: number) =>
  on.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }), { pointerId: 7, pointerType: 'touch' }));
/** Hold a control down with a hand, or let go of it, by a real event. */
function hold(v: Visitor, hand: Hand, id: string, is: boolean) {
  const bindings = v.hands.bindings;
  if (hand === 'keys') {
    const keys = id === 'walk' ? [bindings.forward.keys[0]] : id === 'run' ? [bindings.run.keys[0], bindings.forward.keys[0]] : [bindings[actionOf(id)]?.keys[0]];
    for (const one of keys) if (one) key(v, is ? 'keydown' : 'keyup', one);
  } else if (hand === 'touch') {
    if (id === 'walk' || id === 'run') {
      if (is) finger(v, v.canvas, 'pointerdown', 80, 600);
      finger(v, v.canvas, is ? 'pointermove' : 'pointerup', 80, 530);
    } else {
      v.show('touch', { flying: v.walker.flying, pose: v.walker.pose });
      const button = v.control(id);
      if (button) finger(v, button, is ? 'pointerdown' : 'pointerup', 0, 0);
    }
  } else {
    const down = !is ? [] : id === 'walk' ? [] : (bindings[actionOf(id)]?.pad ?? []);
    const pad = { id: 'pad', connected: true, axes: [0, is && (id === 'walk' || id === 'run') ? -1 : 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: down.includes(i) })) };
    vi.stubGlobal('navigator', { getGamepads: () => [pad], vibrate: () => true });
  }
}

describe('check 4: each control, really pressed, makes the body do it', () => {
  const pressable = (now: (typeof STATES)[number]) => controlsFor(EVERYTHING, now);
  for (const hand of HANDS) {
    it.each(pressable(STATES[0]).map(({ id }) => id))(`${hand}: %s`, (id) => {
      const v = visitor(EVERYTHING);
      hold(v, hand, id, true);
      v.live(id === 'jump' ? 0.2 : id === 'run' ? 1 : 0.6);
      expect((CHANGED[id] ?? ((it) => asksFor(it, id)))(v)).toBe(true);
      hold(v, hand, id, false);
      const { z } = v.walker.feet;
      v.live(0.5);
      expect(v.walker.feet.z).toBeCloseTo(z);
    });
    it(`${hand}: up and down, flying`, () => {
      const v = visitor(EVERYTHING);
      v.walker.fly(true);
      v.live(0.1);
      for (const id of ['up', 'down']) {
        hold(v, hand, id, true);
        v.live(id === 'up' ? 1.5 : 2);
        expect(CHANGED[id](v), id).toBe(true);
        hold(v, hand, id, false);
      }
    });
    it(`${hand}: crouch, lie down and stand up again are one control`, () => {
      const v = visitor(EVERYTHING);
      const poses = [1, 2, 3].map(() => {
        hold(v, hand, 'stance', true);
        v.live(0.1);
        hold(v, hand, 'stance', false);
        v.live(0.5);
        return v.walker.pose;
      });
      expect(poses).toEqual(['crouch', 'prone', 'stand']);
    });
  }
  it('a control pressed by a screen reader works too', () => {
    const v = visitor(EVERYTHING);
    v.show('touch');
    v.control('jump')!.click();
    v.live(0.2);
    expect(v.walker.feet.y).toBeGreaterThan(0.3);
  });
  it('what a Way does not have cannot be done, by any hand', () => {
    for (const hand of HANDS)
      for (const id of ['jump', 'fly', 'run']) {
        const v = visitor(DUCK);
        hold(v, hand, id, true);
        if (id !== 'run') v.hands.press(id, 'somebody else');
        v.live(id === 'jump' ? 0.2 : 0.7);
        expect([v.walker.feet.y > 0.01, v.walker.flying, v.hands.running]).toEqual([false, false, false]);
      }
  });
  it('walking works while another finger presses Jump', () => {
    const v = visitor(EVERYTHING);
    hold(v, 'touch', 'walk', true);
    v.show('touch');
    v.control('jump')!.dispatchEvent(Object.assign(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }), { pointerId: 8, pointerType: 'touch' }));
    v.live(0.2);
    expect([v.walker.feet.y > 0.3, v.walker.feet.z < -0.3]).toEqual([true, true]);
  });
});

describe('check 6: a changed key is the one that is named and the one that works', () => {
  const everywhere = (hands: Hands, control: Control) => {
    const bindings = hands.bindings;
    return [
      hintNow({ ...EASY, hand: 'keys', learned: new Set(['walk', 'look']), ahead: 'step', bindings, controls: [control] })!.text,
      helpRows(EVERYTHING, [control], { hand: 'keys', bindings }).find(({ id }) => id === 'jump')!.how,
      describeWay(EVERYTHING, [control], bindings),
    ];
  };
  const jump = controlsFor(EVERYTHING, STATES[0]).find(({ id }) => id === 'jump')!;
  it('in the hint, the keycap, the help and what a screen reader says', () => {
    const v = visitor(EVERYTHING);
    for (const text of everywhere(v.hands, jump)) expect(text).toMatch(/press space/i);
    rebind(EVERYTHING, 'jump', { keys: ['j'] });
    for (const text of everywhere(v.hands, jump)) {
      expect(text).toMatch(/press j\b/i);
      expect(text).not.toMatch(/space/i);
    }
    v.show('keys');
    expect(v.control('jump')!.querySelector('kbd')!.textContent).toBe('J');
    key(v, 'keydown', ' ');
    v.live(0.2);
    expect(v.walker.feet.y).toBeLessThan(0.01);
    key(v, 'keydown', 'j');
    v.live(0.2);
    expect(v.walker.feet.y).toBeGreaterThan(0.3);
  });
  it('and survives a reload, until it is reset', async () => {
    rebind(EVERYTHING, 'jump', { keys: ['J'], pad: [3] });
    vi.resetModules();
    const again = await import('../utils/bindings');
    expect(again.bindingsFor(EVERYTHING).jump).toEqual({ keys: ['j'], pad: [3] });
    again.resetBindings();
    vi.resetModules();
    expect((await import('../utils/bindings')).bindingsFor(EVERYTHING).jump).toEqual({ keys: [' '], pad: [0] });
  });
  it('a key that was taken is swapped, so that nothing is left without one', () => {
    rebind(EVERYTHING, 'jump', { keys: ['c'] });
    const now = bindingsFor(EVERYTHING);
    expect([now.jump.keys, now.stance.keys]).toEqual([['c'], [' ']]);
  });
  it('what is kept is not trusted', async () => {
    localStorage.setItem('holoscript.controls', '{"jump":{"keys":[3],"pad":"x"},"fly":null}');
    vi.resetModules();
    expect((await import('../utils/bindings')).bindingsFor(EVERYTHING).jump).toEqual({ keys: [' '], pad: [0] });
  });
});

describe('check 8: one press leaves, however they stand', () => {
  it.each(['stand', 'crouch', 'prone', 'fly'])('%s', (how) => {
    for (const [hand, press] of [['keys', () => 'escape'], ['pad', () => '']] as const) {
      const v = visitor(EVERYTHING);
      if (how === 'fly') v.walker.fly(true);
      else v.walker.take(how as Pose);
      v.live(0.1);
      if (hand === 'keys') key(v, 'keydown', press());
      else hold(v, 'pad', 'stop', true);
      v.live(0.1);
      expect(asksFor(v, 'stop'), hand).toBe(true);
    }
  });
});

describe('help', () => {
  it.each(HANDS)('lists every move of the Way for %s, and how', (hand) => {
    for (const way of WAYS) {
      const rows = helpRows(way, controlsFor(way, STATES[0]), { hand, bindings: bindingsFor(way) });
      for (const { label, icon } of way.moves) expect(rows.find((row) => row.label === label), label).toMatchObject({ icon, how: expect.stringMatching(/\w \S/) });
      expect(rows.some(({ id }) => id === 'look')).toBe(true);
    }
    expect(helpRows(EVERYTHING, controlsFor(EVERYTHING, STATES[0]), { hand: 'keys', bindings: bindingsFor(EVERYTHING) }).find(({ id }) => id === 'prone')!.how).toBe('Press C twice');
  });
});

describe('a mouse that has been taken', () => {
  it('turns the view as it moves, but not by the jump as it is taken', () => {
    const { canvas, hands } = window_(EVERYTHING);
    const moved = (movementX: number, movementY = 0) => canvas.dispatchEvent(Object.assign(new Event('pointermove', { bubbles: true }), { pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0, movementX, movementY }));
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: canvas });
    moved(-90);
    expect(hands.yaw).toBe(0);
    moved(50, 20);
    expect([hands.yaw, hands.pitch].map((n) => Math.round(n * 10) / 10)).toEqual([-6, -2.4]);
    moved(-300);
    expect(Math.round(hands.yaw)).toBe(-6);
    Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: null });
    moved(50);
    expect(Math.round(hands.yaw)).toBe(-6);
  });
});

describe('check 10: a screen reader is told every move of the Way', () => {
  it.each(WAYS.map((way) => [way.name, way] as const))('%s', (_name, way) => {
    const said = describeWay(way, controlsFor(way, STATES[0]), bindingsFor(way));
    expect(said).toContain(way.name);
    for (const { label } of way.moves) expect(said).toMatch(new RegExp(`${label}: (near a thing: )?(press|hold) \\S`));
    for (const other of EVERYTHING.moves) if (!way.moves.some(({ label }) => label === other.label)) expect(said).not.toContain(`${other.label}:`);
    expect(said).not.toMatch(/undefined|press *\./);
  });
});

describe('the Way somebody walks in', () => {
  it('is the one the world starts in, less what this window cannot do', () => {
    expect(wayIn({})).toBe(WALK_AROUND);
    expect(wayIn({ ways: [DUCK, EVERYTHING], startWay: 'Do it all' })).toBe(EVERYTHING);
    const swims = { ...DUCK, moves: [...DUCK.moves, move('swim', 'Swim')] };
    expect(wayIn({ ways: [swims] }).moves).toEqual(DUCK.moves);
    expect(wayIn({ ways: [{ ...DUCK, view: { kind: 'third_person', also: [] } }] })).toBe(WALK_AROUND);
    expect(wayIn({ ways: [{ ...DUCK, body: null }] })).toBe(WALK_AROUND);
    expect(wayIn({ ways: [{ ...DUCK, body: { of: 'Nut', control: 'ride' } }] })).toBe(WALK_AROUND);
  });
});
