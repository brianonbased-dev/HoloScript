/**
 * A valid HoloMesh registry key is not an OAuth credential. At fc350593,
 * POST /mcp tools/list with that key fell through to the anonymous allowlist
 * and answered 200 with the six public tools. The presented-credential 401
 * must not change that. authenticateRequest does not read the key registry;
 * the handler has to use the same HoloMesh check as the gate.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bootRealHttpServer,
  restoreRealHttpServerEnv,
  type RealHttpServer,
} from './real-http-server-harness';

const SIX = [
  'explain_trait',
  'get_examples',
  'get_syntax_reference',
  'list_export_targets',
  'parse_holo',
  'validate_holoscript',
];

const HOLOMESH_KEY = 'holomesh-registry-key-for-mcp-anonymous-probe';

let server: RealHttpServer;

beforeAll(async () => {
  server = await bootRealHttpServer({ sandboxPrefix: 'mcp-holomesh-key-' });
  const { keyRegistry } = await import('../holomesh/state');
  keyRegistry.set(HOLOMESH_KEY, {
    key: HOLOMESH_KEY,
    walletAddress: `0x${'3'.repeat(40)}`,
    agentId: 'holomesh-mcp-probe',
    agentName: 'holomesh-mcp-probe',
    scopes: ['*'],
    createdAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
    rotationCount: 0,
    lastRotatedAt: null,
    isFounder: false,
  });
}, 240_000);

afterAll(() => restoreRealHttpServerEnv());

describe('a valid HoloMesh registry key on POST /mcp', () => {
  it('tools/list gets 200 and the same six tools as an anonymous caller', async () => {
    const reply = await server.request('POST', '/mcp', {
      token: HOLOMESH_KEY,
      body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const result = reply.body.result as { tools?: Array<{ name?: string }> } | undefined;
    const names = (result?.tools ?? []).map((tool) => tool.name).sort();
    expect(names).toEqual(SIX);
  });

  it('initialize gets 200', async () => {
    const reply = await server.request('POST', '/mcp', {
      token: HOLOMESH_KEY,
      body: { jsonrpc: '2.0', id: 2, method: 'initialize', params: {} },
    });
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    expect(reply.body.error).toBeUndefined();
  });
});
