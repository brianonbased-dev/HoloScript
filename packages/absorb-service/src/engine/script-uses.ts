/**
 * Who uses each function of a project's JavaScript and TypeScript.
 *
 * The TypeScript compiler says what a name in the code stands for. Where it cannot know, because
 * a value comes from a package that is not read or has no type, every method of that name counts.
 * Nothing is run, and no code of the project is loaded.
 */
import * as path from 'path';
import type * as TypeScript from 'typescript';
import { AFTER, IF, LATER, type GraphFiles, list, slashed, Uses } from './functions';

type Node = TypeScript.Node;
type FunctionNode = TypeScript.FunctionExpression | TypeScript.ArrowFunction;
type ReadLines = (file: string) => Promise<readonly string[]>;

/** A class, or an object written out with functions in it. */
interface Holder {
  name: string;
  methods: Map<string, number>;
  /** The part that holds what runs when it is made or loaded. */
  body: number;
  parents: Holder[];
  children: Holder[];
}

interface ScriptFile {
  source: TypeScript.SourceFile;
  module: number;
  loading: number;
}

const SCRIPT = /\.[cm]?[jt]sx?$/i;
const TYPES_ONLY = /\.d\.[cm]?ts$/i;
const ENDINGS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.d.ts'];
/** Files read between two moments in which other questions get their turn. */
const AT_ONCE = 20;
/** Every file is held in memory at once. Measured: 324 files 4 s, 12,656 files 88 s and 5.8 GB. */
const MOST_FILES = 2_000;

export class ScriptUses extends Uses {
  /** What the code names, by where it is declared. */
  private readonly partOf = new Map<Node, number>();
  private readonly holderOf = new Map<Node, Holder>();
  private readonly named = new Map<string, number[]>();
  private readonly touched = new Map<Holder, Set<number>>();
  private readonly files = new Map<string, ScriptFile>();
  private typeChecker?: TypeScript.TypeChecker;

  private constructor(private readonly ts: typeof TypeScript) {
    super();
  }

  /** Knows the types while the code is read, and only then. */
  private get checker(): TypeScript.TypeChecker {
    if (!this.typeChecker) throw new Error('The code of this project has been read already');
    return this.typeChecker;
  }

  /** The number of files with such code, when it is more than are read. */
  static tooMany(graph: GraphFiles): number | undefined {
    const count = graph.getFilePaths().filter((file) => SCRIPT.test(file)).length;
    return count > MOST_FILES ? count : undefined;
  }

  /** Nothing when the project has no such code, or too much of it. */
  static async read(graph: GraphFiles, readLines: ReadLines): Promise<ScriptUses | undefined> {
    const names = new Map<string, string>();
    for (const file of graph.getFilePaths()) if (SCRIPT.test(file)) names.set(rooted(file), file);
    if (names.size === 0 || names.size > MOST_FILES) return undefined;
    const loaded = await import('typescript');
    const ts = (loaded as { default?: typeof TypeScript }).default ?? loaded;
    const text = await readAll([...names], readLines);
    const settings = await readSettings(ts, names, readLines);
    const uses = new ScriptUses(ts);
    await uses.connect(names, text, moduleFinder(new Set(names.keys()), settings));
    return uses;
  }

