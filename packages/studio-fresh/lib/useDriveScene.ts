/**
 * useDriveScene: the page a Drive share link opens (holo/drive-scene.holo, /d#<file id>).
 * Look only. It asks this server for the scene, never Google, so opening a link tells Google
 * nothing about the visitor. The rules for what it says are the share page's (lib/useShared.ts).
 */
import { useEffect, useState } from 'react';
import { fileFromHash } from './drive';
import { MSG_NOT_FOUND, MSG_OFFLINE, MSG_OPENING, sharedOutcomeOf } from './useShared';
import type { SharedOutcome } from './useShared';

export async function openFromDrive(hash: string): Promise<SharedOutcome> {
  const file = fileFromHash(hash);
  if (!file) return { message: MSG_NOT_FOUND, scene: null };
  try {
    const res = await fetch('/api/drive', {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file }),
    });
    const body = ((await res.json().catch(() => null)) ?? {}) as { scene?: unknown };
    return sharedOutcomeOf(res.ok, res.status, body);
  } catch {
    return { message: MSG_OFFLINE, scene: null };
  }
}

export function useDriveScene() {
  const [shown, setShown] = useState<SharedOutcome>({ message: MSG_OPENING, scene: null });
  useEffect(() => {
    let latest = 0;
    const show = () => {
      const ticket = ++latest;
      setShown({ message: MSG_OPENING, scene: null });
      openFromDrive(location.hash).then((outcome) => {
        if (ticket === latest) setShown(outcome);
      });
    };
    show();
    // A second link opened in the same tab changes only the part after "#".
    addEventListener('hashchange', show);
    return () => {
      latest = -1;
      removeEventListener('hashchange', show);
    };
  }, []);
  return { message: shown.message, scene: shown.scene, view: shown.scene ? 'scene' : '' };
}
