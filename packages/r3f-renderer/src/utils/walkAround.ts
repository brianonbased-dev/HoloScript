/**
 * The input router: what fingers, keys, a mouse and a gamepad ask for, in the words of the Way
 * somebody is in. It knows no key by heart: bindings.ts has the player's own.
 *
 * On a phone the left thumb walks, on a stick that is wherever it lands, and any other finger
 * looks. Pushed right out for half a second, the stick runs. With a mouse, one click and the view
 * follows it, or drag where a page may not take the mouse. Arrows turn, so keys alone are enough.
 *
 * It takes the page's scrolling for as long as it runs, inside the scene only. A tap or a click
 * that goes nowhere is still a click on what is there.
 */
import { MathUtils } from 'three';
import type { SceneWay } from '@holoscript/core/compiler/scene-render-helpers';
import { bindingsFor, bindingsVersion, type Bindings } from './bindings';
import type { Pose } from './ways';

/** Metres a second, how much faster running is, and degrees a second. */
const WALK = 2.5;
const RUN = 2;
const TURN = 100;
const PAD_TURN = 150;
/** How far the thumb goes for full speed, in pixels, and how far out and how long (seconds) is running. */
export const REACH = 60;
const RUNS = { out: 0.9, after: 0.5 };
/** How far a press may wander and still be a click, in pixels. */
const STEADY = { touch: 10, other: 4 };
/** One turn of the view for this share of a drag across the window's height, in degrees. */
const LOOK = 120;
/** Degrees for each pixel of a mouse that has been taken. */
const MOUSE = 0.12;
const HIGHEST = 80;
/** A gamepad's sticks are never quite still. */
const LOOSE = 0.15;

export type Hand = 'touch' | 'keys' | 'pad';
export interface Hands {
  /** What they may do. */
  way: SceneWay;
  /** The player's own keys and buttons for it. */
  readonly bindings: Bindings;
  /** What they are using now. */
  hand: Hand;
  /** The gamepad in use, by its own name. */
  pad: string;
  flying: boolean;
  pose: Pose;
  running: boolean;
  /** Does the mouse turn the view without being held? */
  readonly taken: boolean;
  /** The thumb that walks: where it came down and where it is now, in pixels from the corner. */
  readonly stick: { from: [number, number]; at: [number, number] } | null;
  /** How often each thing has been done since they began, for what goes away once it has been used. */
  done: Map<string, number>;
  /** Seconds since they last did anything. */
  idle: number;
  /** What was asked for since last time. */
  asked(): string[];
  /** Something asked for that is for somebody else to do. */
  leave(what: string): void;
  /** Pressed on the page, and let go of. `by` is the finger, or anything that tells one press from another. */
  press(what: string, by: unknown): void;
  release(by: unknown): void;
  /** Up is 1, down is -1. */
  climb(): number;
  /** What else can be asked for now, beside the moves: `ways`, `view`, `home`. */
  more: readonly string[];
  /** A list is open, so a gamepad picks from it: `menu:1`, `menu:-1`, `menu:ok`, `menu:no`. While it covers the scene, nobody walks. */
  menu: 'covers' | 'beside' | null;
  /** Does pinching, or the wheel, bring the view nearer? And how much it has since this was last set to 1. */
  zooms: boolean;
  zoom: number;
  /** How far on and to the side they are pushing, from -1 to 1 each, whether or not anybody walks. */
  readonly push: readonly [on: number, side: number];
  /** A tap or a click goes here instead of to what is there, while this is set. */
  pick: ((x: number, y: number) => void) | null;
  /** Which way they face, in degrees: 0 is into the screen, more is to the left. */
  yaw: number;
  /** How far up they look, in degrees. */
  pitch: number;
  /** Turn by what is held down, and say how fast to go: metres a second, in the world. */
  go(seconds: number): [x: number, z: number];
  stop(): void;
}

const pads = () => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []);

