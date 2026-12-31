import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureConfigSecretResolver,
  invalidateOAuthTokenCache,
  resetConfigSecretResolver,
} from '@holoscript/config';
import { handleCodebaseTool, resetCodebaseToolStateForTests } from './codebase-tools';
import { syncWithMesh } from './online';

const originalCacheDir = process.env.HOLOSCRIPT_CACHE_DIR;
const originalCacheLayout = process.env.HOLOSCRIPT_CACHE_LAYOUT;
const originalMcpKey = process.env.HOLOSCRIPT_API_KEY;
const originalLegacyMcpKey = process.env.MCP_API_KEY;
const originalHoloscriptMcpKey = process.env.HOLOSCRIPT_MCP_API_KEY;
const originalOrchestratorUrl = process.env.MCP_ORCHESTRATOR_URL;
const originalMcpClientId = process.env.HOLOSCRIPT_MCP_CLIENT_ID;
const originalMcpClientSecret = process.env.HOLOSCRIPT_MCP_CLIENT_SECRET;

describe('codebase MCP abort behavior', () => {
  beforeEach(() => {
    process.env.HOLOSCRIPT_CACHE_LAYOUT = 'flat';
    process.env.MCP_ORCHESTRATOR_URL = 'https://orchestrator.test';
    delete process.env.MCP_API_KEY;
    delete process.env.HOLOSCRIPT_MCP_API_KEY;
    configureConfigSecretResolver({
      async resolve(nameOrRef: string) {
        return process.env[nameOrRef];
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetCodebaseToolStateForTests();
    invalidateOAuthTokenCache();
    resetConfigSecretResolver();
    if (originalCacheDir === undefined) {
      delete process.env.HOLOSCRIPT_CACHE_DIR;
    } else {
      process.env.HOLOSCRIPT_CACHE_DIR = originalCacheDir;
    }
    if (originalCacheLayout === undefined) delete process.env.HOLOSCRIPT_CACHE_LAYOUT;
    else process.env.HOLOSCRIPT_CACHE_LAYOUT = originalCacheLayout;
    if (originalOrchestratorUrl === undefined) delete process.env.MCP_ORCHESTRATOR_URL;
    else process.env.MCP_ORCHESTRATOR_URL = originalOrchestratorUrl;
    if (originalMcpKey === undefined) {
      delete process.env.HOLOSCRIPT_API_KEY;
    } else {
      process.env.HOLOSCRIPT_API_KEY = originalMcpKey;
    }
    if (originalLegacyMcpKey === undefined) {
      delete process.env.MCP_API_KEY;
    } else {
      process.env.MCP_API_KEY = originalLegacyMcpKey;
    }
    if (originalHoloscriptMcpKey === undefined) {
      delete process.env.HOLOSCRIPT_MCP_API_KEY;
    } else {
      process.env.HOLOSCRIPT_MCP_API_KEY = originalHoloscriptMcpKey;
    }
    if (originalMcpClientId === undefined) {
      delete process.env.HOLOSCRIPT_MCP_CLIENT_ID;
    } else {
      process.env.HOLOSCRIPT_MCP_CLIENT_ID = originalMcpClientId;
    }
    if (originalMcpClientSecret === undefined) {
      delete process.env.HOLOSCRIPT_MCP_CLIENT_SECRET;
    } else {
      process.env.HOLOSCRIPT_MCP_CLIENT_SECRET = originalMcpClientSecret;
    }
  });

  it('aborts stalled mesh sync fetches instead of leaving the process open', async () => {
    vi.useFakeTimers();
    process.env.HOLOSCRIPT_MCP_API_KEY = 'test-holokey-token';
    delete process.env.HOLOSCRIPT_MCP_CLIENT_ID;
    delete process.env.HOLOSCRIPT_MCP_CLIENT_SECRET;

    let observedSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      observedSignal = init?.signal as AbortSignal | undefined;
      return new Promise<Response>((_, reject) => {
        observedSignal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const graph = {
      getAllSymbols: () => [
        {
          visibility: 'public',
          name: 'AbortableSymbol',
          type: 'function',
          filePath: 'src/abortable.ts',
          language: 'typescript',
        },
      ],
    };

    const done = syncWithMesh(graph, 'C:/repo');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce(), { timeout: 1000 });
    await vi.advanceTimersByTimeAsync(10_000);
    await done;

    expect(observedSignal?.aborted).toBe(true);
  });

  it('publishes symbol entries using the orchestrator knowledge schema', async () => {
    let observedBody: unknown;
    let observedHeaders: HeadersInit | undefined;
    process.env.HOLOSCRIPT_MCP_API_KEY = 'test-holokey-token';
    delete process.env.HOLOSCRIPT_MCP_CLIENT_ID;
    delete process.env.HOLOSCRIPT_MCP_CLIENT_SECRET;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      observedBody = JSON.parse(String(init?.body ?? '{}'));
      observedHeaders = init?.headers;
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const graph = {
      getAllSymbols: () => [
        {
          visibility: 'public',
          name: 'TinySymbol',
          type: 'function',
          filePath: 'src/tiny.ts',
          language: 'typescript',
          line: 7,
          signature: 'export function TinySymbol(): void',
        },
      ],
    };

    await syncWithMesh(graph, 'C:/repo/HoloScript');

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(observedHeaders).toMatchObject({
      'x-mcp-api-key': 'test-holokey-token',
      'x-holoscript-api-key': 'test-holokey-token',
    });
    const payload = observedBody as {
      workspace_id?: string;
      entries?: Array<{
        id?: string;
        workspace_id?: string;
        type?: string;
        content?: string;
        metadata?: Record<string, unknown>;
      }>;
    };
    expect(payload.workspace_id).toBe('HoloScript');
    const entry = payload.entries?.[0];
    expect(entry?.id).toMatch(/^symbol-HoloScript-[a-f0-9]{16}$/);
    expect(entry?.workspace_id).toBe('HoloScript');
    expect(entry?.type).toBe('pattern');
    expect(entry?.content?.length).toBeGreaterThanOrEqual(100);
    expect(entry?.metadata).toMatchObject({
      entryClass: 'symbol',
      symbolName: 'TinySymbol',
      symbolType: 'function',
      filePath: 'src/tiny.ts',
      line: 7,
      language: 'typescript',
      repo: 'HoloScript',
    });
  });

  it('queries federated symbols as pattern entries', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holoscript-resolve-symbol-cache-'));
    process.env.HOLOSCRIPT_CACHE_DIR = cacheDir;
    process.env.HOLOSCRIPT_MCP_API_KEY = 'test-holokey-token';
    delete process.env.HOLOSCRIPT_MCP_CLIENT_ID;
    delete process.env.HOLOSCRIPT_MCP_CLIENT_SECRET;
    resetCodebaseToolStateForTests();

    let observedBody: unknown;
    let observedHeaders: HeadersInit | undefined;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      observedBody = JSON.parse(String(init?.body ?? '{}'));
      observedHeaders = init?.headers;
      return new Response(JSON.stringify({ results: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await handleCodebaseTool('holo_resolve_symbol', {
      symbolName: 'TinySymbol',
      limit: 2,
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(observedHeaders).toMatchObject({
      'x-mcp-api-key': 'test-holokey-token',
      'x-holoscript-api-key': 'test-holokey-token',
    });
    expect(observedBody).toMatchObject({
      search: 'TinySymbol',
      type: 'pattern',
      limit: 2,
    });
  });
});