  private async connect(
    names: Map<string, string>,
    text: Map<string, string>,
    find: (from: string, module: string) => string | undefined
  ): Promise<void> {
    const { ts } = this;
    const libraries = path.dirname(ts.getDefaultLibFilePath({}));
    const options: TypeScript.CompilerOptions = {
      ...{ allowJs: true, noEmit: true, skipLibCheck: true, types: [], noLib: false },
      target: ts.ScriptTarget.ESNext,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      jsx: ts.JsxEmit.Preserve,
    };
    const program = ts.createProgram([...names.keys()], options, {
      getSourceFile: (name, target) => {
        const inLibrary = path.dirname(path.resolve(name)) === path.resolve(libraries);
        const code = text.get(name) ?? (inLibrary ? ts.sys.readFile(name) : undefined);
        return code === undefined ? undefined : ts.createSourceFile(name, code, target, true);
      },
      getDefaultLibFileName: (used) => path.join(libraries, ts.getDefaultLibFileName(used)),
      fileExists: (name) => text.has(name),
      readFile: (name) => text.get(name),
      writeFile: () => undefined,
      getCurrentDirectory: () => '/',
      getCanonicalFileName: (name) => name,
      useCaseSensitiveFileNames: () => true,
      getNewLine: () => '\n',
      resolveModuleNameLiterals: (modules, from) =>
        modules.map(({ text: module }) => {
          const name = find(from, module);
          const extension = name && ENDINGS.filter((ending) => name.endsWith(ending)).pop();
          return {
            resolvedModule: name
              ? { resolvedFileName: name, extension: extension ?? '.ts' }
              : undefined,
          };
        }),
    });
    this.typeChecker = program.getTypeChecker();

    for (const [name, file] of names) {
      const source = program.getSourceFile(name);
      if (!source || TYPES_ONLY.test(name)) continue;
      const module = this.addPart({ file, name: '', kind: 'module' });
      const loading = this.addPart({ file, name: '', kind: 'loading' });
      this.files.set(name, { source, module, loading });
      this.addParts(source, file);
    }
    for (const holder of this.holderOf.entries()) this.addParents(...holder);
    let read = 0;
    for (const [name, own] of this.files) {
      if (++read % AT_ONCE === 0) await new Promise((resolve) => setImmediate(resolve));
      this.walk(own.source, own.module, true, own, (module) => find(name, module));
    }
    this.connectUnnamed();
    // The answers need only the parts: let go of the code and what the compiler knows of it.
    this.typeChecker = undefined;
    for (const map of [this.partOf, this.holderOf, this.named, this.touched, this.files])
      map.clear();
  }

  // ── What there is ──────────────────────────────────────────────────────────

  /** Functions, classes and values at the top of a file; what is inside a function is part of it. */
  private addParts(node: Node, file: string): void {
    const { ts } = this;
    const add = (name: string, line: Node, declared: Node[], of?: Holder): number => {
      const part = this.addPart({ file, name, kind: 'function', of });
      for (const one of declared) this.partOf.set(one, part);
      of?.methods.set(name, part);
      if (of || ts.isBinaryExpression(line)) list(this.named, name).push(part);
      return part;
    };
    const visit = (one: Node): void => {
      if (ts.isFunctionDeclaration(one)) {
        if (one.body) add(one.name?.text ?? 'default', one, [one]);
      } else if (ts.isClassLike(one)) {
        const { parent } = one;
        const name = one.name ?? (ts.isVariableDeclaration(parent) ? parent.name : undefined);
        const holder = this.addHolder(name?.getText() ?? 'default', file, one);
        if (ts.isVariableDeclaration(parent)) this.holderOf.set(parent, holder);
        for (const member of one.members) {
          const value = ts.isPropertyDeclaration(member) ? member.initializer : undefined;
          if (ts.isConstructorDeclaration(member)) {
            if (member.body) add('constructor', member, [member], holder);
          } else if (ts.isMethodDeclaration(member) || ts.isAccessor(member)) {
            if (member.body) add(member.name.getText(), member, [member], holder);
          } else if (value && this.isFunction(value) && member.name) {
            add(member.name.getText(), member, [member, value], holder);
          }
        }
      } else if (ts.isVariableDeclaration(one) && ts.isIdentifier(one.name)) {
        const { initializer: value, name } = one;
        if (value && this.isFunction(value)) add(name.text, one, [one, value]);
        else if (value && ts.isObjectLiteralExpression(value)) {
          const holder = this.addHolder(name.text, file, one);
          for (const member of value.properties) {
            const inside = ts.isPropertyAssignment(member) ? member.initializer : undefined;
            if (ts.isMethodDeclaration(member) || ts.isAccessor(member))
              add(member.name.getText(), member, [member], holder);
            else if (inside && this.isFunction(inside) && member.name)
              add(member.name.getText(), member, [member, inside], holder);
          }
        } else if (value && ts.isClassLike(value)) visit(value);
        else this.partOf.set(one, this.addPart({ file, name: name.text, kind: 'value' }));
      } else if (
        ts.isBinaryExpression(one) &&
        one.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(one.left) &&
        this.isFunction(this.assigned(one))
      ) {
        // One function may get several names: `response.set = response.header = function`.
        let first: number | undefined;
        for (let at: Node = one; ts.isBinaryExpression(at); at = at.right) {
          if (!ts.isPropertyAccessExpression(at.left)) continue;
          const part = add(at.left.name.text, at, [at, at.left]);
          first ??= part;
          this.use(first, part);
        }
        if (first !== undefined) this.partOf.set(this.assigned(one), first);
      } else if (!ts.isFunctionLike(one)) ts.forEachChild(one, visit);
    };
    visit(node);
  }