export function walkAround(canvas: HTMLElement, way: SceneWay, yaw = 0, pitch = 0): Hands {
  let bindings = bindingsFor(way);
  let known = bindingsVersion();
  let mine = way;
  const held = new Set<string>();
  let asked: string[] = [];
  /** What is held on the page, by the finger on each. */
  const pressed = new Map<unknown, string>();
  let padHeld = new Set<number>();
  let out = 0; // seconds the thumb has been right out
  let padRuns = false;
  interface Press {
    from: [number, number];
    at: [number, number];
    walks: boolean;
  }
  const down = new Map<number, Press>();
  let settling = true; // the first move of a mouse just taken is it being put in the middle
  let dragged = false; // so the click that ends it is not one; the next press starts afresh

  const may = (move: string) => mine.moves.some(({ name }) => name === move);
  const keysOf = (action: string) => hands.bindings[action]?.keys ?? [];
  const holds = (action: string) => keysOf(action).some((key) => held.has(key)) || (hands.bindings[action]?.pad ?? []).some((button) => padHeld.has(button));
  /** Everything one press can ask for, in this Way. */
  const asks = () => ['jump', 'stance', 'fly', 'help', 'stop', ...hands.more, ...mine.moves.map(({ name }) => name)].filter(
    (action, i, all) => all.indexOf(action) === i && (action === 'help' || action === 'stop' || hands.more.includes(action) || (action === 'stance' ? may('crouch') || may('prone') : may(action) && hands.bindings[action]) && action !== 'run')
  );
  const ask = (what: string) => {
    if (hands.flying && (what === 'jump' || what === 'stance' || what === 'up' || what === 'down')) return;
    asked.push(what);
  };
  const taken = () => typeof document !== 'undefined' && document.pointerLockElement === canvas;
  const uses = (hand: Hand) => {
    hands.hand = hand;
    hands.idle = 0;
  };

  const hands: Hands = {
    get way() {
      return mine;
    },
    set way(next) {
      mine = next;
      known = -1;
    },
    get bindings() {
      if (known !== bindingsVersion()) {
        known = bindingsVersion();
        bindings = bindingsFor(mine);
      }
      return bindings;
    },
    hand: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys',
    pad: '',
    yaw,
    pitch,
    flying: false,
    pose: 'stand',
    running: false,
    get taken() {
      return taken();
    },
    get stick() {
      const thumb = [...down.values()].find((one) => one.walks);
      if (!thumb) return null;
      const { left, top } = canvas.getBoundingClientRect();
      const inside = ([x, y]: [number, number]): [number, number] => [x - left, y - top];
      return { from: inside(thumb.from), at: inside(thumb.at) };
    },
    more: [],
    menu: null,
    zooms: false,
    zoom: 1,
    push: [0, 0],
    pick: null,
    done: new Map(),
    idle: 0,
    asked() {
      const all = asked;
      asked = [];
      return all;
    },
    leave(what) {
      asked.push(what);
    },
    press(what, by) {
      pressed.set(by, what);
      hands.idle = 0;
      ask(what);
    },
    release(by) {
      pressed.delete(by);
    },
    climb() {
      if (!hands.flying) return 0;
      const to = (action: string, button: string) => Number(holds(action) || [...pressed.values()].includes(button));
      return to('jump', 'up') - to('stance', 'down');
    },
    go(seconds) {
      hands.idle += seconds;
      let on = Number(holds('forward')) - Number(holds('back'));
      let side = Number(holds('right')) - Number(holds('left'));
      const turn = Number(holds('turn_left')) - Number(holds('turn_right'));
      let far = 0;
      for (const { from, at, walks } of down.values()) {
        if (!walks) continue;
        // The first few pixels are a finger that is not steady, not a wish to go.
        const [x, y] = [at[0] - from[0], at[1] - from[1]];
        const push = Math.hypot(x, y);
        far = MathUtils.clamp((push - STEADY.touch) / (REACH - STEADY.touch), 0, 1);
        if (far) {
          on -= (y / push) * far;
          side += (x / push) * far;
        }
      }
      const pad = pads().find((one) => one?.connected);
      if (pad) {
        const now = new Set(pad.buttons.flatMap(({ pressed: is }, i) => (is ? [i] : [])));
        const axes = pad.axes.map((n) => (Math.abs(n) > LOOSE ? n : 0));
        const fresh = [...now].filter((button) => !padHeld.has(button));
        padHeld = now;
        if (now.size || axes.some(Boolean)) {
          uses('pad');
          hands.pad = pad.id;
        }
        if (hands.menu) {
          const to = Number(fresh.some((one) => one === 13 || one === 15)) - Number(fresh.some((one) => one === 12 || one === 14));
          if (to) ask(`menu:${to}`);
          if (fresh.includes(0)) ask('menu:ok');
          if (fresh.includes(1)) ask('menu:no');
          if (fresh.some((button) => hands.bindings.ways.pad.includes(button))) ask('ways');
        } else for (const action of asks()) if (fresh.some((button) => hands.bindings[action].pad.includes(button))) ask(action);
        if (fresh.some((button) => hands.bindings.run.pad.includes(button))) padRuns = !padRuns;
        side += axes[0] ?? 0;
        on -= axes[1] ?? 0;
        hands.yaw -= (axes[2] ?? 0) * PAD_TURN * seconds;
        hands.pitch = MathUtils.clamp(hands.pitch - (axes[3] ?? 0) * PAD_TURN * 0.6 * seconds, -HIGHEST, HIGHEST);
      } else padHeld = new Set();
      hands.yaw += turn * TURN * seconds;
      if (hands.menu === 'covers') [on, side] = [0, 0];
      Object.assign(hands, { push: [on, side] });
      if (!may('walk')) [on, side] = [0, 0];
      const push = Math.hypot(on, side);
      if (!push) padRuns = false;
      if (held.size || down.size || pressed.size) hands.idle = 0;
      out = far >= RUNS.out ? out + seconds : 0;
      hands.running = may('run') && push > 0 && !hands.flying && hands.pose === 'stand' && (keysOf('run').some((key) => held.has(key)) || padRuns || out >= RUNS.after);
      const fast = (WALK * (hands.running ? RUN : 1)) / Math.max(1, push);
      const to = MathUtils.degToRad(hands.yaw);
      return [(-Math.sin(to) * on + Math.cos(to) * side) * fast, (-Math.cos(to) * on - Math.sin(to) * side) * fast];
    },
    stop() {
      for (const [type, act] of listeners) canvas.removeEventListener(type, act as EventListener, how);
      canvas.style.touchAction = touchAction;
      if (taken()) document.exitPointerLock();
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
        uses(touch ? 'touch' : 'keys');
        const { left, top, width, height } = canvas.getBoundingClientRect();
        const walks = touch && may('walk') && at[0] - left < width / 2 && at[1] - top > height / 3 && ![...down.values()].some((one) => one.walks);
        down.set(event.pointerId, { from: at, at, walks });
      },
    ],
    [
      'pointermove',
      (event: PointerEvent) => {
        const look = (x: number, y: number, degrees: number) => {
          hands.yaw += x * degrees;
          hands.pitch = MathUtils.clamp(hands.pitch + y * degrees, -HIGHEST, HIGHEST);
          hands.idle = 0;
        };
        // Taken or dragged, the view goes the way the hand goes: right looks right, up looks up.
        if (taken()) {
          const jump = settling || Math.abs(event.movementX) > canvas.clientWidth / 2;
          settling = false;
          return jump ? undefined : look(-event.movementX, -event.movementY, MOUSE);
        }
        settling = true;
        const press = down.get(event.pointerId);
        if (!press) return;
        const at: [number, number] = [event.clientX, event.clientY];
        if (!dragged) {
          const steady = event.pointerType === 'touch' ? STEADY.touch : STEADY.other;
          if (Math.hypot(at[0] - press.from[0], at[1] - press.from[1]) <= steady) return;
          dragged = true;
          canvas.setPointerCapture(event.pointerId);
        }
        const others = [...down.values()].filter((one) => one !== press && !one.walks);
        if (hands.zooms && !press.walks && others.length) {
          const apart = (to: [number, number]) => Math.hypot(to[0] - others[0].at[0], to[1] - others[0].at[1]);
          if (apart(press.at) > 0) hands.zoom *= apart(at) / apart(press.at);
        } else if (!press.walks) look(press.at[0] - at[0], press.at[1] - at[1], LOOK / (canvas.clientHeight || 400));
        press.at = at;
      },
    ],
    ...(['pointerup', 'pointercancel'].map((type) => [type, ({ pointerId }: PointerEvent) => void down.delete(pointerId)]) as [string, (event: never) => void][]),
    [
      'click',
      (event: MouseEvent) => {
        if (dragged) return event.stopImmediatePropagation();
        if (hands.pick) {
          event.stopImmediatePropagation();
          const { left, top, width, height } = canvas.getBoundingClientRect();
          return taken() ? hands.pick(width / 2, height / 2) : hands.pick(event.clientX - left, event.clientY - top);
        }
        if (hands.hand !== 'keys' || taken() || !canvas.requestPointerLock) return;
        // A page inside another page may not be allowed to take it. Then dragging looks round.
        Promise.resolve(canvas.requestPointerLock() as Promise<void> | void).catch(() => undefined);
      },
    ],
    [
      'keydown',
      (event: KeyboardEvent) => {
        const key = event.key.toLowerCase();
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const action = asks().find((one) => keysOf(one).includes(key));
        const moves = ['forward', 'back', 'left', 'right', 'turn_left', 'turn_right', 'run'].some((one) => keysOf(one).includes(key));
        const closer = hands.zooms && !action ? { '+': 1.2, '=': 1.2, '-': 1 / 1.2, _: 1 / 1.2 }[key] : undefined;
        if (closer) {
          uses('keys');
          hands.zoom *= closer;
          return event.preventDefault();
        }
        const climbs = hands.flying && ['jump', 'stance'].some((one) => keysOf(one).includes(key));
        if (!action && !moves && !climbs) return;
        uses('keys');
        // Holding a key down says it again and again, but it was asked for once.
        if (action && !event.repeat && !held.has(key)) ask(action);
        held.add(key);
        event.preventDefault();
      },
    ],
    [
      'wheel',
      (event: WheelEvent) => {
        if (!hands.zooms) return;
        event.preventDefault();
        hands.zoom *= Math.exp(MathUtils.clamp(-event.deltaY, -100, 100) / 500);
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
  canvas.focus({ preventScroll: true });
  return hands;
}
