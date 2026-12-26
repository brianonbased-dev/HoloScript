/**
 * No remote server unless the operator names one (HoloAbsorb repo plan C6).
 * With login headers available and no address set, nothing may leave the machine.
 */
import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureConfigSecretResolver,
  invalidateOAuthTokenCache,
  resetConfigSecretResolver,
} from '@holoscript/config';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { syncWithMesh } from './online';
import { handleOracleTool } from './oracle-tools';
import { resolveOrchestratorUrl } from './orchestrator-endpoint';

// oracle-tools reads this once at import; keep test telemetry out of the home folder.
vi.hoisted(() => {
  process.env.ORACLE_TELEMETRY_PATH = `${process.env.TMPDIR ?? '/tmp'}/holoabsorb-oracle-test.jsonl`;
});

const saved = { ...process.env };
const graph = {
  getAllSymbols: () => [
    {
      visibility: 'public',
      name: 'Tiny',
      type: 'function',
      filePath: 'a.ts',
      language: 'typescript',
    },
  ],
};
const fetchMock = vi.fn(
  async (_url: string, _init?: RequestInit) =>
    new Response(JSON.stringify({ results: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
);

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  for (const key of Object.keys(process.env)) {
    if (/ORCH|CLIENT_ID|CLIENT_SECRET/.test(key)) delete process.env[key];
  }
  process.env.HOLOSCRIPT_MCP_API_KEY = 'test-token';
  configureConfigSecretResolver({ resolve: async (name) => process.env[name] });
});
afterEach(() => {
  vi.unstubAllGlobals();
  invalidateOAuthTokenCache();
  resetConfigSecretResolver();
  resetCodebaseToolStateForTests();
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved);
});

const doors: Array<[string, () => Promise<unknown>]> = [
  ['mesh upload after an absorb', () => syncWithMesh(graph, '/repo/x')],
  ['holo_resolve_symbol', () => handleCodebaseTool('holo_resolve_symbol', { symbolName: 'Tiny' })],
  [
    'holo_oracle_consult',
    () => handleOracleTool('holo_oracle_consult', { question: 'where does this package go' }),
  ],
];

describe('orchestrator address', () => {
  it.each(doors)('%s: sends nothing when no address is set', async (_name, call) => {
    await call();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(doors)('%s: uses the address when one is set', async (_name, call) => {
    process.env.MCP_ORCHESTRATOR_URL = 'https://orchestrator.test/';
    await call();
    expect(fetchMock).toHaveBeenCalled();
    for (const [url] of fetchMock.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/orchestrator\.test\/knowledge\//);
    }
  });

  it('treats blank as unset and drops trailing slashes', () => {
    expect(resolveOrchestratorUrl({})).toBeUndefined();
    expect(resolveOrchestratorUrl({ MCP_ORCHESTRATOR_URL: '  ' })).toBeUndefined();
    expect(resolveOrchestratorUrl({ MCP_ORCHESTRATOR_URL: ' https://o.test// ' })).toBe(
      'https://o.test'
    );
  });

  it('no shipped source names a hosted Railway address', () => {
    const src = path.resolve(__dirname, '..');
    const offenders: string[] = [];
    let read = 0;
    const walk = (dir: string): void => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(ts|hsplus)$/.test(entry.name) && !entry.name.endsWith('.test.ts')) {
          read++;
          if (/\.up\.railway\.app/.test(fs.readFileSync(full, 'utf-8'))) {
            offenders.push(path.relative(src, full));
          }
        }
      }
    };
    walk(src);
    expect(read).toBeGreaterThan(100);
    expect(offenders).toEqual([]);
  });
});
