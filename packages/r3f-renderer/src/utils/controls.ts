/**
 * What the visitor can do in the scene window right now, and how, in the same words and the same
 * order everywhere. Only what works at this moment is listed: for the hand they are using, looking
 * or walking, with what is in front of them. A new way of being in a scene (a headset, say) gets
 * its own column of words here, and nothing else has to change.
 */
import { Raycaster, Vector3, type Camera, type Mesh, type Object3D } from 'three';
import { doorsIn } from './doors';
import type { Act, Pressable } from './walkAround';

export interface Moment {
  /** The hand in use: a finger on the screen, or a mouse and keyboard. */
  hand: 'touch' | 'keys';
  walking: boolean;
  /** Does the scene have the keyboard? Without it, its keys do nothing. */
  focused: boolean;
  /** Something they can see and reach answers to this. */
  reacts: 'click' | 'hover' | null;
  /** The world behind the door in front of them. */
  door: string | null;
  /** What the scene allows besides walking, and how they are now. */
  may?: ReadonlySet<Act>;
  flying?: boolean;
  pose?: 'stand' | 'crouch' | 'prone';
}
/** Read as one sentence: "Push up" to "walk". */
export interface Control {
  id: string;
  how: string;
  does: string;
  /** Pressed on the words themselves, where there is no key to press. */
  press?: Pressable;
}

/** How each thing is done, by hand. `needs` the keyboard: not said while the scene does not have it. */
type Way = [id: string, how: string, does: string, needs?: 'keyboard'];
const MOVES: Record<Moment['hand'], { looking: Way[]; walking: Way[]; click: string; hover: string }> = {
  touch: {
    looking: [['turn', 'Drag sideways', 'turn the view'], ['closer', 'Pinch', 'come closer']],
    walking: [['walk', 'Push up', 'walk'], ['turn', 'Push sideways', 'turn'], ['look', 'Second finger', 'look around']],
    click: 'Tap',
    hover: 'Hold',
  },
  keys: {
    looking: [['turn', 'Drag', 'turn the view'], ['closer', '+ and −', 'come closer, go back', 'keyboard']],
    walking: [['walk', '↑ ↓', 'walk', 'keyboard'], ['turn', '← →', 'turn', 'keyboard'], ['look', 'Drag', 'look around'], ['stop', 'Esc', 'stop walking']],
    click: 'Click',
    hover: 'Point',
  },
};
const ACT_KEY: Record<Pressable, string> = { jump: 'Space', crouch: 'C', prone: 'X', fly: 'F', up: 'Space', down: 'C' };

function acts({ may, flying = false, pose = 'stand' }: Moment): [Pressable, string][] {
  if (!may) return [];
  if (flying) return may.has('fly') ? [['up', 'go up'], ['down', 'go down'], ['fly', 'stop flying']] : [];
  const list: [Pressable, string][] = [];
  if (may.has('jump') && pose !== 'prone') list.push(['jump', 'jump']);
  if (may.has('crouch')) list.push(['crouch', pose === 'crouch' ? 'stand up' : 'crouch']);
  if (may.has('prone')) list.push(['prone', pose === 'prone' ? 'stand up' : 'lie down']);
  if (may.has('fly')) list.push(['fly', 'fly']);
  return list;
}

export function controlsNow(now: Moment): Control[] {
  const { hand, walking, focused, reacts, door } = now;
  const words = MOVES[hand];
  const list: Control[] = words[walking ? 'walking' : 'looking']
    .filter(([, , , needs]) => focused || !needs)
    .map(([id, how, does]) => ({ id, how, does }));
  if (hand === 'keys' && !focused) list.push({ id: 'keys', how: 'Click the scene', does: walking ? 'walk with the keys' : 'use the keys' });
  if (walking && (hand === 'touch' || focused))
    for (const [press, does] of acts(now)) list.push(hand === 'keys' ? { id: press, how: ACT_KEY[press], does } : { id: press, how: 'Press here', does, press });
  if (reacts) list.push({ id: 'react', how: words[reacts], does: 'change something here' });
  if (walking && door) list.push({ id: 'door', how: 'Go through the door', does: door });
  return list;
}

/** How long it stays: always, until each thing has been used, or for so many seconds. */
export type Until = 'always' | 'used' | number;

/** What is still to be said, of what could be said now. Leaving is said for as long as anything else is. */
export function stillSaid(list: Control[], until: Until, used: ReadonlySet<string>, seconds: number): Control[] {
  if (until === 'always') return list;
  if (typeof until === 'number') return seconds < until ? list : list.filter(({ press }) => press);
  const left = list.filter(({ id, press }) => press || !used.has(id));
  return left.every(({ id }) => id === 'stop') ? [] : left;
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

/** Is something that answers on the screen, with nothing in front of it? */
export function answersInView(
  root: Object3D,
  camera: Camera,
  walking: boolean,
  answers: ReadonlyMap<string, 'click' | 'hover'>
): 'click' | 'hover' | null {
  if (!answers.size) return null;
  const eye = camera.getWorldPosition(new Vector3());
  const things: Mesh[] = [];
  const seen: { thing: Mesh; at: Vector3; far: number; by: 'click' | 'hover' }[] = [];
  root.traverseVisible((thing) => {
    const key = thing.userData.sceneKey as string | undefined;
    if (key === undefined || !(thing as Mesh).isMesh) return;
    things.push(thing as Mesh);
    const by = answers.get(key);
    if (!by) return;
    const at = thing.getWorldPosition(new Vector3());
    const far = at.distanceTo(eye);
    const [x, y, z] = at.clone().project(camera).toArray();
    if (Math.abs(x) < 1 && Math.abs(y) < 1 && Math.abs(z) < 1 && (!walking || far < THING_NEAR)) seen.push({ thing: thing as Mesh, at, far, by });
  });
  seen.sort((a, b) => Number(b.by === 'click') - Number(a.by === 'click') || a.far - b.far);
  const ray = new Raycaster();
  for (const { thing, at, by } of seen.slice(0, MOST)) {
    ray.set(eye, at.sub(eye).normalize());
    if (ray.intersectObjects(things, false)[0]?.object === thing) return by;
  }
  return null;
}
