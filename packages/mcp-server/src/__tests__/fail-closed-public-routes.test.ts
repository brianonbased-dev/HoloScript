/**
 * Fail-closed doors on the REAL http-server.
 *
 * The server is booted with NODE_ENV=production and HOLOSCRIPT_API_KEY empty,
 * so a passing result does not depend on the legacy key being set, and open
 * dev mode cannot mint admin:*. A planted assertion expects 401/403 or 429.
 * On 3603ec51 those routes answer 200/400/404 with no credential, so the
 * assertion fails. On the gated head it passes.
 *
 * Bodies are empty or invalid on purpose where a valid body would call an LLM
 * or mint a key the failure output might print. Status codes only — response
 * bodies are not interpolated into assertions.
 */
import net from 'net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bootRealHttpServer,
  restoreRealHttpServerEnv,
  type RealHttpServer,
} from './real-http-server-harness';

/** Must match PUBLIC_ANON_RATE_LIMIT passed to bootRealHttpServer below. */
const ANON_LIMIT = 4;

let server: RealHttpServer;
let readToken = '';
let writeToken = '';

beforeAll(async () => {
  server = await bootRealHttpServer({
    sandboxPrefix: 'mcp-fail-closed-',
    env: {
      NODE_ENV: 'production',
      HOLOSCRIPT_API_KEY: '',
      PUBLIC_ANON_RATE_LIMIT: String(ANON_LIMIT),
    },
  });
  readToken = await server.tokenWithScope('tools:read');
  // tools:execute is the public name; the server expands it to tools:write.
  writeToken = await server.tokenWithScope('tools:execute');
}, 240_000);

afterAll(() => restoreRealHttpServerEnv());

function expectNoCredential(status: number): void {
  expect([401, 403]).toContain(status);
}

/** Send the path bytes exactly. Node's URL helpers resolve `..` before the request is written. */
function rawPost(
  port: number,
  rawPath: string,
  token: string,
  body: Record<string, unknown>
): Promise<{ status: number; error: string | undefined }> {
  const payload = JSON.stringify(body);
  const message = [
    `POST ${rawPath} HTTP/1.0`,
    `Host: 127.0.0.1:${port}`,
    'Content-Type: application/json',
    `Content-Length: ${Buffer.byteLength(payload)}`,
    'Connection: close',
    `Authorization: Bearer ${token}`,
    '',
    payload,
  ].join('\r\n');
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(message));
    const chunks: Buffer[] = [];
    socket.on('data', (chunk: Buffer) => chunks.push(chunk));
    socket.on('error', reject);
    socket.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const statusMatch = /^HTTP\/1\.[01] (\d+)/.exec(text);
      const rawBody = text.split('\r\n\r\n').slice(1).join('\r\n\r\n');
      let error: string | undefined;
      try {
        const parsed = JSON.parse(rawBody) as { error?: unknown };
        error = typeof parsed.error === 'string' ? parsed.error : undefined;
      } catch {
        error = undefined;
      }
      resolve({ status: statusMatch ? Number(statusMatch[1]) : 0, error });
    });
  });
}

function expectInvalidPath(reply: { status: number; error: string | undefined }): void {
  expect(reply.status).toBe(400);
  expect(reply.error).toBe('invalid_path');
}

describe('key minting is closed without a credential (production, no legacy key)', () => {
  it('POST /api/holomesh/quickstart, /register, and /register/challenge return 401 or 403', async () => {
    expectNoCredential(
      (
        await server.request('POST', '/api/holomesh/quickstart', {
          body: { name: 'Stranger Probe' },
        })
      ).status
    );
    expectNoCredential(
      (
        await server.request('POST', '/api/holomesh/register', {
          body: { name: 'Stranger Register' },
        })
      ).status
    );
    expectNoCredential(
      (
        await server.request('POST', '/api/holomesh/register/challenge', {
          body: { wallet_address: '0x0000000000000000000000000000000000000001' },
        })
      ).status
    );

    const authed = await server.request('POST', '/api/holomesh/quickstart', {
      token: writeToken,
      body: { name: `Probe ${Date.now()}` },
    });
    expect(authed.status).not.toBe(401);
    expect(authed.status).not.toBe(403);
  });
});

