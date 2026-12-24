/**
 * Walking in a scene by hand. On a phone, press and push: up to walk, down to step back, sideways
 * to turn; a second finger looks up, down and round. With a mouse, drag to look. Keys: W and S or
 * the up and down arrows walk, A and D step sideways, the left and right arrows turn.
 *
 * Where the scene allows more than walking: Space jumps, C crouches, X lies down, F flies, and
 * while flying Space goes up and C down. On a phone those are pressed on what SceneControls draws,
 * which says here where each one is.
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

/** What a visitor may be allowed besides walking. */
export const ACTS = ['jump', 'crouch', 'prone', 'fly'] as const;
export type Act = (typeof ACTS)[number];
/** What can be pressed: those, and going up and down while flying. */
export type Pressable = Act | 'up' | 'down';
const ACT_KEYS: Record<string, { act: Act; flying?: 'up' | 'down' }> = {
  ' ': { act: 'jump', flying: 'up' },
  c: { act: 'crouch', flying: 'down' },
  x: { act: 'prone' },
  f: { act: 'fly' },
};
/** Something drawn that can be pressed: its middle and how far from it still counts, in pixels. */
export interface Button {
  press: Pressable;
  x: number;
  y: number;
  reach: number;
}

export interface Hands {
  /** What the scene allows besides walking. */
  may: ReadonlySet<Act>;
  /** Are they flying? Then Space and C go up and down. */
  flying: boolean;
  pose: 'stand' | 'crouch' | 'prone';
  /** What is drawn to be pressed by a finger. */
  buttons: Button[];
  /** The thumb that pushes: where it came down and where it is now, in pixels from the corner. */
  thumb: { from: [number, number]; at: [number, number] } | null;
  /** What has been done since they began to walk, for what goes away once it has been used. */
  done: Set<string>;
  /** What was asked for since last time. */
  asked(): Act[];
  /** Up is 1, down is -1. */
  climb(): number;
  /** Which way they face, in degrees: 0 is into the screen, more is to the left. */
  yaw: number;
  /** How far up they look, in degrees. */
  pitch: number;
  /** Turn by what is held down, and say how fast to go: metres a second, in the world. */
  go(seconds: number): [x: number, z: number];
  stop(): void;
}

export function walkAround(canvas: HTMLElement, yaw = 0, pitch = 0, may: Iterable<Act> = []): Hands {
  const held = new Set<string>();
  let asked: Act[] = [];
  /** Buttons being held, by the finger on each. */
  const pressed = new Map<number, Pressable>();
  const press = (what: Pressable) => {
    if (what !== 'up' && what !== 'down') asked.push(what);
  };
  interface Press {
    from: [number, number];
    at: [number, number];
    pushes: boolean;
  }
  const down = new Map<number, Press>();
  let onButton = false; // so a press on what is drawn does not click what is behind it
  let dragged = false; // so the click that ends it is not one; the next press starts afresh

  const hands: Hands = {
    yaw,
    pitch,
    may: new Set(may),
    flying: false,
    pose: 'stand',
    buttons: [],
    get thumb() {
      const push = [...down.values()].find((one) => one.pushes);
      if (!push) return null;
      const { left, top } = canvas.getBoundingClientRect();
      const inside = ([x, y]: [number, number]): [number, number] => [x - left, y - top];
      return { from: inside(push.from), at: inside(push.at) };
    },
    done: new Set(),
    asked() {
      const all = asked;
      asked = [];
      return all;
    },
    climb() {
      const to = (way: 'up' | 'down') =>
        [...pressed.values()].includes(way) || [...held].some((key) => Object.hasOwn(ACT_KEYS, key) && ACT_KEYS[key].flying === way);
      return hands.flying ? Number(to('up')) - Number(to('down')) : 0;
    },
    go(seconds) {
      let [on, side, turn] = [0, 0, 0];
      for (const key of held) {
        if (!Object.hasOwn(KEYS, key)) continue;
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
        onButton = false;
        const at: [number, number] = [event.clientX, event.clientY];
        const touch = event.pointerType === 'touch';
        if (touch && hands.buttons.length) {
          const { left, top } = canvas.getBoundingClientRect();
          const far = ({ x, y }: Button) => Math.hypot(at[0] - left - x, at[1] - top - y);
          const button = hands.buttons.filter((one) => far(one) <= one.reach).sort((a, b) => far(a) - far(b))[0];
          if (button) {
            pressed.set(event.pointerId, button.press);
            press(button.press);
            onButton = true;
            return;
          }
        }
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
    ...(['pointerup', 'pointercancel'].map((type) => [
      type,
      ({ pointerId }: PointerEvent) => {
        down.delete(pointerId);
        pressed.delete(pointerId);
      },
    ]) as [string, (event: never) => void][]),
    [
      'click',
      (event: MouseEvent) => {
        if (dragged || onButton) event.stopImmediatePropagation();
      },
    ],
    [
      'keydown',
      (event: KeyboardEvent) => {
        const key = event.key.toLowerCase();
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const act = Object.hasOwn(ACT_KEYS, key) ? ACT_KEYS[key] : null;
        const climbs = !!act?.flying && hands.flying;
        if (!Object.hasOwn(KEYS, key) && !climbs && !(act && hands.may.has(act.act))) return;
        // Holding a key down says it again and again, but it was asked for once.
        if (act && !climbs && !event.repeat && !held.has(key)) press(act.act);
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
