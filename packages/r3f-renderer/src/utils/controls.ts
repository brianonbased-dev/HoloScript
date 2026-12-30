/**
 * What people are told about what they can do in the scene window: the hint of the moment, what
 * stays on the screen and for how long, and what a screen reader says. All of it is made from the
 * Way they are in and the player's own keys, so nothing here can name a move that is not there, or
 * a key that was changed.
 */
import { Raycaster, Vector3, type Camera, type Mesh, type Object3D } from 'three';
import type { SceneWay } from '@holoscript/core/compiler/scene-render-helpers';
import { nameOf, type Bindings, type PadKind } from './bindings';
import { doorsIn } from './doors';
import type { Hand } from './walkAround';
import { actionOf, type Control } from './ways';

/** How each hand walks and looks: the two that are not one press. */
const BY_HAND: Record<Hand, { walk: string; look: string; run: string }> = {
  touch: { walk: 'Drag on the left', look: 'Drag on the right', run: 'Push the stick right out' },
  keys: { walk: '', look: 'Click, then move the mouse', run: 'Hold' },
  pad: { walk: 'Left stick', look: 'Right stick', run: 'Press' },
};
const CLOSER: Record<Hand, string> = { touch: 'Pinch', keys: 'Turn the wheel, or press + and −', pad: 'Left stick' };
/** With nobody to walk, a finger looks wherever it is. */
const lookBy = (hand: Hand, walks: boolean) => (hand === 'touch' && !walks ? 'Drag' : BY_HAND[hand].look);
export interface Told {
  hand: Hand;
  bindings: Bindings;
  pad?: PadKind;
}

/** How a control is worked by the hand in use, as a few words: "Press C", "Drag on the left". */
export function howTo(control: Control, { hand, bindings, pad }: Told): string {
  const by = BY_HAND[hand];
  const name = hand === 'touch' ? '' : nameOf(bindings, actionOf(control.id), hand, pad);
  if (control.id === 'walk') return by.walk || `Press ${name}`;
  if (control.id === 'run') return hand === 'touch' ? by.run : `${by.run} ${name}`;
  if (control.id === 'up' || control.id === 'down') return `Hold ${name || control.label}`;
  return `Press ${name || control.label}`;
}

export interface Hint {
  id: string;
  icon: string;
  text: string;
}
export interface Now extends Told {
  controls: Control[];
  /** Hints that have done their work. */
  learned: ReadonlySet<string>;
  /** Seconds since they last did anything. */
  idle: number;
  /** Does the scene have the keyboard? */
  focused: boolean;
  /** Does the mouse turn the view? */
  taken: boolean;
  /** Metres walked since they began. */
  walked: number;
  /** In front of them: something low enough to jump onto, or too low to walk under. */
  ahead: 'step' | 'low' | null;
  /** What answers to them, near enough to reach. */
  reach: string | null;
  door: string | null;
  /** Are there Ways to choose from, and is there a way back to themselves? */
  ways?: boolean;
  away?: boolean;
  /** Can the view come nearer, with nobody to walk? */
  zooms?: boolean;
}
/** Nobody has done anything for this long: they are told how to walk again. */
export const IDLE = 8;
/** What is not called for by what is in front of them is told after so many metres. */
const AFTER: Readonly<Record<string, number>> = { run: 6, jump: 12, fly: 15, stance: 18, view: 4, up: 0, down: 0 };
const AFTER_OWN = 10;
const AFTER_WAYS = 3;

