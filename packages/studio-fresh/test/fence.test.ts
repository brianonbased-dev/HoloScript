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
 *   5. an import it cannot read (a computed import() or require()), eval,
 *      new Function, createRequire or process.binding;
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

const PKG = path.resolve(__dirname, '..');

/** Every server route the new Studio has. Adding one is a reviewed change to this list. */
export const ROUTES = ['pages/api/build.ts'];

/** The only packages the new Studio's code may import. */
const ALLOWED_PACKAGES = ['react', 'react-dom', 'next', '@holoscript/llm-provider'];

const CODE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
/** Tooling files at the package root that Next never serves. No code may import them. */
const TOOLING_FILES = ['vitest.config.mts'];
const SKIP_DIRS = new Set(['node_modules', '.next', 'test', 'holo']);
const SERVER_ENTRY_NAMES = /^(middleware|proxy|instrumentation|server)\.(ts|tsx|js|jsx|mjs|cjs)$/;
const PAGE_SERVER_CODE = /\b(getServerSideProps|getStaticProps|getStaticPaths|getInitialProps)\b/;
const FORBIDDEN_CALLS: Array<[RegExp, string]> = [
  [/\beval\s*\(/, 'eval'],
  [/\bnew\s+Function\s*\(/, 'new Function'],
  [/\bcreateRequire\b/, 'createRequire'],
  [/\bprocess\.binding\b/, 'process.binding'],
  [/__non_webpack_require__/, '__non_webpack_require__'],
];

const STATIC_IMPORT = /\b(?:import|export)\s+(?:[^'"`;]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const CALL_IMPORT = /\b(import|require)\s*\(\s*([^)]*?)\s*\)/g;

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
    for (const [pattern, label] of FORBIDDEN_CALLS) {
      if (pattern.test(text)) problems.push(`${file}: uses ${label}`);
    }
    for (const match of text.matchAll(STATIC_IMPORT)) {
      checkSpecifier(root, file, match[1], problems);
    }
    for (const match of text.matchAll(CALL_IMPORT)) {
      const arg = match[2];
      const literal = /^(['"])([^'"]+)\1$/.exec(arg) ?? /^`([^`$]+)`$/.exec(arg);
      if (!literal) {
        problems.push(`${file}: ${match[1]}() with a computed name cannot be checked`);
        continue;
      }
      checkSpecifier(root, file, literal[literal.length - 1], problems);
    }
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
