/**
 * What `where:` of a filter and `when` of a route may say, and which records go to which sink.
 *
 * A condition is read here and never run as code, for a pipeline may come from someone else. The
 * module that is made gets it as data, and answers it the same way in Node and in Python.
 */
import type { Pipeline, PipelineSink } from './PipelineParser';

/** A list of parts is `["||", …]`, `["&&", …]`, `["!", part]` or `["<", left, right]`. */
export type PipelineCondition =
  { path: string } | { value: string | number | boolean | null } | [string, ...PipelineCondition[]];

const TOKEN =
  /\s*(?:(\|\||&&|[=!]==?|[<>]=?|!|\(|\))|(-?\d+(?:\.\d+)?)(?![\w.])|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|([A-Za-z_]\w*(?:\[\d+\])*(?:\.[A-Za-z_]\w*(?:\[\d+\])*)*))/y;
const COMPARES = /^(?:[=!]==?|[<>]=?)$/;
const WORDS = new Map([
  ['true', true],
  ['false', false],
  ['null', null],
  ['undefined', null],
]);
const MOST_DEEP = 50;

/** The condition as parts, or undefined if it is not one that is read. */
export function readCondition(text: string): PipelineCondition | undefined {
  const tokens: (string | PipelineCondition)[] = [];
  const source = text.trim();
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const found = TOKEN.exec(source);
    if (!found) return undefined;
    const [, mark, number, quoted, name] = found;
    if (mark) tokens.push(mark);
    else if (number) tokens.push({ value: Number(number) });
    else if (quoted) tokens.push({ value: quoted.slice(1, -1).replace(/\\(.)/g, '$1') });
    else tokens.push(WORDS.has(name) ? { value: WORDS.get(name) ?? null } : { path: name });
  }

  let at = 0;
  let deep = 0;
  const either = (mark: '||' | '&&', next: () => PipelineCondition | undefined) => () => {
    const parts: PipelineCondition[] = [];
    do {
      const part = next();
      if (!part) return undefined;
      parts.push(part);
    } while (tokens[at] === mark && ++at);
    return parts.length === 1 ? parts[0] : ([mark, ...parts] as PipelineCondition);
  };
  const one = (): PipelineCondition | undefined => {
    if (++deep > MOST_DEEP) return undefined;
    const token = tokens[at++];
    let part: PipelineCondition | undefined;
    if (token === '!') {
      const inner = one();
      part = inner && ['!', inner];
    } else if (token === '(') {
      part = any();
      if (tokens[at++] !== ')') return undefined;
    } else if (typeof token === 'object') part = token;
    deep--;
    return part;
  };
  const compared = (): PipelineCondition | undefined => {
    const left = one();
    const mark = tokens[at];
    if (!left || typeof mark !== 'string' || !COMPARES.test(mark)) return left;
    at++;
    const right = one();
    return right && [mark.replace('===', '==').replace('!==', '!='), left, right];
  };
  const any: () => PipelineCondition | undefined = either('||', either('&&', compared));

  const condition = any();
  return at === tokens.length ? condition : undefined;
}

/** Why a condition is not read, for the person who wrote it. */
export const unreadCondition = (text: string): string =>
  `The condition "${text}" is not read. It may compare names, numbers and texts with ` +
  `== != < <= > >=, and join them with && || ! and ( ).`;

function parts(text: string): string {
  const condition = readCondition(text);
  if (!condition) throw new Error(unreadCondition(text));
  return JSON.stringify(condition);
}

/** `holds(…)` of the module that is made. */
export const holdsJs = (record: string, text: string): string => `holds(${record}, ${parts(text)})`;
export const holdsPython = (record: string, text: string): string =>
  `holds(${record}, json.loads(${JSON.stringify(parts(text))}))`;

const routes = (pipeline: Pipeline) =>
  pipeline.branches.map((branch) => ({
    name: branch.name,
    routes: [
      ...branch.routes.filter(({ condition }) => condition !== 'default'),
      ...branch.routes.filter(({ condition }) => condition === 'default').slice(0, 1),
    ].map(({ condition, sinkName }) => ({
      to: sinkName,
      when: condition === 'default' ? { value: true } : (JSON.parse(parts(condition)) as unknown),
    })),
  }));

const isRouted = (sink: PipelineSink, pipeline: Pipeline): boolean =>
  pipeline.branches.some((branch) => branch.routes.some((route) => route.sinkName === sink.name));

/** A file that is written anew is emptied, or the records of the last run would stay in it. */
const isWrittenAnew = (sink: PipelineSink): boolean => sink.type === 'filesystem' && !sink.append;

export const routingJs = (pipeline: Pipeline, records: string): string =>
  pipeline.branches.length
    ? `const routed = routeRecords(${records}, ${JSON.stringify(routes(pipeline))});`
    : '';

export const routingPython = (pipeline: Pipeline): string =>
  pipeline.branches.length
    ? `routed = route_records(data, json.loads(${JSON.stringify(JSON.stringify(routes(pipeline)))}))`
    : '';

/** The code of a sink, with the records that a branch sends it as \`records\`. */
export function sinkRecordsJs(
  sink: PipelineSink,
  pipeline: Pipeline,
  records: string,
  code: string
): string {
  if (!isRouted(sink, pipeline)) return code;
  const name = JSON.stringify(sink.name);
  return `${isWrittenAnew(sink) ? '' : `if (routed.has(${name})) `}{
  const ${records} = routed.get(${name}) ?? [];
${code.replace(/^(?=.)/gm, '  ')}
}`;
}

