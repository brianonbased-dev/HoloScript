/**
 * What this window can do of a Way, and the controls one needs: one for every move, apart from
 * crouching and lying down, which share a button.
 */
import { WALK_AROUND, beyond, startWayOf, type SceneWay, type ViewKind } from '@holoscript/core/compiler/scene-render-helpers';

export const WINDOW_CAN: { views: readonly string[]; moves: readonly string[] } = {
  views: ['first_person', 'third_person', 'overview', 'inside', 'free'],
  moves: ['walk', 'run', 'jump', 'crouch', 'prone', 'fly', 'interact'],
};

/** The Way people arrive in: the one the world starts in, or walking around where it needs a view this window cannot give. */
export function wayIn(world: { ways?: SceneWay[]; startWay?: string; [more: string]: unknown }): SceneWay {
  const start = startWayOf(world);
  return start && WINDOW_CAN.views.includes(start.view.kind) ? start : WALK_AROUND;
}

export interface WorldWays {
  /** Every Way the world declares, as it says them. None: there is nothing to choose. */
  ways: SceneWay[];
  /** The one they arrive in. */
  start: SceneWay;
}
/**
 * The Ways of a world. One that says none has the Ways of the world the scene begins with, apart
 * from those that need a thing which is only there.
 */
export function waysIn(world: { ways?: SceneWay[]; startWay?: string; [more: string]: unknown }, first = world): WorldWays {
  if (world.ways?.length || !first.ways?.length || first === world) return { ways: world.ways ?? [], start: wayIn(world) };
  const ways = first.ways.filter(({ body, lockedUntil }) => !body?.of && !body?.of_any && (!lockedUntil || lockedUntil.how === 'move'));
  return { ways, start: wayIn({ ways, startWay: first.startWay }) };
}

/** Why a Way cannot be entered in this window, for people. Null when it can. */
export function cannot(way: SceneWay): string | null {
  const { view, moves } = beyond(way, WINDOW_CAN);
  if (view) return `This window cannot show the ${view} view yet`;
  const labels = way.moves.filter(({ name }) => moves.includes(name)).map(({ label }) => label.toLowerCase());
  return labels.length ? `This window cannot do this yet: ${labels.join(', ')}` : null;
}

const BODY_MOVES = ['walk', 'run', 'jump', 'crouch', 'prone', 'fly'];
/**
 * What there is to do in a Way as it is seen now. Moving a body needs one that is steered. Flying
 * free has its own way of getting about, and somebody who only watches is left with looking.
 */
export function wayNow(way: SceneWay, view: ViewKind | 'fixed'): SceneWay {
  const { moves: lost } = beyond(way, WINDOW_CAN);
  const steers = way.body?.control === 'drive' && view !== 'free' && view !== 'fixed';
  const moves = way.moves.filter(({ name }) => !lost.includes(name) && (steers || !BODY_MOVES.includes(name)));
  if (view === 'free') moves.unshift({ name: 'walk', label: 'Move', icon: 'fly' });
  return moves.length === way.moves.length && view !== 'free' ? way : { ...way, moves };
}

/** What the button that goes to a view says. */
export const VIEW_WORDS: Readonly<Record<ViewKind, { label: string; says: string; icon: string }>> = {
  first_person: { label: 'Eyes', says: 'See through your own eyes', icon: 'eye' },
  third_person: { label: 'Behind', says: 'See from behind', icon: 'behind' },
  overview: { label: 'Above', says: 'See it all from above', icon: 'over' },
  inside: { label: 'Inside', says: 'See from inside', icon: 'inside' },
  free: { label: 'Free', says: 'Move the view anywhere', icon: 'fly' },
};

export type Pose = 'stand' | 'crouch' | 'prone';
/** One control: what is on it now. */
export interface Control {
  /** What pressing it asks for: a move, or `stance`, or `up` and `down` while flying. */
  id: string;
  /** The moves of the Way it does. */
  moves: string[];
  label: string;
  /** In the help, when the word on it is not enough. */
  says?: string;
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
export function controlsFor(way: SceneWay, now: { flying: boolean; pose: Pose; next?: ViewKind | null }): Control[] {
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
  for (const { name } of way.moves) if (!WINDOW_CAN.moves.includes(name)) add(name);
  // The other views of this Way, one after another.
  if (now.next) list.push({ id: 'view', moves: [], ...VIEW_WORDS[now.next], part: 'view' });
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
