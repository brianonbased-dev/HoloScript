/**
 * /api/drive: scenes shared from a creator's own Google Drive (lib/drive.ts). Switched off
 * unless the server says so.
 *
 *   GET            is it on, and the house's Google app id (public by design)
 *   POST { file }  the scene in one Drive file that anyone with the link may read
 *
 * The file id comes in the request's body, and in the link after a "#", so it is in no web
 * address this server sees, and a host's visit log cannot hold it.
 * Not found (404) is said only when Google says so; anything else is "couldn't open" (503).
 */
import type { NextApiRequest, NextApiResponse } from 'next';
import { driveState, fileFromHash, readDriveFile } from '../../lib/drive';
import { readScene } from '../../lib/sceneFromCode';

const NOT_FOUND = { message: 'Scene not found.' };
const CANNOT = { message: "Studio couldn't open this scene right now." };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ message: 'Use GET or POST.' });
  }
  const drive = driveState();
  if (req.method === 'GET') return res.status(200).json(drive.on ? { on: true, clientId: drive.clientId } : { on: false });
  if (!drive.on) return res.status(503).json(CANNOT);
  const sent = (req.body as { file?: unknown } | undefined)?.file;
  const file = typeof sent === 'string' ? fileFromHash(sent) : '';
  if (!file) return res.status(404).json(NOT_FOUND);
  try {
    const code = await readDriveFile(file, drive.apiKey);
    if (code === null) return res.status(404).json(NOT_FOUND);
    // The same reading as any scene: one that names files on other sites is not shown.
    const reading = readScene(code);
    return reading.ok ? res.status(200).json({ scene: reading.scene }) : res.status(503).json(CANNOT);
  } catch {
    return res.status(503).json(CANNOT);
  }
}
