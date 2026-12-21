/**
 * POST /api/build: turn a plain-words description into a HoloScript scene.
 *
 * The answer carries the scene twice: as the text the AI wrote (code) and as scene data
 * the 3D window draws (scene, from lib/sceneFromCode.ts). A scene Studio cannot read in
 * full, one with nothing in it to see, or one that names picture or model files (which
 * the window would make the visitor's browser fetch) is a failure like any other: no scene.
 *
 * Plain answers only. Every failure says what happened and that nothing was made,
 * in words a visitor can read. No developer text, and never a made-up scene.
 *
 * On a server (production) it needs a signed-in visitor: it is switched off until
 * sign-in is switched on (lib/auth.ts), and then a missing or expired sign-in gets
 * "Please sign in again." instead of a bare refusal. Only the new Studio's own session
 * counts (lib/session.ts); old Studio's is not read. Run on your own computer
 * (development), it needs no sign-in: Joseph's sovereign ruling, 2026-12-21.
 *
 * House AI only (Joseph's ruling 2026-12-20): Brittney runs on the house model server
 * (HoloLlama / HoloServe). Anthropic or any other outside AI is refused before any call,
 * even if the server's settings point at one, so no scene can spend on an outside AI.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { resolveSovereignProvider } from '@holoscript/llm-provider';
import { getToken } from 'next-auth/jwt';
import { minimalClaims, signInState } from '../../lib/auth';
import { SESSION_COOKIE } from '../../lib/session';
import { readScene } from '../../lib/sceneFromCode';

export const MAX_PROMPT_CHARS = 2000;
export const HOUSE_AI = new Set(['holollama', 'holoserve']);
const TIMEOUT_MS = 60_000;

const MSG = {
  method: 'Use POST to build a scene.',
  empty: 'Type what you want to see first.',
  tooLong: `That description is too long. Keep it under ${MAX_PROMPT_CHARS.toLocaleString('en-US')} characters.`,
  off: 'Building is switched off on this server until sign-in opens. Nothing was made.',
  signIn: 'Please sign in again.',
  unavailable: "Studio can't build right now: no AI is connected. Nothing was made.",
  slow: 'The AI took too long to answer. Nothing was made.',
  noScene: 'The AI answered, but not with a scene. Nothing was made.',
  unreadable: 'The AI answered, but its scene had nothing Studio could show. Nothing was made.',
  files: "The AI's scene uses picture or model files, which Studio does not fetch. Nothing was made.",
} as const;

type Reply = { code: string; scene: unknown } | { message: string; signIn?: string };

function timeout(ms: number): Promise<never> {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

export default async function handler(req: NextApiRequest, res: NextApiResponse<Reply>) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ message: MSG.method });
  }
  if (process.env.NODE_ENV === 'production') {
    const signIn = signInState();
    if (!signIn.on) return res.status(503).json({ message: MSG.off });
    const token = await getToken({ req, secret: signIn.secret, cookieName: SESSION_COOKIE }).catch(() => null);
    if (!minimalClaims(token as Record<string, unknown> | null)) {
      return res.status(401).json({ message: MSG.signIn, signIn: '/signin' });
    }
  }

  const raw = (req.body as { prompt?: unknown } | undefined)?.prompt;
  const prompt = typeof raw === 'string' ? raw.trim() : '';
  if (!prompt) return res.status(400).json({ message: MSG.empty });
  if (prompt.length > MAX_PROMPT_CHARS) return res.status(400).json({ message: MSG.tooLong });

  let resolved;
  try {
    resolved = resolveSovereignProvider();
  } catch {
    return res.status(503).json({ message: MSG.unavailable });
  }
  if (!HOUSE_AI.has(resolved.providerName) || resolved.frontierFallback || resolved.hostedBridge) {
    // A visitor sees the same plain answer; the server log says why.
    console.warn(`[studio-fresh] refused non-house AI provider "${resolved.providerName}"`);
    return res.status(503).json({ message: MSG.unavailable });
  }
  const provider = resolved.provider;

  let result: { code?: unknown };
  try {
    result = await Promise.race([
      provider.generateHoloScript({ prompt, targetFormat: 'holo' }),
      timeout(TIMEOUT_MS),
    ]);
  } catch (err) {
    if (err instanceof Error && err.message === 'timeout') {
      return res.status(504).json({ message: MSG.slow });
    }
    // Connection refused, missing key, unknown host: to a visitor these all mean no AI answered.
    return res.status(503).json({ message: MSG.unavailable });
  }

  const code = typeof result?.code === 'string' ? result.code.trim() : '';
  if (!code) return res.status(502).json({ message: MSG.noScene });
  const reading = readScene(code);
  if (!reading.ok) return res.status(502).json({ message: reading.why === 'files' ? MSG.files : MSG.unreadable });
  return res.status(200).json({ code, scene: reading.scene });
}