/** The one thing to tell them now: moving first, then looking, then each other move once it is useful. */
export function hintNow(now: Now): Hint | null {
  const { controls, learned, hand, reach, ahead, walked } = now;
  const press = (action: string, word: string) => `Press ${hand === 'touch' ? word : nameOf(now.bindings, action, hand, now.pad)}`;
  const tell = (control: Control | undefined): Hint | null => {
    if (!control) return null;
    const how = howTo(control, now);
    // Where the button says it itself, saying it twice helps nobody.
    const twice = how === `Press ${control.label}`;
    const said = control.id === 'interact' ? `${how}: ${twice ? '' : `${control.label} `}${reach}` : twice ? how : `${how}: ${control.label}`;
    return { id: control.id, icon: control.icon, text: said };
  };
  const find = (id: string) => controls.find((one) => one.id === id);
  const fresh = (id: string) => (learned.has(id) ? undefined : find(id));
  if (hand === 'keys' && !now.focused) return { id: 'keys', icon: 'hand', text: 'Click the scene to use the keys' };
  if (now.idle >= IDLE && find('walk')) return tell(find('walk'));
  if (fresh('walk')) return tell(fresh('walk'));
  if (!learned.has('look') && !now.taken) {
    return { id: 'look', icon: 'look', text: hand === 'keys' ? 'Click to look around. Esc lets go of the mouse.' : `${lookBy(hand, !!find('walk'))}: Look around` };
  }
  if (now.away && !learned.has('home')) return { id: 'home', icon: 'home', text: hand === 'touch' ? 'Press Back: be yourself again' : `${press('home', 'Back')}: Back to yourself` };
  if (now.zooms && !learned.has('closer')) return { id: 'closer', icon: 'look', text: `${CLOSER[hand]}: Come closer` };
  if (reach && fresh('interact')) return tell(fresh('interact'));
  if (ahead === 'step' && fresh('jump')) return tell(fresh('jump'));
  if (ahead === 'low' && fresh('stance')) return tell(fresh('stance'));
  if (now.door) return { id: 'door', icon: 'door', text: `Walk through the door: ${now.door}` };
  if (now.ways && !learned.has('ways') && walked >= AFTER_WAYS) return { id: 'ways', icon: 'ways', text: `${press('ways', 'Ways')}: Be something else` };
  const due = controls.find(({ id }) => id !== 'walk' && id !== 'interact' && !learned.has(id) && walked >= (Object.prototype.hasOwnProperty.call(AFTER, id) ? AFTER[id] : AFTER_OWN));
  return tell(due);
}

/** When the words go: never, once each thing has been used, or after so many seconds. */
export type Until = 'always' | 'used' | number;
/** Used so often, a control needs no more words. A key is harder to keep in mind than a button that stays. */
export const ENOUGH: Record<Hand, number> = { touch: 1, keys: 2, pad: 2 };
export function wordsGone(until: Until, times: number, seconds: number, hand: Hand): boolean {
  if (until === 'always') return false;
  return typeof until === 'number' ? seconds >= until : times >= ENOUGH[hand];
}

type Row = { id: string; icon: string; label: string; how: string };
/** Each move a control does, by itself: crouching and lying down share one, pressed once or twice. */
function movesOf(way: SceneWay, control: Control, told: Told): Row[] {
  const how = howTo(control, told);
  if (control.id === 'interact') return [{ id: control.id, icon: control.icon, label: control.label, how: `Near a thing: ${how.toLowerCase().slice(0, 1)}${how.slice(1)}` }];
  if (control.moves.length < 2) return [{ id: control.id, icon: control.icon, label: control.says ?? control.label, how }];
  return control.moves.flatMap((name, i) => way.moves.filter((move) => move.name === name).map(({ icon, label }) => ({ id: name, icon, label, how: i ? `${how} twice` : how })));
}

/** The help list: everything, with how to do it. */
export function helpRows(way: SceneWay, controls: Control[], told: Told & Pick<Now, 'ways' | 'away' | 'zooms'>): Row[] {
  const { hand, bindings, pad } = told;
  const rows = controls.flatMap((one) => movesOf(way, one, told));
  const at = rows.findIndex(({ id }) => id === 'walk') + 1;
  rows.splice(at, 0, { id: 'look', icon: 'look', label: 'Look around', how: lookBy(hand, at > 0) });
  if (hand === 'keys') rows.splice(at + 1, 0, { id: 'turn', icon: 'look', label: 'Turn', how: `Press ${nameOf(bindings, 'turn_left', hand)} ${nameOf(bindings, 'turn_right', hand)}` });
  if (told.zooms) rows.splice(at + 1, 0, { id: 'closer', icon: 'look', label: 'Come closer', how: CLOSER[hand] });
  const press = (action: string, word: string) => `Press ${hand === 'touch' ? word : nameOf(bindings, action, hand, pad)}`;
  if (told.ways) rows.push({ id: 'ways', icon: 'ways', label: 'Choose a Way', how: press('ways', 'Ways') });
  if (told.away) rows.push({ id: 'home', icon: 'home', label: 'Back to yourself', how: press('home', 'Back') });
  if (hand !== 'touch') rows.push({ id: 'stop', icon: 'stop', label: 'Stop walking', how: `Press ${nameOf(bindings, 'stop', hand, pad)}` });
  return rows;
}

