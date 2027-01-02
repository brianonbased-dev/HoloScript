/** The functions of a file with their first and last line, as the parser of its language found them,
 * and, for Python, who uses each. */
import * as path from 'path';
import type { CodebaseGraph } from './CodebaseGraph';

export interface CodeFunction {
  /** With the class it belongs to: `StaticFiles.lookup_path`. */
  name: string;
  /** First and last line. */
  from: number;
  to: number;
}

const FUNCTION_TYPES = new Set(['function', 'method']);

/** A line that says nothing: a comment below a Python function is parsed as part of it. */
const NOTHING = /^\s*(?:#|$)/;

export function functionsIn(
  graph: Pick<CodebaseGraph, 'getSymbolsInFile'>,
  file: string,
  lines: readonly string[]
): CodeFunction[] {
  const symbols = graph.getSymbolsInFile(file);
  return symbols.flatMap((symbol) => {
    const { type, owner, name, line: from, lineCount = 0 } = symbol;
    if (!FUNCTION_TYPES.has(type) || !lineCount) return [];
    // Names made in one statement all carry the lines of the whole statement: wrong for each.
    const shared = symbols.some(
      (other) => other !== symbol && other.line === from && other.lineCount === lineCount
    );
    if (shared && lineCount > 1) return [];
    let to = from + lineCount - 1;
    while (to > from && NOTHING.test(lines[to - 1] ?? '')) to--;
    return [{ name: owner ? `${owner}.${name}` : name, from, to }];
  });
}

// ── Who uses a function, directly or through others ───────────────────────────────────────────

/** A piece of a project that can use another: a function, a class body, a top-level value. */
export interface Part {
  file: string;
  name: string;
  kind: 'function' | 'class' | 'value' | 'module' | 'loading';
  /** The class a method belongs to. */
  of?: { name: string; methods: ReadonlyMap<string, number> };
}

/**
 * How sure a use is to happen when the code around it runs: behind a condition, after a line that
 * may have left already, in a function that is only handed over.
 */
export const IF = 0.5;
export const AFTER = 0.8;
export const LATER = 0.8;
/** A file is likely to run the code when it is at least this share as sure as the surest one. */
const LIKELY = 0.5;

/** The parts of a project's code in one language, and which uses which. */
export class Uses<P extends Part = Part> {
  protected readonly parts: P[] = [];
  /** For each part, the parts that use it. */
  protected readonly users: Map<number, number>[] = [];

  protected addPart(part: P): number {
    this.users.push(new Map());
    return this.parts.push(part) - 1;
  }

  /** `sure` from 0 to 1; of several uses by one part the surest counts. */
  protected use(target: number, user: number, sure = 1): void {
    if (target === user) return;
    const users = this.users[target];
    users.set(user, Math.max(sure, users.get(user) ?? 0));
  }

  /** The parts a name stands for, a class by its methods; empty when this code does not define it. */
  find(name: string, owner?: string, file?: string): number[] {
    const found: number[] = [];
    this.parts.forEach((part, i) => {
      if (part.kind === 'module' || part.kind === 'loading') return;
      if (file !== undefined && slashed(part.file) !== slashed(file)) return;
      const named = part.name === name && (owner === undefined || part.of?.name === owner);
      if (named || (owner === undefined && part.of?.name === name)) found.push(i);
    });
    return found;
  }

  /** Where the parts are, one line each: `src/app.py: Flask.url_for`. */
  places(parts: readonly number[]): string[] {
    const all = parts.map((one) => {
      const { file, name, of } = this.parts[one];
      return `${file}: ${of ? `${of.name}.` : ''}${name}`;
    });
    return [...new Set(all)];
  }

  /** Files that use these parts, directly or through others, the closest first. */
  filesUsing(parts: readonly number[]): string[] {
    const seen = new Set(parts);
    const files = new Set<string>();
    // A set may grow while it is walked, and gives what was added in that order.
    for (const part of seen)
      for (const user of this.users[part].keys()) {
        seen.add(user);
        files.add(this.parts[user].file);
      }
    return [...files];
  }

  /** Of `files`, those likely to run these parts: fewest doubts on the way there. */
  likely(parts: readonly number[], files: ReadonlySet<string>): string[] {
    const sure = new Map(parts.map((part) => [part, 1]));
    const reached = new Map<string, number>();
    // A part comes again when a surer way to it is found.
    for (let open = new Set(parts); open.size > 0;) {
      const next = new Set<number>();
      for (const part of open)
        for (const [user, share] of this.users[part]) {
          const value = (sure.get(part) ?? 0) * share;
          if (value <= (sure.get(user) ?? 0)) continue;
          sure.set(user, value);
          next.add(user);
          const { file } = this.parts[user];
          if (files.has(file)) reached.set(file, Math.max(value, reached.get(file) ?? 0));
        }
      open = next;
    }
    const least = LIKELY * Math.max(0, ...reached.values());
    const found = [...reached].filter(([, value]) => value >= least);
    return found.sort((a, b) => b[1] - a[1]).map(([file]) => file);
  }
}

// ── Python ───────────────────────────────────────────────────────────────────────────────────

/** Finds the file a Python import names, for imports inside the project. */
export type ModuleFinder = (fromFile: string, module: string) => string | undefined;

export const slashed = (file: string): string => file.replace(/\\/g, '/');
const folderOf = (file: string): string => path.posix.dirname(file);

/** Python names a module from the folder above its outermost package, wherever that folder is. */
export function pythonModules(files: Iterable<string>): ModuleFinder {
  const actual = new Map<string, string>();
  for (const file of files) if (/\.pyi?$/i.test(file)) actual.set(slashed(file), file);
  const named = new Map<string, string[]>();
  for (const file of actual.keys()) {
    const name = path.posix.basename(file).replace(/\.pyi?$/i, '');
    const parts = name === '__init__' ? [] : [name];
    let folder = folderOf(file);
    for (; actual.has(`${folder}/__init__.py`); folder = folderOf(folder))
      parts.unshift(path.posix.basename(folder));
    const key = parts.join('.');
    if (key) named.set(key, [...(named.get(key) ?? []), file]);
  }
  const alike = (a: string, b: string): number => {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    return i;
  };
  return (fromFile, module) => {
    const from = slashed(fromFile);
    const dots = /^\.*/.exec(module)?.[0].length ?? 0;
    if (dots === 0) {
      // Two folders may hold a module of one name, as examples do: take the closest.
      const found = named.get(module) ?? [];
      const best = found.reduce<string | undefined>(
        (a, b) => (a !== undefined && alike(a, from) >= alike(b, from) ? a : b),
        undefined
      );
      return best && actual.get(best);
    }
    let folder = folderOf(from);
    for (let i = 1; i < dots; i++) folder = folderOf(folder);
    const base = path.posix.join(folder, ...module.slice(dots).split('.'));
    return actual.get(`${base}.py`) ?? actual.get(`${base}/__init__.py`);
  };
}

export type GraphFiles = Pick<CodebaseGraph, 'getFilePaths' | 'getSymbolsInFile' | 'getImportsOf'>;

interface PythonClass {
  name: string;
  file: string;
  bases: string[];
  methods: Map<string, number>;
  /** The part that holds its own lines: settings, and what wraps its methods. */
  body: number;
}

interface PythonPart extends Part {
  lines: string[];
  of?: PythonClass;
  /** First line of a function. */
  line?: number;
}

type Meaning = { part: number } | { type: PythonClass } | { module: string };

interface PythonFile {
  lines: string[];
  defines: Map<string, Meaning>;
  /** Local name -> the file it comes from and its name there. */
  imported: Map<string, [file: string, name: string]>;
  modules: Map<string, string>;
  /** Files whose every name is imported. */
  everything: string[];
  loading: number;
}

/** Method names so common that, on an object of unknown kind, they are nearly always a list's or a file's. */
const COMMON = new Set(
  (
    'get items keys values append close open read write pop update join split strip format encode ' +
    'decode copy add remove index count sort extend insert clear setdefault startswith endswith ' +
    'replace lower upper name'
  ).split(' ')
);
const SPECIAL = /^__\w+__$/;
const blank = (text: string): string => text.replace(/[^\n]/g, ' ');
export const list = <K, V>(map: Map<K, V[]>, key: K): V[] => {
  const found = map.get(key) ?? [];
  map.set(key, found);
  return found;
};

/** Text with strings and comments emptied: what they say is not used by the program. */
const codeOnly = (text: string): string =>
  text.replace(/("""|''')[\s\S]*?\1|#[^\n]*|(["'])(?:\\.|(?!\2)[^\\\n])*\2/g, blank);

/** How sure the code at a place of a function is to run when the function does. */
function sureness(code: string): (at: number) => number {
  const starts: number[] = [];
  const values: number[] = [];
  /** The blocks around a line, by how far the line that opens them stands in. */
  const around = [{ indent: -1, value: 1, leaves: false }];
  let start = 0;
  let inFunction = false;
  for (const line of code.split('\n')) {
    starts.push(start);
    start += line.length + 1;
    const indent = line.search(/\S/);
    if (indent >= 0) {
      while (around.length > 1 && around[around.length - 1].indent >= indent)
        if (around.pop()?.leaves) around[around.length - 1].value *= AFTER;
    }
    const block = around[around.length - 1];
    values.push(block.value);
    const [, opens] = /^\s*(?:async\s+)?(if|elif|else|except|case|def)\b/.exec(line) ?? [];
    if (opens === 'def' && !inFunction) inFunction = true;
    else if (opens) {
      const value = block.value * (opens === 'def' ? LATER : IF);
      around.push({ indent, value, leaves: false });
    } else if (/^\s*(?:return|raise|continue)\b/.test(line)) block.leaves = around.length > 1;
  }
  return (at) => {
    let low = 0;
    for (let high = starts.length - 1; low < high;) {
      const middle = Math.ceil((low + high) / 2);
      if (starts[middle] <= at) low = middle;
      else high = middle - 1;
    }
    return values[low] ?? 1;
  };
}

/**
 * Who uses each function of a project's Python code.
 *
 * Read from the names in the code, not by running it: a name built while the program runs
 * (`getattr(app, method)`) is missed, and a use that only some runs reach is counted.
 */
export class PythonUses extends Uses<PythonPart> {
  private readonly files = new Map<string, PythonFile>();
  private readonly classes = new Map<string, PythonClass[]>();
  private readonly methods = new Map<string, number[]>();
  private readonly children = new Map<PythonClass, PythonClass[]>();
  private readonly known = new Map<string, Meaning | undefined>();

  static async read(
    graph: GraphFiles,
    readLines: (file: string) => Promise<readonly string[]>
  ): Promise<PythonUses> {
    const files = graph.getFilePaths().filter((file) => /\.py$/i.test(file));
    const text = new Map<string, string>();
    const next = files.values();
    const work = async (): Promise<void> => {
      for (const file of next) text.set(file, (await readLines(file)).join('\n'));
    };
    await Promise.all(Array.from({ length: 16 }, work));
    return new PythonUses(graph, files, text);
  }

  private constructor(graph: GraphFiles, files: string[], text: Map<string, string>) {
    super();
    const find = pythonModules(files);
    const codes = new Map(files.map((file) => [file, codeOnly(text.get(file) ?? '')]));
    for (const file of files) this.addFile(graph, file, codes.get(file) ?? '');
    for (const file of files) this.addImports(graph, file, codes.get(file) ?? '', find);
    for (const cls of [...this.classes.values()].flat())
      for (const parent of this.parents(cls)) list(this.children, parent).push(cls);
    this.connect();
  }

  // ── What there is ──────────────────────────────────────────────────────────

  private addFile(graph: GraphFiles, file: string, code: string): void {
    // An import names a thing without using it.
    const lines = code
      .replace(/^[ \t]*(?:from\s+[\w.]+\s+)?import\s+(?:\([^)]*\)|[^\n(]*)/gm, blank)
      .split('\n');
    const module = this.addPart({ file, name: '', kind: 'module', lines: [] });
    const loading = this.addPart({ file, name: '', kind: 'loading', lines: [] });
    const defines = new Map<string, Meaning>();
    this.files.set(file, {
      ...{ lines, defines, loading, imported: new Map(), modules: new Map(), everything: [] },
    });

    const inFunction: number[] = [];
    const inClass: PythonClass[] = [];
    const symbols = graph
      .getSymbolsInFile(file)
      .map((symbol) => ({ ...symbol, end: symbol.line + (symbol.lineCount ?? 1) - 1 }))
      .sort((a, b) => a.line - b.line || b.end - a.end);
    const starts = new Map<number, string>();
    for (const { type, name, owner, line, end } of symbols) {
      if (type === 'class') {
        const head = lines.slice(line - 1, line + 12).join('\n');
        const bases = /class\s+\w+\s*\(([\s\S]*?)\)\s*:/.exec(head)?.[1] ?? '';
        const body = this.addPart({ file, name, kind: 'class', lines: [] });
        const cls: PythonClass = {
          ...{ name, file, body, methods: new Map() },
          bases: [...bases.matchAll(/(?:^|,)\s*(?:\w+\.)*(\w+)\s*(?=[[,]|$)/g)].map((m) => m[1]),
        };
        defines.set(name, { type: cls });
        list(this.classes, name).push(cls);
        starts.set(line, name);
        for (let at = line; at <= end; at++) inClass[at] = cls;
      } else if (type === 'function' || type === 'method') {
        // A function inside another is part of the outer one.
        if (inFunction[line] !== undefined) continue;
        const meaning = owner ? defines.get(owner) : undefined;
        const of = meaning && 'type' in meaning ? meaning.type : undefined;
        const part = this.addPart({ file, name, kind: 'function', lines: [], line, of });
        // Written more than once (for its types, or in `if` and `else`), a name may mean each.
        const other = owner ? of?.methods.get(name) : defines.get(name);
        const first = typeof other === 'object' && 'part' in other ? other.part : other;
        if (typeof first === 'number') this.use(part, first);
        else if (owner) of?.methods.set(name, part);
        else if (first === undefined) defines.set(name, { part });
        if (owner) list(this.methods, name).push(part);
        for (let at = line; at <= end; at++) inFunction[at] = part;
      }
    }

    let value: number | undefined;
    lines.forEach((text, i) => {
      const at = i + 1;
      const holder = inFunction[at] ?? inClass[at]?.body;
      if (holder !== undefined) {
        value = undefined;
        const own = inFunction[at] === undefined && starts.has(at);
        this.parts[holder].lines.push(own ? text.replace(/class\s+\w+/, blank) : text);
        return;
      }
      const [, name, rest] = /^([A-Za-z_]\w*)(\s*(?::[^=]+)?=(?!=).*)/.exec(text) ?? [];
      if (name && !defines.has(name)) {
        value = this.addPart({ file, name, kind: 'value', lines: [] });
        defines.set(name, { part: value });
        this.parts[value].lines.push(blank(name) + rest);
        return;
      }
      if (/^[^\s)\]}]/.test(text)) value = undefined;
      this.parts[value ?? module].lines.push(text);
    });
  }

  private addImports(graph: GraphFiles, file: string, code: string, find: ModuleFinder): void {
    const own = this.files.get(file);
    if (!own) return;
    const lines = code.split('\n');
    // Code that runs while a file loads runs for every file that loads it.
    const loads = (target: string): void => {
      const loaded = this.files.get(target);
      if (loaded) this.use(loaded.loading, own.loading);
    };
    for (const { toModule, namedImports, isWildcard, line } of graph.getImportsOf(file)) {
      const target = find(file, toModule);
      const text = lines[line - 1] ?? '';
      if (target) loads(target);
      for (const one of namedImports ?? []) {
        const [name, told] = one.split(/\s+as\s+/);
        const sub = find(file, toModule.endsWith('.') ? toModule + name : `${toModule}.${name}`);
        const alias = told ?? new RegExp(`\\b${name}\\s+as\\s+(\\w+)`).exec(text)?.[1] ?? name;
        if (sub) {
          own.modules.set(alias, sub);
          loads(sub);
        } else if (target) own.imported.set(alias, [target, name]);
      }
      if (namedImports?.length || !target) continue;
      if (isWildcard) {
        own.everything.push(target);
        continue;
      }
      const alias = /\s+as\s+(\w+)/.exec(text)?.[1];
      own.modules.set(alias ?? toModule, target);
      // `import a.b` gives the name `a`.
      const top = alias ? undefined : find(file, toModule.split('.')[0]);
      if (top) own.modules.set(toModule.split('.')[0], top);
    }
  }

  // ── What a name means ──────────────────────────────────────────────────────

  private meaning(file: string, name: string): Meaning | undefined {
    const key = `${file}\n${name}`;
    if (this.known.has(key)) return this.known.get(key);
    this.known.set(key, undefined); // Files that import each other in a circle end here.
    const own = this.files.get(file);
    const from = own?.imported.get(name);
    const module = own?.modules.get(name);
    let found =
      own?.defines.get(name) ??
      (from ? this.meaning(from[0], from[1]) : module ? { module } : undefined);
    if (!found && !from)
      for (const other of own?.everything ?? []) found ??= this.meaning(other, name);
    this.known.set(key, found);
    return found;
  }

  private classNamed(file: string, name: string | undefined): PythonClass | undefined {
    const found = name ? this.meaning(file, name) : undefined;
    return found && 'type' in found ? found.type : undefined;
  }

  private parents(cls: PythonClass): PythonClass[] {
    return cls.bases.flatMap((base) => {
      const known = this.classNamed(cls.file, base);
      return known ? [known] : (this.classes.get(base) ?? []);
    });
  }

  private readonly lines = {
    up: new Map<PythonClass, Set<PythonClass>>(),
    down: new Map<PythonClass, Set<PythonClass>>(),
  };

  /** The class and all it is built on. */
  private ancestors(cls: PythonClass): Set<PythonClass> {
    const before = this.lines.up.get(cls);
    if (before) return before;
    const seen = new Set([cls]);
    for (const one of seen) for (const parent of this.parents(one)) seen.add(parent);
    this.lines.up.set(cls, seen);
    return seen;
  }

  /** All built on the class: a call on it may land in any of them. */
  private below(cls: PythonClass): Set<PythonClass> {
    const before = this.lines.down.get(cls);
    if (before) return before;
    const below = new Set([cls]);
    for (const one of below) for (const child of this.children.get(one) ?? []) below.add(child);
    below.delete(cls);
    this.lines.down.set(cls, below);
    return below;
  }

  // ── Who uses what ──────────────────────────────────────────────────────────

  /** Python itself calls `__init__`, `__enter__` and the like when an object is used. */
  private useClass(cls: PythonClass, user: number, sure: number): void {
    for (const one of this.ancestors(cls))
      for (const [name, part] of one.methods) if (SPECIAL.test(name)) this.use(part, user, sure);
  }

  /** What kind of object each local name holds, where the code says so. */
  private typesIn(file: string, code: string): Map<string, PythonClass> {
    const types = new Map<string, PythonClass>();
    const add = (name: string, type: string): void => {
      const cls = this.classNamed(file, type);
      if (cls) types.set(name, cls);
    };
    for (const m of code.matchAll(/\b(\w+)\s*:\s*(?:\w+\.)?([A-Z_]\w*)/g)) add(m[1], m[2]);
    for (const m of code.matchAll(/\b(\w+)\s*(?::[^=\n]*)?=\s*(?:\w+\.)?([A-Z_]\w*)\(/g))
      add(m[1], m[2]);
    for (const m of code.matchAll(/\bwith\b[^\n]*?\b([A-Z_]\w*)\([^\n]*\)\s+as\s+(\w+)/g))
      add(m[2], m[1]);
    return types;
  }

  private connect(): void {
    const codes = this.parts.map((part) => part.lines.join('\n'));
    const types = this.parts.map((part, i) => this.typesIn(part.file, codes[i]));
    const { attributes, gives } = this.typesKept(codes, types);
    const fixtures = this.fixtures();
    this.parts.forEach((part, i) => {
      if (part.kind === 'loading') return;
      const own = new Set<string>();
      if (part.kind === 'function') {
        const head = /def\s+\w+\s*\(([\s\S]*?)\)\s*(?:->|:)/.exec(codes[i])?.[1] ?? '';
        for (const m of head.matchAll(/(?:^|,)\s*\*{0,2}(\w+)/g)) own.add(m[1]);
        // pytest hands a test what the function of that name makes.
        for (const name of own)
          for (const fixture of fixtures.get(name) ?? []) {
            if (!this.reaches(fixture, part.file)) continue;
            this.use(fixture, i);
            const type = gives.get(fixture);
            if (type && !types[i].has(name)) types[i].set(name, type);
          }
        const set = /^\s+(\w+)\s*(?::[^=\n]+)?=(?!=)|\bfor\s+(\w+)\s+in\b|\bas\s+(\w+)\s*:/gm;
        for (const m of codes[i].matchAll(set)) own.add(m[1] ?? m[2] ?? m[3]);
      }
      this.connectPart(i, codes[i], own, types[i], attributes);
    });
    this.connectUnnamed(codes);
  }

  private connectPart(
    i: number,
    code: string,
    own: Set<string>,
    types: Map<string, PythonClass>,
    attributes: Map<PythonClass, Map<string, PythonClass>>
  ): void {
    const { file, of, kind } = this.parts[i];
    const here = this.files.get(file);
    if (!here) return;
    // Naming a class to check or describe a value runs none of its code.
    const idle: [number, number][] = [];
    const checks =
      /\b(?:isinstance|issubclass)\s*\([^()]*(?:\([^()]*\))?[^()]*\)|\bexcept\b[^:\n]*:|->[^:\n]*:|(?<=[(,]\s*|^\s*)\w+\s*:\s*[^=,()\n]+(?=[=,)\n])/gm;
    for (const m of code.matchAll(checks)) idle.push([m.index, m.index + m[0].length]);
    let check = 0;

    const sure = kind === 'function' ? sureness(code) : undefined;
    for (const m of code.matchAll(/(?:([\w\])]+)\s*\.\s*)?\b([A-Za-z_]\w*)\b(?!\s*=[^=])/g)) {
      const [all, holder, name] = m;
      const end = m.index + all.length;
      const inside = code[m.index - 1] === '.';
      const runsHere = sure?.(end - 1) ?? 1;
      const module = holder && !inside ? here.modules.get(holder) : undefined;
      if (module || (holder === undefined && !inside)) {
        if (!module && own.has(name)) continue;
        const found = this.meaning(module ?? file, name);
        if (!found || 'module' in found) continue;
        while (check < idle.length && idle[check][1] <= m.index) check++;
        const wraps = /@\s*(?:\w+\.)*$/.test(code.slice(Math.max(0, m.index - 30), m.index));
        const runs = kind !== 'function' && (wraps || /^\s*\(/.test(code.slice(end, end + 9)));
        const users = runs ? [i, here.loading] : [i];
        if ('part' in found) for (const user of users) this.use(found.part, user, runsHere);
        else if (!(check < idle.length && idle[check][0] <= m.index))
          for (const user of users) this.useClass(found.type, user, runsHere);
        continue;
      }

      // `TABLE.copy()` uses the table, and with it all it holds.
      const held =
        holder && !inside && !own.has(holder) && /^[A-Za-z_]/.test(holder)
          ? this.meaning(file, holder)
          : undefined;
      if (held && 'part' in held) {
        const users = kind === 'function' ? [i] : [i, here.loading];
        for (const user of users) this.use(held.part, user, runsHere);
      }
      const methods = this.methods.get(name);
      if (!methods) continue;
      const among = (family: Set<PythonClass>): number[] =>
        methods.filter((one) => {
          const cls = this.parts[one].of;
          return cls !== undefined && family.has(cls);
        });
      const before = code.slice(Math.max(0, m.index - 8), end - name.length);
      if (/super\(\)\s*\.\s*$/.test(before)) {
        if (!of) continue;
        const above = new Set(this.ancestors(of));
        above.delete(of);
        for (const one of among(above)) this.use(one, i, runsHere);
        continue;
      }
      let type: PythonClass | undefined;
      if (holder && !inside) {
        const named = held && 'type' in held ? held.type : undefined;
        type = holder === 'self' || holder === 'cls' ? of : (types.get(holder) ?? named);
      } else if (holder && of && /\bself\.$/.test(code.slice(Math.max(0, m.index - 6), m.index))) {
        for (const one of this.ancestors(of)) type ??= attributes.get(one)?.get(holder);
      }
      if (type) {
        const meant = [...this.ancestors(type)].find((one) => one.methods.has(name));
        const own = meant?.methods.get(name);
        if (own !== undefined) this.use(own, i, runsHere);
        const kin = among(this.below(type));
        for (const one of kin) this.use(one, i, runsHere / (kin.length + 1));
        if (own !== undefined || kin.length > 0 || type !== of) continue;
      }
      if (!SPECIAL.test(name) && !COMMON.has(name))
        for (const one of methods) this.use(one, i, runsHere / methods.length);
    }
  }

  /** What kind of object an attribute holds, and a function gives back. */
  private typesKept(
    codes: string[],
    types: Map<string, PythonClass>[]
  ): {
    attributes: Map<PythonClass, Map<string, PythonClass>>;
    gives: Map<number, PythonClass>;
  } {
    const attributes = new Map<PythonClass, Map<string, PythonClass>>();
    const gives = new Map<number, PythonClass>();
    this.parts.forEach(({ file, of, kind }, i) => {
      if (kind !== 'function') return;
      if (of) {
        const kept = attributes.get(of) ?? new Map<string, PythonClass>();
        attributes.set(of, kept);
        for (const m of codes[i].matchAll(/\bself\.(\w+)\s*(?::[^=\n]*)?=\s*(\w+)\s*$/gm)) {
          const type = types[i].get(m[2]);
          if (type) kept.set(m[1], type);
        }
        const made = /\bself\.(\w+)\s*(?::\s*(\w+)[^=\n]*)?(?:=\s*(?:\w+\.)?([A-Z_]\w*)\()?/g;
        for (const m of codes[i].matchAll(made)) {
          const type = this.classNamed(file, m[2] ?? m[3]);
          if (type) kept.set(m[1], type);
        }
      }
      let type = this.classNamed(file, /->\s*(?:\w+\.)?(\w+)\s*:/.exec(codes[i])?.[1]);
      const back = /\b(?:return|yield)\s+(?:(\w+)\s*$|(?:\w+\.)?([A-Z]\w*)\()/gm;
      for (const m of codes[i].matchAll(back))
        type ??= types[i].get(m[1]) ?? this.classNamed(file, m[2]);
      if (type) gives.set(i, type);
    });
    return { attributes, gives };
  }

  private fixtures(): Map<string, number[]> {
    const found = new Map<string, number[]>();
    this.parts.forEach(({ file, name, line }, i) => {
      if (line === undefined) return;
      const lines = this.files.get(file)?.lines ?? [];
      for (let at = line - 2; at >= 0 && /^\s*[@)]/.test(lines[at]); at--)
        if (/@(?:pytest\.)?fixture\b/.test(lines[at])) list(found, name).push(i);
    });
    return found;
  }

  /** A fixture serves its own file, and one in conftest.py all files below its folder. */
  private reaches(fixture: number, file: string): boolean {
    const from = slashed(this.parts[fixture].file);
    if (from === slashed(file)) return true;
    if (path.posix.basename(from) !== 'conftest.py') return false;
    const folder = folderOf(from);
    return folder === '.' || slashed(file).startsWith(`${folder}/`);
  }

  /**
   * A method that only its own class names, or nobody, is called from outside the project (a
   * framework calls `get_source`): whoever uses the class may run it. So is the class body.
   */
  private connectUnnamed(codes: string[]): void {
    const touched = new Map<PythonClass, Set<number>>();
    this.parts.forEach((part, i) => {
      for (const word of new Set(codes[i].match(/\b[A-Za-z_]\w*\b/g) ?? [])) {
        const cls = this.classNamed(part.file, word);
        if (!cls) continue;
        for (const one of this.ancestors(cls)) {
          const users = touched.get(one) ?? new Set<number>();
          touched.set(one, users.add(i));
          this.use(one.body, i);
        }
      }
    });
    const staysInside = (start: number): boolean => {
      const { of } = this.parts[start];
      const seen = new Set([start]);
      for (const one of seen)
        for (const user of this.users[one].keys()) {
          const { kind, of: cls } = this.parts[user];
          if (kind !== 'module' && kind !== 'class' && cls !== of) return false;
          seen.add(user);
        }
      return true;
    };
    this.parts.forEach(({ of }, i) => {
      if (of && staysInside(i)) for (const user of touched.get(of) ?? []) this.use(i, user);
    });
  }
}
