/**
 * HS1014, the impossible-value check: a number outside the range a trait's schema allows
 * (`@physics(mass: -5)`, `@transparent(opacity: 1.5)`), or a plain `mass:` property below zero.
 *
 * The ranges are not new: they are `ConfabulationValidator`'s built-in schemas, which already
 * flagged these as errors (`CONFAB_VALUE_OUT_OF_RANGE`) but which nothing ran when a scene was
 * read. This module runs that same range check on a parsed AST, at every depth (top-level
 * objects, `scene` blocks, children), so `parseHolo` and the canonical validator can report it.
 *
 * A schema range is a normal range, not always a law of nature: `@animated(speed: -0.4)` plays
 * backwards and rubber's friction passes 1. So a value is refused (`error`) only when it is
 * outside `PHYSICAL_BOUNDS`; anything else outside its schema's range is a `warning` and the
 * scene still opens.
 *
 * An environment's `humidity:` is in percent: one outside 0 to 100, or below 1 as a fraction would be, is a
 * warning.
 *
 * What an environment says of its `planet` is an error when there is no such planet, word or value: a scene would
 * open on another world than the one that was written (ScenePlanet.ts).
 *
 * A plain `stays_at:` that is not true or false is a warning too: `stays_at: 400` would do nothing.
 *
 * Only the range check is used. Unknown traits stay `HS1006` (a warning by the 2026-10-07 ruling
 * in strict/ERROR_CONTRACT.md), and unknown properties and type mismatches are not reported here:
 * many real files pass names, expressions and units where a schema expects a number, and the
 * contract keeps strict mode about garbage, not vocabulary.
 */
import { BUILT_IN_TRAIT_SCHEMAS, outOfRange } from '../compiler/identity/trait-schemas';
import { planetMistakes } from '../compiler/ScenePlanet';
import { collectTraitUses } from './KnownTraits';

export const IMPOSSIBLE_VALUE_CODE = 'HS1014' as const;

/**
 * Plain object properties that carry a trait's physical meaning, mapped to the trait whose schema
 * holds their range. Deliberately short: a property joins only when its meaning is not in doubt.
 */
export const PLAIN_PROPERTY_RANGES: Readonly<Record<string, string>> = Object.freeze({
  mass: 'physics',
});

/** Plain object properties that are so or not so, and what to write when one is given an amount. */
const TRUE_OR_FALSE: ReadonlyMap<unknown, (value: unknown) => string> = new Map([
  [
    'stays_at',
    (value: unknown) =>
      typeof value === 'number'
        ? `Write temperature: ${value} and stays_at: true.`
        : 'Write stays_at: true, and how warm in temperature.',
  ],
]);

/** What is odd about how damp an environment says its air is, and what to write. It is in percent. */
function oddHumidity(value: number): [string, string] | undefined {
  if (value < 0 || value > 100)
    return ['is from 0 to 100', `Write humidity: ${value < 0 ? 0 : 100}.`];
  if (value > 0 && value < 1)
    return ['is in percent, so that is almost no damp at all', `Write humidity: ${Math.round(value * 100)} if you mean ${Math.round(value * 100)} percent.`];
  return undefined;
}

const NOT_BELOW_ZERO = { min: 0 } as const;
const FRACTION = { min: 0, max: 1 } as const;

/**
 * What cannot exist, by trait and property: a weight, length, time, count or amount of light or
 * sound below zero, and a fraction outside 0 to 1. Deliberately a list: a property joins only when
 * no real thing could have the value, so a range added to a schema later warns until it is judged.
 */
export const PHYSICAL_BOUNDS: Readonly<
  Record<string, Readonly<Record<string, { readonly min: number; readonly max?: number }>>>
