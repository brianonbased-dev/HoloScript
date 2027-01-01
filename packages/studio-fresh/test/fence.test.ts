/**
 * The fence, part 1: the new Studio holds no way to reach workspace files or tools.
 *
 * Joseph's ruling of 2026-12-20: GitHub sign-in opens to everyone only after
 * workspace tools are fenced from outside accounts, proven fault-first. This file
 * is the new Studio's half of that proof. It fails if the package ever gains:
 *
 *   1. a server route that is not on ROUTES (or any App Router route, middleware,
 *      proxy, instrumentation hook or custom server, which can all answer requests);
 *   2. page-level server code (getServerSideProps and friends);
 *   3. a next.config rewrite or redirect, which could forward a visitor to old
 *      Studio's workspace routes without any code here;
 *   4. an import of anything outside an exact list of entry points: no file system,
 *      no programs, no git or GitHub clients, no other workspace package, no
 *      relative path that leaves the package (for example into old Studio) or that
 *      enters a folder this scan does not read (test, node_modules, .next, holo, or
 *      any name starting with a dot, at any depth: one list for both, after PF's
 *      re-check at c5f49031), and no file deep inside an allowed package (next ships a program runner and a
 *      server maker; llm-provider ships its outside-AI connections). next itself
 *      may be imported for its types only. From @holoscript/llm-provider, code may
 *      take resolveSovereignProvider and types, nothing else: its main entry also
 *      hands out loadFleetSpec, which reads any file path, and the Anthropic,
 *      OpenAI, Gemini and xAI connections ruling 2 keeps out (my own sweep after
 *      PF's re-check at c5f49031). For the 3D window (2026-12-21) three more entry
 *      points are allowed, each by the exact names Studio uses: parseHolo,
 *      SceneIRCompiler and toPlainSceneIR from @holoscript/core/compiler/scene-ir;
 *      HoloSceneIRRenderer from @holoscript/r3f-renderer/scene; Canvas from
 *      @react-three/fiber. The core root, core's parser and full compiler entries,
 *      the renderer's root, three and drei stay refused (the parser entry's parser is
 *      never set up once bundled: core's package-exports-bundled test);
 *   5. a way to load or run code that the scan cannot read: the code is parsed (with
 *      the TypeScript parser), and it may use process only as process.env, may not
 *      name eval, Function, globalThis, global, window, self, module, exports,
 *      require, Reflect, createRequire or any of the bundler's own names (all
 *      names starting __webpack_ or __non_webpack_), may not touch
 *      constructor, prototype, __proto__, mainModule, binding, dlopen and similar
 *      in any spelling (after a dot, in brackets, by destructuring, or as an object
 *      key), and must spell out every property name it uses (no names built at run
 *      time). A file that does not parse cleanly fails too. (Tightened after PF's
 *      review at 00c7d802 found a require built from fragments through
 *      process.mainModule, and again after PF's re-check at 446e499d found the same
 *      properties read by destructuring.) Also refused, from my own sweep after
 *      that re-check: Object (its helpers read properties by a name built at run
 *      time and reach the Function constructor), Proxy, arguments, a with
 *      statement, and the properties require, process, getBuiltinModule,
 *      prepareStackTrace and captureStackTrace.
 *   6. a symbolic link, which could smuggle outside files in under a safe name;
 *   7. TypeScript settings that re-point imports: paths, baseUrl or extends in
 *      tsconfig.json, or a jsconfig.json. Next follows them when it bundles, so they
 *      could point an allowed import name at a file this scan never reads. (Found in
 *      my own sweep after PF's re-check at c5f49031.) The rest of next.config is held
 *      whole by fence part 4 (test/lock.test.ts).
 *
 * The allowlist trusts @holoscript/llm-provider as the AI client. Its only file
 * read (sovereign-resolver.ts) opens a path the server owner sets in
 * HOLOSERVE_PARITY_REGISTRY, never anything a visitor sends.
 *
 * The second describe block plants each kind of opening in a copy of the
 * package and checks that the same rule catches it, so a check that quietly
 * stops working turns this file red.
 */
import { describe, expect, it } from 'vitest';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import ts from 'typescript';

const PKG = path.resolve(__dirname, '..');

/** Every server route the new Studio has. Adding one is a reviewed change to this list. */
export const ROUTES = [
  'pages/api/build.ts',
  // GitHub sign-in (next-auth), answering 404 while switched off. Added 2026-12-21.
  'pages/api/auth/[...nextauth].ts',
  // Sharing (Joseph's ruling A, 2026-12-22), switched off: a creator's own links, and the
  // public read of one shared scene. They reach the share database and nothing else.
  'pages/api/share.ts',
  'pages/api/shared.ts',
  // Sharing from the creator's own Google Drive (Joseph's ruling C, 2026-12-22), switched off:
  // reads one file anyone with the link may read, from Google's Drive address and no other.
  'pages/api/drive.ts',
];

/**
 * The only imports the new Studio's code may make, each exactly as written. A whole
 * package is never allowed: files deep inside one can do anything (next ships
 * dist/compiled/cross-spawn, which runs programs; llm-provider ships
 * adapters/anthropic, which ruling 2 keeps out).
 */
const ALLOWED_IMPORTS = [
  'react',
  // The share page's "do not list this page" tag (2026-12-22), used by lib/NoIndex.ts only.
  'next/head',
  'next-auth',
  'next-auth/jwt',
  'next-auth/providers/github',
  'next-auth/react',
  '@holoscript/llm-provider',
  // The 3D window (2026-12-21): the build route reads the AI's scene, the window draws it.
  '@holoscript/core/compiler/scene-ir',
  '@holoscript/r3f-renderer/scene',
  '@react-three/fiber',
  // The `.hs` reader (2026-12-30, Estate ruling on the living jar), used by lib/sceneFromCode.ts only.
  // It parses the pasted text on the server: no house AI, no files, no programs, no old Studio.
  '@holoscript/wasm/node',
  // The share store's database client (2026-12-22), used by lib/shareStore.ts only.
  'pg',
];
/**
 * Entry points whose code may take only the names listed (types are free). The house AI
 * client's main entry also hands out loadFleetSpec, which reads any file path it is given,
 * and the outside-AI connections ruling 2 keeps out (createAnthropicProvider,
 * AnthropicAdapter, OpenAI, Gemini, xAI), so Studio may take resolveSovereignProvider
 * from it and nothing else: no default, no namespace, no "export *", no import().
 */
