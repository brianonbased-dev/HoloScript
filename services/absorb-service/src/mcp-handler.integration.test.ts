import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { Server } from 'node:http';
import { handleMcpStreamableHttp } from './mcp-handler.js';

let server: Server;
let endpoint = '';

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  // Stands in for authMiddleware: the caller it verified, or nobody.
  app.use((req, _res, next) => {
    const userId = req.header('x-test-user');
    if (userId) Object.assign(req, { authenticated: true, userId, isAdmin: userId === 'admin' });
    next();
  });
  app.post('/mcp', handleMcpStreamableHttp);

  server = await new Promise<Server>((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to allocate an ephemeral HoloAbsorb MCP port');
  }
  endpoint = `http://127.0.0.1:${address.port}/mcp`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
});

async function rpc(body: Record<string, unknown>, user?: string) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(user && { 'x-test-user': user }),
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let parsed: Record<string, any>;
  try {
    parsed = JSON.parse(text) as Record<string, any>;
  } catch {
    throw new Error(`MCP returned HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  return {
    response,
    body: parsed,
  };
}

describe('HoloAbsorb stateless MCP integration', () => {
  it('initializes without allocating an affinity-bound session', async () => {
    const { response, body } = await rpc({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'holoabsorb-integration-test', version: '1.0.0' },
      },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('mcp-session-id')).toBeNull();
    expect(body.result).toMatchObject({
      protocolVersion: '2025-03-26',
      serverInfo: {
        name: 'absorb-service',
      },
    });
  }, 60_000);

  it('lists and calls the official HoloAbsorb manifest on independent requests', async () => {
    const listed = await rpc({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/list',
      params: {},
    });

    expect(listed.response.status).toBe(200);
    expect(listed.body.result.tools.length).toBeGreaterThan(0);
    expect(
      listed.body.result.tools.some((tool: { name?: string }) => tool.name === 'holo_absorb_manifest'),
    ).toBe(true);

    const called = await rpc({
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'holo_absorb_manifest',
        arguments: {},
      },
    });

    expect(called.response.status).toBe(200);
    const text = called.body.result.content.find(
      (entry: { type?: string }) => entry.type === 'text',
    )?.text;
    const result = JSON.parse(text);
    expect(result.manifest).toMatchObject({
      productName: 'HoloAbsorb',
      officialMcpTool: 'holo_absorb_manifest',
    });
  }, 60_000);

  it('answers sent-in files to their sender only', async () => {
    const use = async (user: string | undefined, name: string, args: Record<string, unknown>) => {
      const { body } = await rpc(
        { jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name, arguments: args } },
        user,
      );
      return body.result.content[0].text as string;
    };
    const sourceFiles = [
      { path: 'gravy.ts', content: '/** Mixes the gravy. */\nexport function mixSecretGravy() {}\n' },
    ];
    const search = { query: 'gravy', useCachedAbsorbIndex: true };

    const sent = JSON.parse(await use('ann', 'holo_absorb_repo', { sourceFiles }));
    expect(sent.error).toBeUndefined();
    expect(await use('ann', 'holo_semantic_search', search)).toContain('mixSecretGravy');
    expect(await use('bob', 'holo_semantic_search', search)).not.toContain('mixSecretGravy');

    await use('ann', 'holo_absorb_repo', { sourceFiles });
    expect(await use(undefined, 'holo_semantic_search', search)).not.toContain('mixSecretGravy');

    const named = { sourceFiles, rootDir: process.cwd() };
    expect(await use('ann', 'holo_absorb_repo', named)).toContain('upload_root_not_allowed');
  }, 60_000);

  it('refuses every call when the installed tools cannot be told who is asking', async () => {
    // An installed package from before it could be told.
    vi.doMock('@holoscript/absorb-service/mcp', async (real) => ({
      ...(await real<Record<string, unknown>>()),
      runAsCaller: undefined,
    }));
    try {
      const params = { name: 'holo_graph_status', arguments: {} };
      const { body } = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params }, 'ann');
      expect(body.result.isError).toBe(true);
      expect(body.result.content[0].text).toContain('could not tell its tools who is asking');
    } finally {
      vi.doUnmock('@holoscript/absorb-service/mcp');
    }
  }, 60_000);
});
