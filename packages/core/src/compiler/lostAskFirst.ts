import type { HoloComposition } from '../parser/HoloCompositionTypes';
import { fillTemplates } from './fillTemplates';

const MOST_NAMED = 5;

/**
 * What to tell someone whose scene loses its `ask_first`. Only `r3f`, which Studio draws from, carries the
 * word (SceneAskFirst.ts); in every other target nothing says any more that a change has to be asked about. (`webgpu` copies every
 * setting along, this one too, and nothing there reads it, so it is lost there as well.)
 * One sentence, or none, like lostCuts.ts. The names in it are the scene's own, on one line.
 */
export function lostAskFirst(composition: HoloComposition, target: string): string[] {
  if (target === 'r3f') return [];
  const names = new Set<string>();
  const walk = (one: unknown): void => {
    if (!one || typeof one !== 'object') return;
    const { type, name, properties } = one as { type?: string; name?: string; properties?: unknown };
    if (type === 'Template' || type === 'template' || type === 'State') return; // only the things made from it are built
    const says = Array.isArray(properties) ? properties.some((said) => said?.key === 'ask_first') : (properties as { ask_first?: unknown } | undefined)?.ask_first !== undefined;
    if (says) names.add(name ? name.replace(/\s+/g, ' ') : 'a thing with no name');
    Object.values(one).forEach(walk);
  };
  walk(fillTemplates(composition));
  const scene = composition.askFirst === undefined ? [] : ['the whole scene'];
  if (!names.size && !scene.length) return [];
  const [some, more] = [[...names].slice(0, MOST_NAMED), names.size - MOST_NAMED];
  const all = [...some, ...(more > 0 ? [`${more} more`] : []), ...scene];
  const last = all.pop()!;
  return [`Ask first is lost: ${all.length ? `${all.join(', ')}${all.length > 1 || scene.length ? ',' : ''} and ` : ''}${last}`];
}