describe('gossip, TTU, CRDT gossip, and invite claim are closed without a credential', () => {
  it('returns 401 or 403', async () => {
    expectNoCredential(
      (
        await server.request('POST', '/api/holomesh/gossip/sync', {
          body: { pool: {} },
        })
      ).status
    );
    expectNoCredential(
      (
        await server.request('POST', '/api/holomesh/ttu/sess/publish', {
          body: {},
        })
      ).status
    );
    expectNoCredential(
      (
        await server.request('POST', '/api/holomesh/ttu/sess/step', {
          body: {},
        })
      ).status
    );
    expectNoCredential(
      (
        await server.request('POST', '/.well-known/crdt-gossip', {
          body: {},
        })
      ).status
    );
    expectNoCredential(
      (
        await server.request('POST', '/api/hololand/invite/not-a-token/claim', {
          body: { name: 'Pat' },
        })
      ).status
    );
  });
});

describe('LLM generate routes are closed without a credential', () => {
  it('POST /api/public/generate and POST /sovereign/api/generate return 401 or 403', async () => {
    // Empty bodies never select a generation tool, so the ungated server
    // answers 400/200 without calling a model. The gate must refuse first.
    expectNoCredential((await server.request('POST', '/api/public/generate', { body: {} })).status);
    expectNoCredential(
      (await server.request('POST', '/sovereign/api/generate', { body: {} })).status
    );
  });
});

describe('scene, deploy, publish, and share are closed without a credential', () => {
  it('returns 401 or 403', async () => {
    for (const path of ['/api/scene', '/api/deploy', '/api/publish', '/api/share']) {
      expectNoCredential((await server.request('POST', path, { body: {} })).status);
    }
  });
});

describe('anonymous MCP tools are the six read-only tools, and they are rate-limited', () => {
  it('parse_hs and health are refused', async () => {
    const parseHs = await server.request('POST', '/mcp', {
      body: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'parse_hs', arguments: { code: 'object Cube {}' } },
      },
    });
    expectNoCredential(parseHs.status);

    const healthTool = await server.request('POST', '/mcp', {
      body: {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'health', arguments: {} },
      },
    });
    expectNoCredential(healthTool.status);
  });

  it('a public tool is allowed until the anonymous per-IP limit, then 429', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < ANON_LIMIT; i++) {
      const reply = await server.request('POST', '/mcp', {
        body: {
          jsonrpc: '2.0',
          id: i + 1,
          method: 'tools/call',
          params: { name: 'get_syntax_reference', arguments: {} },
        },
      });
      statuses.push(reply.status);
    }
    expect(statuses[0]).not.toBe(401);
    expect(statuses[0]).not.toBe(403);
    expect(statuses[statuses.length - 1]).toBe(429);
  });
});

describe('GET /health is rate-limited for anonymous callers', () => {
  it('answers, then returns 429 once the anonymous limit is spent', async () => {
    // Boot already consumed one anonymous GET /health on this IP.
    const statuses: number[] = [];
    for (let i = 0; i < ANON_LIMIT; i++) {
      statuses.push((await server.request('GET', '/health')).status);
    }
    expect(statuses[0]).toBe(200);
    expect(statuses[statuses.length - 1]).toBe(429);
  });
});

describe('write routes refuse a tools:read token and accept tools:write', () => {
  const routes: Array<{ path: string; body: Record<string, unknown> }> = [
    { path: '/api/scene', body: {} },
    { path: '/api/deploy', body: {} },
    { path: '/api/publish', body: {} },
    { path: '/api/share', body: {} },
    { path: '/api/public/generate', body: {} },
    { path: '/sovereign/api/generate', body: {} },
    { path: '/api/holomesh/quickstart', body: { name: 'Read Only Probe' } },
    { path: '/api/holomesh/register', body: { name: 'Read Only Register' } },
    {
      path: '/api/holomesh/register/challenge',
      body: { wallet_address: '0x0000000000000000000000000000000000000001' },
    },
  ];

  it('a read-only token is 403 insufficient_scope, and a write token passes the gate', async () => {
    for (const route of routes) {
      const refused = await server.request('POST', route.path, {
        token: readToken,
        body: route.body,
      });
      expect(refused.status).toBe(403);
      expect(refused.body.error).toBe('insufficient_scope');
      expect(refused.body.required).toEqual(['tools:write']);
    }

    const stamp = Date.now();
    const writeRoutes: Array<{ path: string; body: Record<string, unknown> }> = [
      { path: '/api/scene', body: {} },
      { path: '/api/deploy', body: {} },
      { path: '/api/publish', body: {} },
      { path: '/api/share', body: {} },
      { path: '/api/public/generate', body: {} },
      { path: '/sovereign/api/generate', body: {} },
      { path: '/api/holomesh/quickstart', body: { name: `Write Probe ${stamp}` } },
      { path: '/api/holomesh/register', body: { name: `Write Register ${stamp}` } },
      {
        path: '/api/holomesh/register/challenge',
        body: { wallet_address: '0x0000000000000000000000000000000000000002' },
      },
    ];
    for (const route of writeRoutes) {
      const allowed = await server.request('POST', route.path, {
        token: writeToken,
        body: route.body,
      });
      expect(allowed.status).not.toBe(401);
      expect(allowed.status).not.toBe(403);
    }
  });
});

