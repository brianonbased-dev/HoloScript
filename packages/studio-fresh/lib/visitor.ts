/**
 * Who is asking? The same rule as Build (pages/api/build.ts): on a server, only the new
 * Studio's own sign-in counts, and nothing works while sign-in is off. On your own computer
 * (development) no sign-in is needed, and everything belongs to "local".
 */
import type { NextApiRequest } from 'next';
import { getToken } from 'next-auth/jwt';
import { minimalClaims, signInState } from './auth';
import { SESSION_COOKIE } from './session';

export const LOCAL_OWNER = 'local';

/** The sharer's GitHub account number, "local", or why there is none. */
export async function visitorOf(req: NextApiRequest): Promise<{ owner: string } | { owner: null; why: 'off' | 'signin' }> {
  if (process.env.NODE_ENV !== 'production') return { owner: LOCAL_OWNER };
  const signIn = signInState();
  if (!signIn.on) return { owner: null, why: 'off' };
  const token = await getToken({ req, secret: signIn.secret, cookieName: SESSION_COOKIE }).catch(() => null);
  const claims = minimalClaims(token as Record<string, unknown> | null);
  return claims ? { owner: claims.githubId } : { owner: null, why: 'signin' };
}