  /** What the last `=` of a chain gives. */
  private assigned(node: Node): Node {
    const { ts } = this;
    let at = node;
    while (ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.EqualsToken)
      at = at.right;
    return at;
  }

  private isFunction(node: Node): node is FunctionNode {
    return this.ts.isArrowFunction(node) || this.ts.isFunctionExpression(node);
  }

  private addHolder(name: string, file: string, node: Node): Holder {
    const body = this.addPart({ file, name, kind: 'class' });
    const holder: Holder = { name, methods: new Map(), body, parents: [], children: [] };
    this.holderOf.set(node, holder);
    return holder;
  }

  private addParents(node: Node, holder: Holder): void {
    if (!this.ts.isClassLike(node)) return;
    for (const { types } of node.heritageClauses ?? [])
      for (const { expression } of types) {
        const parent = this.meaning(expression).holder;
        if (!parent || parent === holder) continue;
        holder.parents.push(parent);
        parent.children.push(holder);
      }
  }

  // ── What a name means ──────────────────────────────────────────────────────

  private meaning(node: Node): {
    parts: number[];
    holder?: Holder;
    /** Declared in this project in a way that says only the name: an interface, a type file. */
    onlyNamed: boolean;
    found: boolean;
  } {
    const { ts, checker } = this;
    let symbol = ts.isShorthandPropertyAssignment(node.parent)
      ? checker.getShorthandAssignmentValueSymbol(node.parent)
      : checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return this.declared(symbol);
  }

  private declared(symbol: TypeScript.Symbol | undefined): ReturnType<ScriptUses['meaning']> {
    const { ts } = this;
    const parts: number[] = [];
    let holder: Holder | undefined;
    let onlyNamed = false;
    for (const one of symbol?.declarations ?? []) {
      const part = this.partOf.get(one);
      if (part !== undefined) parts.push(part);
      holder ??= this.holderOf.get(one);
      if (ts.isMethodSignature(one) || ts.isPropertySignature(one))
        onlyNamed ||= !/\/lib\.[\w.]+\.d\.ts$/.test(one.getSourceFile().fileName);
      else if (TYPES_ONLY.test(one.getSourceFile().fileName))
        onlyNamed ||= !/\/lib\.[\w.]+\.d\.ts$/.test(one.getSourceFile().fileName);
    }
    return { parts, holder, onlyNamed, found: (symbol?.declarations?.length ?? 0) > 0 };
  }

