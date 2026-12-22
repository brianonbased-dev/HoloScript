/**
 * /api/share: a signed-in creator's own links (Job 1 step 4). Built switched off
 * (lib/shareStore.ts, lib/auth.ts); only its owner can list or delete a link.
 *
 *   GET     is sharing on for this visitor, which links do they have (id and date only), and
 *                     how many days backups keep a deleted link. `home` says no account number
 *                     is kept, because nobody signs in on their own computer
 *   POST    { code }  make a link to this scene. Its secret code is in this answer and never again
 *   DELETE  { id }    delete one of their links
 *
 * A scene must read cleanly here (readScene) before it is kept: nothing Studio could not
 * show, and nothing that names files a visitor's browser would fetch.
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { readScene } from '../../lib/sceneFromCode';
import { MAX_LINKS, addShare, deleteShare, listShares, shareState } from '../../lib/shareStore';
import { linkId } from '../../lib/useShared';
import { LOCAL_OWNER, visitorOf } from '../../lib/visitor';

const MSG = {
  off: 'Sharing is switched off on this server. Nothing was shared.',
  method: 'Use GET, POST or DELETE.',
  json: 'Send this as JSON.',
  signIn: 'Please sign in again.',
  badScene: "Studio couldn't read this scene, so it was not shared.",
  full: `You have ${MAX_LINKS} shared links, the most Studio keeps. Delete one first. Nothing was shared.`,
  notYours: 'That link was already deleted, or it is not yours.',
  storeShare: "Studio couldn't save your scene right now. Nothing was shared.",
  storeDelete: "Studio couldn't delete that link right now. It may still open.",
  storeList: "Studio couldn't load your links right now.",
} as const;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ message: MSG.method });
  }
  const store = shareState();
  const visitor = await visitorOf(req);

  if (req.method === 'GET') {
    if (!store.on || (visitor.owner === null && visitor.why === 'off')) return res.status(200).json({ on: false, links: [] });
    const { backupDays } = store;
    if (visitor.owner === null) return res.status(200).json({ on: false, links: [], backupDays });
    try {
      return res.status(200).json({
        on: true,
        backupDays,
        ...(visitor.owner === LOCAL_OWNER ? { home: true } : {}),
        links: await listShares(store.url, visitor.owner),
      });
    } catch {
      return res.status(503).json({ message: MSG.storeList });
    }
  }

  if (!store.on || (visitor.owner === null && visitor.why === 'off')) return res.status(503).json({ message: MSG.off });
  if (visitor.owner === null) return res.status(401).json({ message: MSG.signIn, signIn: '/signin' });
  // A form on another site can send a visitor here, but not as JSON.
  if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return res.status(415).json({ message: MSG.json });
  const body = req.body as { code?: unknown; id?: unknown } | undefined;

  if (req.method === 'POST') {
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!readScene(code).ok) return res.status(400).json({ message: MSG.badScene });
    try {
      const made = await addShare(store.url, visitor.owner, code);
      return made ? res.status(201).json(made) : res.status(409).json({ message: MSG.full });
    } catch {
      return res.status(503).json({ message: MSG.storeShare });
    }
  }

  const id = linkId(body?.id);
  try {
    const gone = id ? await deleteShare(store.url, visitor.owner, id) : false;
    return gone ? res.status(200).json({ deleted: true }) : res.status(404).json({ message: MSG.notYours });
  } catch {
    return res.status(503).json({ message: MSG.storeDelete });
  }
}
