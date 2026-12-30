/**
 * The new Studio's sign-in endpoints (next-auth). Switched off unless lib/auth.ts
 * signInState() says on; while off, every sign-in address answers 404.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import NextAuth from 'next-auth';
import { authOptions, signInState } from '../../../lib/auth';

export const MSG_SIGNIN_OFF = 'Sign-in is switched off on this server.';

export default async function auth(req: NextApiRequest, res: NextApiResponse) {
  const state = signInState();
  if (!state.on) return res.status(404).json({ message: MSG_SIGNIN_OFF });
  return NextAuth(req, res, authOptions(state));
}
