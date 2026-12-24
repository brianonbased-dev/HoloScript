import type { HoloComposition } from '../parser/HoloCompositionTypes';
import { fillTemplates } from './fillTemplates';

const MOST_NAMED = 5;

/**
 * What to tell someone whose scene loses its holes. Only `r3f`, which Studio draws from, makes the
 * holes a `cut` asks for (CutShape.ts); every other target gives those things whole.
 * One sentence, or none. The names in it are the scene's own, quoted and on one line.
 */
export function lostCuts(composition: HoloComposition, target: string): string[] {
  if (target === 'r3f') return [];
  const names = new Set<string>();
  const walk = (one: unknown): void => {
    if (!one || typeof one !== 'object') return;
    const { type, name, properties } = one as { type?: string; name?: string; properties?: unknown };
    if (type === 'Template' || type === 'template') return; // only the things made from it are built
    if (Array.isArray(properties) && properties.some((said) => said?.key === 'cut')) names.add(JSON.stringify(name ?? 'a thing with no name'));
    Object.values(one).forEach(walk);
  };
  walk(fillTemplates(composition));
  if (!names.size) return [];
  const more = names.size - MOST_NAMED;
  return [`Holes are lost: ${target} does not know "cut", so it gives ${[...names].slice(0, MOST_NAMED).join(', ')}${more > 0 ? ` and ${more} more` : ''} whole.`];
}
