/**
 * A valid OAuth client that is over its own rateLimit gets 429, not 401.
 *
 * authenticateRequest marks the request in clientRateLimitedRequests and
 * returns inactive. The POST /mcp handler then answers 401, and
 * installClientRateLimitStatus rewrites that 401 to 429 with Retry-After
 * and without WWW-Authenticate. GET /health and POST /api/public/tool do
 * not call authenticateRequest, so the client limiter does not apply there.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentedGrant } from './consented-test-token';
import {
  bootRealHttpServer,
  restoreRealHttpServerEnv,
  type RealHttpServer,
} from './real-http-server-harness';

const CLIENT_LIMIT = 2;

let server: RealHttpServer;
let token = '';

beforeAll(async () => {
  server = await bootRealHttpServer({
    sandboxPrefix: 'mcp-client-rate-',
    env: { OAUTH_REGISTER_PER_IP_PER_HOUR: '1000' },
  });
  const registered = await server.request('POST', '/oauth/register', {
    body: {
      client_name: 'rate-limit-probe',
      redirect_uris: ['https://client.test/callback'],
      scope: 'tools:read',
      token_endpoint_auth_method: 'client_secret_post',
      grant_types: ['authorization_code'],
      rate_limit: CLIENT_LIMIT,
    },
  });
  expect(registered.status, JSON.stringify(registered.body)).toBe(201);
  const issued = await consentedGrant(server.request, 'tools:read', {
    client: {
      client_id: registered.body.client_id,
      client_secret: registered.body.client_secret,
    },
  });
  expect(issued.status, JSON.stringify(issued.body)).toBe(200);
  token = String(issued.body.access_token);
}, 240_000);

afterAll(() => restoreRealHttpServerEnv());

function toolsList() {
  return server.request('POST', '/mcp', {
    token,
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  });
}

function sixToolCall() {
  return server.request('POST', '/mcp', {
    token,
    body: {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'get_syntax_reference', arguments: {} },
    },
  });
}

function expectRateLimited(reply: { status: number; headers?: Record<string, unknown> }): void {
  expect(reply.status).toBe(429);
  const retry = reply.headers?.['retry-after'];
  expect(retry, JSON.stringify(reply.headers)).toBeTruthy();
  expect(Number(retry)).toBeGreaterThan(0);
  expect(reply.headers?.['www-authenticate']).toBeUndefined();
}

describe('a valid client over its OAuth rateLimit', () => {
  it('POST /mcp tools/list and a six-tool call return 429 with Retry-After and no WWW-Authenticate', async () => {
    for (let i = 0; i < CLIENT_LIMIT; i++) {
      const ok = await toolsList();
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    }
    expectRateLimited(await toolsList());
    expectRateLimited(await sixToolCall());
  });

  it('GET /health and POST /api/public/tool do not use the client limiter', async () => {
    // Those handlers never call authenticateRequest, so an over-limit bearer
    // is still a valid credential and is not turned into the client 429.
    const health = await server.request('GET', '/health', { token });
    expect(health.status, JSON.stringify(health.body)).toBe(200);

    const tool = await server.request('POST', '/api/public/tool', {
      token,
      body: { tool: 'get_syntax_reference', arguments: {} },
    });
    expect(tool.status, JSON.stringify(tool.body)).toBe(200);
  });

  it('a garbage bearer still gets 401', async () => {
    const reply = await server.request('POST', '/mcp', {
      token: 'not-a-real-bearer',
      body: { jsonrpc: '2.0', id: 3, method: 'tools/list' },
    });
    expect(reply.status, JSON.stringify(reply.body)).toBe(401);
    expect(reply.body.error).toBe('unauthorized');
  });
});
