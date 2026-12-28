/**
 * Which key or gamepad button does what. That is the player's, kept on their device, and never in a
 * scene: a scene only says what can be done, and may suggest a key for a move of its own.
 *
 * Everything that names a key (keycaps, hints, help, what a screen reader is told) asks here, so it
 * names the player's own.
 */
import type { SceneWay } from '@holoscript/core/compiler/scene-render-helpers';

export interface Binding {
  /** KeyboardEvent.key, in small letters. */
  keys: string[];
  /** Buttons of a gamepad, by their place in the standard layout. */
  pad: number[];
}
export type Bindings = Readonly<Record<string, Binding>>;

const DEFAULTS: Bindings = {
  forward: { keys: ['w', 'arrowup'], pad: [] },
  back: { keys: ['s', 'arrowdown'], pad: [] },
  left: { keys: ['a'], pad: [] },
  right: { keys: ['d'], pad: [] },
  turn_left: { keys: ['arrowleft'], pad: [] },
  turn_right: { keys: ['arrowright'], pad: [] },
  run: { keys: ['shift'], pad: [10] },
  jump: { keys: [' '], pad: [0] },
  /** Stand, crouch, lie down, and round again. */
  stance: { keys: ['c'], pad: [1] },
  fly: { keys: ['f'], pad: [12] },
  interact: { keys: ['e'], pad: [2] },
  /** The next view of the Way they are in, the list of Ways, and back to themselves. */
  view: { keys: ['v'], pad: [4] },
  ways: { keys: ['q'], pad: [3] },
  home: { keys: ['backspace'], pad: [5] },
  help: { keys: ['h', '?'], pad: [9] },
  stop: { keys: ['escape'], pad: [8] },
};
/** For a world's own moves, nearest to W A S D first. */
const SPARE_KEYS = ['r', 'g', 'x', 'z', 't', 'b', 'y', 'n', 'm', 'j', 'k', 'l', 'u', 'i', 'o', 'p'];
const SPARE_PAD = [13, 14, 15, 6, 7, 11];

const KEPT = 'holoscript.controls';
type Own = Record<string, Partial<Binding>>;
const has = (list: object, key: string) => Object.prototype.hasOwnProperty.call(list, key);
const store = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // a page that may keep nothing
  }
};

function read(): Own {
  try {
    const kept = JSON.parse(store()?.getItem(KEPT) ?? '{}') as Own;
    const good: Own = {};
    for (const [action, said] of Object.entries(kept ?? {})) {
      const keys = Array.isArray(said?.keys) && said.keys.every((key) => typeof key === 'string' && key) ? said.keys : undefined;
      const pad = Array.isArray(said?.pad) && said.pad.every((n) => Number.isInteger(n) && n >= 0) ? said.pad : undefined;
      if (keys || pad) good[action] = { ...(keys && { keys }), ...(pad && { pad }) };
    }
    return good;
  } catch {
    return {};
  }
}
let own: Own | null = null;
let version = 0;
/** Goes up each time the player's choice changes. */
export const bindingsVersion = (): number => version;
if (typeof addEventListener === 'function') {
  // Changed in another window of this browser.
  addEventListener('storage', (event: StorageEvent) => {
    if (event.key !== KEPT && event.key !== null) return;
    own = null;
    version++;
  });
}

/** Everything that can be done in a Way, with the keys and buttons for it now. */
export function bindingsFor(way: SceneWay): Bindings {
  own ??= read();
  const all: Record<string, Binding> = {};
  for (const [action, { keys, pad }] of Object.entries(DEFAULTS)) all[action] = { keys, pad, ...own[action] };
  const taken = new Set(Object.values(all).flatMap(({ keys }) => keys));
  const pads = new Set(Object.values(all).flatMap(({ pad }) => pad));
  for (const { name, key } of way.moves) {
    if (has(DEFAULTS, name) || ['walk', 'crouch', 'prone', 'swim'].includes(name)) continue;
    const wish = key?.toLowerCase();
    const free = wish && !taken.has(wish) ? wish : SPARE_KEYS.find((one) => !taken.has(one));
    const button = SPARE_PAD.find((one) => !pads.has(one));
    all[name] = { keys: free ? [free] : [], pad: button === undefined ? [] : [button], ...own[name] };
    all[name].keys.forEach((one) => taken.add(one));
    all[name].pad.forEach((one) => pads.add(one));
  }
  return all;
}

/** Give an action other keys or buttons. An action that had one of them gets this one's in return. */
export function rebind(way: SceneWay, action: string, to: Partial<Binding>): void {
  const now = bindingsFor(way);
  if (!has(now, action)) return;
  const next: Own = { ...own };
  for (const part of ['keys', 'pad'] as const) {
    const wanted = part === 'keys' ? to.keys?.map((key) => key.toLowerCase()) : to.pad;
    if (!wanted) continue;
    for (const [other, binding] of Object.entries(now)) {
      const mine = binding[part] as (string | number)[];
      if (other === action || !mine.some((one) => (wanted as (string | number)[]).includes(one))) continue;
      const rest = mine.filter((one) => !(wanted as (string | number)[]).includes(one));
      next[other] = { ...next[other], [part]: rest.length ? rest : now[action][part] };
    }
    next[action] = { ...next[action], [part]: wanted };
  }
  own = next;
  version++;
  try {
    store()?.setItem(KEPT, JSON.stringify(own));
  } catch {
    // Full, or not allowed: it holds until the page is closed.
  }
}

/** Back to the keys everybody starts with. */
export function resetBindings(): void {
  own = {};
  version++;
  try {
    store()?.removeItem(KEPT);
  } catch {
    // Nothing was kept.
  }
}

const KEY_NAMES: Readonly<Record<string, string>> = {
  ' ': 'Space', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', escape: 'Esc', shift: 'Shift', control: 'Ctrl', enter: 'Enter', backspace: 'Bksp', tab: 'Tab',
};
const keyName = (key: string) => (has(KEY_NAMES, key) ? KEY_NAMES[key] : key.length === 1 ? key.toUpperCase() : key[0].toUpperCase() + key.slice(1));

/** Which marks are on the buttons of the gamepad in use. */
export type PadKind = 'xbox' | 'playstation' | 'nintendo';
export function padKind(id: string): PadKind {
  if (/054c|playstation|dualsense|dualshock/i.test(id)) return 'playstation';
  return /057e|nintendo|joy-con/i.test(id) ? 'nintendo' : 'xbox';
}
const FACES: Record<PadKind, string[]> = { xbox: ['A', 'B', 'X', 'Y'], playstation: ['✕', '○', '□', '△'], nintendo: ['B', 'A', 'Y', 'X'] };
const PAD_NAMES = ['', '', '', '', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Left stick in', 'Right stick in', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →'];
const padName = (button: number, kind: PadKind) => (button < 4 ? FACES[kind][button] : PAD_NAMES[button] ?? `Button ${button + 1}`);

/** The key or button to press for an action, as it is written on it. */
export function nameOf(bindings: Bindings, action: string, hand: 'keys' | 'pad', kind: PadKind = 'xbox'): string {
  if (hand === 'pad') {
    if (action === 'walk') return 'Left stick';
    if (action === 'look') return 'Right stick';
    const button = bindings[action]?.pad[0];
    return button === undefined ? '' : padName(button, kind);
  }
  if (action === 'look') return 'Mouse';
  if (action === 'walk') return ['forward', 'left', 'back', 'right'].map((one) => keyName(bindings[one].keys[0] ?? '')).join(' ');
  const key = bindings[action]?.keys[0];
  return key ? keyName(key) : '';
}
