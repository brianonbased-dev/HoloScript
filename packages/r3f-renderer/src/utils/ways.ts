/**
 * What this window can do of a Way, and the controls one needs: one for every move, apart from
 * crouching and lying down, which share a button.
 */
import { WALK_AROUND, beyond, startWayOf, type SceneWay } from '@holoscript/core/compiler/scene-render-helpers';

export const WINDOW_CAN = {
  views: ['first_person'],
  moves: ['walk', 'run', 'jump', 'crouch', 'prone', 'fly', 'interact'],
} as const;

/**
 * The Way people are in when they walk in this world: the one it starts in, without what this
 * window cannot do, or walking around where that Way needs another view or another's body.
 */
export function wayIn(world: { ways?: SceneWay[]; startWay?: string; [more: string]: unknown }): SceneWay {
  const start = startWayOf(world);
  if (!start?.body) return WALK_AROUND;
  const lost = beyond({ ...start, view: { ...start.view, also: [] } }, WINDOW_CAN);
  if (lost.view || lost.body) return WALK_AROUND;
  return lost.moves.length ? { ...start, moves: start.moves.filter(({ name }) => !lost.moves.includes(name)) } : start;
}

export type Pose = 'stand' | 'crouch' | 'prone';
/** One control: what is on it now. */
export interface Control {
  /** What pressing it asks for: a move, or `stance`, or `up` and `down` while flying. */
  id: string;
  /** The moves of the Way it does. */
  moves: string[];
  label: string;
  icon: string;
  /** For the shapes of a scene (core's SceneControlWords.ts). */
  part: string;
}

/** The pose the stance button takes them to next. */
export function nextPose(way: SceneWay, pose: Pose): Pose {
  const poses: Pose[] = ['stand', ...(['crouch', 'prone'] as const).filter((one) => way.moves.some(({ name }) => name === one))];
  return poses[(poses.indexOf(pose) + 1) % poses.length];
}

/** Every control of a Way as it is now, in the order they are met: what moves you first. */
export function controlsFor(way: SceneWay, now: { flying: boolean; pose: Pose }): Control[] {
  const move = (name: string) => way.moves.find((one) => one.name === name);
  const list: Control[] = [];
  const add = (name: string) => {
    const it = move(name);
    if (it) list.push({ id: name, moves: [name], label: it.label ?? name, icon: it.icon, part: name });
  };
  add('walk');
  add('run');
  add('jump');
  const stances = (['crouch', 'prone'] as const).filter((name) => move(name));
  if (stances.length) {
    const next = nextPose(way, now.pose);
    const it = next === 'stand' ? { label: 'Stand up', icon: 'stand' } : move(next)!;
    list.push({ id: 'stance', moves: stances, label: it.label, icon: it.icon, part: next });
  }
  add('fly');
  for (const { name } of way.moves) if (!(WINDOW_CAN.moves as readonly string[]).includes(name)) add(name);
  add('interact');
  if (!now.flying) return list;
  // In the air, jumping and crouching are up and down.
  const [jump, stance] = [list.find(({ id }) => id === 'jump'), list.find(({ id }) => id === 'stance')];
  const up: Control = { id: 'up', moves: jump?.moves ?? [], label: 'Up', icon: 'up', part: 'up' };
  const down: Control = { id: 'down', moves: stance?.moves ?? [], label: 'Down', icon: 'down', part: 'down' };
  const rest = list.filter((one) => one !== jump && one !== stance && one.id !== 'run').map((one) => (one.id === 'fly' ? { ...one, label: 'Land', icon: 'land' } : one));
  const at = rest.findIndex(({ id }) => id !== 'walk');
  return at < 0 ? [...rest, up, down] : [...rest.slice(0, at), up, down, ...rest.slice(at)];
}
/** The key or button a control is pressed with. */
export const actionOf = (id: string): string => (id === 'up' ? 'jump' : id === 'down' ? 'stance' : id);
