/**
 * ViewsAndMoves: the one list of the ways a body can be seen from and moved in a scene.
 *
 * A `way` block (parser: HoloWay) picks from it: `@view { kind: "first_person" }`, `@moves { walk,
 * jump }`. The validator (validation/WayCheck.ts), Studio's window and its controls all read this
 * file, so none of them can know a move that the others do not.
 * Movement styles are LocomotionActions.ts's; this adds the acts and stances around them.
 * Pure, and browser-safe.
 */
import type { LocomotionMode, MovementVerb } from '../locomotion/LocomotionActions';

export const VIEW_KINDS = {
  /** Through the eyes of the body. */
  first_person: { needsBody: true },
  /** From behind it. */
  third_person: { needsBody: true },
  /** Round the whole world, or one thing in it. */
  overview: { needsBody: false },
  /** From a point inside a thing that says it is @viewable. */
  inside: { needsBody: true },
  /** Anywhere: no weight, and nothing stops it. */
  free: { needsBody: false },
} as const satisfies Record<string, { needsBody: boolean }>;
export type ViewKind = keyof typeof VIEW_KINDS;

export const BODY_CONTROLS = ['drive', 'ride'] as const;
export type BodyControl = (typeof BODY_CONTROLS)[number];

/** What can unlock a Way: being near a thing, using one, or making a move. */
export const LOCK_KINDS = ['reach', 'use', 'move'] as const;
export interface WayLock {
  how: (typeof LOCK_KINDS)[number];
  /** The thing's name, or the move's. */
  what: string;
}
/** Reads `"reach:Shell"`. Null when it does not say one of these and a name. */
export function readLock(said: unknown): WayLock | null {
  const [, how, what] = /^\s*(\w+)\s*:\s*(.*\S)\s*$/.exec(typeof said === 'string' ? said : '') ?? [];
  return (LOCK_KINDS as readonly string[]).includes(how) ? { how: how as WayLock['how'], what } : null;
}

interface Move {
  /** What people read under it. */
  label: string;
  icon: string;
  /** Which of the language's own words it is. */
  is: { mode: LocomotionMode } | { verb: MovementVerb } | { stance: 'crouching' | 'prone' } | { act: 'interact' };
}
export const MOVES = {
  walk: { label: 'Walk', icon: 'walk', is: { mode: 'walk' } },
  run: { label: 'Run', icon: 'run', is: { mode: 'run' } },
  jump: { label: 'Jump', icon: 'jump', is: { verb: 'jump' } },
  crouch: { label: 'Crouch', icon: 'crouch', is: { stance: 'crouching' } },
  prone: { label: 'Lie down', icon: 'prone', is: { stance: 'prone' } },
  fly: { label: 'Fly', icon: 'fly', is: { mode: 'fly' } },
  swim: { label: 'Swim', icon: 'swim', is: { mode: 'swim' } },
  interact: { label: 'Use', icon: 'hand', is: { act: 'interact' } },
} as const satisfies Record<string, Move>;
export type MoveName = keyof typeof MOVES;

const has = (list: object, word: string) => Object.prototype.hasOwnProperty.call(list, word);
export const isViewKind = (word: unknown): word is ViewKind => typeof word === 'string' && has(VIEW_KINDS, word);
export const isMoveName = (word: unknown): word is MoveName => typeof word === 'string' && has(MOVES, word);