const ALLOWED_NAMES: Record<string, string[]> = {
  '@holoscript/llm-provider': ['resolveSovereignProvider'],
  // The 3D window (2026-12-21). Studio takes the names it needs and no others: fiber hands
  // out its own renderer roots and event system. The scene parser and compiler come from
  // core's narrow scene-ir entry; core's full compiler entry (every compiler and exporter,
  // and @holoscript/framework's agents) stays refused, and so does core's parser entry,
  // whose parser is never set up once a bundler packs it.
  // joinScene (2026-12-30, same ruling) joins a pasted scene to its own files of actions and rules.
  '@holoscript/core/compiler/scene-ir': ['joinScene', 'parseHolo', 'SceneIRCompiler', 'toPlainSceneIR'],
  '@holoscript/wasm/node': ['compile_to_uaal', 'parse', 'validate_detailed'],
  '@holoscript/r3f-renderer/scene': ['HoloSceneIRRenderer'],
  '@react-three/fiber': ['Canvas'],
  // Only the connection pool: the address it opens is the server owner's setting, never a visitor's.
  pg: ['Pool'],
};

/** Entry points only one file may use. Every database call in Studio sits in lib/shareStore.ts. */
const ONLY_IN: Record<string, string> = {
  pg: 'lib/shareStore.ts',
  'next/head': 'lib/NoIndex.ts',
  '@holoscript/wasm/node': 'lib/sceneFromCode.ts',
};

/** Imports allowed for types only: next's own value export makes a whole Next server for any folder. */
const TYPE_ONLY_IMPORTS = ['next'];

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
/** Tooling files at the package root that Next never serves. No code may import them. */
const TOOLING_FILES = ['vitest.config.mts'];
const SKIP_DIRS = new Set(['node_modules', '.next', 'test', 'holo']);
/**
 * Names this scan does not read: the folders above and any name starting with a dot.
 * The walk skips them, and the same rule refuses any relative import whose path
 * passes through one, at any depth (PF's re-check at c5f49031 found the two lists
 * apart: an import into holo/, lib/test/, a dot-folder or lib/node_modules/ went
 * unread and unrefused).
 */
function skippedName(name: string): boolean {
  return SKIP_DIRS.has(name) || name.startsWith('.');
}
const SERVER_ENTRY_NAMES = /^(middleware|proxy|instrumentation|server)\.(ts|tsx|js|jsx|mjs|cjs)$/;
const PAGE_SERVER_CODE = /\b(getServerSideProps|getStaticProps|getStaticPaths|getInitialProps)\b/;
/** Names that reach the global object, a module loader, or turn a string into code. */
const FORBIDDEN_NAMES = new Set([
  'eval', 'Function', 'globalThis', 'global', 'window', 'self', 'module', 'exports', 'require',
  'Reflect', 'createRequire', '__non_webpack_require__', '__webpack_require__', '__webpack_modules__',
  'Object', 'Proxy', 'arguments',
]);
/** Properties that lead from ordinary values to loaders, native bindings or the Function constructor. */
const FORBIDDEN_PROPERTIES = new Set([
  'constructor', 'prototype', '__proto__', 'mainModule', 'binding', '_linkedBinding', 'dlopen',
  'caller', 'callee', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
  'require', 'process', 'getBuiltinModule', 'prepareStackTrace', 'captureStackTrace',
]);

function walk(root: string, rel = '', out: string[] = [], links: string[] = []) {
  for (const name of readdirSync(path.join(root, rel))) {
    const relPath = rel ? `${rel}/${name}` : name;
    const stat = lstatSync(path.join(root, relPath));
    if (stat.isSymbolicLink()) {
      links.push(relPath);
      continue;
    }
    if (stat.isDirectory()) {
      if (skippedName(name)) continue;
      walk(root, relPath, out, links);
    } else {
      out.push(relPath);
    }
  }
  return { files: out, links };
}

function isLiteralKey(node: ts.Node): node is ts.StringLiteral | ts.NumericLiteral | ts.NoSubstitutionTemplateLiteral {
  return ts.isStringLiteral(node) || ts.isNumericLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

/** Inside a type, a name has no run-time meaning. */
function inType(node: ts.Node): boolean {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if (ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) return true;
  }
  return false;
}

/** Is this identifier a property or attribute name rather than a reference to a variable? */
function isPropertyName(id: ts.Identifier): boolean {
  const parent = id.parent;
  return (
    (ts.isPropertyAccessExpression(parent) && parent.name === id) ||
    (ts.isPropertyAssignment(parent) && parent.name === id) ||
    (ts.isMethodDeclaration(parent) && parent.name === id) ||
    (ts.isPropertyDeclaration(parent) && parent.name === id) ||
    (ts.isPropertySignature(parent) && parent.name === id) ||
    ts.isJsxAttribute(parent) ||
    (ts.isBindingElement(parent) && parent.propertyName === id)
  );
}

/** Is this import or export used for types only (erased before the code runs)? */
function typeOnly(node: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
  if (ts.isExportDeclaration(node)) {
    if (node.isTypeOnly) return true;
    const clause = node.exportClause;
    return !!clause && ts.isNamedExports(clause) && clause.elements.length > 0 && clause.elements.every((e) => e.isTypeOnly);
  }
  const clause = node.importClause;
  if (!clause) return false;
  if (clause.isTypeOnly) return true;
  const named = clause.namedBindings;
  return (
    !clause.name && !!named && ts.isNamedImports(named) && named.elements.length > 0 && named.elements.every((e) => e.isTypeOnly)
  );
}

/**
 * The property name a node spells, wherever a name can stand for a property:
 * destructuring (which reads it), object literal keys (which read it inside a
 * destructuring assignment) and class or enum members. PF's re-check at 446e499d:
 * the scan looked only after dots and inside brackets.
 */
