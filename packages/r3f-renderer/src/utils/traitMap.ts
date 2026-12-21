/**
 * A scene node's traits as a Map, whatever shape they arrived in.
 *
 * The compiler keeps traits in a Map. A scene that travels as text (baked into generated .tsx,
 * or sent to a page that is already open) cannot carry a Map, so its traits arrive as a plain
 * object. Read traits only through this helper so both shapes work.
 */
import type { R3FNode } from '@holoscript/core';

export type TraitConfig = Record<string, unknown>;

const EMPTY: ReadonlyMap<string, TraitConfig> = new Map();
const fromPlain = new WeakMap<object, ReadonlyMap<string, TraitConfig>>();

export function traitMapOf(
  node: { traits?: R3FNode['traits'] | Record<string, TraitConfig> } | undefined
): ReadonlyMap<string, TraitConfig> {
  const traits: unknown = node?.traits;
  if (traits instanceof Map) return traits as ReadonlyMap<string, TraitConfig>;
  if (!traits || typeof traits !== 'object' || Array.isArray(traits)) return EMPTY;
  let map = fromPlain.get(traits);
  if (!map) {
    map = new Map(Object.entries(traits as Record<string, TraitConfig>));
    fromPlain.set(traits, map);
  }
  return map;
}
