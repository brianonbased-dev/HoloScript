/**
 * useShared: the one piece of logic behind the share page (holo/share.holo, /s/<id>).
 *
 * It asks the server for the scene the link names and shows it. Nothing here can change,
 * save or delete a scene, and it never asks who the visitor is.
 *
 * Rules this file keeps:
 *   - "Not found" is said only when it is true: the server answered that there is no such
 *     scene (404) or that it was deleted (410), or the link could never name one. A server
 *     that is down or broken is a different message, so nobody is told a scene is gone when
 *     it is not.
 *   - No scene is shown unless the server sent one. Never an old one, never a made-up one.
 *   - A link's id is checked before it is sent, so a crafted link cannot steer the page to
 *     another address on this server.
 *
 * Nothing answers at SHARED_ADDRESS yet: where shared scenes are kept is Joseph's open
 * choice. Until it is built, every link says "not found", which is true. Whatever answers
 * there must read the scene with readScene (lib/sceneFromCode.ts) before sending it, so a
 * shared scene cannot make a visitor's browser fetch files from other sites.
 */
import { useEffect, useState } from 'react';

export const SHARED_ADDRESS = '/api/shared/';

export const MSG_OPENING = 'Opening the scene…';
export const MSG_NOT_FOUND = 'Scene not found. It may have been deleted, or the link may be wrong.';
export const MSG_CANNOT_OPEN = "Studio couldn't open this scene right now. Please try again later.";
export const MSG_OFFLINE = "Studio can't reach its server right now. Please try again later.";

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The id in a share page's address (/s/<id>), or '' when the address could never name a scene. */
export function idFromPath(path: string): string {
  const match = /^\/s\/([^/]+)\/?$/.exec(path);
  return match && ID.test(match[1]) ? match[1] : '';
}

export type SharedOutcome = { message: string; scene: unknown };

/** What the server's answer means on screen. */
export function sharedOutcomeOf(ok: boolean, httpStatus: number, body: { scene?: unknown }): SharedOutcome {
  if (httpStatus === 404 || httpStatus === 410) return { message: MSG_NOT_FOUND, scene: null };
  const scene = body.scene;
  if (ok && typeof scene === 'object' && scene !== null && !Array.isArray(scene)) return { message: '', scene };
  return { message: MSG_CANNOT_OPEN, scene: null };
}

/** Fetch the scene a share page's address names. Never throws. */
export async function openShared(path: string): Promise<SharedOutcome> {
  const id = idFromPath(path);
  if (!id) return { message: MSG_NOT_FOUND, scene: null };
  try {
    // no-store: a deleted scene must not come back out of the browser's own cache.
    const res = await fetch(`${SHARED_ADDRESS}${id}`, { cache: 'no-store', credentials: 'omit' });
    const body = ((await res.json().catch(() => null)) ?? {}) as { scene?: unknown };
    return sharedOutcomeOf(res.ok, res.status, body);
  } catch {
    return { message: MSG_OFFLINE, scene: null };
  }
}

export function useShared() {
  const [shown, setShown] = useState<SharedOutcome>({ message: MSG_OPENING, scene: null });

  useEffect(() => {
    let live = true;
    openShared(location.pathname).then((outcome) => {
      if (live) setShown(outcome);
    });
    return () => {
      live = false;
    };
  }, []);

  return { message: shown.message, scene: shown.scene, view: shown.scene ? 'scene' : '' };
}
