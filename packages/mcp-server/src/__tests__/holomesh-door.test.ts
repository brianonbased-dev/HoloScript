import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { connection, connectHoloMesh } from '../holomesh/connections';
import { createHoloMeshPostgresPoolOptions } from '../holomesh/postgres-pool-options';
import '../holomesh-door';
import { createRailwayPostgresPoolOptions } from '../postgres-pool-options';
import { getAuditLogger, resetAuditLogger } from '../security/audit-log';

/**
 * HoloMesh is a package in the making: it may not use the server around it, and
 * the server uses it through one file. Both directions are read from the source.
 */
const SRC = resolve(__dirname, '..');
const MESH = join(SRC, 'holomesh');

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** Every file a source names: import, export from, import(), import types, require, vi.mock. */
function named(file: string, code = readFileSync(file, 'utf8')): string[] {
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    let name: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) name = node.moduleSpecifier;
    else if (ts.isImportTypeNode(node)) name = (node.argument as ts.LiteralTypeNode).literal;
    else if (ts.isExternalModuleReference(node)) name = node.expression;
    else if (ts.isCallExpression(node)) {
      const called = node.expression.getText();
      if (called === 'import' || /^(require|vi\.\w*[mM]ock|vi\.import\w+)/.test(called)) {
        name = node.arguments[0];
      }
    }
    if (name && ts.isStringLiteralLike(name) && name.text.startsWith('.')) {
      found.push(resolve(dirname(file), name.text).replace(/\.(js|ts)$/, ''));
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true));
  return found;
}

const inMesh = (path: string) => path === MESH || path.startsWith(`${MESH}/`);
const files = sources(SRC);

describe('the border around HoloMesh', () => {
  it('sees every way of naming a file', () => {
    const code = `import a from '../a'; export * from '../b'; import('../c'); require('../d');
      type E = import('../e').E; vi.mock('../f', () => ({})); import '../g.js';`;
    expect(named(join(MESH, 'x.ts'), code).map((path) => relative(SRC, path))).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
      'g',
    ]);
  });

  it('HoloMesh and its tests name no file outside it', () => {
    const mesh = files.filter(inMesh);
    expect(mesh.length).toBeGreaterThan(170);
    const out = mesh.flatMap((file) =>
      named(file)
        .filter((path) => !inMesh(path))
        .map((path) => `${relative(SRC, file)} -> ${relative(SRC, path)}`)
    );
    expect(out).toEqual([]);
  });

  it('the server uses HoloMesh through the door only', () => {
    const users = files
      .filter((file) => !inMesh(file) && !file.includes('__tests__') && !/\.test\./.test(file))
      .flatMap((file) =>
        named(file)
          .filter(inMesh)
          .map((path) => `${relative(SRC, file)} -> ${relative(SRC, path)}`)
      );
    expect([...new Set(users)].sort()).toEqual([
      'holomesh-door.ts -> holomesh/host',
      'index.ts -> holomesh/index', // the package's public API
    ]);
  });
});

describe('the border around rented machines', () => {
  const RENTED = join(SRC, 'rented-machines');
  const inRented = (path: string) => path.startsWith(`${RENTED}/`);
  const names = (list: string[]) =>
    [
      ...new Set(
        list.flatMap((file) =>
          named(file)
            .filter((path) => inRented(path) !== inRented(file))
            .map((path) => `${relative(SRC, file)} -> ${relative(SRC, path)}`)
        )
      ),
    ].sort();
  const code = files.filter((file) => !file.includes('__tests__'));

  it('they reach rooms through one file', () => {
    expect(names(code.filter(inRented))).toEqual([
      'rented-machines/compute-job-service.ts -> postgres-pool-options',
      'rented-machines/compute-job-store.ts -> postgres-pool-options',
      'rented-machines/rooms.ts -> holomesh-door',
    ]);
  });

  it('only the server loads them, so rooms work without them', () => {
    expect(names(code.filter((file) => !inRented(file)))).toEqual([
      'http-server.ts -> rented-machines/compute-job-routes',
      'index.ts -> rented-machines/compute-job-tools',
    ]);
  });

  it('listing their tools loads none of their code until one is called', () => {
    const source = readFileSync(join(RENTED, 'compute-job-tools.ts'), 'utf8');
    const loaded = ts
      .createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true)
      .statements.filter(ts.isImportDeclaration)
      .filter((statement) => !statement.importClause?.isTypeOnly);
    expect(loaded).toEqual([]);
  });
});

describe('what the server hands to HoloMesh', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetAuditLogger();
  });

  it('its own tool rules', () => {
    vi.stubEnv('HOLOSCRIPT_MCP_TRANSPORT', undefined);
    const rules = connection('toolRules');
    const caller = (scopes: string[]) => ({
      signedRequest: true,
      signingValid: true,
      signer: 'a',
      scopes,
    });
    expect(() =>
      rules.assertAuthorized('holo_write_file', caller(['tools:write']), 'Test')
    ).toThrow(/^Test authorization denied/);
    expect(() => rules.assertAuthorized('holo_write_file', undefined, 'Test')).toThrow('denied');
    expect(() =>
      rules.assertAuthorized('holo_write_file', caller(['admin:*']), 'Test')
    ).not.toThrow();
    expect(rules.scopes('holo_write_file')).toContain('tools:admin');
  });

  it('its audit log', () => {
    connection('recordRefusal')({ agentId: 'someone', reason: 'not allowed' });
    const { entries } = getAuditLogger().query({ event: 'auth_failure', agentId: 'someone' });
    expect(entries.map((entry) => entry.metadata?.reason)).toEqual(['not allowed']);
  });

  it('its rule for callers on this machine: allowed, listening here, calling from here', () => {
    const trusted = connection('isTrustedLocalPeer');
    vi.stubEnv('MCP_BIND_HOST', '127.0.0.1');
    expect(trusted('127.0.0.1')).toBe(false);
    vi.stubEnv('MCP_TRUST_LOOPBACK', 'true');
    expect(trusted('127.0.0.1')).toBe(true);
    expect(trusted('203.0.113.9')).toBe(false);
    vi.stubEnv('MCP_BIND_HOST', '0.0.0.0');
    expect(trusted('127.0.0.1')).toBe(false);
  });

  it('its checks on pushed code, only for the repositories it allows', () => {
    const { build } = connection('checkRunner');
    const push = { sha: '0123456789abcdef0123456789abcdef01234567', profile: 'quick' as const };
    expect(build({ ...push, repo: 'brianonbased-dev/HoloScript' }).contexts).not.toHaveLength(0);
    expect(() => build({ ...push, repo: 'someone/else' })).toThrow('not allowed');
  });

  it('its robot tools', () => {
    expect(connection('robotTools').tools.length).toBeGreaterThan(0);
  });

  it('and nothing is allowed by a connection that is missing', () => {
    const restore = connectHoloMesh({ toolRules: undefined, isTrustedLocalPeer: undefined });
    try {
      expect(() => connection('toolRules')).toThrow('not connected');
      expect(() => connection('isTrustedLocalPeer')).toThrow('not connected');
    } finally {
      restore();
    }
    expect(() => connection('toolRules')).not.toThrow();
  });
});

it.each(['true', 'false'])('both database settings agree when DATABASE_SSL=%s', (ssl) => {
  vi.stubEnv('DATABASE_SSL', ssl);
  const url = 'postgres://unit-test/store';
  expect(createHoloMeshPostgresPoolOptions(url)).toEqual(createRailwayPostgresPoolOptions(url));
  vi.unstubAllEnvs();
});