describe('GitHub device login stays an OAuth flow', () => {
  it('a caller with no key is not refused by the credential gate', async () => {
    const reply = await server.request('POST', '/oauth/github/device', { body: {} });
    expect(reply.status).not.toBe(401);
    expect(reply.status).not.toBe(403);
  });
});

describe('non-canonical paths are rejected before routing', () => {
  it('dot-segment bypasses are exactly 400 invalid_path', async () => {
    expectInvalidPath(
      await rawPost(server.port, '/api/holomesh/x/%2e%2e/quickstart', readToken, {
        name: 'Bypass Probe',
      })
    );
    expectInvalidPath(
      await rawPost(server.port, '/sovereign/api/x/../generate', readToken, {})
    );
  });

  it('fragment, double-encoding, backslash, double slash, and semicolon are exactly 400 invalid_path', async () => {
    const paths = [
      '/api/holomesh/quickstart#x',
      '/sovereign/api/x/%252e/generate',
      '/api/foo\\bar',
      '/api//scene',
      '/api/holomesh/quickstart;x',
    ];
    const seen: Array<{ path: string; status: number; error: string | undefined }> = [];
    for (const path of paths) {
      const reply = await rawPost(server.port, path, readToken, { name: 'Bypass Probe' });
      seen.push({ path, status: reply.status, error: reply.error });
    }
    expect(seen).toEqual(
      paths.map((path) => ({ path, status: 400, error: 'invalid_path' }))
    );
  });
});

describe('rate limits use the edge-appended client address', () => {
  it('rotating a spoofed leading X-Forwarded-For does not mint a new health bucket', async () => {
    const edge = '203.0.113.10';
    const statuses: number[] = [];
    for (let i = 0; i < ANON_LIMIT; i++) {
      const reply = await server.request('GET', '/health', {
        headers: { 'x-forwarded-for': `198.51.100.${i}, ${edge}` },
      });
      statuses.push(reply.status);
    }
    expect(statuses[statuses.length - 1]).toBe(429);

    const rotated = await server.request('GET', '/health', {
      headers: { 'x-forwarded-for': `203.0.113.99, ${edge}` },
    });
    expect(rotated.status).toBe(429);
  });
});

describe('anonymous MCP discovery', () => {
  const freshEdge = { 'x-forwarded-for': '198.51.100.50, 203.0.113.77' };

  it('initialize, ping, and tools/list work, and tools/list is exactly the six public tools', async () => {
    const init = await server.request('POST', '/mcp', {
      headers: freshEdge,
      body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    });
    expect(init.status).toBe(200);
    expect(init.body.error).toBeUndefined();

    const ping = await server.request('POST', '/mcp', {
      headers: freshEdge,
      body: { jsonrpc: '2.0', id: 2, method: 'ping' },
    });
    expect(ping.status).toBe(200);
    expect(ping.body.error).toBeUndefined();

    const listed = await server.request('POST', '/mcp', {
      headers: freshEdge,
      body: { jsonrpc: '2.0', id: 3, method: 'tools/list' },
    });
    expect(listed.status).toBe(200);
    const result = listed.body.result as { tools?: Array<{ name?: string }> } | undefined;
    const names = (result?.tools ?? []).map((tool) => tool.name).sort();
    expect(names).toEqual([
      'explain_trait',
      'get_examples',
      'get_syntax_reference',
      'list_export_targets',
      'parse_holo',
      'validate_holoscript',
    ]);
  });
});
