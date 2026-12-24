/**
 * SceneWays: the `way` blocks of a world, as whoever draws the scene has them: every move with the
 * label and icon it is shown with. SceneWayWords.ts puts them there. What a window cannot do yet is
 * for that window to say, with `beyond`.
 * Pure, and browser-safe.
 */
import { MOVES, isMoveName, type BodyControl, type ViewKind } from '../traits/ways/ViewsAndMoves';
import type { SceneIRNode } from './scene-ir-types';

export interface SceneMove {
  name: string;
  /** What people read under it. */
  label: string;
  icon: string;
  /** The world's own move: the key its maker would like for it. The player's choice comes first. */
  key?: string;
}
export interface SceneWay {
  name: string;
  icon: string;
  /** Null: nobody's, so it only looks. */
  body: { of?: string; of_any?: string; control: BodyControl } | null;
  view: { kind: ViewKind; also: ViewKind[] };
  moves: SceneMove[];
}

const plain = (name: 'walk' | 'run' | 'jump'): SceneMove => ({ name, label: MOVES[name].label, icon: MOVES[name].icon });
/** What people get in a world that says nothing about it. */
export const WALK_AROUND: SceneWay = {
  name: 'Walk around',
  icon: 'walk',
  body: { control: 'drive' },
  view: { kind: 'first_person', also: [] },
  moves: [plain('walk'), plain('run'), plain('jump')],
};

/** The Way people arrive in, or null in a world that has none. */
export function startWayOf(node: Pick<SceneIRNode, 'ways' | 'startWay'>): SceneWay | null {
  return node.ways?.find(({ name }) => name === node.startWay) ?? node.ways?.[0] ?? null;
}

/** What a window does not do, of a Way: said of each part of it, in plain words. Nothing: it can all be done. */
export function beyond(way: SceneWay, can: { views: readonly string[]; moves: readonly string[] }): { view?: string; body?: string; moves: string[] } {
  const strange = [way.view.kind, ...way.view.also].find((kind) => !can.views.includes(kind));
  return {
    ...(strange && { view: strange.replace('_', ' ') }),
    ...((way.body?.of || way.body?.of_any || way.body?.control === 'ride') && { body: way.body.of ?? way.body.of_any ?? 'a thing' }),
    // The world's own moves are all shown and pressed; what they do is up to the world.
    moves: way.moves.filter(({ name }) => isMoveName(name) && !can.moves.includes(name)).map(({ name }) => name),
  };
}
