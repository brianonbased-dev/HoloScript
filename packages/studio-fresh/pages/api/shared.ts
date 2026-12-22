/**
 * POST /api/shared { code }: the scene behind a share link, for anyone, without signing in.
 *
 * The link's secret code comes in the request's body, never in the address, so no visit log
 * holds it (Harbor's go, 2026-12-22).
 *
 * It answers with the scene data only: not the sharer, not the scene's text. The stored text
 * is read again with readScene on every visit, so a scene Studio would refuse today (for
 * example one that names files on other sites) is not sent to a visitor's browser.
 *
 * 404 means there is no such scene. A store that is switched off, broken or unreadable is
 * 503, so nobody is told a scene is gone when it is not.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { readScene } from '../../lib/sceneFromCode';
import { readShare, shareState } from '../../lib/shareStore';
import { linkId } from '../../lib/useShared';

const NOT_FOUND = { message: 'Scene not found.' };
const CANNOT = { message: "Studio couldn't open this scene right now." };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ message: 'Use POST to open a shared scene.' });
  }
  const store = shareState();
  if (!store.on) return store.kept ? res.status(503).json(CANNOT) : res.status(404).json(NOT_FOUND);
  const secret = linkId((req.body as { code?: unknown } | undefined)?.code);
  if (!secret) return res.status(404).json(NOT_FOUND);
  try {
    const code = await readShare(store.url, secret);
    if (code === null) return res.status(404).json(NOT_FOUND);
    const reading = readScene(code);
    return reading.ok ? res.status(200).json({ scene: reading.scene }) : res.status(503).json(CANNOT);
  } catch {
    return res.status(503).json(CANNOT);
  }
}