/** What a screen reader says of the scene: every move of the Way, and its keys. */
export function describeWay(way: SceneWay, controls: Control[], bindings: Bindings, { ways, away }: Pick<Now, 'ways' | 'away'> = {}): string {
  const told: Told = { hand: 'keys', bindings };
  const all = controls.flatMap((one) => movesOf(way, one, told)).map(({ label, how }) => `${label}: ${how.replace(/^[A-Z]/, (first) => first.toLowerCase())}.`);
  const [left, right, help, stop] = ['turn_left', 'turn_right', 'help', 'stop'].map((action) => nameOf(bindings, action, 'keys'));
  const arrows = bindings.forward.keys.includes('arrowup') ? ' The up and down arrows walk too.' : '';
  return `3D scene. ${way.name}. ${all.join(' ')}${arrows} Turn: press ${left} or ${right}.${ways ? ` Ways: press ${nameOf(bindings, 'ways', 'keys')}.` : ''}${away ? ` Back to yourself: press ${nameOf(bindings, 'home', 'keys')}.` : ''} Help: press ${help}. Stop: press ${stop}.`;
}

/** For somebody who looks at the scene from outside: read as "Pinch" to "come closer". */
export function lookingWords(hand: Hand, focused: boolean, reacts: 'click' | 'hover' | null): { id: string; how: string; does: string }[] {
  const touch = hand === 'touch';
  return [
    { id: 'turn', how: touch ? 'Drag sideways' : 'Drag', does: 'turn the view' },
    ...(touch ? [{ id: 'closer', how: 'Pinch', does: 'come closer' }] : focused ? [{ id: 'closer', how: '+ and −', does: 'come closer, go back' }] : [{ id: 'keys', how: 'Click the scene', does: 'use the keys' }]),
    ...(reacts ? [{ id: 'react', how: reacts === 'click' ? (touch ? 'Tap' : 'Click') : touch ? 'Hold' : 'Point', does: 'change something here' }] : []),
  ];
}

/** The farthest a door or a thing is spoken of to somebody walking, in metres. */
const DOOR_NEAR = 6;
const THING_NEAR = 15;
/** The most things looked at to find one that is not hidden behind another. */
const MOST = 8;

/** The door they are facing and near enough to, if it leads somewhere. */
export function doorAhead(root: Object3D, camera: Camera, leads: (to: string) => boolean): string | null {
  const eye = camera.getWorldPosition(new Vector3());
  const facing = camera.getWorldDirection(new Vector3()).setY(0).normalize();
  let nearest = DOOR_NEAR;
  let found: string | null = null;
  for (const { door, at } of doorsIn(root)) {
    const way = at.getWorldPosition(new Vector3()).sub(eye).setY(0);
    const far = way.length();
    if (far >= nearest || way.normalize().dot(facing) < 0.7 || !leads(door.to)) continue;
    nearest = far;
    found = door.to;
  }
  return found;
}

export interface Answer {
  by: 'click' | 'hover';
  /** What its maker calls it. */
  name: string;
}
/** What answers on the screen, with nothing in front of it, and how far away. Within `most` metres, if that is said. */
export function answersInView(
  root: Object3D,
  camera: Camera,
  walking: boolean,
  answers: ReadonlyMap<string, Answer>,
  most = walking ? THING_NEAR : Infinity
): (Answer & { key: string; far: number }) | null {
  if (!answers.size) return null;
  const eye = camera.getWorldPosition(new Vector3());
  const things: Mesh[] = [];
  const seen: { thing: Mesh; at: Vector3; far: number; key: string; answer: Answer }[] = [];
  root.traverseVisible((thing) => {
    const key = thing.userData.sceneKey as string | undefined;
    if (key === undefined || !(thing as Mesh).isMesh) return;
    things.push(thing as Mesh);
    const answer = answers.get(key);
    if (!answer) return;
    const at = thing.getWorldPosition(new Vector3());
    const far = at.distanceTo(eye);
    const [x, y, z] = at.clone().project(camera).toArray();
    if (Math.abs(x) < 1 && Math.abs(y) < 1 && Math.abs(z) < 1 && far < most) seen.push({ thing: thing as Mesh, at, far, key, answer });
  });
  seen.sort((a, b) => Number(b.answer.by === 'click') - Number(a.answer.by === 'click') || a.far - b.far);
  const ray = new Raycaster();
  for (const { thing, at, far, key, answer } of seen.slice(0, MOST)) {
    ray.set(eye, at.sub(eye).normalize());
    if (ray.intersectObjects(things, false)[0]?.object === thing) return { ...answer, key, far };
  }
  return null;
}
