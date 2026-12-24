/**
 * HS1012, the check of a scene's Ways (docs/proposals/ways.md): each `way` block must be one a person
 * can really step into, with every move named on screen. Used by the canonical validator.
 * Every message is for somebody who does not read code.
 */
import { BODY_CONTROLS, VIEW_KINDS, isMoveName, isViewKind } from '../traits/ways/ViewsAndMoves';
import type { HoloComposition, HoloWay } from '../parser/HoloCompositionTypes';
import { normalizeTraitName } from './TraitName';

export const WAY_CODE = 'HS1012';
export interface WayFinding {
  /** The Way it is about, when it is about one. */
  way?: HoloWay;
  message: string;
  hint: string;
  loc?: { line: number; column: number };
}

interface Thing {
  name?: unknown;
  traits?: { name?: unknown }[];
  children?: Thing[];
  objects?: Thing[];
  groups?: Thing[];
}
/** Every named thing in the scene, and whether it says it is @viewable. */
function thingsIn(scene: HoloComposition): Map<string, boolean> {
  const found = new Map<string, boolean>();
  const look = (list: unknown) => {
    if (!Array.isArray(list)) return;
    for (const thing of list as Thing[]) {
      if (typeof thing?.name === 'string') {
        const viewable = (thing.traits ?? []).some(({ name }) => normalizeTraitName(name) === 'viewable');
        found.set(thing.name, viewable || !!found.get(thing.name));
      }
      look(thing?.children);
      look(thing?.objects);
      look(thing?.groups);
    }
  };
  look(scene.objects);
  look(scene.spatialGroups);
  return found;
}

const quoted = (words: readonly string[]) => words.map((word) => `"${word}"`).join(', ');
const filled = (value: unknown) => typeof value === 'string' && value.trim() !== '';

export function checkWays(ast: unknown): WayFinding[] {
  const scene = ast as (HoloComposition & { ways?: HoloWay[]; startWay?: unknown }) | null | undefined;
  const ways = scene?.ways ?? [];
  const found: WayFinding[] = [];
  const things = scene ? thingsIn(scene) : new Map<string, boolean>();
  const names = new Set<string>();

  for (const way of ways) {
    const say = (message: string, hint: string) => found.push({ way, message: `Way "${way.name}" ${message}`, hint, loc: way.loc?.start });
    const same = way.name.trim().toLowerCase();
    if (!same) say('has no name.', 'Give it the name people will see, such as way "Baker" { ... }.');
    else if (names.has(same)) say('is there twice.', 'Give each Way a name of its own.');
    names.add(same);

    const { body, view } = way;
    const control = body?.control ?? 'drive';
    if (!(BODY_CONTROLS as readonly unknown[]).includes(control)) say(`has a body with the control "${String(control)}".`, `Use one of ${quoted(BODY_CONTROLS)}.`);
    if (body?.of !== undefined && !things.has(String(body.of))) {
      say(`takes over "${String(body.of)}", and nothing in this scene has that name.`, 'Use the name of an object in the scene, or leave "of" out for the visitor\'s own body.');
    }

    const kinds = [view?.kind ?? (body ? 'first_person' : 'overview'), ...(Array.isArray(view?.also) ? view.also : view?.also === undefined ? [] : [view.also])];
    for (const kind of kinds) {
      if (!isViewKind(kind)) say(`has the view "${String(kind)}", which is not one.`, `Use one of ${quoted(Object.keys(VIEW_KINDS))}.`);
      else if (VIEW_KINDS[kind].needsBody && !body) say(`has a ${kind.replace('_', ' ')} view but no body to see from.`, 'Add @body { of: "a thing in the scene" }, or @body {} for the visitor\'s own.');
    }
    if (body && (control === 'ride' || kinds.includes('inside'))) {
      const fits = body.of_any !== undefined ? [...things.values()].some(Boolean) : things.get(String(body.of));
      const known = body.of === undefined || things.has(String(body.of));
      if (known && !fits) {
        say(`goes inside ${body.of !== undefined ? `"${String(body.of)}"` : 'a thing'}, which has no point to see from.`, 'Add @viewable { inside: [0, 0.1, 0] } to the thing.');
      }
    }

    const moves = new Set<string>();
    for (const { name, props } of way.moves) {
      if (moves.has(name)) say(`has the move "${name}" twice.`, 'Say each move once.');
      moves.add(name);
      for (const part of ['label', 'icon'] as const) {
        const value = props[part];
        if (value === undefined ? !isMoveName(name) : !filled(value)) {
          say(`has the move "${name}" without ${part === 'label' ? 'a label, the word people see' : 'an icon'}.`, `Write ${name}: { label: "...", icon: "..." }.`);
        }
      }
    }
  }
  const start = scene?.startWay;
  if (start !== undefined && !names.has(String(start).trim().toLowerCase())) {
    found.push({ message: `The scene starts in the Way "${String(start)}", and there is none of that name.`, hint: names.size ? `Use one of ${quoted(ways.map((way) => way.name))}.` : 'Add that Way, or take start_way out.' });
  }
  return found;
}
