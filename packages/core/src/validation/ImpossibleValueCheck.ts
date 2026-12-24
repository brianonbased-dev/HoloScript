/**
 * HS1012, the impossible-value check: a number outside the range a trait's schema allows
 * (`@physics(mass: -5)`, `@transparent(opacity: 1.5)`), or a plain `mass:` property below zero.
 *
 * The ranges are not new: they are `ConfabulationValidator`'s built-in schemas, which already
 * flagged these as errors (`CONFAB_VALUE_OUT_OF_RANGE`) but which nothing ran when a scene was
 * read. This module runs that same range check on a parsed AST, at every depth (top-level
 * objects, `scene` blocks, children), so `parseHolo` and the canonical validator can refuse it.
 *
 * Only the range check is used. Unknown traits stay `HS1006` (a warning by the 2026-10-07 ruling
 * in strict/ERROR_CONTRACT.md), and unknown properties and type mismatches are not reported here:
 * many real files pass names, expressions and units where a schema expects a number, and the
 * contract keeps strict mode about garbage, not vocabulary.
 */
import {
  ConfabulationErrorCode,
  ConfabulationValidator,
} from '../compiler/identity/ConfabulationValidator';
import { collectTraitUses } from './KnownTraits';

export const IMPOSSIBLE_VALUE_CODE = 'HS1012' as const;

/**
 * Plain object properties that carry a trait's physical meaning, mapped to the trait whose schema
 * holds their range. Deliberately short: a property joins only when its meaning is not in doubt.
 */
export const PLAIN_PROPERTY_RANGES: Readonly<Record<string, string>> = Object.freeze({
  mass: 'physics',
});

export interface ImpossibleValueFinding {
  /** The trait the range comes from (without `@`). */
  traitName: string;
  /** The property holding the value. */
  property: string;
  value: number;
  /** `trait` for `@t(p: v)`, `property` for a plain `p: v` on an object. */
  kind: 'trait' | 'property';
  /** For `kind: 'trait'`: this is the k-th written use of the trait's name in source order. */
  useIndex: number;
  /** The nearest AST node with a location (the object), for positions. */
  owner: Record<string, unknown> | null;
  message: string;
  hint?: string;
}

let rangeValidator: ConfabulationValidator | undefined;
function validator(): ConfabulationValidator {
  // Built-in schemas only: they are the ones that declare min/max. The derived `.holo` schemas
  // add names and enums but no ranges, so loading them changes nothing here.
  rangeValidator ??= new ConfabulationValidator();
  return rangeValidator;
}

function outOfRange(traitName: string, props: Record<string, unknown>) {
  return validator()
    .validateTraitProperties(traitName, props)
    .errors.filter((e) => e.code === ConfabulationErrorCode.VALUE_OUT_OF_RANGE);
}

/** Every out-of-range number in `ast`, in source order of its trait or object. */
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
    for (const e of outOfRange(use.name, numeric)) {
      findings.push({
        traitName: e.traitName ?? use.name,
        property: e.propertyName ?? '',
        value: numeric[e.propertyName ?? ''] as number,
        kind: 'trait',
        useIndex: k,
        owner: use.owner,
        message: `${e.message} (HS1012).`,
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
    if (n.type === 'ObjectProperty' && typeof n.key === 'string' && typeof n.value === 'number') {
      const traitName = PLAIN_PROPERTY_RANGES[n.key];
      if (traitName) {
        for (const e of outOfRange(traitName, { [n.key]: n.value })) {
          findings.push({
            traitName,
            property: n.key,
            value: n.value,
            kind: 'property',
            useIndex: 0,
            owner,
            message: `Property "${n.key}" has value ${n.value} but minimum is ${
              validator()
                .getTraitSchema(traitName)
                ?.properties.find((p) => p.name === n.key)?.min
            } (HS1012).`,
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
