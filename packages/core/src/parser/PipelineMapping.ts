/**
 * What may stand left of the `->` of a mapping, and how it is found in a record when the pipeline
 * runs: `name`, `a.b[0].c`, `entries[]`, `a.id + "-" + b.id`, or a list as it is, `[790, 797]`.
 */

const NAME = String.raw`[A-Za-z_]\w*(?:\[\d+\])*`;
const PATH = String.raw`${NAME}(?:\.${NAME})*`;
const TERM = String.raw`(?:${PATH}|"[^"\n]*"|'[^'\n]*')`;
const FROM = String.raw`${PATH}\[\]|${TERM}(?:\s*\+\s*${TERM})*|\[[^\n]*\]`;
const TO = String.raw`[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*(?:\[\])?`;
const MAPPING = new RegExp(String.raw`^(${FROM})\s*->\s*(${TO})(?:\s*:\s*([^]+))?$`);

export type MappingTerm = { path: string } | { value: unknown };

/** The parts whose texts are joined. One part is given as it is. Undefined if it cannot be read. */
export function mappingTerms(from: string): MappingTerm[] | undefined {
  if (from.startsWith('[')) {
    try {
      return [{ value: JSON.parse(from) }];
    } catch {
      return undefined;
    }
  }
  return (from.match(new RegExp(TERM, 'g')) ?? []).map((term) =>
    /^["']/.test(term) ? { value: term.slice(1, -1) } : { path: term }
  );
}

/** `from -> to : changes`, or undefined if it is not one that is read. */
export function readMapping(
  line: string
): { from: string; to: string; changes: string } | undefined {
  const [, from, to, changes = ''] = MAPPING.exec(line) ?? [];
  return from && mappingTerms(from) ? { from, to, changes } : undefined;
}

/**
 * The same in the module that is made. A mapping before may have written `disease.id` as one name,
 * so that is looked for first. If a part of a joined text is missing, so is the text.
 */
export const MAPPING_RUNTIME_JS = `
function getPathValue(item, pathExpr) {
  const own = (from, name) =>
    from != null && typeof from === 'object' && Object.hasOwn(from, name) ? from[name] : undefined;
  const cleanPath = String(pathExpr || '').replace(/\\[\\]$/, '');
  if (!cleanPath) return item;
  const whole = own(item, cleanPath);
  return whole !== undefined ? whole : cleanPath.match(/[^.[\\]]+/g).reduce(own, item);
}

function unwrapPathValues(item, pathExpr) {
  const value = getPathValue(item, pathExpr);
  if (Array.isArray(value)) return value;
  if (value == null) return [];
  return [value];
}

function mappedValue(item, terms) {
  const values = terms.map((term) => ('path' in term ? getPathValue(item, term.path) : term.value));
  if (values.length === 1) return values[0];
  return values.some((value) => value == null) ? undefined : values.join('');
}`;

export const MAPPING_RUNTIME_PYTHON = `
def get_path_value(item, path):
    path = path[:-2] if path.endswith('[]') else path
    if isinstance(item, dict) and item.get(path) is not None:
        return item[path]
    value = item
    for part in path.replace('[', '.').replace(']', '').split('.'):
        if isinstance(value, dict):
            value = value.get(part)
        elif isinstance(value, list) and part.isdigit() and int(part) < len(value):
            value = value[int(part)]
        else:
            return None
    return value


def unwrap_path_values(item, path):
    value = get_path_value(item, path)
    return value if isinstance(value, list) else [] if value is None else [value]


def mapped_value(item, terms):
    values = [get_path_value(item, t['path']) if 'path' in t else t['value'] for t in terms]
    if len(values) == 1:
        return values[0]
    return None if None in values else ''.join(str(v) for v in values)
`;
