/**
 * GitHub sign-in for the new Studio, built switched off.
 *
 * Joseph's ruling of 2026-12-20: sign-in opens to everyone with a GitHub account,
 * fence first. The fence is in place (test/fence.test.ts, test/old-studio-gate.test.ts,
 * test/session-separation.test.ts). Turning sign-in on is a new public step that waits
 * for Joseph's yes, and it needs a GitHub sign-in app that is his to create.
 *
 * Rules this file keeps (test/signin.test.ts):
 *   - Off unless STUDIO_FRESH_SIGNIN is exactly "on", a GitHub sign-in app is set,
 *     and the new Studio's own secret passes sessionSecret() (lib/session.ts).
 *   - GitHub is asked for the public profile only: no scope, and no email lookup.
 *   - A session keeps the GitHub account number and username, and nothing else.
 *   - Every cookie is the new Studio's own, so none of them is old Studio's.
 */
import type { NextAuthOptions } from 'next-auth';
import GitHubProvider from 'next-auth/providers/github';
import { SESSION_COOKIE, sessionSecret } from './session';

export const SIGNIN_SWITCH_ENV = 'STUDIO_FRESH_SIGNIN';
export const GITHUB_ID_ENV = 'STUDIO_FRESH_GITHUB_ID';
export const GITHUB_SECRET_ENV = 'STUDIO_FRESH_GITHUB_SECRET';

/** No scope: GitHub grants read access to public information only. */
export const GITHUB_SCOPE = '';
export const GITHUB_PROFILE_URL = 'https://api.github.com/user';
/** How long a sign-in lasts before the visitor signs in again. */
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

type Env = Record<string, string | undefined>;

export type SignInState =
  | { on: true; secret: string; clientId: string; clientSecret: string }
  | { on: false; reason: string };

export function signInState(env: Env = process.env): SignInState {
  // Setting names are spelled out: the fence scan refuses property names built at run time.
  if (env.STUDIO_FRESH_SIGNIN?.trim() !== 'on') return { on: false, reason: 'not switched on' };
  const clientId = env.STUDIO_FRESH_GITHUB_ID?.trim();
  const clientSecret = env.STUDIO_FRESH_GITHUB_SECRET?.trim();
  if (!clientId || !clientSecret) return { on: false, reason: 'no GitHub sign-in app is set' };
  try {
    return { on: true, secret: sessionSecret(env), clientId, clientSecret };
  } catch (err) {
    return { on: false, reason: err instanceof Error ? err.message : 'no usable secret' };
  }
}

/** Everything a session holds about a person. */
export interface StudioClaims {
  sub: string;
  githubId: string;
  githubLogin: string;
}

/** Keep the account number and username; drop the rest of whatever GitHub sent. */
export function minimalClaims(source: Record<string, unknown> | null | undefined): StudioClaims | null {
  const id = source?.githubId ?? source?.id;
  const login = source?.githubLogin ?? source?.login;
  const githubId = typeof id === 'number' ? String(id) : typeof id === 'string' ? id : '';
  const githubLogin = typeof login === 'string' ? login : '';
  if (!/^\d+$/.test(githubId) || !githubLogin) return null;
  return { sub: githubId, githubId, githubLogin };
}

function cookie(name: string, secure: boolean, maxAge?: number) {
  return {
    name,
    options: { httpOnly: true, sameSite: 'lax' as const, path: '/', secure, ...(maxAge ? { maxAge } : {}) },
  };
}

export function authOptions(state: Extract<SignInState, { on: true }>): NextAuthOptions {
  const secure = process.env.NODE_ENV === 'production';
  return {
    secret: state.secret,
    session: { strategy: 'jwt', maxAge: SESSION_MAX_AGE_SECONDS },
    providers: [
      GitHubProvider({
        clientId: state.clientId,
        clientSecret: state.clientSecret,
        authorization: { params: { scope: GITHUB_SCOPE } },
        // The library's default also fetches the person's email addresses; this asks for the profile only.
        userinfo: {
          url: GITHUB_PROFILE_URL,
          async request({ client, tokens }) {
            return client.userinfo(tokens.access_token as string);
          },
        },
        profile(profile) {
          return { id: String(profile.id), name: profile.login, email: null, image: null };
        },
      }),
    ],
    cookies: {
      sessionToken: cookie(SESSION_COOKIE, secure),
      callbackUrl: cookie('studio-fresh.callback-url', secure),
      csrfToken: cookie('studio-fresh.csrf-token', secure),
      pkceCodeVerifier: cookie('studio-fresh.pkce', secure, 900),
      state: cookie('studio-fresh.state', secure, 900),
      nonce: cookie('studio-fresh.nonce', secure),
    },
    pages: { signIn: '/signin', error: '/signin' },
    callbacks: {
      async jwt({ token, profile }) {
        // At sign-in the profile is GitHub's; afterwards the token is our own.
        const claims = minimalClaims((profile as Record<string, unknown> | undefined) ?? token);
        return (claims ?? {}) as typeof token;
      },
      async session({ session, token }) {
        const claims = minimalClaims(token);
        return { expires: session.expires, user: claims ? { name: claims.githubLogin } : undefined };
      },
    },
  };
}
