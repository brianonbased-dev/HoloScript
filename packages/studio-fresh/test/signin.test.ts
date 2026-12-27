/**
 * Sign-in, built switched off: the rules in lib/auth.ts and what they mean for Build.
 *
 *   1. Off unless deliberately switched on with a GitHub sign-in app and the new
 *      Studio's own secret; while off, every sign-in address answers 404.
 *   2. GitHub is asked for the public profile only, after next-auth merges its
 *      defaults (no scope, and no email lookup).
 *   3. A session keeps the GitHub account number and username, nothing else.
 *   4. Every sign-in cookie is the new Studio's own.
 *   5. On a server, Build needs the new Studio's own session; without one it says
 *      "Please sign in again." Old Studio's session does not count. On your own
 *      computer (development) Build needs no sign-in.
 *   6. The privacy note on the sign-in screen matches these settings.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GITHUB_PROFILE_URL,
  GITHUB_SCOPE,
  SESSION_MAX_AGE_SECONDS,
  authOptions,
  minimalClaims,
  signInState,
} from '../lib/auth';
import { SESSION_COOKIE } from '../lib/session';
import { MSG_SIGNIN, failureFor } from '../lib/useBuild';
import authRoute, { MSG_SIGNIN_OFF } from '../pages/api/auth/[...nextauth]';
import buildRoute from '../pages/api/build';

const PKG = path.resolve(__dirname, '..');
const req = createRequire(path.join(PKG, 'package.json'));
const { encode } = req('next-auth/jwt') as {
  encode: (args: { token: Record<string, unknown>; secret: string }) => Promise<string>;
};
// next-auth's own merge of provider defaults with our options: what GitHub really receives.
const { default: parseProviders } = req(path.join(path.dirname(req.resolve('next-auth/jwt')), '../core/lib/providers.js')) as {
  default: (p: { providers: unknown[]; url: string; providerId: string }) => { provider: Record<string, any> };
};

const NEW_SECRET = 'new-studio-test-secret-fedcba9876543210';
const OLD_SECRET = 'old-studio-test-secret-0123456789abcdef';
const ON = {
  STUDIO_FRESH_SIGNIN: 'on',
  STUDIO_FRESH_GITHUB_ID: 'test-client-id',
  STUDIO_FRESH_GITHUB_SECRET: 'test-client-secret',
  STUDIO_FRESH_AUTH_SECRET: NEW_SECRET,
};

function stubEnv(env: Record<string, string>) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
}

function fakeRes() {
  const out: { status?: number; body?: any; headers: Record<string, string> } = { headers: {} };
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(body: unknown) {
      out.body = body;
      return res;
    },
    setHeader(k: string, v: string) {
      out.headers[k] = v;
      return res;
    },
  };
  return { res, out };
}

async function build(cookies: Record<string, string> = {}) {
  const { res, out } = fakeRes();
  const cookieHeader = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  await buildRoute(
    { method: 'POST', body: { prompt: 'a red ball' }, cookies, headers: cookieHeader ? { cookie: cookieHeader } : {} } as any,
    res as any
  );
  return out;
}

beforeEach(() => {
  vi.unstubAllEnvs();
  for (const k of ['STUDIO_FRESH_SIGNIN', 'STUDIO_FRESH_GITHUB_ID', 'STUDIO_FRESH_GITHUB_SECRET', 'STUDIO_FRESH_AUTH_SECRET', 'NEXTAUTH_SECRET', 'AUTH_SECRET']) {
    vi.stubEnv(k, '');
  }
  // No AI is configured here; the house AI chooser falls to a local address that refuses.
  vi.stubEnv('HOLOLLAMA_URL', 'http://127.0.0.1:9');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('sign-in rule 1: switched off unless deliberately switched on', () => {
  it('is off with nothing set, without a GitHub app, or without a usable secret', () => {
    expect(signInState({}).on).toBe(false);
    expect(signInState({ ...ON, STUDIO_FRESH_SIGNIN: 'yes' }).on).toBe(false);
    expect(signInState({ ...ON, STUDIO_FRESH_GITHUB_ID: '' }).on).toBe(false);
    expect(signInState({ ...ON, STUDIO_FRESH_GITHUB_SECRET: '' }).on).toBe(false);
    expect(signInState({ ...ON, STUDIO_FRESH_AUTH_SECRET: 'short' }).on).toBe(false);
    expect(signInState({ ...ON, STUDIO_FRESH_AUTH_SECRET: OLD_SECRET, NEXTAUTH_SECRET: OLD_SECRET }).on).toBe(false);
    expect(signInState(ON).on).toBe(true);
  });

  it('answers 404 at every sign-in address while off', async () => {
    for (const nextauth of [['providers'], ['signin', 'github'], ['callback', 'github'], ['session']]) {
      const { res, out } = fakeRes();
      await authRoute({ method: 'GET', query: { nextauth }, headers: {}, cookies: {} } as any, res as any);
      expect(out.status).toBe(404);
      expect(out.body).toEqual({ message: MSG_SIGNIN_OFF });
    }
  });
});

describe('sign-in rule 2: GitHub is asked for the public profile only', () => {
  it('requests no scope and reads only the profile, after next-auth merges its defaults', async () => {
    const state = signInState(ON);
    if (!state.on) throw new Error('expected on');
    const { provider } = parseProviders({
      providers: authOptions(state).providers,
      url: 'http://localhost:3200/api/auth',
      providerId: 'github',
    });
    expect(GITHUB_SCOPE).toBe('');
    expect(provider.authorization.params.scope).toBe('');
    expect(provider.userinfo.url).toBe(GITHUB_PROFILE_URL);

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const client = { userinfo: async () => ({ id: 42, login: 'octo', email: null }) };
    const profile = await provider.userinfo.request({ client, tokens: { access_token: 't' } });
    expect(profile).toEqual({ id: 42, login: 'octo', email: null });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(provider.profile({ id: 42, login: 'octo', email: 'o@example.com', avatar_url: 'x', name: 'Octo' })).toEqual({
      id: '42',
      name: 'octo',
      email: null,
      image: null,
    });
  });
});

describe('sign-in rule 3: a session keeps the account number and username only', () => {
  it('drops everything else GitHub sends, at sign-in and on every later read', async () => {
    const state = signInState(ON);
    if (!state.on) throw new Error('expected on');
    const { jwt, session } = authOptions(state).callbacks!;
    const atSignIn = await jwt!({
      token: { name: 'Octo', email: 'o@example.com', picture: 'x', sub: '42' },
      profile: { id: 42, login: 'octo', email: 'o@example.com', name: 'Octo', avatar_url: 'x', company: 'c' } as any,
      account: null,
    } as any);
    expect(atSignIn).toEqual({ sub: '42', githubId: '42', githubLogin: 'octo' });
    const later = await jwt!({ token: { ...atSignIn, iat: 1, exp: 2, jti: 'j', email: 'sneaked@example.com' } } as any);
    expect(later).toEqual({ sub: '42', githubId: '42', githubLogin: 'octo' });
    const shown = await session!({ session: { expires: 'e', user: { email: 'o@example.com' } }, token: later } as any);
    expect(shown).toEqual({ expires: 'e', user: { name: 'octo' } });
    expect(minimalClaims({ login: 'octo' })).toBeNull();
  });
});

describe('sign-in rule 4: every cookie is the new Studio\'s own', () => {
  it('uses studio-fresh cookie names only, with the session under SESSION_COOKIE', () => {
    const state = signInState(ON);
    if (!state.on) throw new Error('expected on');
    const cookies = authOptions(state).cookies!;
    expect(cookies.sessionToken!.name).toBe(SESSION_COOKIE);
    for (const c of Object.values(cookies)) {
      expect(c!.name.startsWith('studio-fresh.')).toBe(true);
      expect(c!.options.httpOnly).toBe(true);
    }
  });
});

describe('sign-in rule 5: on a server, Build needs the new Studio\'s own session', () => {
  it('is switched off while sign-in is off', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const out = await build();
    expect(out.status).toBe(503);
    expect(out.body.message).toBe('Building is switched off on this server until sign-in opens. Nothing was made.');
  });

  it('says "Please sign in again." with no session, with old Studio\'s session, or with a forged one', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    stubEnv({ ...ON, NEXTAUTH_SECRET: OLD_SECRET });
    const claims = { sub: '42', githubId: '42', githubLogin: 'octo' };
    const tries: Array<Record<string, string>> = [
      {},
      { 'next-auth.session-token': await encode({ token: claims, secret: OLD_SECRET }) },
      { '__Secure-next-auth.session-token': await encode({ token: claims, secret: OLD_SECRET }) },
      { [SESSION_COOKIE]: await encode({ token: claims, secret: OLD_SECRET }) },
      { [SESSION_COOKIE]: 'not-a-token' },
    ];
    for (const cookies of tries) {
      const out = await build(cookies);
      expect(out.status).toBe(401);
      expect(out.body).toEqual({ message: MSG_SIGNIN, signIn: '/signin' });
    }
  });

  it('lets a signed-in visitor through to the AI', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    stubEnv(ON);
    const token = await encode({ token: { sub: '42', githubId: '42', githubLogin: 'octo' }, secret: NEW_SECRET });
    const out = await build({ [SESSION_COOKIE]: token });
    expect(out.status).not.toBe(401);
    expect(out.body.message).toBe("Studio can't build right now: no AI is connected. Nothing was made.");
  });

  it('needs no sign-in on your own computer (development)', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const out = await build();
    expect(out.status).not.toBe(401);
  });

  it('shows "Please sign in again." for a 401, never a bare error', () => {
    expect(failureFor(401, '')).toEqual({ status: 'signin', message: MSG_SIGNIN });
    expect(failureFor(401, 'Unauthorized')).toEqual({ status: 'signin', message: MSG_SIGNIN });
  });
});

describe('sign-in rule 6: the privacy note matches the settings', () => {
  it('says what lib/auth.ts does, on the generated screen', () => {
    const page = readFileSync(path.join(PKG, 'pages/signin.tsx'), 'utf8');
    const note = /Your GitHub username and account number[^`]*/.exec(page)?.[0] ?? '';
    expect(note).toContain('for 7 days');
    expect(SESSION_MAX_AGE_SECONDS).toBe(7 * 24 * 60 * 60);
    expect(note).toContain('public profile only');
    expect(GITHUB_SCOPE).toBe('');
    expect(note).toContain('never asks for your email');
    expect(GITHUB_PROFILE_URL).toBe('https://api.github.com/user');
    expect(note).toContain('no record of you on the server');
    expect(page).toMatch(/@generated by HoloScript/);
  });

  it('carries the share-links note word for word, shown only where sharing is on', () => {
    const page = readFileSync(path.join(PKG, 'pages/signin.tsx'), 'utf8');
    const words =
      "Share links. When you press Share, Studio stores a link record: the link's secret code (stored scrambled, never in plain text), which scene it points to, and the date you made it. Anyone who has the link can open and see that scene — they do not need an account or a sign-in. A link keeps working until you delete it. Your list of links shows dates only — no pictures and no scene names — and Studio does not keep a list of who opened your links. Deleting a link turns it off right away; copies in backups fade out on the schedule in the Deleting section below.";
    expect(page.split(`{(sharing) === "yes" && (\n      <p className="fresh-privacy">\n        {\`${words}\`}`)).toHaveLength(2);
    expect(page).toMatch(/\(sharing\) === "yes" && \(\s*<p className="fresh-privacy">\s*\{deletingNote \?\? ""\}/);
  });
});
