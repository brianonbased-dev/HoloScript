/**
 * SceneWayWords: reads the `way` blocks of a composition into the scene (SceneWays.ts).
 *
 * A Way the validator refuses (validation/WayCheck.ts) is left out, so nobody is put in one that
 * does not work; what is wrong with it is in `waysLeftOut`, in plain words.
 */
import type { HoloComposition } from '../parser/HoloCompositionTypes';
import { MOVES, isMoveName, readLock, type BodyControl, type ViewKind } from '../traits/ways/ViewsAndMoves';
import { checkWays } from '../validation/WayCheck';
import type { SceneIRNode } from './scene-ir-types';

const word = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/** Leaves on the scene what its Ways say. */
export function settleSceneWays(root: Pick<SceneIRNode, 'ways' | 'startWay' | 'waysLeftOut'>, scene: HoloComposition): void {
  if (!scene.ways?.length && scene.startWay === undefined) return;
  const wrong = checkWays(scene);
  if (wrong.length) root.waysLeftOut = wrong.map(({ message }) => message);
  const ways = (scene.ways ?? []).filter((way) => !wrong.some((one) => one.way === way));
  if (!ways.length) return;
  root.ways = ways.map(({ name, icon, body, view, moves, lockedUntil }) => {
    const lock = readLock(lockedUntil);
    const [of, ofAny] = [word(body?.of), word(body?.of_any)];
    const also = Array.isArray(view?.also) ? view.also : view?.also === undefined ? [] : [view.also];
    return {
      name: name.trim(),
      icon: word(icon) ?? 'walk',
      body: body ? { ...(of && { of }), ...(ofAny && { of_any: ofAny }), control: (body.control ?? 'drive') as BodyControl } : null,
      view: { kind: (view?.kind ?? (body ? 'first_person' : 'overview')) as ViewKind, also: also as ViewKind[] },
      moves: moves.map(({ name: move, props }) => {
        const own = isMoveName(move) ? MOVES[move] : undefined;
        const key = word(props.key);
        return { name: move, label: word(props.label) ?? own!.label, icon: word(props.icon) ?? own!.icon, ...(key && { key }) };
      }),
      ...(lock && { lockedUntil: lock }),
    };
  });
  const start = String(scene.startWay ?? '').trim().toLowerCase();
  const found = root.ways.find(({ name }) => name.toLowerCase() === start);
  root.startWay = (found ?? root.ways[0]).name;
}
