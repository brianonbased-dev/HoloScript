/**
 * The fence, part 3: a session signed with the new Studio's settings is refused
 * by old Studio, even for an account old Studio itself would let in.
 *
 * The tokens here are made in the same format old Studio uses (next-auth's
 * encode), so the only thing keeping them out is the new Studio's own secret
 * and cookie name. The control shows that a session signed with old Studio's
 * secret, which is what a copied secret would produce, does get in; so the
 * refusals are the separation working, not a broken token.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { MIN_SECRET_LENGTH, SECRET_ENV, SESSION_COOKIE, sessionSecret } from '../lib/session';
import { proxy } from '../../studio/src/proxy';
import { SESSION_COOKIE_NAMES } from '../../studio/src/lib/session-cookie-names';
import { resetInviteAllowlistLogThrottleForTests } from '../../studio/src/lib/inviteAllowlist';

const OLD_STUDIO = path.resolve(__dirname, '../../studio');
const { encode } = createRequire(path.join(OLD_STUDIO, 'package.json'))('next-auth/jwt') as {
  encode: (args: { token: Record<string, unknown>; secret: string }) => Promise<string>;
};

const OLD_SECRET = 'old-studio-test-secret-0123456789abcdef';
const NEW_SECRET = 'new-studio-test-secret-fedcba9876543210';
/** An account old Studio lets in: the listed founder. */
const FOUNDER = { sub: 'f', provider: 'github', providerAccountId: '1001', githubUsername: 'founder-login' };
const ROUTES: Array<[string, string]> = [
  ['/api/workspace/files', 'POST'],
  ['/api/workspace/import', 'GET'],
  ['/api/workspace/secret-broker/grant', 'POST'],
];

function call(urlPath: string, method: string, cookie: string) {
  return proxy(new NextRequest(`https://studio.test${urlPath}`, { method, headers: { cookie } }));
}

beforeEach(() => {
  vi.unstubAllEnvs();
  resetInviteAllowlistLogThrottleForTests();
  vi.stubEnv('NEXTAUTH_SECRET', OLD_SECRET);
  vi.stubEnv('AUTH_SECRET', '');
  vi.stubEnv('STUDIO_FOUNDER_GITHUB_IDS', FOUNDER.providerAccountId);
  vi.stubEnv('STUDIO_FOUNDER_GITHUB_USERS', '');
  vi.stubEnv('ADMIN_GITHUB_USERNAMES', 'admin-login');
  vi.stubEnv(SECRET_ENV, NEW_SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('fence part 3: the new Studio keeps its own sign-in', () => {
  it('uses a cookie name old Studio never reads', () => {
    expect(SESSION_COOKIE_NAMES).not.toContain(SESSION_COOKIE);
    for (const base of SESSION_COOKIE_NAMES) {
      expect(SESSION_COOKIE.startsWith(`${base}.`)).toBe(false);
    }
  });

  it('refuses to sign sessions without its own secret', () => {
    expect(() => sessionSecret({})).toThrow(/Sign-in is off/);
    expect(() => sessionSecret({ [SECRET_ENV]: 'short' })).toThrow(/Sign-in is off/);
    expect(sessionSecret({ [SECRET_ENV]: 'x'.repeat(MIN_SECRET_LENGTH) })).toHaveLength(MIN_SECRET_LENGTH);
  });

  it("refuses old Studio's secret as its own", () => {
    expect(() => sessionSecret({ [SECRET_ENV]: OLD_SECRET, NEXTAUTH_SECRET: OLD_SECRET })).toThrow(
      /must not be the same as old Studio's NEXTAUTH_SECRET/
    );
    expect(() => sessionSecret({ [SECRET_ENV]: OLD_SECRET, AUTH_SECRET: ` ${OLD_SECRET} ` })).toThrow(
      /must not be the same as old Studio's AUTH_SECRET/
    );
  });

  it("old Studio refuses the founder's new-Studio session, under any cookie name", async () => {
    const token = await encode({ token: FOUNDER, secret: sessionSecret() });
    const getsIn: string[] = [];
    for (const [urlPath, method] of ROUTES) {
      for (const name of [SESSION_COOKIE, ...SESSION_COOKIE_NAMES]) {
        const response = await call(urlPath, method, `${name}=${token}`);
        const body = ((await response?.clone().json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
        // 401 without inviteOnly: old Studio found no session it trusts at all.
        if (response?.status !== 401 || body.inviteOnly === true) {
          getsIn.push(`${name}: ${method} ${urlPath} -> ${response?.status ?? 'passed on'}`);
        }
      }
    }
    expect(getsIn).toEqual([]);
  });

  it("control: signed with old Studio's secret, the same founder session gets in", async () => {
    const token = await encode({ token: FOUNDER, secret: OLD_SECRET });
    const response = await call('/api/workspace/import', 'GET', `${SESSION_COOKIE_NAMES[0]}=${token}`);
    expect(response?.status).not.toBe(401);
  });
});
