/**
 * A presented bearer that fails validation is 401 on POST /mcp tools/list.
 * It must not fall through to the anonymous six-tool list.
 *
 * No Authorization header still gets that anonymous list. On
 * fc350593dbea94909be4482f3c62eba51c840b9e the three invalid-bearer cases
 * answer 200, so those assertions fail there and pass once the gate refuses
 * a presented credential that did not validate.
 */
import { randomUUID } from 'crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { consentedGrant, TEST_STUDIO_CONSENT_SECRET } from './consented-test-token';
import {
  bootRealHttpServer,
  restoreRealHttpServerEnv,
  type RealHttpServer,
} from './real-http-server-harness';
import { signStudioConsent, STUDIO_GRANTS_AUDIENCE } from '../security/studio-consent';

const SIX = [
  'explain_trait',
  'get_examples',
  'get_syntax_reference',
  'list_export_targets',
  'parse_holo',
  'validate_holoscript',
];

let server: RealHttpServer;

beforeAll(async () => {
  server = await bootRealHttpServer({
    sandboxPrefix: 'mcp-invalid-bearer-',
    env: { STUDIO_CONSENT_SECRET: TEST_STUDIO_CONSENT_SECRET, OAUTH_REGISTER_PER_IP_PER_HOUR: '1000' },
  });
}, 240_000);

afterAll(() => restoreRealHttpServerEnv());

function grantsSession(sub: string): Record<string, string> {
  return {
    'x-studio-consent': signStudioConsent(
      { sub, cid: STUDIO_GRANTS_AUDIENCE, scp: [], gid: `grant_${randomUUID()}` },
      TEST_STUDIO_CONSENT_SECRET
    ),
  };
}

async function toolsList(token?: string) {
  return server.request('POST', '/mcp', {
    ...(token ? { token } : {}),
    body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  });
}

describe('POST /mcp tools/list and a presented bearer', () => {
  it('a revoked grant bearer gets 401', async () => {
    const issued = await consentedGrant(server.request, 'tools:read', {
      clientName: 'revoked-grant-probe',
      userId: 'grant-owner',
    });
    expect(issued.status, JSON.stringify(issued.body)).toBe(200);
    const token = String(issued.body.access_token);
    const live = await toolsList(token);
    expect(live.status, JSON.stringify(live.body)).toBe(200);

    const listed = await server.request('GET', '/oauth/grants', {
      headers: grantsSession('grant-owner'),
    });
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    const grants = listed.body.grants as Array<{ id: string; client_id: string }>;
    const grant = grants.find((row) => row.client_id === issued.clientId);
    expect(grant?.id).toBeTruthy();

    const revoked = await server.request('DELETE', `/oauth/grants/${grant!.id}`, {
      headers: grantsSession('grant-owner'),
    });
    expect(revoked.status).toBe(204);

    const after = await toolsList(token);
    expect(after.status, JSON.stringify(after.body)).toBe(401);
    expect(after.body.error).toBe('unauthorized');
  });

  it('a deleted-client bearer gets 401', async () => {
    const issued = await consentedGrant(server.request, 'tools:read', {
      clientName: 'deleted-client-probe',
      userId: 'client-owner',
    });
    expect(issued.status, JSON.stringify(issued.body)).toBe(200);
    const token = String(issued.body.access_token);
    const live = await toolsList(token);
    expect(live.status, JSON.stringify(live.body)).toBe(200);

    const deleted = await server.request('DELETE', `/oauth/clients/${issued.clientId}`, { token });
    expect(deleted.status).toBe(204);

    const after = await toolsList(token);
    expect(after.status, JSON.stringify(after.body)).toBe(401);
    expect(after.body.error).toBe('unauthorized');
  });

  it('a garbage bearer gets 401', async () => {
    const reply = await toolsList('not-a-real-bearer');
    expect(reply.status, JSON.stringify(reply.body)).toBe(401);
    expect(reply.body.error).toBe('unauthorized');
  });

  it('no Authorization header still gets the anonymous 200 with exactly the six tools', async () => {
    const reply = await toolsList();
    expect(reply.status, JSON.stringify(reply.body)).toBe(200);
    const result = reply.body.result as { tools?: Array<{ name?: string }> } | undefined;
    const names = (result?.tools ?? []).map((tool) => tool.name).sort();
    expect(names).toEqual(SIX);
  });
});
