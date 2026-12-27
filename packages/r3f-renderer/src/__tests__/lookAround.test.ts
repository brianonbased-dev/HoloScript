/**
 * Looking around a scene by hand: drag, pinch and keys. Real three.js camera; the canvas is a
 * plain event target, and events are sent as a browser sends them.
 */
import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { lookAround, type LookRules } from '../utils/lookAround';

function setUp(
  from = [0, 0, 10],
  target: [number, number, number] = [0, 0, 0],
  rules: LookRules = {}
) {
  const canvas = Object.assign(new EventTarget(), {
    style: {} as Record<string, string>,
    clientHeight: 400,
    tabIndex: -1,
    setPointerCapture: vi.fn(),
    setAttribute: vi.fn(),
  }) as any;
  const camera = new PerspectiveCamera(50, 1, 0.1, 1000);
  camera.position.set(from[0], from[1], from[2]);
  camera.lookAt(...target);
  const stop = lookAround(canvas, camera, target, rules);
  const send = (type: string, more: object = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true, bubbles: true }), more);
    canvas.dispatchEvent(event);
    return event;
  };
  const finger = (type: string, x: number, y: number, pointerId = 1, pointerType = 'touch') =>
    send(type, {
      clientX: x,
      clientY: y,
      pointerId,
      pointerType,
      button: 0,
      isPrimary: pointerId === 1,
    });
  const drag = (dx: number, dy: number, pointerType = 'mouse') => {
    finger('pointerdown', 100, 100, 1, pointerType);
    finger('pointermove', 100 + dx / 2, 100 + dy / 2, 1, pointerType);
    finger('pointermove', 100 + dx, 100 + dy, 1, pointerType);
    finger('pointerup', 100 + dx, 100 + dy, 1, pointerType);
    return send('click');
  };
  const key = (name: string, more = {}) => send('keydown', { key: name, ...more });
  const far = () => camera.position.distanceTo(new Vector3(...target));
  const aim = () => camera.getWorldDirection(new Vector3());
  return {
    canvas,
    camera,
    stop,
    send,
    finger,
    drag,
    key,
    far,
    aim,
    at: () => camera.position.toArray().map((n) => Math.round(n * 1000) / 1000 + 0),
  };
}

describe('dragging', () => {
  it('turns round what is looked at: same distance, still aimed at it', () => {
    const t = setUp([3, 4, 10], [3, 1, 0]);
    const before = t.far();
    t.drag(100, 0);
    expect(t.camera.position.x, 'dragging right brings the left side round').toBeLessThan(2);
    expect(t.camera.position.y).toBeCloseTo(4, 6);
    expect(t.far()).toBeCloseTo(before, 6);
    expect(t.aim().dot(new Vector3(3, 1, 0).sub(t.camera.position).normalize())).toBeCloseTo(1, 6);
    t.drag(0, 60);
    expect(t.camera.position.y, 'dragging down looks from higher').toBeGreaterThan(4.5);
  });
  it('never goes over the top or under the floor of what it may', () => {
    const t = setUp();
    for (let i = 0; i < 20; i++) t.drag(0, 300);
    expect(t.camera.position.y).toBeGreaterThan(9.9);
    expect(t.camera.position.z).toBeGreaterThan(0);
    for (let i = 0; i < 20; i++) t.drag(0, -300);
    expect(t.camera.position.z).toBeGreaterThan(0);
  });
  it('is not a click, and a click is not a drag', () => {
    const t = setUp();
    const heard = vi.fn();
    t.canvas.addEventListener('click', heard);
    t.drag(80, 0);
    expect(heard).not.toHaveBeenCalled();
    const was = t.at();
    t.drag(2, 1);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(t.at()).toEqual(was);
    t.drag(4, 4, 'touch');
    expect(heard, 'a finger is less steady').toHaveBeenCalledTimes(2);
    t.finger('pointerdown', 0, 0);
    t.finger('pointermove', 90, 0);
    t.finger('pointercancel', 90, 0);
    t.send('click');
    t.drag(0, 0);
    expect(heard, 'the next click counts').toHaveBeenCalledTimes(3);
  });
  it('leaves one finger up or down to the page', () => {
    const t = setUp();
    t.finger('pointerdown', 0, 0);
    t.finger('pointermove', 5, 40);
    t.finger('pointercancel', 5, 40);
    expect(t.at()).toEqual([0, 0, 10]);
    t.finger('pointerdown', 0, 0, 7);
    t.finger('pointermove', 50, 0, 7);
    expect(t.at()[0], 'the next finger is on its own').toBeLessThan(-1);
    expect(t.far()).toBeCloseTo(10, 6);
  });
  it('only with the main button, and only while it is held', () => {
    const t = setUp();
    t.send('pointerdown', {
      button: 2,
      pointerId: 1,
      clientX: 0,
      clientY: 0,
      pointerType: 'mouse',
    });
    t.finger('pointermove', 200, 0, 1, 'mouse');
    t.finger('pointerup', 200, 0, 1, 'mouse');
    t.finger('pointermove', 300, 0, 1, 'mouse');
    expect(t.at()).toEqual([0, 0, 10]);
  });
});

