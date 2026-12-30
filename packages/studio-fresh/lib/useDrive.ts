/**
 * useDrive: "Share from my Google Drive" on the build screen (Joseph's ruling C, 2026-12-22).
 * Hidden while the server has it off (lib/drive.ts).
 *
 * The creator's own page does the work: it saves the scene as a file in their Drive, lets
 * anyone with the link read it, lists those files and deletes them. Rules (test/drive.test.ts):
 *   - Google is asked for one permission, drive.file: only the files Studio itself makes.
 *   - The permission (a token, about an hour) is held in this page's memory. It is never sent
 *     to Studio's server, saved, or put in an address.
 *   - An answer from Google counts only when it carries this page's own random state.
 *   - A link is said to be live only when both steps worked. If the file was saved but could
 *     not be shared, it is taken out again.
 *   - Delete takes two presses and removes the file for good, not to the trash, where others
 *     could still open it.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DRIVE_FILES } from './drive';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const GOOGLE_ASK = 'https://accounts.google.com/o/oauth2/v2/auth';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
/** How the page Google sends the creator back to (/drive) hands its answer to this one. */
export const DRIVE_CHANNEL = 'studio-fresh-drive';

export const MSG_DRIVE_WAITING = "Waiting for Google. Finish in the window that opened. If you closed it, press the button again.";
export const MSG_DRIVE_BLOCKED = 'Your browser blocked the Google window. Allow it for this site, then try again. Nothing was shared.';
export const MSG_DRIVE_REFUSED = "Studio didn't get permission to use your Google Drive. Nothing was shared.";
export const MSG_DRIVE_SAVING = 'Saving your scene to your Google Drive…';
export const MSG_DRIVE_SHARED = 'Link live — anyone with it can view. The file is in your Google Drive.';
export const MSG_DRIVE_ERROR = "Studio couldn't save to your Google Drive right now. Nothing was shared.";
export const MSG_DRIVE_LEFT = "Google wouldn't let anyone with the link open the file. It is not shared, but a copy may be left in your Drive.";
export const MSG_DRIVE_NOT_ALLOWED = "Google wouldn't let anyone with the link open the file. Some work and school accounts don't allow it. Nothing was shared.";
export const MSG_DRIVE_LIST_ERROR = "Studio couldn't load your Google Drive links right now.";
export const MSG_DRIVE_NONE = 'No links from your Google Drive yet.';
export const DRIVE_DELETE_ASK =
  'Delete this link? It stops working now, and the file is deleted from your Google Drive for good. Press Delete again to confirm.';
export const MSG_DRIVE_DELETED = 'That link and its file are deleted.';
export const MSG_DRIVE_DELETE_ERROR = "Studio couldn't delete that link right now. It may still open.";
export const MSG_DRIVE_AGAIN = 'Google needs your permission again. Press the button once more.';

/** Where the creator is sent to give permission. */
export function askAddress(clientId: string, origin: string, state: string): string {
  const query = new URLSearchParams({
    client_id: clientId,
    redirect_uri: `${origin}/drive`,
    response_type: 'token',
    scope: DRIVE_SCOPE,
    state,
  });
  return `${GOOGLE_ASK}?${query}`;
}