> = Object.freeze({
  physics: {
    mass: NOT_BELOW_ZERO,
    // Above 1 a bounce would return more energy than it was given.
    restitution: FRACTION,
    friction: NOT_BELOW_ZERO,
    linear_damping: NOT_BELOW_ZERO,
    angular_damping: NOT_BELOW_ZERO,
  },
  rigid: { mass: NOT_BELOW_ZERO },
  transparent: { opacity: FRACTION },
  reflective: { roughness: FRACTION, metalness: FRACTION },
  material: {
    metallic: FRACTION,
    roughness: FRACTION,
    opacity: FRACTION,
    emissive_intensity: NOT_BELOW_ZERO,
  },
  glowing: { intensity: NOT_BELOW_ZERO, radius: NOT_BELOW_ZERO },
  emissive: { intensity: NOT_BELOW_ZERO },
  clickable: { debounce: NOT_BELOW_ZERO },
  snappable: { snap_distance: NOT_BELOW_ZERO },
  stackable: { max_stack: NOT_BELOW_ZERO, snap_distance: NOT_BELOW_ZERO },
  consumable: { uses: NOT_BELOW_ZERO },
  destructible: { fragments: NOT_BELOW_ZERO },
  breakable: { fragments: NOT_BELOW_ZERO, respawn_time: NOT_BELOW_ZERO },
  character: { height: NOT_BELOW_ZERO },
  eye_tracked: { dwell_time: NOT_BELOW_ZERO },
  spatial_audio: {
    volume: NOT_BELOW_ZERO,
    refDistance: NOT_BELOW_ZERO,
    maxDistance: NOT_BELOW_ZERO,
  },
  ambient: { volume: NOT_BELOW_ZERO },
  sound: { volume: NOT_BELOW_ZERO },
  teleport: { fade_duration: NOT_BELOW_ZERO },
  ui_panel: { width: NOT_BELOW_ZERO, height: NOT_BELOW_ZERO },
  particle_system: { count: NOT_BELOW_ZERO, lifetime: NOT_BELOW_ZERO },
  networked: { syncRate: NOT_BELOW_ZERO },
  synced: { rate: NOT_BELOW_ZERO },
  day_night: { cycle_duration: NOT_BELOW_ZERO },
  haptic: { intensity: NOT_BELOW_ZERO, duration: NOT_BELOW_ZERO },
  portal: { size: NOT_BELOW_ZERO },
  mirror: { size: NOT_BELOW_ZERO },
});

function severityOf(traitName: string, property: string, value: number): 'error' | 'warning' {
  const bound = PHYSICAL_BOUNDS[traitName]?.[property];
  if (!bound) return 'warning';
  return value < bound.min || (bound.max !== undefined && value > bound.max) ? 'error' : 'warning';
}

export interface ImpossibleValueFinding {
  /** `error`: no real thing has this value. `warning`: outside the usual range, but possible. */
  severity: 'error' | 'warning';
  /** The trait the range comes from (without `@`). */
  traitName: string;
  /** The property holding the value. */
  property: string;
  value: unknown;
  /** `trait` for `@t(p: v)`, `property` for a plain `p: v` on an object. */
  kind: 'trait' | 'property';
  /** For `kind: 'trait'`: this is the k-th written use of the trait's name in source order. */
  useIndex: number;
  /** The nearest AST node with a location (the object), for positions. */
  owner: Record<string, unknown> | null;
  message: string;
  hint?: string;
}

// Built-in schemas only: they are the ones that declare min/max. The derived `.holo` schemas
// add names and enums but no ranges, so loading them changes nothing here.
const SCHEMAS = new Map(BUILT_IN_TRAIT_SCHEMAS.map((schema) => [schema.name, schema]));

function rangeProblems(traitName: string, props: Record<string, unknown>) {
  const known = SCHEMAS.get(traitName)?.properties ?? [];
  return Object.entries(props).flatMap(([name, value]) => {
    const property = known.find((p) => p.name === name);
    const problem = property && outOfRange(property, value, traitName);
    return problem ? [{ ...problem, property }] : [];
  });
}