describe('two fingers', () => {
  it('apart comes closer, together goes back, and letting one go does not jump', () => {
    const t = setUp();
    t.finger('pointerdown', 100, 100, 1);
    t.finger('pointerdown', 200, 100, 2);
    t.finger('pointermove', 300, 100, 2);
    expect(t.far()).toBeCloseTo(5, 6);
    t.finger('pointermove', 200, 100, 2);
    expect(t.far()).toBeCloseTo(10, 6);
    const was = t.at();
    t.finger('pointerup', 200, 100, 2);
    t.finger('pointermove', 101, 100, 1);
    expect(Math.abs(t.at()[0] - was[0])).toBeLessThan(0.2);
  });
  it('keeps the page still, while one finger up and down still scrolls it', () => {
    const t = setUp();
    expect(t.canvas.style.touchAction).toBe('pan-y');
    expect(t.send('touchmove', { touches: [1, 2] }).defaultPrevented).toBe(true);
    expect(t.send('touchmove', { touches: [1] }).defaultPrevented).toBe(false);
  });
});

describe('the wheel', () => {
  it('scrolls the page as always; pinching on a trackpad comes closer', () => {
    const t = setUp();
    expect(t.send('wheel', { deltaY: -100, deltaMode: 0, ctrlKey: false }).defaultPrevented).toBe(
      false
    );
    expect(t.far()).toBe(10);
    expect(t.send('wheel', { deltaY: -20, deltaMode: 0, ctrlKey: true }).defaultPrevented).toBe(
      true
    );
    expect(t.far()).toBeLessThan(9);
  });
});

describe('keys', () => {
  it('turn, come closer, go back, and start again', () => {
    const t = setUp([0, 2, 10], [0, 2, 0]);
    expect(t.canvas.tabIndex).toBe(0);
    expect(t.key('ArrowRight').defaultPrevented).toBe(true);
    expect(t.at()[0]).toBeLessThan(-1);
    t.key('ArrowLeft');
    expect(t.at()).toEqual([0, 2, 10]);
    t.key('ArrowDown');
    expect(t.at()[1]).toBeGreaterThan(3);
    t.key('+');
    expect(t.far()).toBeLessThan(9);
    t.key('0');
    expect(t.at()).toEqual([0, 2, 10]);
    t.key('-');
    expect(t.far()).toBeGreaterThan(11);
  });
  it('leave the browser its own', () => {
    const t = setUp();
    for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }])
      expect(t.key('+', more).defaultPrevented).toBe(false);
    expect(t.key('Tab').defaultPrevented).toBe(false);
    expect(t.at()).toEqual([0, 0, 10]);
  });
});

describe('what the scene asks for', () => {
  const press = (t: ReturnType<typeof setUp>, name: string) => {
    for (let i = 0; i < 60; i++) t.key(name);
  };
  it('is how near, how far and how high', () => {
    const t = setUp([0, 0, 10], [0, 0, 0], {
      min_distance_m: 8,
      max_distance_m: 12,
      min_pitch_deg: -10,
      max_pitch_deg: 30,
      min_yaw_deg: -45,
      max_yaw_deg: 45,
    });
    press(t, '+');
    expect(t.far()).toBeCloseTo(8, 6);
    press(t, '-');
    expect(t.far()).toBeCloseTo(12, 6);
    t.key('0');
    press(t, 'ArrowDown');
    expect(t.at()[1]).toBeCloseTo(5, 3);
    press(t, 'ArrowUp');
    expect(t.at()[1]).toBeCloseTo(-1.736, 3);
    t.key('0');
    press(t, 'ArrowRight');
    expect(t.at()[0]).toBeCloseTo(-7.071, 3);
  });
  it('never moves where the scene begins, and nonsense is passed over', () => {
    const t = setUp([0, 0, 10], [0, 0, 0], { min_distance_m: 20, max_pitch_deg: -40 });
    expect(t.at()).toEqual([0, 0, 10]);
    t.key('-');
    t.key('0');
    expect(t.at()).toEqual([0, 0, 10]);
    t.key('ArrowRight');
    expect(t.far()).toBeCloseTo(10, 6);
    expect(t.at()[1]).toBeCloseTo(0, 6);
    const odd = setUp([0, 0, 10], [0, 0, 0], {
      min_distance_m: 'near',
      max_distance_m: NaN,
      max_pitch_deg: null,
    } as any);
    press(odd, '+');
    expect(odd.far()).toBeGreaterThan(0.5);
    expect(odd.far()).toBeLessThan(3);
  });
  it('a small thing seen from very near is not cut open', () => {
    const t = setUp([0, 0, 0.3]);
    press(t, '+');
    expect(t.camera.near).toBeLessThan(t.far() / 10);
  });
});

it('looking from the very middle of a thing, or straight down, does not break it', () => {
  const same = setUp([0, 0, 0]);
  same.drag(50, 50);
  expect(same.at().every(Number.isFinite)).toBe(true);
  const down = setUp([0, 9, 0]);
  expect(down.at()).toEqual([0, 9, 0]);
  down.drag(0, -200);
  expect(down.at()[1]).toBeLessThan(8.5);
  expect(down.aim().toArray().every(Number.isFinite)).toBe(true);
});

it('stops when told', () => {
  const t = setUp();
  t.key('ArrowRight');
  t.stop();
  expect(t.at(), 'and puts the view back').toEqual([0, 0, 10]);
  t.drag(100, 0);
  t.key('+');
  expect(t.at()).toEqual([0, 0, 10]);
  expect(t.canvas.style.touchAction).toBe('');
});