/** The permission in Google's answer: null when it isn't for this page, '' when it was refused. */
export function tokenFrom(answer: unknown, state: string): string | null {
  if (typeof answer !== 'string' || !state) return null;
  const said = new URLSearchParams(answer.replace(/^#/, ''));
  if (said.get('state') !== state) return null;
  const allowed = (said.get('scope') ?? '').split(' ').includes(DRIVE_SCOPE);
  return allowed ? (said.get('access_token') ?? '') : '';
}

export type DriveLink = { id: string; address: string; made: string };
/** What Google refused, by its number. */
class DriveError extends Error {
  constructor(readonly status: number) {
    super(`Drive answered ${status}`);
  }
}

async function ask(token: string, address: string, method = 'GET', body?: Blob | string, type?: string): Promise<Response> {
  const res = await fetch(address, {
    method,
    cache: 'no-store',
    headers: { authorization: `Bearer ${token}`, ...(type ? { 'content-type': type } : {}) },
    body,
  });
  if (!res.ok) throw new DriveError(res.status);
  return res;
}

/** Save a scene in the creator's Drive and let anyone with the link read it. 'live', or what went wrong. */
export async function saveToDrive(token: string, code: string, when: Date): Promise<string> {
  const about = {
    name: `Studio scene ${when.toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}.holo`,
    mimeType: 'text/plain',
    appProperties: { studioFresh: 'scene' },
  };
  const edge = `studio-fresh-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16)).join('')}`;
  const parts = [
    `--${edge}`, 'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(about),
    `--${edge}`, 'Content-Type: text/plain; charset=UTF-8', '', code, `--${edge}--`, '',
  ].join('\r\n');
  const made = (await (
    await ask(token, `${DRIVE_UPLOAD}?uploadType=multipart&fields=id`, 'POST', parts, `multipart/related; boundary=${edge}`)
  ).json()) as { id?: unknown };
  if (typeof made.id !== 'string') throw new Error('no file id');
  try {
    await ask(token, `${DRIVE_FILES}/${made.id}/permissions`, 'POST', JSON.stringify({ role: 'reader', type: 'anyone' }), 'application/json');
    return 'live';
  } catch {
    const gone = await ask(token, `${DRIVE_FILES}/${made.id}`, 'DELETE').then(() => true, () => false);
    return gone ? MSG_DRIVE_NOT_ALLOWED : MSG_DRIVE_LEFT;
  }
}

/** The creator's own Studio files that anyone with the link can open, newest first. */
export async function listDrive(token: string, origin: string): Promise<DriveLink[]> {
  const query = new URLSearchParams({
    q: "appProperties has { key='studioFresh' and value='scene' } and trashed = false",
    fields: 'files(id,createdTime,shared)',
    orderBy: 'createdTime desc',
    pageSize: '200',
  });
  const body = (await (await ask(token, `${DRIVE_FILES}?${query}`)).json()) as { files?: unknown };
  const links: DriveLink[] = [];
  for (const file of Array.isArray(body.files) ? (body.files as Array<{ id?: unknown; createdTime?: unknown; shared?: unknown }>) : []) {
    if (typeof file.id !== 'string' || typeof file.createdTime !== 'string' || file.shared !== true) continue;
    links.push({ id: file.id, address: `${origin}/d#${file.id}`, made: `Shared ${new Date(file.createdTime).toLocaleString()}` });
  }
  return links;
}

/** Delete a file for good. A file that is already gone counts as deleted. */
export async function deleteDrive(token: string, id: string): Promise<void> {
  await ask(token, `${DRIVE_FILES}/${encodeURIComponent(id)}`, 'DELETE').catch((err: unknown) => {
    if (!(err instanceof DriveError) || err.status !== 404) throw err;
  });
}

export function useDrive() {
  const [clientId, setClientId] = useState('');
  const [asking, setAsking] = useState(false);
  const [links, setLinks] = useState<DriveLink[] | null>(null);
  const [message, setMessage] = useState('');
  const token = useRef('');
  const busy = useRef(false);
  const confirming = useRef('');
  /** The one request to Google being waited for, and what to do once it is answered. */
  const waiting = useRef<{ state: string; then: () => Promise<void> } | null>(null);

  useEffect(() => {
    fetch('/api/drive', { cache: 'no-store' })
      .then((res) => res.json())
      .then((body: { on?: unknown; clientId?: unknown }) => {
        if (body.on === true && typeof body.clientId === 'string') setClientId(body.clientId);
      })
      .catch(() => undefined);
    const channel = new BroadcastChannel(DRIVE_CHANNEL);
    channel.onmessage = (event: MessageEvent) => {
      const wanted = waiting.current;
      const got = wanted && tokenFrom(event.data, wanted.state);
      if (!wanted || got === null) return;
      waiting.current = null;
      if (!got) return setMessage(MSG_DRIVE_REFUSED);
      token.current = got;
      void wanted.then();
    };
    return () => channel.close();
  }, []);

  useEffect(() => {
    if (asking) document.getElementById('drive-cancel')?.focus();
  }, [asking]);

  /** Run one piece of Drive work, asking Google for permission first when there is none. */
  const work = useCallback(
    async (job: (permission: string) => Promise<string>, failed: string) => {
      const run = async () => {
        if (busy.current) return;
        busy.current = true;
        try {
          setMessage(await job(token.current));
        } catch (err) {
          const expired = err instanceof DriveError && err.status === 401;
          if (expired) token.current = '';
          setMessage(expired ? MSG_DRIVE_AGAIN : failed);
        } finally {
          busy.current = false;
        }
      };
      if (token.current) return run();
      const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      waiting.current = { state, then: run };
      setMessage(MSG_DRIVE_WAITING);
      if (!open(askAddress(clientId, location.origin, state), 'studio-fresh-drive', 'popup,width=520,height=680')) {
        waiting.current = null;
        setMessage(MSG_DRIVE_BLOCKED);
      }
    },
    [clientId]
  );

  const askDrive = useCallback(() => {
    if (busy.current) return;
    confirming.current = '';
    setMessage('');
    setAsking(true);
  }, []);
  const dontDrive = useCallback(() => setAsking(false), []);

  const shareToDrive = useCallback(
    async (code: string) => {
      if (busy.current || !code) return;
      setAsking(false);
      await work(async (permission) => {
        setMessage(MSG_DRIVE_SAVING);
        const said = await saveToDrive(permission, code, new Date());
        if (said !== 'live') return said;
        // The link is live even if the list can't be read just now.
        const listed = await listDrive(permission, location.origin).catch(() => null);
        if (listed) setLinks(listed);
        return listed ? MSG_DRIVE_SHARED : `${MSG_DRIVE_SHARED} ${MSG_DRIVE_LIST_ERROR}`;
      }, MSG_DRIVE_ERROR);
    },
    [work]
  );

  const showDrive = useCallback(
    () =>
      work(async (permission) => {
        const listed = await listDrive(permission, location.origin);
        setLinks(listed);
        return listed.length ? '' : MSG_DRIVE_NONE;
      }, MSG_DRIVE_LIST_ERROR),
    [work]
  );

  const deleteFromDrive = useCallback(
    async (id: string) => {
      if (busy.current) return;
      if (confirming.current !== id) {
        confirming.current = id;
        setMessage(DRIVE_DELETE_ASK);
        return;
      }
      confirming.current = '';
      await work(async (permission) => {
        await deleteDrive(permission, id);
        setLinks((shown) => (shown ?? []).filter((link) => link.id !== id));
        return MSG_DRIVE_DELETED;
      }, MSG_DRIVE_DELETE_ERROR);
    },
    [work]
  );

  const copyDrive = useCallback(async (address: string) => {
    confirming.current = '';
    setMessage(await navigator.clipboard.writeText(address).then(() => 'Link copied.', () => "Couldn't copy the link. Select it below and copy it yourself."));
  }, []);

  return {
    driveOn: clientId ? 'yes' : '',
    driveReady: asking ? '' : 'yes',
    driveAsking: asking ? 'yes' : '',
    driveListed: links ? 'yes' : 'no',
    driveLinks: links ?? [],
    driveMessage: message,
    askDrive,
    dontDrive,
    showDrive,
    shareToDrive,
    copyDrive,
    deleteFromDrive,
  };
}
