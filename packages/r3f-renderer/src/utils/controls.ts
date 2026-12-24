/**
 * What the visitor can do in the scene window right now, and how, in the same words and the same
 * order everywhere. Only what works at this moment is listed: for the hand they are using, looking
 * or walking, with what is in front of them. A new way of being in a scene (a headset, say) gets
 * its own column of words here, and nothing else has to change.
 */
import { Raycaster, Vector3, type Camera, type Mesh, type Object3D } from 'three';
import { doorsIn } from './doors';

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
}
/** Read as one sentence: "Push up" to "walk". */
export interface Control {
  how: string;
  does: string;
}

const MOVES: Record<Moment['hand'], { looking: [string, string][]; walking: [string, string][]; click: string; hover: string }> = {
  touch: {
    looking: [['Drag sideways', 'turn the view'], ['Pinch', 'come closer']],
    walking: [['Push up', 'walk'], ['Push sideways', 'turn'], ['Second finger', 'look around']],
    click: 'Tap',
    hover: 'Hold',
  },
  keys: {
    looking: [['Drag', 'turn the view'], ['+ and −', 'come closer, go back']],
    walking: [['↑ ↓', 'walk'], ['← →', 'turn'], ['Drag', 'look around'], ['Esc', 'stop walking']],
    click: 'Click',
    hover: 'Point',
  },
};
const NEEDS_KEYBOARD = /^[+↑←]/;

export function controlsNow({ hand, walking, focused, reacts, door }: Moment): Control[] {
  const words = MOVES[hand];
  const list = words[walking ? 'walking' : 'looking'].filter(([how]) => focused || !NEEDS_KEYBOARD.test(how));
  if (hand === 'keys' && !focused) list.push(['Click the scene', walking ? 'walk with the keys' : 'use the keys']);
  if (reacts) list.push([words[reacts], 'change something here']);
  if (walking && door) list.push(['Go through the door', door]);
  return list.map(([how, does]) => ({ how, does }));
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