/** Every out-of-range number in `ast`, and what should be true or false and is not, in source order of its trait or object. */
export function checkImpossibleValues(ast: unknown): ImpossibleValueFinding[] {
  if (!ast || typeof ast !== 'object') return [];
  const findings: ImpossibleValueFinding[] = [];

  const useCount = new Map<string, number>();
  for (const use of collectTraitUses(ast)) {
    const k = useCount.get(use.name) ?? 0;
    useCount.set(use.name, k + 1);
    const config = use.trait.config;
    if (!config || typeof config !== 'object') continue;
    const numeric: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(config)) {
      if (typeof value === 'number') numeric[key] = value;
    }
    if (Object.keys(numeric).length === 0) continue;
    for (const e of rangeProblems(use.name, numeric)) {
      const traitName = use.name;
      const property = e.property.name;
      const value = numeric[property] as number;
      findings.push({
        severity: severityOf(traitName, property, value),
        traitName,
        property,
        value,
        kind: 'trait',
        useIndex: k,
        owner: use.owner,
        message: `${e.message} (HS1014).`,
        hint: e.suggestion,
      });
    }
  }

  const seen = new WeakSet<object>();
  const walk = (node: unknown, owner: Record<string, unknown> | null) => {
    if (!node || typeof node !== 'object' || seen.has(node as object) || node instanceof Map)
      return;
    seen.add(node as object);
    if (Array.isArray(node)) {
      for (const item of node) walk(item, owner);
      return;
    }
    const n = node as Record<string, unknown> & { loc?: { start?: unknown } };
    // `.holo` keeps each property as a node, `.hsplus` all of an object's in one record.
    const held = n.properties as Record<string, unknown> | undefined;
    const said: [unknown, unknown][] =
      n.type === 'ObjectProperty'
        ? [[n.key, n.value]]
        : held && typeof held === 'object' && !Array.isArray(held)
          ? Object.entries(held)
          : [];
    for (const [key, value] of said) {
      const hint = TRUE_OR_FALSE.get(key);
      // Something worked out later (an object here) may still be true or false.
      if (
        !hint ||
        typeof value === 'boolean' ||
        (typeof value === 'object' && !Array.isArray(value))
      )
        continue;
      findings.push({
        severity: 'warning',
        traitName: '',
        property: String(key),
        value,
        kind: 'property',
        useIndex: 0,
        owner: n.type === 'ObjectProperty' ? owner : n,
        message: `Property "${String(key)}" has value ${JSON.stringify(value)} but takes only true or false, so it does nothing (HS1014).`,
        hint: hint(value),
      });
    }
    if (n.type === 'Environment') {
      const around = Object.fromEntries((Array.isArray(held) ? held : []).map((one) => [one?.key, one?.value]));
      const worlds = (ast as { domainBlocks?: { keyword?: string; properties?: Record<string, unknown> }[] }).domainBlocks ?? [];
      const pull = worlds.find((one) => one.keyword === 'world' && one.properties?.gravity !== undefined)?.properties?.gravity;
      for (const { property, value, message, hint } of planetMistakes({ ...(pull !== undefined && { gravity: pull }), ...around }))
        findings.push({ severity: 'error', traitName: '', property, value, kind: 'property', useIndex: 0, owner: n.loc?.start ? n : owner, message: `${message} (HS1014).`, hint });
    }
    if (n.type === 'EnvironmentProperty' && n.key === 'humidity' && typeof n.value === 'number') {
      const odd = oddHumidity(n.value);
      if (odd)
        findings.push({
          severity: 'warning',
          traitName: '',
          property: 'humidity',
          value: n.value,
          kind: 'property',
          useIndex: 0,
          owner,
          message: `Property "humidity" has value ${n.value} but ${odd[0]} (HS1014).`,
          hint: odd[1],
        });
    }
    if (n.type === 'ObjectProperty' && typeof n.key === 'string' && typeof n.value === 'number') {
      const traitName = PLAIN_PROPERTY_RANGES[n.key];
      if (traitName) {
        for (const e of rangeProblems(traitName, { [n.key]: n.value })) {
          findings.push({
            severity: severityOf(traitName, n.key, n.value),
            traitName,
            property: n.key,
            value: n.value,
            kind: 'property',
            useIndex: 0,
            owner,
            message: `Property "${n.key}" has value ${n.value} but minimum is ${e.property.min} (HS1014).`,
            hint: e.suggestion,
          });
        }
      }
    }
    const next = n.loc && n.loc.start ? n : owner;
    for (const [key, value] of Object.entries(n)) {
      // Trait configs are covered above; their ObjectProperty-free records hold no plain props.
      if (key === 'traits' || key === 'directives') continue;
      if (value && typeof value === 'object') walk(value, next);
    }
  };
  walk(ast, null);
  return findings;
}

/**
 * 1-based line/column of a finding in `source`: the property name inside the k-th written
 * `@trait(...)`, or the first `property:` after the owner object's start. Falls back to the
 * owner's start, then to 1:1. Like HS1006, written uses are counted from the raw text.
 */
export function impossibleValuePosition(
  source: string,
  finding: ImpossibleValueFinding
): { line: number; column: number } {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const start = (finding.owner as { loc?: { start?: { line?: number; column?: number } } } | null)
    ?.loc?.start;
  let from = 0;
  if (start?.line) {
    let line = 1;
    while (line < start.line && from !== -1) {
      from = source.indexOf('\n', from);
      if (from !== -1) from++;
      line++;
    }
    if (from === -1) from = 0;
  }
  let at: number | undefined;
  if (finding.kind === 'trait') {
    const re = new RegExp(`@${esc(finding.traitName)}(?![A-Za-z0-9_])`, 'g');
    let m: RegExpExecArray | null;
    let i = 0;
    while ((m = re.exec(source))) {
      if (i++ === finding.useIndex) {
        const prop = new RegExp(`\\b${esc(finding.property)}\\s*:`).exec(source.slice(m.index));
        at = prop ? m.index + prop.index : m.index;
        break;
      }
    }
  } else {
    const prop = new RegExp(`(^|[^A-Za-z0-9_])(${esc(finding.property)})\\s*:`, 'm').exec(
      source.slice(from)
    );
    if (prop) at = from + prop.index + prop[1].length;
  }
  if (at === undefined) {
    return { line: start?.line ?? 1, column: start?.column ?? 1 };
  }
  const before = source.slice(0, at).split(/\r\n|\n|\r/);
  return { line: before.length, column: before[before.length - 1].length + 1 };
}
