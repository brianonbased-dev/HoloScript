/**
 * ScenePlaceSpelling: one spelling of a place, before a scene is compiled.
 *
 * A place, turn or size may be written `{ x: 1, y: 2, z: 3 }` as well as `[1, 2, 3]`
 * (docs/language/reference-hs-basic.md). Everything that builds or draws the scene expects the
 * list, so the other form is made into one here, once. What is not made of numbers is left as it
 * is said: nothing here guesses.
 *
 * It also keeps `@networked position` from taking a thing's place away. The reader keeps the bare
 * word as `position: true`, which is no place, and the last one said would win.
 */
const PLACES = new Set(['position', 'rotation', 'scale', 'look_at', 'lookAt', 'target']);
/** Not scenery: what these hold is the author's own data. */
const OWN_DATA = new Set(['state', 'logic', 'loc', 'provenance']);
const SIDES = ['x', 'y', 'z'];

type Said = Record<string, unknown>;

function asList(word: string, value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const said = value as Said;
  const sides = Object.keys(said);
  const plain = sides.length > 0 && sides.every((side) => SIDES.includes(side) && Number.isFinite(said[side]));
  // A side left out is no move and no turn, or the size it already is.
  return plain ? SIDES.map((side) => said[side] ?? (word === 'scale' ? 1 : 0)) : value;
}

/** `properties`, as the .holo reader gives them (a list of key and value) or the .hsplus one (by name). */
function settle(properties: unknown): unknown {
  if (Array.isArray(properties)) {
    const kept = properties.filter((p) => !(p?.value === true && PLACES.has(p.key)));
    const settled = kept.map((p) => {
      if (!PLACES.has(p?.key)) return p;
      const value = asList(p.key, p.value);
      return value === p.value ? p : { ...p, value };
    });
    return settled.length === properties.length && settled.every((p, i) => p === properties[i]) ? properties : settled;
  }
  if (!properties || typeof properties !== 'object') return properties;
  const changed = Object.entries(properties).flatMap(([key, value]) => {
    const list = PLACES.has(key) ? asList(key, value) : value;
    return list === value ? [] : [[key, list]];
  });
  return changed.length ? { ...properties, ...Object.fromEntries(changed) } : properties;
}

/** The same tree with every place in it a list. One with nothing to change comes back as it was. */
export function withPlacesAsLists<T>(tree: T): T {
  if (!tree || typeof tree !== 'object') return tree;
  if (Array.isArray(tree)) {
    const items = tree.map((item) => withPlacesAsLists(item));
    return (items.every((item, i) => item === tree[i]) ? tree : items) as T;
  }
  const proto = Object.getPrototypeOf(tree);
  if (proto !== Object.prototype && proto !== null) return tree;
  let out = tree as Said;
  for (const [key, value] of Object.entries(tree)) {
    if (OWN_DATA.has(key)) continue;
    const settled = key === 'properties' ? settle(value) : withPlacesAsLists(value);
    if (settled !== value) {
      if (out === tree) out = { ...out };
      out[key] = settled;
    }
  }
  return out as T;
}
