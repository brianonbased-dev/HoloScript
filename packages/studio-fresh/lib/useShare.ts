/**
 * useShare: the Share button and "Your shared links" on the build screen (holo/build.holo).
 *
 * While sharing is off, or the visitor is not signed in, none of it shows. A link is only
 * said to be live, or deleted, when the server said so. Share asks first. Delete takes two
 * presses, because it cannot be undone.
 *
 * Studio keeps a link's secret code hashed only, so its address can be shown just once, when
 * the link is made. The list has dates and Delete, nothing that opens a scene.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { DELETE_ASK, withDays } from './shareNote';
import { useDrive } from './useDrive';

export const MSG_SHARING = 'Making your link…';
export const MSG_SHARED = "Copy the link now: Studio can't show it again. It opens the scene as it is now, so if you change the scene, share it again.";
export const MSG_SHARE_ERROR = 'Something went wrong while sharing. Nothing was shared.';
export const MSG_SHARE_OFFLINE = "Studio can't reach its server right now. Check your links below: delete any new one you didn't get to copy.";
export const MSG_PRESS_AGAIN = 'Press Delete again to confirm.';
export const MSG_DELETED = 'That link is deleted.';
export const MSG_DELETE_ERROR = "Studio couldn't delete that link right now. It may still open.";
export const MSG_COPIED = 'Link copied.';
export const MSG_COPY_ERROR = "Couldn't copy the link. Select it above and copy it yourself.";

/** One row of the list: when the link was made. `id` is for Delete and opens nothing. */
export type LinkRow = { id: string; made: string };

export function rowsOf(links: unknown): LinkRow[] {
  if (!Array.isArray(links)) return [];
  const rows: LinkRow[] = [];
  for (const link of links as Array<{ id?: unknown; created?: unknown } | null>) {
    if (typeof link?.id !== 'string' || typeof link.created !== 'string') continue;
    rows.push({ id: link.id, made: `Shared ${new Date(link.created).toLocaleString()}` });
  }
  return rows;
}

type Answer = { ok: boolean; said: string; body: { on?: unknown; home?: unknown; links?: unknown; id?: unknown; secret?: unknown; backupDays?: unknown } };

/** One call to /api/share. Throws only when the server cannot be reached. */
export async function askShare(method: 'GET' | 'POST' | 'DELETE', sent?: { code: string } | { id: string }): Promise<Answer> {
  const res = await fetch('/api/share', {
    method,
    cache: 'no-store',
    ...(sent ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) } : {}),
  });
  const body = ((await res.json().catch(() => null)) ?? {}) as Answer['body'] & { message?: unknown };
  return { ok: res.ok, said: typeof body.message === 'string' ? body.message : '', body };
}

export function useShare() {
  const [on, setOn] = useState(false);
  const [home, setHome] = useState(false);
  const [asking, setAsking] = useState(false);
  const [made, setMade] = useState({ id: '', address: '' });
  const [deleteAsk, setDeleteAsk] = useState('');
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [shareMessage, setShareMessage] = useState('');
  const busy = useRef(false);
  const confirming = useRef('');

  const refresh = useCallback(async () => {
    const answer = await askShare('GET').catch(() => null);
    if (!answer?.ok) return;
    const ask = withDays(DELETE_ASK, answer.body.backupDays);
    setDeleteAsk(ask);
    // Without the number of backup days Studio could not say what Delete does, so nothing shows.
    setOn(answer.body.on === true && ask !== '');
    setHome(answer.body.home === true);
    setLinks(rowsOf(answer.body.links));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const askToShare = useCallback(() => {
    if (busy.current) return;
    confirming.current = '';
    setShareMessage('');
    setAsking(true);
  }, []);

  const dontShare = useCallback(() => setAsking(false), []);

  // The question takes the keyboard, so it is read out and Enter does not share by accident.
  useEffect(() => {
    if (asking) document.getElementById('share-cancel')?.focus();
  }, [asking]);

  const shareScene = useCallback(
    async (code: string) => {
      if (busy.current || !code) return;
      busy.current = true;
      confirming.current = '';
      setAsking(false);
      setShareMessage(MSG_SHARING);
      try {
        const answer = await askShare('POST', { code });
        const { id, secret } = answer.body;
        if (answer.ok && typeof id === 'string' && typeof secret === 'string') {
          setMade({ id, address: `${location.origin}/s#${secret}` });
          setShareMessage(MSG_SHARED);
          await refresh();
        } else {
          setShareMessage(answer.said || MSG_SHARE_ERROR);
        }
      } catch {
        setShareMessage(MSG_SHARE_OFFLINE);
      } finally {
        busy.current = false;
      }
    },
    [refresh]
  );

  const deleteLink = useCallback(
    async (id: string) => {
      if (busy.current) return;
      if (confirming.current !== id) {
        confirming.current = id;
        setShareMessage(`${deleteAsk} ${MSG_PRESS_AGAIN}`);
        return;
      }
      busy.current = true;
      confirming.current = '';
      try {
        const answer = await askShare('DELETE', { id });
        if (answer.ok) setMade((shown) => (shown.id === id ? { id: '', address: '' } : shown));
        await refresh();
        setShareMessage(answer.ok ? MSG_DELETED : answer.said || MSG_DELETE_ERROR);
      } catch {
        setShareMessage(MSG_DELETE_ERROR);
      } finally {
        busy.current = false;
      }
    },
    [deleteAsk, refresh]
  );

  const copyLink = useCallback(async (address: string) => {
    confirming.current = '';
    try {
      await navigator.clipboard.writeText(address);
      setShareMessage(MSG_COPIED);
    } catch {
      setShareMessage(MSG_COPY_ERROR);
    }
  }, []);

  return {
    sharing: on ? 'yes' : '',
    // Which note is true: at home nobody signs in, so no account number is kept.
    keeps: on ? (home ? 'scene' : 'account') : '',
    shareReady: on && !asking ? 'yes' : '',
    asking: on && asking ? 'yes' : '',
    made: on && made.address ? 'yes' : '',
    newLink: made.address,
    listed: on && links.length > 0 ? 'yes' : '',
    links,
    shareMessage,
    askToShare,
    dontShare,
    shareScene,
    deleteLink,
    copyLink,
  };
}

/** Both ways to share, for the build screen: a link Studio keeps, or the creator's own Google Drive. */
export function useSharing() {
  return { ...useShare(), ...useDrive() };
}