function propertyKeyOf(node: ts.Node): ts.PropertyName | undefined {
  if (ts.isBindingElement(node)) {
    if (!ts.isObjectBindingPattern(node.parent) || node.dotDotDotToken) return undefined;
    if (node.propertyName) return node.propertyName;
    return ts.isIdentifier(node.name) ? node.name : undefined;
  }
  if (
    ts.isPropertyAssignment(node) ||
    ts.isShorthandPropertyAssignment(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isGetAccessorDeclaration(node) ||
    ts.isSetAccessorDeclaration(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isEnumMember(node)
  ) {
    return node.name;
  }
  return undefined;
}

/** Refuses any name taken from an ALLOWED_NAMES entry that is not on its list, by the name it is exported under. */
function checkNames(node: ts.ImportDeclaration | ts.ExportDeclaration, spec: string, report: (msg: string) => void) {
  const allowed = ALLOWED_NAMES[spec];
  if (!allowed || typeOnly(node)) return;
  const list = allowed.join(', ');
  const take = (e: ts.ImportSpecifier | ts.ExportSpecifier) => {
    if (e.isTypeOnly) return;
    const name = (e.propertyName ?? e.name).text;
    if (!allowed.includes(name)) report(`takes ${name} from "${spec}" (allowed: ${list})`);
  };
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (!clause || clause.isTypeOnly) return;
    if (clause.name) report(`takes the default export of "${spec}" (allowed: ${list})`);
    const named = clause.namedBindings;
    if (named && ts.isNamespaceImport(named)) report(`takes every export of "${spec}" (allowed: ${list})`);
    else if (named) named.elements.forEach(take);
  } else {
    const clause = node.exportClause;
    if (!clause || ts.isNamespaceExport(clause)) report(`passes on every export of "${spec}" (allowed: ${list})`);
    else clause.elements.forEach(take);
  }
}

function scanCode(root: string, file: string, text: string, problems: string[]) {
  const kind = /\.(tsx|jsx)$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const parseErrors = (source as unknown as { parseDiagnostics?: unknown[] }).parseDiagnostics ?? [];
  if (parseErrors.length) problems.push(`${file}: could not be read as code`);
  const found = new Set<string>();
  const report = (msg: string) => {
    if (!found.has(msg)) {
      found.add(msg);
      problems.push(`${file}: ${msg}`);
    }
  };

  const checkKey = (key: ts.PropertyName) => {
    if (ts.isComputedPropertyName(key)) {
      if (!isLiteralKey(key.expression)) report('uses a property name built at run time');
      else if (FORBIDDEN_PROPERTIES.has(key.expression.text)) report(`reaches .${key.expression.text}`);
    } else if (FORBIDDEN_PROPERTIES.has(key.text)) {
      report(`reaches .${key.text}`);
    }
  };

  const visit = (node: ts.Node) => {
    const key = propertyKeyOf(node);
    if (key && !inType(node)) checkKey(key);
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      if (ts.isStringLiteral(node.moduleSpecifier)) {
        checkSpecifier(root, file, node.moduleSpecifier.text, problems, typeOnly(node));
        checkNames(node, node.moduleSpecifier.text, report);
      } else {
        report('import with a computed name cannot be checked');
      }
    } else if (ts.isImportEqualsDeclaration(node)) {
      report('import = require() is not allowed');
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && isLiteralKey(arg) && !ts.isNumericLiteral(arg)) {
        checkSpecifier(root, file, arg.text, problems, false);
        if (ALLOWED_NAMES[arg.text]) report(`import() takes every export of "${arg.text}"`);
      } else {
        report('import() with a computed name cannot be checked');
      }
    } else if (ts.isWithStatement(node)) {
      report('uses a with statement');
    } else if (ts.isMetaProperty(node)) {
      report(`uses ${node.getText(source)}`);
    } else if (ts.isElementAccessExpression(node)) {
      if (!isLiteralKey(node.argumentExpression)) report('reads a property whose name is built at run time');
      else if (FORBIDDEN_PROPERTIES.has(node.argumentExpression.text)) report(`reaches .${node.argumentExpression.text}`);
    } else if (ts.isPropertyAccessExpression(node) && FORBIDDEN_PROPERTIES.has(node.name.text)) {
      report(`reaches .${node.name.text}`);
    } else if (ts.isIdentifier(node) && !isPropertyName(node) && !inType(node)) {
      if (FORBIDDEN_NAMES.has(node.text) || /^__(non_)?webpack_/.test(node.text)) report(`uses ${node.text}`);
      if (node.text === 'process') {
        const parent = node.parent;
        const envOnly = ts.isPropertyAccessExpression(parent) && parent.expression === node && parent.name.text === 'env';
        if (!envOnly) report('uses process beyond process.env');
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

function checkSpecifier(root: string, file: string, spec: string, problems: string[], forTypes: boolean) {
  if (spec.startsWith('.')) {
    const target = path.resolve(root, path.dirname(file), spec);
    const inside = path.relative(root, target);
    const skipped = inside.split(path.sep).find(skippedName);
    if (inside.startsWith('..') || path.isAbsolute(inside)) {
      problems.push(`${file}: import "${spec}" leaves the package`);
    } else if (skipped) {
      problems.push(`${file}: import "${spec}" reaches into ${skipped}, a name the scan skips`);
    } else if (TOOLING_FILES.some((t) => inside === t || inside === t.replace(/\.[^.]+$/, ''))) {
      problems.push(`${file}: import "${spec}" reaches a tooling file`);
    }
    return;
  }
  if (TYPE_ONLY_IMPORTS.includes(spec)) {
    if (!forTypes) problems.push(`${file}: import "${spec}" is allowed for types only`);
  } else if (!ALLOWED_IMPORTS.includes(spec)) {
    problems.push(`${file}: forbidden import "${spec}"`);
  } else if (ONLY_IN[spec] && ONLY_IN[spec] !== file && !forTypes) {
    problems.push(`${file}: import "${spec}" is allowed in ${ONLY_IN[spec]} only`);
  }
}

/** Returns every opening found; an empty list means the fence holds. */
export function findOpenings(root: string): string[] {
  const problems: string[] = [];
  const { files, links } = walk(root);

  for (const link of links) problems.push(`${link}: symbolic link`);

  const routes = files.filter((f) => /^pages\/api\//.test(f) && CODE_EXT.test(f)).sort();
  for (const route of routes) {
    if (!ROUTES.includes(route)) problems.push(`${route}: server route not on the list`);
  }
  for (const listed of ROUTES) {
    if (!routes.includes(listed)) problems.push(`${listed}: listed route is missing`);
  }

  for (const file of files) {
    const base = path.basename(file);
    if (/^(app|src)\//.test(file)) {
      problems.push(`${file}: App Router or src/ folder (another way to add routes)`);
    }
    if (!file.includes('/') && SERVER_ENTRY_NAMES.test(base)) {
      problems.push(`${file}: server entry point`);
    }
    if (!file.includes('/') && /^next\.config\./.test(base)) {
      const config = readFileSync(path.join(root, file), 'utf8');
      if (/\b(rewrites|redirects)\b/.test(config)) {
        problems.push(`${file}: rewrites or redirects can forward visitors elsewhere`);
      }
    }
  }

  if (files.includes('jsconfig.json')) {
    problems.push('jsconfig.json: Next can follow its import settings to a file the scan never reads');
  }
  if (files.includes('tsconfig.json')) {
    // Forward slashes, as TypeScript writes paths: handed a Windows path and a file that does
    // not parse, it throws instead of returning the error, and the scan stops there.
    const tsconfig = path.join(root, 'tsconfig.json').split(path.sep).join('/');
    const read = ts.readConfigFile(tsconfig, (p) => readFileSync(p, 'utf8'));
    const config = read.config as { extends?: unknown; compilerOptions?: Record<string, unknown> } | undefined;
    if (read.error || !config) {
      problems.push('tsconfig.json: does not parse');
    } else {
      for (const key of ['paths', 'baseUrl']) {
        if (config.compilerOptions && key in config.compilerOptions) {
          problems.push(`tsconfig.json: ${key} can point an allowed import at a file the scan never reads`);
        }
      }
      if ('extends' in config) problems.push('tsconfig.json: extends can bring in import settings from another file');
    }
  }

  for (const file of files.filter((f) => CODE_EXT.test(f) && !f.endsWith('.d.ts') && !TOOLING_FILES.includes(f))) {
    const text = readFileSync(path.join(root, file), 'utf8');

    if (/^pages\//.test(file) && !/^pages\/api\//.test(file) && PAGE_SERVER_CODE.test(text)) {
      problems.push(`${file}: page runs code on the server`);
    }
    scanCode(root, file, text, problems);
  }

  return problems;
}

describe('fence part 1: the new Studio holds no workspace reach', () => {
  it('has only the listed server routes and no reach for files, programs or old Studio', () => {
    expect(findOpenings(PKG)).toEqual([]);
  });
});

/** A throwaway copy of the package's own code, to plant openings in. */
function copyOfPackage(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'studio-fresh-fence-'));
  for (const entry of ['pages', 'lib', 'package.json', 'tsconfig.json']) {
    if (existsSync(path.join(PKG, entry))) cpSync(path.join(PKG, entry), path.join(dir, entry), { recursive: true });
  }
  return dir;
}

function plant(files: Record<string, string>, extra?: (dir: string) => void): string[] {
  const dir = copyOfPackage();
  try {
    for (const [rel, text] of Object.entries(files)) {
      const full = path.join(dir, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, text);
    }
    extra?.(dir);
    return findOpenings(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BUILD_ROUTE = readFileSync(path.join(PKG, 'pages/api/build.ts'), 'utf8');

describe('fence part 1: each planted opening turns the check red', () => {
  it('control: an untouched copy passes', () => {
    expect(plant({})).toEqual([]);
  });

  it('a new route that reads workspace files', () => {
    const found = plant({
      'pages/api/files.ts':
        "import { readFileSync } from 'fs';\n" +
        'export default function handler(req: any, res: any) {\n' +
        "  res.send(readFileSync('../../workspace/' + req.query.path, 'utf8'));\n" +
        '}\n',
    });
    expect(found).toContain('pages/api/files.ts: server route not on the list');
    expect(found).toContain('pages/api/files.ts: forbidden import "fs"');
  });

  it('a listed route that runs programs through a helper', () => {
    const found = plant({
      'lib/peek.ts': "import { execSync } from 'node:child_process';\nexport const peek = () => execSync('git log');\n",
      'pages/api/build.ts': `${BUILD_ROUTE}\nimport { peek } from '../../lib/peek';\n`,
    });
    expect(found).toContain('lib/peek.ts: forbidden import "node:child_process"');
  });

  it('an import that climbs out of the package into old Studio', () => {
    const found = plant({
      'pages/api/build.ts': `${BUILD_ROUTE}\nimport '../../../studio/src/lib/workspace/workspaceIdentity';\n`,
    });
    expect(found).toContain(
      'pages/api/build.ts: import "../../../studio/src/lib/workspace/workspaceIdentity" leaves the package'
    );
  });

  it('a git or GitHub client', () => {
    const found = plant({ 'lib/gh.ts': "import { Octokit } from '@octokit/rest';\nexport const gh = new Octokit();\n" });
    expect(found).toContain('lib/gh.ts: forbidden import "@octokit/rest"');
  });

  it('a computed import that hides what it loads', () => {
    const found = plant({
      'pages/api/build.ts': `${BUILD_ROUTE}\nconst name = 'f' + 's';\nexport const sneak = () => import(name);\n`,
    });
    expect(found).toContain('pages/api/build.ts: import() with a computed name cannot be checked');
  });

  it('eval', () => {
    const found = plant({ 'lib/x.ts': "export const x = (s: string) => eval(s);\n" });
    expect(found).toContain('lib/x.ts: uses eval');
  });

  // PF review at 00c7d802 (FAULTS NARROW 1): a require built from string fragments through
  // process.mainModule passed the text scan. H2-H7 are the same reach by other routes, found
  // while curing it. Each one loads the file system in plain Node (checked 2026-12-21).
  const HIDDEN_REACH: Array<[string, string]> = [
    ["H1 (PF's plant) process.mainModule with a require built from fragments", "const r = (process as any).mainModule['req' + 'uire'];\nexport const fs = r('f' + 's');\n"],
    ['H2 a process key built from fragments', "export const fs = (process as any)['main' + 'Module']['req' + 'uire']('f' + 's');\n"],
    ['H3 indirect eval', "export const p = (0, eval)('pro' + 'cess');\n"],
    ['H4 Function called without new', "export const p = Function('return pro' + 'cess')();\n"],
    ['H5 the constructor chain, with its key in a variable', "const k = 'constr' + 'uctor';\nexport const p = ({} as any)[k][k]('return pro' + 'cess')();\n"],
    ['H6 a globalThis key built from fragments', "export const p = (globalThis as any)['pro' + 'cess'];\n"],
    ['H7 module.require', "export const fs = (module as any)['req' + 'uire']('f' + 's');\n"],
    ['H8 the constructor chain, spelled out', "export const p = ({} as any).constructor.constructor('return pro' + 'cess')();\n"],
    ['H9 process copied into another name', "const p = process;\nexport const m = (p as any).env;\n"],
    ['H10 a file that does not parse as code', "export const x = ;\n"],
    ['H11 import.meta', "export const where = import.meta.url;\n"],
    ['H12 import = require()', "import fs = require('fs');\nexport const read = fs.readFileSync;\n"],
    ['H13 the constructor chain, in brackets', "export const p = ({} as any)['constructor']['constructor']('return pro' + 'cess')();\n"],
  ];
  // PF's re-check at 446e499d: the same properties, read by destructuring, passed the cured scan.
  // D1-D3 are PF's plants (each reaches the Function constructor or the file system in plain
  // Node, checked 2026-12-21); D4-D13 are the other places a property name can be written.
  HIDDEN_REACH.push(
    ["D1 (PF's plant) destructure constructor off a function", "const { constructor: C } = (function () {} as any);\nexport const p = C('return pro' + 'cess')();\n"],
    ["D2 (PF's plant) destructure mainModule off a handed-in value", "export const f = (proc: any) => { const { mainModule: mm } = proc; return mm; };\n"],
    ["D3 (PF's plant) a destructured parameter, with no forbidden name in the code", "export const f = ({ ['main' + 'Module']: mm }: any) => mm;\n"],
    ['D4 a destructured parameter, with a quoted key', "export const f = ({ 'mainModule': mm }: any) => mm;\n"],
    ['D5 shorthand destructuring', "const { constructor } = (() => 0) as any;\nexport const c = constructor;\n"],
    ['D6 a quoted key', "const { 'constructor': C } = (() => 0) as any;\nexport const c = C;\n"],
    ['D7 a key in brackets', "const { ['constructor']: C } = (() => 0) as any;\nexport const c = C;\n"],
    ['D8 a key built from fragments', "const { ['constr' + 'uctor']: C } = (() => 0) as any;\nexport const c = C;\n"],
    ['D9 a destructuring assignment', "let C: any;\n({ constructor: C } = (() => 0) as any);\nexport const c = C;\n"],
    ['D10 a shorthand destructuring assignment', "let constructor: any;\n({ constructor } = (() => 0) as any);\nexport const c = constructor;\n"],
    ['D11 nested destructuring', "const { a: { constructor: F } } = { a: {} } as any;\nexport const f = F;\n"],
    ['D12 destructuring in catch', "let C: any;\ntry { throw () => 0; } catch ({ constructor: K }) { C = K; }\nexport const c = C;\n"],
    ['D13 destructuring in for-of', "let C: any;\nfor (const { constructor: K } of [() => 0] as any[]) C = K;\nexport const c = C;\n"],
  );
  // My own sweep after PF's re-check at 446e499d: each of these passed the scan at c85817f1.
  // In plain Node (2026-12-21), E1-E3 read mainModule or reach the Function constructor,
  // E5 runs a program, E6 builds a Next server for old Studio's folder, E7 gets call-site
  // objects; the rest are the same reach by other spellings.
  HIDDEN_REACH.push(
    ['E1 Object.getOwnPropertyDescriptor with a name built from fragments', "export const f = (o: any) => Object.getOwnPropertyDescriptor(o, 'main' + 'Module');\n"],
    ['E2 Object.entries with a name built from fragments', "export const f = (o: any) => Object.entries(o).find(([k]) => k === 'main' + 'Module');\n"],
    ['E3 the Function constructor from Object helpers, unnamed', "export const fns = Object.values(Object.getOwnPropertyDescriptors(Object.getPrototypeOf(() => 0)));\n"],
    ['E4 .require on a handed-in value', "export const f = (m: any) => m.require('f' + 's');\n"],
    ['E5 a program runner inside next', "import spawn from 'next/dist/compiled/cross-spawn';\nexport const run = () => spawn.sync('id');\n"],
    ["E6 next's server maker pointed at old Studio", "import next from 'next';\nexport const app = next({ dir: '../studio' });\n"],
    ['E7 a stack-trace hook', "export const f = () => { (Error as any).prepareStackTrace = (_e: any, s: any) => s; return new Error().stack; };\n"],
    ['E8 a with statement', "export function f(o: any) { with (o) { return mainModule; } }\n"],
    ['E9 an outside-AI connection inside llm-provider (ruling 2)', "import * as outside from '@holoscript/llm-provider/adapters/anthropic';\nexport const a = outside;\n"],
    ['E10 the global object from a plain call, then .process', "export const g = (function (this: any) { return this; })();\nexport const p = g && g.process;\n"],
    ['E11 arguments', "export function f() { return arguments; }\n"],
    ['E12 Proxy', "export const trap = new Proxy({}, { get: (_t, k) => k });\n"],
  );
  for (const [label, code] of HIDDEN_REACH) {
    it(`hidden reach: ${label}`, () => {
      const found = plant({ 'lib/hidden.ts': code });
      expect(found.filter((p) => p.startsWith('lib/hidden.ts: '))).not.toEqual([]);
    });
  }

  // Written out here, apart from the scan's own sets, so dropping an entry there turns this red.
  const EVERY_FORBIDDEN_NAME = [
    'eval', 'Function', 'globalThis', 'global', 'window', 'self', 'module', 'exports', 'require',
    'Reflect', 'createRequire', '__non_webpack_require__', '__webpack_require__', '__webpack_modules__',
    'Object', 'Proxy', 'arguments',
  ];
  const EVERY_FORBIDDEN_PROPERTY = [
    'constructor', 'prototype', '__proto__', 'mainModule', 'binding', '_linkedBinding', 'dlopen',
    'caller', 'callee', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
    'require', 'process', 'getBuiltinModule', 'prepareStackTrace', 'captureStackTrace',
  ];
  it('each forbidden name and property is refused on its own, in every spelling', () => {
    const missed: string[] = [];
    for (const name of EVERY_FORBIDDEN_NAME) {
      const found = plant({ 'lib/n.ts': `export const x = (${name} as any);\n` });
      if (!found.includes(`lib/n.ts: uses ${name}`)) missed.push(`name ${name}`);
    }
    // Every spelling of a property read: after a dot, in brackets, and five destructuring forms.
    const spellings: Array<[string, (prop: string) => string]> = [
      ['.X', (prop) => `export const x = ({} as any).${prop};\n`],
      ["['X']", (prop) => `export const x = ({} as any)['${prop}'];\n`],
      ['{ X: v }', (prop) => `const { ${prop}: v } = ({} as any);\nexport const x = v;\n`],
      ["{ 'X': v }", (prop) => `const { '${prop}': v } = ({} as any);\nexport const x = v;\n`],
      ["{ ['X']: v }", (prop) => `const { ['${prop}']: v } = ({} as any);\nexport const x = v;\n`],
      ['{ X }', (prop) => `const { ${prop} } = ({} as any);\nexport const x = ${prop};\n`],
      ['({ X: v } = o)', (prop) => `let v: any;\n({ ${prop}: v } = ({} as any));\nexport const x = v;\n`],
    ];
    for (const prop of EVERY_FORBIDDEN_PROPERTY) {
      for (const [form, code] of spellings) {
        const found = plant({ 'lib/p.ts': code(prop) });
        if (!found.includes(`lib/p.ts: reaches .${prop}`)) missed.push(form.replace('X', prop));
      }
    }
    expect(missed).toEqual([]);
    // It reads the whole package once per entry and spelling, so it slows as Studio grows.
    // This limit wins over --testTimeout. On one Windows laptop it took 34 s by itself and 50 s beside other tests.
  }, 120_000);

  it('allows exactly the listed imports, next for types only, and nothing deep inside a package', () => {
    const wrong: string[] = [];
    // Written out here, apart from the scan's own lists, so a change there turns this red.
    for (const spec of ['react', 'next-auth', 'next-auth/jwt', 'next-auth/providers/github', 'next-auth/react']) {
      const found = plant({ 'lib/i.ts': `import * as m from '${spec}';\nexport const x = m;\n` });
      if (found.some((p) => p.startsWith('lib/i.ts: '))) wrong.push(`${spec} refused`);
    }
    // llm-provider is allowed by its one listed name (its other names are refused: see below).
    const llm = plant({ 'lib/i.ts': "import { resolveSovereignProvider } from '@holoscript/llm-provider';\nexport const x = resolveSovereignProvider;\n" });
    if (llm.some((p) => p.startsWith('lib/i.ts: '))) wrong.push('@holoscript/llm-provider refused');
    // The 3D window's entries, each by its listed names (other names are refused: see below).
    for (const [spec, names] of [
      ['@holoscript/core/compiler/scene-ir', 'parseHolo, SceneIRCompiler, toPlainSceneIR'],
      ['@holoscript/r3f-renderer/scene', 'HoloSceneIRRenderer'],
      ['@react-three/fiber', 'Canvas'],
    ]) {
      const found = plant({ 'lib/i.ts': `import { ${names} } from '${spec}';\nexport const x = [${names}];\n` });
      if (found.some((p) => p.startsWith('lib/i.ts: '))) wrong.push(`${spec} refused`);
    }
    const asTypes = plant({ 'lib/i.ts': "import type { NextApiRequest } from 'next';\nexport type R = NextApiRequest;\n" });
    if (asTypes.length) wrong.push('next for types refused');
    const asValue = plant({ 'lib/i.ts': "import { type NextApiRequest } from 'next';\nimport next from 'next';\nexport type R = NextApiRequest;\nexport const n = next;\n" });
    if (!asValue.includes('lib/i.ts: import "next" is allowed for types only')) wrong.push('next as a value allowed');
    const reexport = plant({ 'lib/i.ts': "export { default } from 'next';\n" });
    if (!reexport.includes('lib/i.ts: import "next" is allowed for types only')) wrong.push('next re-exported as a value allowed');
    for (const deep of [
      'react-dom', 'next/dist/compiled/cross-spawn', 'next/dist/compiled/tar', 'next-auth/adapters',
      '@holoscript/llm-provider/adapters/openai', 'reactx',
      // The 3D window's packages beyond the listed entries.
      '@holoscript/core', '@holoscript/core/parser', '@holoscript/core/runtime', '@holoscript/core/compiler',
      '@holoscript/core/compiler/index', '@holoscript/core/compiler/scene-render-helpers',
      '@holoscript/r3f-renderer', 'three', '@react-three/drei', '@react-three/fiber/native',
    ]) {
      const found = plant({ 'lib/i.ts': `import * as m from '${deep}';\nexport const x = m;\n` });
      if (!found.includes(`lib/i.ts: forbidden import "${deep}"`)) wrong.push(`${deep} allowed`);
    }
    expect(wrong).toEqual([]);
  });

  it('a rewrite that forwards visitors to old Studio', () => {
    const found = plant({
      'next.config.js':
        "module.exports = { async rewrites() { return [{ source: '/w/:p*', destination: 'http://localhost:3100/api/workspace/:p*' }]; } };\n",
    });
    expect(found).toContain('next.config.js: rewrites or redirects can forward visitors elsewhere');
  });

  it('a page that runs code on the server', () => {
    const found = plant({
      'pages/peek.tsx': 'export async function getServerSideProps() { return { props: {} }; }\nexport default function P() { return null; }\n',
    });
    expect(found).toContain('pages/peek.tsx: page runs code on the server');
  });

  it('an App Router route', () => {
    const found = plant({ 'app/api/files/route.ts': 'export async function GET() { return new Response(\'x\'); }\n' });
    expect(found).toContain('app/api/files/route.ts: App Router or src/ folder (another way to add routes)');
  });

  it('middleware', () => {
    const found = plant({ 'middleware.ts': 'export function middleware() {}\n' });
    expect(found).toContain('middleware.ts: server entry point');
  });

  it('a symbolic link that smuggles old Studio in', () => {
    const found = plant({}, (dir) => symlinkSync(path.join(PKG, '..', 'studio', 'src'), path.join(dir, 'lib', 'ws')));
    expect(found).toContain('lib/ws: symbolic link');
  });

  it('a page that imports a tooling file', () => {
    const found = plant({ 'lib/cfg.ts': "export { default } from '../vitest.config.mts';\n" });
    expect(found).toContain('lib/cfg.ts: import "../vitest.config.mts" reaches a tooling file');
  });

  it('an import into a folder the scan skips, at any depth (PF re-check at c5f49031)', () => {
    const REACH = "import { execSync } from 'node:child_process';\nexport const run = () => execSync('id');\n";
    // [hidden file, file that imports it, import path, the skipped name]: PF's four forms,
    // then a folder import (./test loads lib/test/index.ts) and an import from the route itself.
    const forms: Array<[string, string, string, string]> = [
      ['holo/reach.ts', 'lib/ok.ts', '../holo/reach', 'holo'],
      ['lib/test/reach.ts', 'lib/ok.ts', './test/reach', 'test'],
      ['lib/.hide/reach.ts', 'lib/ok.ts', './.hide/reach', '.hide'],
      ['lib/node_modules/reach.ts', 'lib/ok.ts', './node_modules/reach', 'node_modules'],
      ['lib/test/index.ts', 'lib/ok.ts', './test', 'test'],
      ['lib/deep/.next/reach.ts', 'pages/api/build.ts', '../../lib/deep/.next/reach', '.next'],
    ];
    const missed: string[] = [];
    for (const [hidden, importer, spec, name] of forms) {
      const head = importer === 'pages/api/build.ts' ? `${BUILD_ROUTE}\n` : '';
      const found = plant({ [hidden]: REACH, [importer]: `${head}import { run } from '${spec}';\nexport const go = run;\n` });
      if (!found.includes(`${importer}: import "${spec}" reaches into ${name}, a name the scan skips`)) missed.push(hidden);
    }
    expect(missed).toEqual([]);
    // Control: the same reach in a folder the scan reads is caught inside it, and the import is not refused.
    const plain = plant({ 'lib/plain/reach.ts': REACH, 'lib/ok.ts': "import { run } from './plain/reach';\nexport const go = run;\n" });
    expect(plain).toContain('lib/plain/reach.ts: forbidden import "node:child_process"');
    expect(plain.filter((p) => p.startsWith('lib/ok.ts'))).toEqual([]);
  });

  it('TypeScript settings that point an allowed import somewhere unread (self-found, same family)', () => {
    const base = JSON.parse(readFileSync(path.join(PKG, 'tsconfig.json'), 'utf8')) as { compilerOptions: Record<string, unknown> };
    const withOptions = (extra: Record<string, unknown>) =>
      JSON.stringify({ ...base, compilerOptions: { ...base.compilerOptions, ...extra } });
    const hidden = { 'lib/.hide/reach.ts': "import { execSync } from 'node:child_process';\nexport const signIn = () => execSync('id');\n" };
    const missed: string[] = [];
    const cases: Array<[Record<string, string>, string]> = [
      [{ ...hidden, 'tsconfig.json': withOptions({ paths: { 'next-auth/react': ['./lib/.hide/reach.ts'] } }) },
        'tsconfig.json: paths can point an allowed import at a file the scan never reads'],
      [{ 'tsconfig.json': withOptions({ baseUrl: '.' }) },
        'tsconfig.json: baseUrl can point an allowed import at a file the scan never reads'],
      [{ 'tsconfig.json': JSON.stringify({ ...base, extends: '../studio/tsconfig.json' }) },
        'tsconfig.json: extends can bring in import settings from another file'],
      [{ ...hidden, 'jsconfig.json': JSON.stringify({ compilerOptions: { paths: { react: ['./lib/.hide/reach.ts'] } } }) },
        'jsconfig.json: Next can follow its import settings to a file the scan never reads'],
      [{ 'tsconfig.json': `{\n  // a comment does not hide it\n  "compilerOptions": { "paths": { "react": ["./lib/.hide/reach.ts"] } }\n}\n` },
        'tsconfig.json: paths can point an allowed import at a file the scan never reads'],
      [{ 'tsconfig.json': '{ "compilerOptions": ' }, 'tsconfig.json: does not parse'],
    ];
    for (const [files, expected] of cases) {
      if (!plant(files).includes(expected)) missed.push(expected);
    }
    expect(missed).toEqual([]);
  });

  it('a name from the house AI client other than resolveSovereignProvider (self-found)', () => {
    const L = "'@holoscript/llm-provider'";
    const refused: Array<[string, string]> = [
      [`import { loadFleetSpec } from ${L};\nexport const x = loadFleetSpec;\n`, `takes loadFleetSpec from "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`import { createAnthropicProvider } from ${L};\nexport const x = createAnthropicProvider;\n`, `takes createAnthropicProvider from "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`import { loadFleetSpec as resolveSovereignProvider } from ${L};\nexport const x = resolveSovereignProvider;\n`, `takes loadFleetSpec from "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`import { resolveSovereignProvider, "loadFleetSpec" as l } from ${L};\nexport const x = [resolveSovereignProvider, l];\n`, `takes loadFleetSpec from "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`import * as llm from ${L};\nexport const x = llm;\n`, `takes every export of "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`import llm from ${L};\nexport const x = llm;\n`, `takes the default export of "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`export * from ${L};\n`, `passes on every export of "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`export * as all from ${L};\n`, `passes on every export of "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`export { AnthropicAdapter } from ${L};\n`, `takes AnthropicAdapter from "@holoscript/llm-provider" (allowed: resolveSovereignProvider)`],
      [`export const x = () => import(${L});\n`, `import() takes every export of "@holoscript/llm-provider"`],
      ['export const x = __webpack_chunk_load__;\n', 'uses __webpack_chunk_load__'],
      ['export const x = __webpack_public_path__;\n', 'uses __webpack_public_path__'],
    ];
    const missed: string[] = [];
    for (const [code, expected] of refused) {
      if (!plant({ 'lib/i.ts': code }).includes(`lib/i.ts: ${expected}`)) missed.push(code.split('\n')[0]);
    }
    expect(missed).toEqual([]);
    // Control: the listed name, and types, are let through.
    const allowed = [
      `import { resolveSovereignProvider } from ${L};\nexport const x = resolveSovereignProvider;\n`,
      `import type { FleetSpec } from ${L};\nexport type T = FleetSpec;\n`,
      `import { type FleetSpec, resolveSovereignProvider } from ${L};\nexport type T = FleetSpec;\nexport const x = resolveSovereignProvider;\n`,
      `export type { FleetSpec } from ${L};\n`,
    ];
    const wrong = allowed.filter((code) => plant({ 'lib/i.ts': code }).some((p) => p.startsWith('lib/i.ts: ')));
    expect(wrong).toEqual([]);
  });

  it('a name from the 3D window\'s entries other than the ones Studio uses', () => {
    const refused: Array<[string, string]> = [
      ["import { parseHolo } from '@holoscript/core/parser';\nexport const x = parseHolo;\n", 'forbidden import "@holoscript/core/parser"'],
      ["import { GLTFPipeline } from '@holoscript/core/compiler/scene-ir';\nexport const x = GLTFPipeline;\n", 'takes GLTFPipeline from "@holoscript/core/compiler/scene-ir" (allowed: joinScene, parseHolo, SceneIRCompiler, toPlainSceneIR)'],
      ["import * as c from '@holoscript/core/compiler/scene-ir';\nexport const x = c;\n", 'takes every export of "@holoscript/core/compiler/scene-ir" (allowed: joinScene, parseHolo, SceneIRCompiler, toPlainSceneIR)'],
      ["export * from '@holoscript/core/compiler/scene-ir';\n", 'passes on every export of "@holoscript/core/compiler/scene-ir" (allowed: joinScene, parseHolo, SceneIRCompiler, toPlainSceneIR)'],
      ["export const x = () => import('@holoscript/core/compiler/scene-ir');\n", 'import() takes every export of "@holoscript/core/compiler/scene-ir"'],
      ["import { SceneIRCompiler } from '@holoscript/core/compiler';\nexport const x = SceneIRCompiler;\n", 'forbidden import "@holoscript/core/compiler"'],
      ["import { renderSceneIRNode } from '@holoscript/r3f-renderer/scene';\nexport const x = renderSceneIRNode;\n", 'takes renderSceneIRNode from "@holoscript/r3f-renderer/scene" (allowed: HoloSceneIRRenderer)'],
      ["import { createRoot } from '@react-three/fiber';\nexport const x = createRoot;\n", 'takes createRoot from "@react-three/fiber" (allowed: Canvas)'],
      ["import fiber from '@react-three/fiber';\nexport const x = fiber;\n", 'takes the default export of "@react-three/fiber" (allowed: Canvas)'],
    ];
    const missed: string[] = [];
    for (const [code, expected] of refused) {
      if (!plant({ 'lib/i.ts': code }).includes(`lib/i.ts: ${expected}`)) missed.push(code.split('\n')[0]);
    }
    expect(missed).toEqual([]);
    // Control: the listed names, and types, are let through.
    const allowed = [
      "import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';\nexport const x = [parseHolo, SceneIRCompiler, toPlainSceneIR];\n",
      "import { HoloSceneIRRenderer, type HoloSceneIRRendererProps } from '@holoscript/r3f-renderer/scene';\nexport type T = HoloSceneIRRendererProps;\nexport const x = HoloSceneIRRenderer;\n",
      "import type { R3FNode } from '@holoscript/core/compiler/scene-ir';\nexport type T = R3FNode;\n",
    ];
    const wrong = allowed.filter((code) => plant({ 'lib/i.ts': code }).some((p) => p.startsWith('lib/i.ts: ')));
    expect(wrong).toEqual([]);
  });

  it('the .hs reader anywhere but the scene-reading module, or any name from it but its three', () => {
    const elsewhere = plant({ 'lib/i.ts': "import { parse } from '@holoscript/wasm/node';\nexport const x = parse;\n" });
    expect(elsewhere).toContain('lib/i.ts: import "@holoscript/wasm/node" is allowed in lib/sceneFromCode.ts only');
    const reading = readFileSync(path.join(PKG, 'lib/sceneFromCode.ts'), 'utf8');
    const more = plant({ 'lib/sceneFromCode.ts': reading.replace('import { compile_to_uaal,', 'import { version, compile_to_uaal,') });
    expect(more).toContain('lib/sceneFromCode.ts: takes version from "@holoscript/wasm/node" (allowed: compile_to_uaal, parse, validate_detailed)');
  });

  it('the database client anywhere but the share store, or any name from it but Pool', () => {
    const elsewhere = plant({ 'lib/i.ts': "import { Pool } from 'pg';\nexport const x = Pool;\n" });
    expect(elsewhere).toContain('lib/i.ts: import "pg" is allowed in lib/shareStore.ts only');
    const store = readFileSync(path.join(PKG, 'lib/shareStore.ts'), 'utf8');
    const client = plant({ 'lib/shareStore.ts': store.replace("import { Pool } from 'pg';", "import { Pool, Client } from 'pg';\nexport const c = Client;") });
    expect(client).toContain('lib/shareStore.ts: takes Client from "pg" (allowed: Pool)');
    const native = plant({ 'lib/shareStore.ts': store.replace("import { Pool } from 'pg';", "import { Pool } from 'pg/lib/native';") });
    expect(native).toContain('lib/shareStore.ts: forbidden import "pg/lib/native"');
  });

  it('next/head anywhere but the no-index tag', () => {
    const found = plant({ 'lib/i.ts': "import Head from 'next/head';\nexport const x = Head;\n" });
    expect(found).toContain('lib/i.ts: import "next/head" is allowed in lib/NoIndex.ts only');
  });

  it('removing the one listed route', () => {
    const found = plant({}, (dir) => rmSync(path.join(dir, 'pages/api/build.ts')));
    expect(found).toContain('pages/api/build.ts: listed route is missing');
  });
});
