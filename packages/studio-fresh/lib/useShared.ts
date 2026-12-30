/**
 * useShared: the one piece of logic behind the share page (holo/share.holo, /s#<code>).
 *
 * It asks the server for the scene the link names and shows it. Nothing here can change,
 * save or delete a scene, and it never asks who the visitor is.
 *
 * Rules this file keeps:
 *   - The link's secret code sits after the "#", which browsers never send, and goes to the
 *     server in the request's body only. So it is in no web address a server or its host logs,
 *     and in no Referer. The page the server first answers with holds no scene.
 *   - "Not found" is said only when it is true: the server answered that there is no such
 *     scene (404) or that it was deleted (410), or the link could never name one. A server
 *     that is down or broken is a different message, so nobody is told a scene is gone when
 *     it is not.
 *   - No scene is shown unless the server sent one. Never an old one, never a made-up one. A
 *     second link opened in the same tab changes only the part after the "#", so the page
 *     watches for that, clears the old scene at once, and drops any late answer to it.
 *   - A link's code is checked before it is sent.
 *
 * pages/api/shared.ts answers at SHARED_ADDRESS. While no share database is set up, every
 * link says "not found", which is true.
 */
import { useEffect, useState } from 'react';
import { useWalk } from './useWalk';

export const SHARED_ADDRESS = '/api/shared';

export const MSG_OPENING = 'Opening the scene…';
export const MSG_NOT_FOUND = 'Scene not found. It may have been deleted, or the link may be wrong.';
export const MSG_CANNOT_OPEN = "Studio couldn't open this scene right now. Please try again later.";
export const MSG_OFFLINE = "Studio can't reach its server right now. Please try again later.";

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** A link's code or a link's id as sent, or '' when it could never be one. */
export function linkId(sent: unknown): string {
  return typeof sent === 'string' && ID.test(sent) ? sent : '';
}

export type SharedOutcome = { message: string; scene: unknown };

/** What the server's answer means on screen. */
export function sharedOutcomeOf(ok: boolean, httpStatus: number, body: { scene?: unknown }): SharedOutcome {
  if (httpStatus === 404 || httpStatus === 410) return { message: MSG_NOT_FOUND, scene: null };
  const scene = body.scene;
  if (ok && typeof scene === 'object' && scene !== null && !Array.isArray(scene)) return { message: '', scene };
  return { message: MSG_CANNOT_OPEN, scene: null };
}

/** Fetch the scene a share link names, from the part of its address after "#". Never throws. */
export async function openShared(hash: string): Promise<SharedOutcome> {
  const code = linkId(hash.replace(/^#/, ''));
  if (!code) return { message: MSG_NOT_FOUND, scene: null };
  try {
    // no-store: a deleted scene must not come back out of the browser's own cache.
    const res = await fetch(SHARED_ADDRESS, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const body = ((await res.json().catch(() => null)) ?? {}) as { scene?: unknown };
    return sharedOutcomeOf(res.ok, res.status, body);
  } catch {
    return { message: MSG_OFFLINE, scene: null };
  }
}

/**
 * Show the scene the page's link names, now and each time the part after "#" changes. The old
 * scene is cleared before the new one is asked for, and only the newest link's answer shows.
 * Answers with a way to stop.
 */
export function watchLink(openLink: (hash: string) => Promise<SharedOutcome>, show: (outcome: SharedOutcome) => void): () => void {
  let latest = 0;
  const follow = () => {
    const ticket = ++latest;
    show({ message: MSG_OPENING, scene: null });
    void openLink(location.hash).then((outcome) => {
      if (ticket === latest) show(outcome);
    });
  };
  follow();
  addEventListener('hashchange', follow);
  return () => {
    latest = -1;
    removeEventListener('hashchange', follow);
  };
}

/** The scene behind this page's link. `openLink` must be the same function on every draw. */
export function useLinkScene(openLink: (hash: string) => Promise<SharedOutcome>) {
  const [shown, setShown] = useState<SharedOutcome>({ message: MSG_OPENING, scene: null });
  useEffect(() => watchLink(openLink, setShown), [openLink]);
  const view = shown.scene ? 'scene' : '';
  return { message: shown.message, scene: shown.scene, view, ...useWalk(view) };
}

export function useShared() {
  return useLinkScene(openShared);
}
