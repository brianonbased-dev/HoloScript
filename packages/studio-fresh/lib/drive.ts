/**
 * drive: sharing a scene from the creator's own Google Drive, the server's half (Joseph's
 * ruling C, 2026-12-22). Built switched off.
 *
 * The scene is a file in the creator's Drive. The house keeps nothing: no copy, no record of
 * the link, no account number, and no key to anyone's Drive. The creator's own page writes and
 * deletes the file (lib/useDrive.ts) with a permission this server never sees.
 *
 * What is here only opens a link: it reads one file that Google lets anyone with the link read,
 * so the visitor's browser never talks to Google. Rules (test/drive.test.ts):
 *   - Off unless STUDIO_FRESH_DRIVE is exactly "on" and the house's own Google app is set
 *     (STUDIO_FRESH_GOOGLE_CLIENT_ID and STUDIO_FRESH_GOOGLE_API_KEY).
 *   - It asks Google's Drive address and no other, for a file id that is checked first.
 *   - A file in the trash counts as gone. A file too large to be a scene is not fetched.
 */
export const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
/** Larger than any scene Studio makes (pages/api/build.ts stops at 20,000 characters). */
export const MAX_FILE_BYTES = 80_000;
const FILE_ID = /^[A-Za-z0-9_-]{10,128}$/;

type Env = Record<string, string | undefined>;
export type DriveState = { on: true; clientId: string; apiKey: string } | { on: false };

export function driveState(env: Env = process.env): DriveState {
  // Setting names are spelled out: the fence scan refuses property names built at run time.
  const clientId = env.STUDIO_FRESH_GOOGLE_CLIENT_ID?.trim() ?? '';
  const apiKey = env.STUDIO_FRESH_GOOGLE_API_KEY?.trim() ?? '';
  if (env.STUDIO_FRESH_DRIVE?.trim() !== 'on' || !apiKey) return { on: false };
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)) return { on: false };
  return { on: true, clientId, apiKey };
}

/** The file id in a Drive share link (/d#<id>), or '' when it could never name a file. */
export function fileFromHash(hash: string): string {
  const id = hash.replace(/^#/, '');
  return FILE_ID.test(id) ? id : '';
}

/** The text of a file anyone with the link may read. Null when Google says there is none. */
export async function readDriveFile(file: string, apiKey: string): Promise<string | null> {
  if (!FILE_ID.test(file)) return null;
  const ask = (query: string) =>
    fetch(`${DRIVE_FILES}/${file}?${query}`, {
      // The key goes in a header, so it is in no address and no log of addresses.
      headers: { 'x-goog-api-key': apiKey },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });
  const about = await ask('fields=trashed,size');
  if (about.status === 404) return null;
  if (!about.ok) throw new Error(`Drive answered ${about.status}`);
  const { trashed, size } = (await about.json()) as { trashed?: unknown; size?: unknown };
  if (trashed === true) return null;
  if (!(Number(size) <= MAX_FILE_BYTES)) throw new Error('not the size of a scene');
  const got = await ask('alt=media');
  if (got.status === 404) return null;
  if (!got.ok) throw new Error(`Drive answered ${got.status}`);
  return got.text();
}
