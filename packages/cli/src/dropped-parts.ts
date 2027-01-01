/**
 * Finds the parts of a composition that a compiler leaves out, by asking the compiler itself.
 *
 * A part has no effect when the output is the same with and without it. Each one is tried twice:
 * taken out of the whole file, and put alone into the file without any. Two parts that ask for the
 * same feature would each look useless in the first test, and the second one tells them apart.
 * Comments in the output don't count, since a comment does nothing.
 *
 * A setting of a trait is tried in the same way next to its trait, and with another value too: one
 * that says what is the case anyway is still read.
 */

import type { HoloComposition } from '@holoscript/core';
import type { UnsupportedConstruct } from '@holoscript/core/compiler/index';

type Node = Record<string, unknown>;

interface Part {
  readonly kind: string;
  readonly name: string;
  readonly where: string;
  readonly line?: number;
  /** A plain property asks for nothing to happen, so it is reported and not refused. */
  readonly plain: boolean;
  /** For a setting, the trait it is in. */
  readonly of?: Part;
}

export interface DroppedParts {
  readonly unsupported: readonly UnsupportedConstruct[];
  readonly notCarried: readonly string[];
}

const PLACE_FIELDS = new Set(['loc', 'range', 'start', 'end', 'line', 'column']);
const COMPOSITION_FIELDS = new Set(['type', 'name', 'metadata', 'objects', ...PLACE_FIELDS]);
/** What an object is, where it is, and the lists that are gone through one entry at a time. */
const OBJECT_FIELDS = new Set([
  'type',
  'id',
  'name',
  'declarationKind',
  '__holo_id',
  'position',
  'scale',
  'rotation',
  'properties',
  'traits',
  'directives',
  'keptHandlers',
  'children',
  ...PLACE_FIELDS,
]);

const words = (field: string): string => field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

const lineOf = (node: unknown): number | undefined =>
  (node as { loc?: { start?: { line?: number } } } | null)?.loc?.start?.line;

const isEmpty = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  value === false ||
  value === '' ||
  (typeof value === 'object' && Object.keys(value as object).length === 0);

/** Copies the composition with the parts `keep` turns down left out. */
function copyWith(
  composition: Node,
  keep: (part: Part) => boolean,
  valueOf: (part: Part, value: unknown) => unknown
): Node {
  const otherFields = (node: Node, known: ReadonlySet<string>, where: string): Node => {
    const copy: Node = {};
    for (const [field, value] of Object.entries(node)) {
      if (known.has(field) || isEmpty(value)) {
        copy[field] = value;
        continue;
      }
      const part = (item: unknown): Part => {
        const written = item as Node | null;
        const label = typeof written?.['name'] === 'string' ? ` "${written['name']}"` : '';
        const keyword = written?.['keyword'];
        return {
          kind: field,
          name: `${typeof keyword === 'string' ? keyword : words(field)}${label}`,
          where,
          line: lineOf(item),
          plain: false,
        };
      };
      if (Array.isArray(value)) copy[field] = value.filter((item) => keep(part(item)));
      else if (keep(part(value))) copy[field] = value;
    }
    return copy;
  };

  const copyObject = (object: Node, parent: string): Node => {
    const where = `object "${String(object['name'])}"${parent}`;
    const copy = otherFields(object, OBJECT_FIELDS, where);
    const list = (field: string): Node[] => (object[field] as Node[] | undefined) ?? [];
    const withSettings = (trait: Node): Node[] => {
      const name = `@${String(trait['name']).replace(/^@/, '')}`;
      const line = lineOf(trait) ?? lineOf(object);
      const part: Part = { kind: 'trait', name, where, line, plain: false };
      if (!keep(part)) return [];
      const config = trait['config'];
      if (!config || typeof config !== 'object' || Array.isArray(config)) return [trait];
      const kept: Node = {};
      for (const [key, value] of Object.entries(config)) {
        const setting = { ...part, kind: 'setting', name: `${name} { ${key} }`, of: part };
        if (keep(setting)) kept[key] = valueOf(setting, value);
      }
      return [{ ...trait, config: kept }];
    };
    const handlerKept = (event: string): boolean =>
      keep({ kind: 'handler', name: `${event}()`, where, line: lineOf(object), plain: false });

    copy['traits'] = list('traits').flatMap(withSettings);
    copy['directives'] = list('directives').flatMap((directive) => {
      if (directive['type'] === 'trait') return withSettings(directive);
      const kind = directive['type'] === 'method' ? 'action' : String(directive['type'] ?? 'part');
      const name = directive['name'] ? `${kind} "${String(directive['name'])}"` : kind;
      const line = lineOf(directive) ?? lineOf(object);
      return keep({ kind, name, where, line, plain: false }) ? [directive] : [];
    });
    copy['properties'] = list('properties').filter((property) =>
      (property['value'] as Node | null)?.['type'] === 'EventHandler'
        ? handlerKept(String(property['key']))
        : keep({ kind: 'property', name: String(property['key']), where, plain: true })
    );
    copy['keptHandlers'] = list('keptHandlers').filter((handler) =>
      handlerKept(String(handler['event']))
    );
    copy['children'] = list('children').map((child) =>
      copyObject(child, ` of "${String(object['name'])}"`)
    );
    return copy;
  };

  const copy = otherFields(
    composition,
    COMPOSITION_FIELDS,
    `composition "${String(composition['name'])}"`
  );
  copy['objects'] = ((composition['objects'] as Node[] | undefined) ?? []).map((object) =>
    copyObject(object, '')
  );
  return copy;
}