  /** Whether a value comes from outside the project: a package, or a global such as `expect`. */
  private isForeign(node: Node): boolean {
    const { ts, checker } = this;
    let root = node;
    for (;;) {
      if (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = root.expression;
      else if (ts.isNewExpression(root) || ts.isElementAccessExpression(root))
        root = root.expression;
      else if (ts.isAwaitExpression(root) || ts.isNonNullExpression(root)) root = root.expression;
      else if (ts.isParenthesizedExpression(root)) root = root.expression;
      else break;
    }
    if (!ts.isIdentifier(root)) return false;
    const symbol = checker.getSymbolAtLocation(root);
    const [one] = symbol?.declarations ?? [];
    if (!symbol || !one) return true;
    if (symbol.flags & ts.SymbolFlags.Alias)
      return !checker.getAliasedSymbol(symbol).declarations?.length;
    if (!ts.isVariableDeclaration(one) || !one.initializer) return false;
    const made = one.initializer;
    if (!ts.isCallExpression(made) || made.expression.getText() !== 'require') return false;
    return !checker.getSymbolAtLocation(made.arguments[0])?.declarations?.length;
  }

  // ── Who uses what ──────────────────────────────────────────────────────────

  private walk(
    node: Node,
    part: number,
    /**
     * Whether this runs when the file loads. A function handed over there counts as well: whoever
     * loads the file that sets up a route may ask for that route.
     */
    loads: boolean,
    own: ScriptFile,
    find: (module: string) => string | undefined
  ): void {
    const { ts } = this;
    const visit = (one: Node): void => {
      if (ts.isTypeNode(one) && !ts.isExpressionWithTypeArguments(one)) return;
      if (ts.isInterfaceDeclaration(one) || ts.isTypeAliasDeclaration(one)) return;
      if (ts.isStringLiteralLike(one)) {
        const from = one.parent;
        const names =
          ts.isImportDeclaration(from) || ts.isExportDeclaration(from)
            ? true
            : ts.isCallExpression(from) &&
              (from.expression.kind === ts.SyntaxKind.ImportKeyword ||
                from.expression.getText() === 'require');
        const target = names ? this.files.get(find(one.text) ?? '') : undefined;
        if (target) for (const user of [own.loading, part]) this.use(target.loading, user);
        return;
      }
      if (ts.isImportDeclaration(one) || ts.isExportDeclaration(one)) {
        if (one.moduleSpecifier) visit(one.moduleSpecifier);
        return;
      }
      if (this.parts[part].kind !== 'function') {
        const inner = this.partOf.get(one) ?? this.holderOf.get(one)?.body;
        if (inner !== undefined && inner !== part) {
          const runs = loads && this.parts[inner].kind !== 'function';
          this.walk(one, inner, runs, own, find);
          return;
        }
      }
      const users = loads ? [part, own.loading] : [part];
      if (ts.isIdentifier(one) || ts.isPrivateIdentifier(one)) {
        this.useName(one, users);
        return;
      }
      ts.forEachChild(one, visit);
    };
    // The node of a part leads to itself: go on with what is in it.
    if (this.partOf.get(node) === part || this.holderOf.get(node)?.body === part)
      ts.forEachChild(node, visit);
    else visit(node);
  }

  private useName(
    name: TypeScript.Identifier | TypeScript.PrivateIdentifier,
    users: number[]
  ): void {
    const { ts, checker } = this;
    const { parent } = name;
    const declares = (parent as { name?: Node }).name === name;
    let receiver: TypeScript.Expression | undefined;
    let found: ReturnType<ScriptUses['meaning']>;
    if (ts.isPropertyAccessExpression(parent) && parent.name === name) {
      receiver = parent.expression;
      found = this.meaning(name);
    } else if (ts.isBindingElement(parent) && (parent.propertyName ?? parent.name) === name) {
      // `const { send } = response` uses `send`.
      const type = checker.getTypeAtLocation(parent.parent);
      found = this.declared(checker.getPropertyOfType(type, name.text));
      if (!found.found) return;
    } else if (declares && !ts.isShorthandPropertyAssignment(parent)) return;
    else if (ts.isPropertyAssignment(parent) && parent.name === name) return;
    else found = this.meaning(name);

    const sure = this.parts[users[0]].kind === 'function' ? this.sureness(name, users[0]) : 1;
    const use = (part: number, share = 1): void => {
      for (const user of users) this.use(part, user, sure * share);
    };
    const { parts, holder, onlyNamed } = found;
    if (holder) this.useHolder(holder, users);
    for (const part of parts) {
      use(part);
      const { of } = this.parts[part];
      if (!of || receiver?.kind === ts.SyntaxKind.SuperKeyword) continue;
      // The object may be of a class built on this one, with a method of its own.
      const type = receiver && checker.getTypeAtLocation(receiver).getSymbol();
      const from = (type && this.declared(type).holder) ?? (of as Holder);
      for (const one of below(from)) {
        const other = one.methods.get(name.text);
        if (other !== undefined) use(other, 1 / below(from).size);
      }
    }
    if (parts.length > 0 || holder) return;
    if (onlyNamed || (receiver && !found.found && !this.isForeign(receiver)))
      this.named.get(name.text)?.forEach((part, _, all) => use(part, 1 / all.length));
  }

  /** How sure a place in a function is to run when the function does. */
  private sureness(place: Node, part: number): number {
    const { ts } = this;
    let value = 1;
    for (let one = place; one.parent && this.partOf.get(one) !== part; one = one.parent) {
      const { parent } = one;
      if (this.isChoice(one, parent)) value *= IF;
      else if (ts.isFunctionLike(one)) value *= LATER;
      if (!ts.isBlock(parent)) continue;
      for (const before of parent.statements) {
        if (before === one) break;
        if (ts.isIfStatement(before) && this.leaves(before.thenStatement)) value *= AFTER;
      }
    }
    return value;
  }

  /** Whether `node` runs only if the code around it chooses so. */
  private isChoice(node: Node, parent: Node): boolean {
    const { ts } = this;
    if (ts.isIfStatement(parent)) return node !== parent.expression;
    if (ts.isConditionalExpression(parent)) return node !== parent.condition;
    if (ts.isCaseClause(parent)) return node !== parent.expression;
    if (ts.isDefaultClause(parent) || ts.isCatchClause(parent)) return true;
    const { AmpersandAmpersandToken, BarBarToken, QuestionQuestionToken } = ts.SyntaxKind;
    const either: number[] = [AmpersandAmpersandToken, BarBarToken, QuestionQuestionToken];
    return (
      ts.isBinaryExpression(parent) &&
      node === parent.right &&
      either.includes(parent.operatorToken.kind)
    );
  }

  private leaves(node: Node): boolean {
    const { ts } = this;
    const last = ts.isBlock(node) ? node.statements[node.statements.length - 1] : node;
    return last !== undefined && (ts.isReturnStatement(last) || ts.isThrowStatement(last));
  }

  private useHolder(holder: Holder, users: number[]): void {
    for (const one of above(holder)) {
      const touched = this.touched.get(one) ?? new Set<number>();
      this.touched.set(one, touched);
      for (const user of users) {
        touched.add(user);
        this.use(one.body, user);
        const made = one.methods.get('constructor');
        if (made !== undefined) this.use(made, user);
      }
    }
  }

  /**
   * A method that nobody outside its class names is called in a way that cannot be read here:
   * whoever uses the class may run it.
   */
  private connectUnnamed(): void {
    const staysInside = (start: number): boolean => {
      const { of } = this.parts[start];
      const seen = new Set([start]);
      for (const one of seen)
        for (const user of this.users[one].keys()) {
          if (this.parts[user].of !== of) return false;
          seen.add(user);
        }
      return true;
    };
    const alone = this.parts.flatMap(({ of }, i) => (of && staysInside(i) ? [i] : []));
    for (const part of alone)
      for (const user of this.touched.get(this.parts[part].of as Holder) ?? [])
        this.use(part, user);
  }
}

function above(holder: Holder): Set<Holder> {
  const seen = new Set([holder]);
  for (const one of seen) for (const parent of one.parents) seen.add(parent);
  return seen;
}

function below(holder: Holder): Set<Holder> {
  const seen = new Set([holder]);
  for (const one of seen) for (const child of one.children) seen.add(child);
  return seen;
}

// ── Files and what their imports lead to ─────────────────────────────────────

const rooted = (file: string): string =>
  /^(?:[a-z]:)?\//i.test(slashed(file)) ? slashed(file) : `/${slashed(file)}`;

async function readAll(
  files: [name: string, file: string][],
  readLines: ReadLines
): Promise<Map<string, string>> {
  const text = new Map<string, string>();
  const next = files.values();
  const work = async (): Promise<void> => {
    for (const [name, file] of next) text.set(name, (await readLines(file)).join('\n'));
  };
  await Promise.all(Array.from({ length: 16 }, work));
  return text;
}

interface Package {
  folder: string;
  json: Record<string, unknown>;
}

interface Settings {
  /** Packages of the project itself. */
  packages: Package[];
  /** Short names for folders (`@/*`), by the folder they hold in. */
  aliases: Map<string, [pattern: string, targets: string[]][]>;
}

async function readSettings(
  ts: typeof TypeScript,
  names: Map<string, string>,
  readLines: ReadLines
): Promise<Settings> {
  const folders = new Map<string, string>();
  for (const [name, file] of names)
    for (let at = path.posix.dirname(name), real = path.posix.dirname(slashed(file)); ;) {
      if (folders.has(at)) break;
      folders.set(at, real);
      if (at === path.posix.dirname(at) || real === '.') break;
      at = path.posix.dirname(at);
      real = path.posix.dirname(real);
    }
  const wanted = [...folders].flatMap(([at, real]) =>
    ['package.json', 'tsconfig.json', 'jsconfig.json'].map((name): [string, string] => [
      path.posix.join(at, name),
      path.posix.join(real, name),
    ])
  );
  const settings: Settings = { packages: [], aliases: new Map() };
  for (const [name, text] of await readAll(wanted, readLines)) {
    if (!text) continue;
    const json = ts.parseConfigFileTextToJson(name, text).config as Record<string, unknown>;
    const folder = path.posix.dirname(name);
    if (name.endsWith('/package.json')) {
      if (json) settings.packages.push({ folder, json });
      continue;
    }
    const { paths, baseUrl = '.' } = (json?.compilerOptions ?? {}) as {
      paths?: Record<string, string[]>;
      baseUrl?: string;
    };
    if (!paths) continue;
    const from = path.posix.join(folder, baseUrl);
    const all = Object.entries(paths).map(([pattern, targets]): [string, string[]] => [
      pattern,
      targets.map((target) => path.posix.join(from, target)),
    ]);
    settings.aliases.set(folder, all);
  }
  return settings;
}

const BUILT = /^(?:\.\/)?(?:dist|build|lib|out)\//;

function moduleFinder(
  files: ReadonlySet<string>,
  { packages, aliases }: Settings
): (from: string, module: string) => string | undefined {
  const fileAt = (place: string): string | undefined => {
    const base = place.replace(/\/$/, ''); // `require('../')` means the folder.
    const bare = base.replace(/\.([cm]?)jsx?$/, '');
    const all = [base, ...ENDINGS.map((ending) => bare + ending)];
    all.push(...ENDINGS.map((ending) => base + ending));
    all.push(...ENDINGS.map((ending) => `${base}/index${ending}`));
    return all.find((name) => files.has(name));
  };
  const fits = (pattern: string, name: string): string | undefined => {
    const [start, end] = pattern.split('*');
    if (end === undefined) return pattern === name ? '' : undefined;
    const long = name.length >= start.length + end.length;
    return long && name.startsWith(start) && name.endsWith(end)
      ? name.slice(start.length, name.length - end.length)
      : undefined;
  };
  /** Every file a `package.json` entry names, whatever the condition. */
  const leaves = (entry: unknown): string[] =>
    typeof entry === 'string'
      ? [entry]
      : entry && typeof entry === 'object'
        ? Object.values(entry).flatMap(leaves)
        : [];
  const byFolder = new Map(packages.map((one) => [one.folder, one]));
  // An example may carry the name of the package itself: the one nearest to the top counts.
  const byName = new Map(
    [...packages]
      .sort((a, b) => b.folder.length - a.folder.length)
      .map((one) => [one.json.name, one])
  );
  const inPackage = (module: string): string | undefined => {
    const [, name = '', rest = ''] = /^(@[^/]+\/[^/]+|[^/]+)(?:\/(.+))?$/.exec(module) ?? [];
    const found = byName.get(name);
    return found && inFolder(found, rest);
  };
  /** What a package gives under a name, or as a whole. */
  const inFolder = ({ folder, json }: Package, rest: string): string | undefined => {
    const { exports } = json as { exports?: unknown };
    const wanted = rest ? `./${rest}` : '.';
    const listed: string[] = [];
    if (exports && typeof exports === 'object' && Object.keys(exports)[0]?.startsWith('.')) {
      for (const [pattern, entry] of Object.entries(exports)) {
        const star = fits(pattern, wanted);
        if (star !== undefined) listed.push(...leaves(entry).map((one) => one.replace('*', star)));
      }
    } else if (!rest) listed.push(...leaves(exports));
    if (!rest) listed.push(...leaves([json.source, json.module, json.main, json.types]));
    const sources = listed.flatMap((one) => [one, one.replace(BUILT, 'src/')]);
    const usual = ['src/', '', 'lib/'].map((start) => start + (rest || 'index'));
    const all = [...sources, ...usual].map((one) => fileAt(path.posix.join(folder, one)));
    return all.find((one) => one && !TYPES_ONLY.test(one)) ?? all.find(Boolean);
  };
  /** What is built is not in the project; what it is built from is. */
  const builtFrom = (place: string): string | undefined => {
    for (let at = path.posix.dirname(place); ; at = path.posix.dirname(at)) {
      if (byFolder.has(at)) {
        const inside = path.posix.relative(at, place);
        return BUILT.test(inside)
          ? fileAt(path.posix.join(at, inside.replace(BUILT, 'src/')))
          : undefined;
      }
      if (at === path.posix.dirname(at)) return undefined;
    }
  };
  return (from, module) => {
    if (/^\.{0,2}\/|^\.\.?$/.test(module)) {
      const place = path.posix.join(path.posix.dirname(from), module);
      const whole = byFolder.get(place.replace(/(?<=.)\/$/, ''));
      return fileAt(place) ?? (whole ? inFolder(whole, '') : builtFrom(place));
    }
    for (let at = path.posix.dirname(from); ; at = path.posix.dirname(at)) {
      for (const [pattern, targets] of aliases.get(at) ?? []) {
        const star = fits(pattern, module);
        if (star === undefined) continue;
        for (const target of targets) {
          const found = fileAt(target.replace('*', star));
          if (found) return found;
        }
      }
      if (at === path.posix.dirname(at)) return inPackage(module);
    }
  };
}