/** The records of a sink, and whether it is asked to do anything at all. */
export function sinkRecordsPython(
  sink: PipelineSink,
  pipeline: Pipeline
): { records: string; when: string } {
  if (!isRouted(sink, pipeline)) return { records: 'data', when: '' };
  const name = JSON.stringify(sink.name);
  return {
    records: `routed.get(${name}, [])`,
    when: isWrittenAnew(sink) ? '' : `if ${name} in routed: `,
  };
}

/** Needs `getPathValue`. */
export const CONDITION_RUNTIME_JS = `
function holds(record, condition) {
  const number = (value) =>
    typeof value === 'number' ? value
      : typeof value === 'string' && /^\\s*-?\\d+(\\.\\d+)?\\s*$/.test(value) ? Number(value) : null;
  const valueOf = (part) => {
    if (Array.isArray(part)) return answer(part);
    if (!('path' in part)) return part.value;
    const value = getPathValue(record, part.path);
    if (value !== undefined || !part.path.endsWith('.length')) return value;
    const text = getPathValue(record, part.path.slice(0, -'.length'.length));
    return typeof text === 'string' ? text.length : undefined;
  };
  const same = (a, b) => {
    if (a == null || b == null) return a == null && b == null;
    if (typeof a === 'object' || typeof b === 'object') return false;
    if (typeof a === typeof b) return a === b;
    return number(a) !== null && number(a) === number(b);
  };
  const less = (a, b, orSame) => {
    if (typeof a !== 'string' || typeof b !== 'string') [a, b] = [number(a), number(b)];
    if (a === null || b === null) return false;
    return a < b || (orSame && a === b);
  };
  const isTrue = (part) => {
    const value = valueOf(part);
    return value != null && value !== false && value !== 0 && value !== '';
  };
  const answer = ([mark, ...parts]) => {
    if (mark === '||') return parts.some(isTrue);
    if (mark === '&&') return parts.every(isTrue);
    if (mark === '!') return !isTrue(parts[0]);
    const [a, b] = parts.map(valueOf);
    if (mark === '==') return same(a, b);
    if (mark === '!=') return !same(a, b);
    return mark[0] === '<' ? less(a, b, mark === '<=') : less(b, a, mark === '>=');
  };
  return isTrue(condition);
}`;

export const ROUTE_RUNTIME_JS = `
// Each record goes to the first route of a branch that fits. The records of a sink, by its name.
function routeRecords(records, branches) {
  const to = new Map();
  for (const { name, routes } of branches) {
    let lost = 0;
    for (const record of records) {
      const route = routes.find(({ when }) => holds(record, when));
      if (!route) lost++;
      else to.set(route.to, (to.get(route.to) ?? new Set()).add(record));
    }
    if (lost > 0)
      console.error('[' + name + '] ' + lost + ' of ' + records.length + ' records fit no route, and go to no sink of it');
  }
  return new Map([...to].map(([sink, sent]) => [sink, records.filter((record) => sent.has(record))]));
}`;

export const CONDITION_RUNTIME_PYTHON = `
def holds(record, condition):
    def number(value):
        if isinstance(value, bool):
            return None
        if isinstance(value, str):
            return float(value) if re.fullmatch(r'\\s*-?[0-9]+(\\.[0-9]+)?\\s*', value) else None
        return value if isinstance(value, (int, float)) else None

    def value_of(part):
        if isinstance(part, list):
            return answer(part)
        if 'path' not in part:
            return part['value']
        value = get_path_value(record, part['path'])
        if value is not None or not part['path'].endswith('.length'):
            return value
        inner = get_path_value(record, part['path'][:-len('.length')])
        return len(inner) if isinstance(inner, (str, list)) else None

    def same(a, b):
        if a is None or b is None:
            return a is None and b is None
        if isinstance(a, (dict, list)) or isinstance(b, (dict, list)):
            return False
        if isinstance(a, bool) or isinstance(b, bool):
            return isinstance(a, bool) and isinstance(b, bool) and a == b
        if isinstance(a, str) and isinstance(b, str):
            return a == b
        return number(a) is not None and number(a) == number(b)

    def less(a, b, or_same):
        if not (isinstance(a, str) and isinstance(b, str)):
            a, b = number(a), number(b)
        if a is None or b is None:
            return False
        return a < b or (or_same and a == b)

    def is_true(part):
        value = value_of(part)
        return isinstance(value, (dict, list)) or bool(value)

    def answer(said):
        mark, parts = said[0], said[1:]
        if mark == '||':
            return any(is_true(part) for part in parts)
        if mark == '&&':
            return all(is_true(part) for part in parts)
        if mark == '!':
            return not is_true(parts[0])
        a, b = (value_of(part) for part in parts)
        if mark == '==':
            return same(a, b)
        if mark == '!=':
            return not same(a, b)
        return less(a, b, mark == '<=') if mark[0] == '<' else less(b, a, mark == '>=')

    return is_true(condition)


def route_records(records, branches):
    """Each record goes to the first route of a branch that fits. The records of a sink, by its name."""
    to = {}
    for branch in branches:
        lost = 0
        for at, record in enumerate(records):
            route = next((r for r in branch['routes'] if holds(record, r['when'])), None)
            if route is None:
                lost += 1
            else:
                to.setdefault(route['to'], set()).add(at)
        if lost:
            print(f"[{branch['name']}] {lost} of {len(records)} records fit no route, and go to no sink of it", file=sys.stderr)
    return {sink: [records[at] for at in sorted(sent)] for sink, sent in to.items()}
`;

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
