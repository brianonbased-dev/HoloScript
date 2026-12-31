/**
 * The fence, part 2: old Studio refuses an outside GitHub account on every route
 * that is not open to everyone by its own declared rule.
 *
 * Joseph's ruling of 2026-12-20 opens GitHub sign-in to everyone, fence first.
 * Old Studio holds the workspace tools (files, import, build, scaffold, secret
 * grants and more) and stays untouched, so its gate must refuse anyone who is
 * not on its invite list before the new Studio's sign-in opens.
 *
 * This file reads old Studio's route files from disk on every run, so a route
 * added there later is covered without editing this list. For each method a
 * route accepts it calls old Studio's own edge gate (src/proxy.ts) with:
 *   - an outside account's correctly signed session, under both cookie names
 *     the gate reads: it must get 401 marked inviteOnly (refused because the
 *     account is not listed, not because the cookie was broken);
 *   - no session at all: it must get 401.
 * Routes old Studio declares public (lib/api-public-paths.ts) are open to
 * everyone by design and are only listed, except that no workspace route may
 * ever be public.
 *
 * Controls: the listed founder gets through, and the outside account gets
 * through once it is put on the list. If either fails, the refusals above
 * prove nothing, so this file fails too.
 *
 * Measured separately on a running old Studio (next dev, 2026-12-21): the
 * server log shows proxy.ts running on every request, and the 10 workspace
 * routes refused an outside account on all 36 tries.
 */
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { proxy } from '../../studio/src/proxy';
import { classifyApiPath } from '../../studio/src/lib/api-public-paths';
import { SESSION_COOKIE_NAMES } from '../../studio/src/lib/session-cookie-names';
import { resetInviteAllowlistLogThrottleForTests } from '../../studio/src/lib/inviteAllowlist';

const OLD_STUDIO = path.resolve(__dirname, '../../studio');
const API_DIR = path.join(OLD_STUDIO, 'src/app/api');
const { encode } = createRequire(path.join(OLD_STUDIO, 'package.json'))('next-auth/jwt') as {
  encode: (args: { token: Record<string, unknown>; secret: string }) => Promise<string>;
};

const SECRET = 'fence-part-2-test-secret-not-real';
const FOUNDER = { sub: 'f', provider: 'github', providerAccountId: '1001', githubUsername: 'founder-login' };
const OUTSIDER = { sub: 'o', provider: 'github', providerAccountId: '9009', githubUsername: 'outside-login' };
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

interface Route {
  file: string;
  urlPath: string;
  methods: string[];
}

function routeFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) routeFiles(full, out);
    else if (/^route\.(ts|tsx|js|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

/** Every old Studio API route, with a concrete URL (dynamic segments filled in) and its methods. */
function oldStudioRoutes(): Route[] {
  return routeFiles(API_DIR)
    .sort()
    .map((file) => {
      const rel = path.relative(path.join(OLD_STUDIO, 'src/app'), path.dirname(file)).split(path.sep);
      const segments = rel
        .filter((s) => !/^\(.*\)$/.test(s)) // route groups add nothing to the URL
        .map((s) => (/^\[/.test(s) ? 'x' : s));
      const text = readFileSync(file, 'utf8');
      const methods = METHODS.filter((m) =>
        new RegExp(`export\\s+(async\\s+)?(function|const|let)\\s+${m}\\b|\\bas\\s+${m}\\b`).test(text)
      );
      return {
        file: path.relative(OLD_STUDIO, file),
        urlPath: `/${segments.join('/')}`,
        // A route whose methods can't be read is tried with GET and POST rather than skipped.
        methods: methods.length ? [...methods] : ['GET', 'POST'],
      };
    });
}

function call(urlPath: string, method: string, cookie?: string) {
  return proxy(
    new NextRequest(`https://studio.test${urlPath}`, {
      method,
      headers: cookie ? { cookie } : {},
    })
  );
}

async function sessionFor(claims: Record<string, unknown>, cookieName: string): Promise<string> {
  return `${cookieName}=${await encode({ token: claims, secret: SECRET })}`;
}

async function readJson(response: Response | null | undefined): Promise<Record<string, unknown>> {
  try {
    return ((await response?.clone().json()) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

beforeEach(() => {
  vi.unstubAllEnvs();
  resetInviteAllowlistLogThrottleForTests();
  vi.stubEnv('NEXTAUTH_SECRET', SECRET);
  vi.stubEnv('STUDIO_FOUNDER_GITHUB_IDS', FOUNDER.providerAccountId);
  vi.stubEnv('STUDIO_FOUNDER_GITHUB_USERS', '');
  vi.stubEnv('ADMIN_GITHUB_USERNAMES', 'admin-login');
  vi.stubEnv('BRITTNEY_BENCHMARK_KEY', '');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ROUTES = oldStudioRoutes();

describe('fence part 2: old Studio refuses an outside account', () => {
  it('finds old Studio routes to check, including all of its workspace routes', () => {
    expect(ROUTES.length).toBeGreaterThan(200);
    const workspace = ROUTES.filter((r) => r.urlPath.startsWith('/api/workspace/'));
    expect(workspace.length).toBeGreaterThanOrEqual(10);
  });

  it('no workspace route is open to everyone', () => {
    const open = ROUTES.flatMap((r) =>
      r.methods
        .filter((m) => r.urlPath.startsWith('/api/workspace') && classifyApiPath(r.urlPath, m) === 'public')
        .map((m) => `${m} ${r.urlPath}`)
    );
    expect(open).toEqual([]);
  });

  it('every route that is not public refuses the outside account and the signed-out visitor', async () => {
    const getsThrough: string[] = [];
    let tries = 0;
    for (const route of ROUTES) {
      for (const method of route.methods) {
        if (classifyApiPath(route.urlPath, method) === 'public') continue;
        for (const cookieName of SESSION_COOKIE_NAMES) {
          tries++;
          const response = await call(route.urlPath, method, await sessionFor(OUTSIDER, cookieName));
          const body = await readJson(response);
          if (response?.status !== 401 || body.inviteOnly !== true) {
            getsThrough.push(`outside account, ${cookieName}: ${method} ${route.urlPath} -> ${response?.status ?? 'passed on'}`);
          }
        }
        tries++;
        const anonymous = await call(route.urlPath, method);
        if (anonymous?.status !== 401) {
          getsThrough.push(`no session: ${method} ${route.urlPath} -> ${anonymous?.status ?? 'passed on'}`);
        }
      }
    }
    const publicCount = ROUTES.flatMap((r) => r.methods.filter((m) => classifyApiPath(r.urlPath, m) === 'public')).length;
    console.info(`[fence part 2] ${ROUTES.length} route files, ${tries} tries, ${publicCount} route methods public by design`);
    expect(tries).toBeGreaterThan(600);
    expect(getsThrough).toEqual([]);
  });

  it('control: the listed founder gets through the gate', async () => {
    const response = await call('/api/workspace/import', 'GET', await sessionFor(FOUNDER, SESSION_COOKIE_NAMES[0]));
    expect(response?.status).not.toBe(401);
  });

  it('control: put on the list, the outside account gets through (so the check can fail)', async () => {
    vi.stubEnv('ADMIN_GITHUB_USERNAMES', `admin-login,${OUTSIDER.githubUsername}`);
    const response = await call('/api/workspace/files', 'POST', await sessionFor(OUTSIDER, SESSION_COOKIE_NAMES[1]));
    expect(response?.status).not.toBe(401);
  });
});
