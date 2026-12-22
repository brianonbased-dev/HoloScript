/**
 * useShare: the Share button and "Your shared links" on the build screen (holo/build.holo).
 *
 * While sharing is off, or the visitor is not signed in, none of it shows. A link is only
 * said to be ready, or deleted, when the server said so. Delete takes two presses, because
 * it cannot be undone.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export const MSG_SHARING = 'Making your link…';
export const MSG_SHARED = 'Your link is ready below. It shows the scene as it is now. If you change the scene, share it again.';
export const MSG_SHARE_ERROR = 'Something went wrong while sharing. Nothing was shared.';
export const MSG_SHARE_OFFLINE = "Studio can't reach its server right now. Check your links below before sharing again.";
export const MSG_CONFIRM = 'Press Delete again to delete that link for good. Anyone who has it will see "Scene not found".';
export const MSG_DELETED = 'That link is deleted.';
export const MSG_DELETE_ERROR = "Studio couldn't delete that link right now. It may still open.";
export const MSG_COPIED = 'Link copied.';
export const MSG_COPY_ERROR = "Couldn't copy the link. Select it below and copy it yourself.";

/** One row of the list: the address to send, and when it was made. */
export type LinkRow = { id: string; address: string; made: string };

export function rowsOf(links: unknown, origin: string): LinkRow[] {
  if (!Array.isArray(links)) return [];
  const rows: LinkRow[] = [];
  for (const link of links as Array<{ id?: unknown; created?: unknown } | null>) {
    if (typeof link?.id !== 'string' || typeof link.created !== 'string') continue;
    rows.push({ id: link.id, address: `${origin}/s/${link.id}`, made: `Shared ${new Date(link.created).toLocaleString()}` });
  }
  return rows;
}

type Answer = { ok: boolean; said: string; body: { on?: unknown; links?: unknown; id?: unknown } };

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
  const [links, setLinks] = useState<LinkRow[]>([]);
  const [shareMessage, setShareMessage] = useState('');
  const busy = useRef(false);
  const confirming = useRef('');

  const refresh = useCallback(async () => {
    const answer = await askShare('GET').catch(() => null);
    if (!answer?.ok) return;
    setOn(answer.body.on === true);
    setLinks(rowsOf(answer.body.links, location.origin));
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const shareScene = useCallback(
    async (code: string) => {
      if (busy.current || !code) return;
      busy.current = true;
      confirming.current = '';
      setShareMessage(MSG_SHARING);
      try {
        const answer = await askShare('POST', { code });
        const made = answer.ok && typeof answer.body.id === 'string';
        if (made) await refresh();
        setShareMessage(made ? MSG_SHARED : answer.said || MSG_SHARE_ERROR);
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
        setShareMessage(MSG_CONFIRM);
        return;
      }
      busy.current = true;
      confirming.current = '';
      try {
        const answer = await askShare('DELETE', { id });
        await refresh();
        setShareMessage(answer.ok ? MSG_DELETED : answer.said || MSG_DELETE_ERROR);
      } catch {
        setShareMessage(MSG_DELETE_ERROR);
      } finally {
        busy.current = false;
      }
    },
    [refresh]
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
    listed: on && links.length > 0 ? 'yes' : '',
    links,
    shareMessage,
    shareScene,
    deleteLink,
    copyLink,
  };
}