/** A value that is not this one, to see whether anybody looks at it. */
const another = (value: unknown): unknown => {
  if (typeof value === 'boolean') return !value;
  if (typeof value === 'number') return value + 1;
  return typeof value === 'string' ? `${value}x` : undefined;
};

const withoutComments = (source: string): string =>
  source
    .replace(/<!--[\s\S]*?-->|\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/[^\n]*/g, '$1')
    .replace(/\s+/g, ' ');

export function findDroppedParts(
  composition: HoloComposition,
  compileToFiles: (composition: HoloComposition) => Record<string, string>
): DroppedParts {
  const source = composition as unknown as Node;
  const keyOf = (part: Part): string => `${part.where}\0${part.kind}\0${part.name}`;
  const output = (
    keep: (part: Part) => boolean,
    valueOf: (part: Part, value: unknown) => unknown = (_part, value) => value
  ): string => {
    const files = compileToFiles(copyWith(source, keep, valueOf) as unknown as HoloComposition);
    return Object.keys(files)
      .sort()
      .map((path) => `${path}\0${withoutComments(files[path])}`)
      .join('\n');
  };

  const parts = new Map<string, Part>();
  const whole = output((part) => {
    if (!parts.has(keyOf(part))) parts.set(keyOf(part), part);
    return true;
  });
  const bare = output(() => false);

  const unsupported: UnsupportedConstruct[] = [];
  const notCarried: string[] = [];
  const dropped = new Set<string>();
  for (const [key, part] of parts) {
    const trait = part.of && keyOf(part.of);
    if (trait && dropped.has(trait)) continue; // its trait is named already
    const hasEffect =
      output((other) => keyOf(other) !== key) !== whole ||
      output((other) => keyOf(other) === key || keyOf(other) === trait) !==
        (trait ? output((other) => keyOf(other) === trait) : bare) ||
      (trait !== undefined &&
        output(
          () => true,
          (other, value) => (keyOf(other) === key ? another(value) : value)
        ) !== whole);
    if (hasEffect) continue;
    dropped.add(key);
    if (part.plain) {
      notCarried.push(`${part.where}: ${part.name}`);
      continue;
    }
    unsupported.push({
      kind: part.kind,
      name: part.name,
      where: part.where,
      reason: 'the built program is the same with and without it',
      ...(part.line ? { line: part.line } : {}),
    });
  }
  return { unsupported, notCarried };
}
