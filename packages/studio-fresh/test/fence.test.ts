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
 *   4. an import of anything outside a short allowlist: no file system, no
 *      programs, no git or GitHub clients, no other workspace package, and no
 *      relative path that leaves the package (for example into old Studio);
 *   5. a way to load or run code that the scan cannot read: the code is parsed (with
 *      the TypeScript parser), and it may use process only as process.env, may not
 *      name eval, Function, globalThis, global, window, self, module, exports,
 *      require, Reflect, createRequire or the bundler's require, may not touch
 *      constructor, prototype, __proto__, mainModule, binding, dlopen and similar
 *      in any spelling (after a dot, in brackets, by destructuring, or as an object
 *      key), and must spell out every property name it uses (no names built at run
 *      time). A file that does not parse cleanly fails too. (Tightened after PF's
 *      review at 00c7d802 found a require built from fragments through
 *      process.mainModule, and again after PF's re-check at 446e499d found the same
 *      properties read by destructuring.)
 *   6. a symbolic link, which could smuggle outside files in under a safe name.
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
];

/** The only packages the new Studio's code may import. */
const ALLOWED_PACKAGES = ['react', 'react-dom', 'next', 'next-auth', '@holoscript/llm-provider'];

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
/** Tooling files at the package root that Next never serves. No code may import them. */
const TOOLING_FILES = ['vitest.config.mts'];
const SKIP_DIRS = new Set(['node_modules', '.next', 'test', 'holo']);
const SERVER_ENTRY_NAMES = /^(middleware|proxy|instrumentation|server)\.(ts|tsx|js|jsx|mjs|cjs)$/;
const PAGE_SERVER_CODE = /\b(getServerSideProps|getStaticProps|getStaticPaths|getInitialProps)\b/;
/** Names that reach the global object, a module loader, or turn a string into code. */
const FORBIDDEN_NAMES = new Set([
  'eval', 'Function', 'globalThis', 'global', 'window', 'self', 'module', 'exports', 'require',
  'Reflect', 'createRequire', '__non_webpack_require__', '__webpack_require__', '__webpack_modules__',
]);
/** Properties that lead from ordinary values to loaders, native bindings or the Function constructor. */
const FORBIDDEN_PROPERTIES = new Set([
  'constructor', 'prototype', '__proto__', 'mainModule', 'binding', '_linkedBinding', 'dlopen',
  'caller', 'callee', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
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
      if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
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
      if (ts.isStringLiteral(node.moduleSpecifier)) checkSpecifier(root, file, node.moduleSpecifier.text, problems);
      else report('import with a computed name cannot be checked');
    } else if (ts.isImportEqualsDeclaration(node)) {
      report('import = require() is not allowed');
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && isLiteralKey(arg) && !ts.isNumericLiteral(arg)) checkSpecifier(root, file, arg.text, problems);
      else report('import() with a computed name cannot be checked');
    } else if (ts.isMetaProperty(node)) {
      report(`uses ${node.getText(source)}`);
    } else if (ts.isElementAccessExpression(node)) {
      if (!isLiteralKey(node.argumentExpression)) report('reads a property whose name is built at run time');
      else if (FORBIDDEN_PROPERTIES.has(node.argumentExpression.text)) report(`reaches .${node.argumentExpression.text}`);
    } else if (ts.isPropertyAccessExpression(node) && FORBIDDEN_PROPERTIES.has(node.name.text)) {
      report(`reaches .${node.name.text}`);
    } else if (ts.isIdentifier(node) && !isPropertyName(node) && !inType(node)) {
      if (FORBIDDEN_NAMES.has(node.text)) report(`uses ${node.text}`);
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

function packageAllowed(spec: string): boolean {
  return ALLOWED_PACKAGES.some((name) => spec === name || spec.startsWith(`${name}/`));
}

function checkSpecifier(root: string, file: string, spec: string, problems: string[]) {
  if (spec.startsWith('.')) {
    const target = path.resolve(root, path.dirname(file), spec);
    const inside = path.relative(root, target);
    if (inside.startsWith('..') || path.isAbsolute(inside)) {
      problems.push(`${file}: import "${spec}" leaves the package`);
    } else if (/^(test|node_modules|\.next)(\/|$)/.test(inside.split(path.sep).join('/'))) {
      problems.push(`${file}: import "${spec}" reaches into ${inside.split(path.sep)[0]}`);
    } else if (TOOLING_FILES.some((t) => inside === t || inside === t.replace(/\.[^.]+$/, ''))) {
      problems.push(`${file}: import "${spec}" reaches a tooling file`);
    }
    return;
  }
  if (!packageAllowed(spec)) {
    problems.push(`${file}: forbidden import "${spec}"`);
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
  for (const entry of ['pages', 'lib', 'package.json']) {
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
  ];
  const EVERY_FORBIDDEN_PROPERTY = [
    'constructor', 'prototype', '__proto__', 'mainModule', 'binding', '_linkedBinding', 'dlopen',
    'caller', 'callee', '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__',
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

  it('removing the one listed route', () => {
    const found = plant({}, (dir) => rmSync(path.join(dir, 'pages/api/build.ts')));
    expect(found).toContain('pages/api/build.ts: listed route is missing');
  });
});
