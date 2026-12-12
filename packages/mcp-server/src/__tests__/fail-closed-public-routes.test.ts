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
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bootRealHttpServer,
  restoreRealHttpServerEnv,
  type RealHttpServer,
} from './real-http-server-harness';

/** Must match PUBLIC_ANON_RATE_LIMIT passed to bootRealHttpServer below. */
const ANON_LIMIT = 4;

let server: RealHttpServer;
let credential = '';

beforeAll(async () => {
  server = await bootRealHttpServer({
    sandboxPrefix: 'mcp-fail-closed-',
    env: {
      NODE_ENV: 'production',
      HOLOSCRIPT_API_KEY: '',
      PUBLIC_ANON_RATE_LIMIT: String(ANON_LIMIT),
    },
  });
  credential = await server.tokenWithScope('tools:read');
}, 240_000);

afterAll(() => restoreRealHttpServerEnv());

function expectNoCredential(status: number): void {
  expect([401, 403]).toContain(status);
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
      token: credential,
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
