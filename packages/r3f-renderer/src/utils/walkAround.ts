/**
 * Walking in a scene by hand. On a phone, press and push: up to walk, down to step back, sideways
 * to turn; a second finger looks up, down and round. With a mouse, drag to look. Keys: W and S or
 * the up and down arrows walk, A and D step sideways, the left and right arrows turn.
 *
 * It takes the page's scrolling for as long as it runs, inside the scene only. A tap or a click
 * that goes nowhere is still a click on what is there.
 */
import { MathUtils } from 'three';

/** Metres a second, and degrees a second. */
const WALK = 2.5;
const TURN = 100;
/** How far the thumb goes for full speed, in pixels. */
const REACH = 60;
/** How far a press may wander and still be a click, in pixels. */
const STEADY = { touch: 10, other: 4 };
/** One turn of the view for this share of a drag across the window's height, in degrees. */
const LOOK = 120;
const HIGHEST = 80;

const KEYS: Record<string, [on: number, side: number, turn: number]> = {
  w: [1, 0, 0],
  arrowup: [1, 0, 0],
  s: [-1, 0, 0],
  arrowdown: [-1, 0, 0],
  a: [0, -1, 0],
  d: [0, 1, 0],
  arrowleft: [0, 0, 1],
  arrowright: [0, 0, -1],
};
export const WALK_LABEL =
  '3D scene. You are walking in it. The up and down arrows or W and S walk, A and D step sideways, the left and right arrows turn, Escape stops walking.';

export interface Hands {
  /** Which way they face, in degrees: 0 is into the screen, more is to the left. */
  yaw: number;
  /** How far up they look, in degrees. */
  pitch: number;
  /** Turn by what is held down, and say how fast to go: metres a second, in the world. */
  go(seconds: number): [x: number, z: number];
  stop(): void;
}

export function walkAround(canvas: HTMLElement, yaw = 0, pitch = 0): Hands {
  const held = new Set<string>();
  interface Press {
    from: [number, number];
    at: [number, number];
    pushes: boolean;
  }
  const down = new Map<number, Press>();
  let dragged = false; // so the click that ends it is not one; the next press starts afresh

  const hands: Hands = {
    yaw,
    pitch,
    go(seconds) {
      let [on, side, turn] = [0, 0, 0];
      for (const key of held) {
        const [a, b, c] = KEYS[key];
        on += a;
        side += b;
        turn += c;
      }
      for (const { from, at, pushes } of down.values()) {
        if (!pushes) continue;
        // The first few pixels are a finger that is not steady, not a wish to go.
        const push = (n: number) =>
          (Math.sign(n) * MathUtils.clamp(Math.abs(n) - STEADY.touch, 0, REACH)) / REACH;
        on += push(from[1] - at[1]);
        turn += push(from[0] - at[0]);
      }
      hands.yaw += MathUtils.clamp(turn, -1, 1) * TURN * seconds;
      const fast = WALK / Math.max(1, Math.hypot(on, side));
      const way = MathUtils.degToRad(hands.yaw);
      return [
        (-Math.sin(way) * on + Math.cos(way) * side) * fast,
        (-Math.cos(way) * on - Math.sin(way) * side) * fast,
      ];
    },
    stop() {
      for (const [type, act] of listeners) canvas.removeEventListener(type, act as EventListener, how);
      canvas.style.touchAction = touchAction;
    },
  };

  const listeners: [string, (event: never) => void][] = [
    [
      'pointerdown',
      (event: PointerEvent) => {
        if (event.button !== 0) return;
        if (!down.size) dragged = false;
        const at: [number, number] = [event.clientX, event.clientY];
        const touch = event.pointerType === 'touch';
        down.set(event.pointerId, { from: at, at, pushes: touch && ![...down.values()].some((one) => one.pushes) });
      },
    ],
    [
      'pointermove',
      (event: PointerEvent) => {
        const press = down.get(event.pointerId);
        if (!press) return;
        const at: [number, number] = [event.clientX, event.clientY];
        if (!dragged) {
          const steady = event.pointerType === 'touch' ? STEADY.touch : STEADY.other;
          if (Math.hypot(at[0] - press.from[0], at[1] - press.from[1]) <= steady) return;
          dragged = true;
          canvas.setPointerCapture(event.pointerId);
        }
        if (!press.pushes) {
          const turn = LOOK / (canvas.clientHeight || 400);
          hands.yaw += (at[0] - press.at[0]) * turn;
          hands.pitch = MathUtils.clamp(hands.pitch + (at[1] - press.at[1]) * turn, -HIGHEST, HIGHEST);
        }
        press.at = at;
      },
    ],
    ['pointerup', (event: PointerEvent) => void down.delete(event.pointerId)],
    ['pointercancel', (event: PointerEvent) => void down.delete(event.pointerId)],
    [
      'click',
      (event: MouseEvent) => {
        if (dragged) event.stopImmediatePropagation();
      },
    ],
    [
      'keydown',
      (event: KeyboardEvent) => {
        const key = event.key.toLowerCase();
        if (event.ctrlKey || event.metaKey || event.altKey || !Object.hasOwn(KEYS, key)) return;
        held.add(key);
        event.preventDefault();
      },
    ],
    ['keyup', (event: KeyboardEvent) => void held.delete(event.key.toLowerCase())],
    // Keys let go of somewhere else are never heard of.
    ['blur', () => held.clear()],
  ];
  const how = { capture: true, passive: false };
  for (const [type, act] of listeners) canvas.addEventListener(type, act as EventListener, how);
  const touchAction = canvas.style.touchAction ?? '';
  canvas.style.touchAction = 'none';
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', WALK_LABEL);
  canvas.focus({ preventScroll: true });
  return hands;
}
