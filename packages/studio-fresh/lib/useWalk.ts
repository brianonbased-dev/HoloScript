/**
 * useWalk: whether the visitor is walking in the scene on the page, or looking at it from outside.
 * The buttons, the words under the window and the window itself (`walk`) all follow it.
 *
 * `view` is "scene" while there is one scene on the page to walk in. When that ends, by a failed
 * build or by looking at an idea beside it, so does the walk. Nothing about it is kept or sent.
 * `arrived` counts the times they went to a world to walk in, so they need not press the button.
 */
import { useCallback, useEffect, useState } from 'react';

export function useWalk(view: string, arrived = 0) {
  const [asked, setAsked] = useState(false);
  const here = view === 'scene';
  const walk = asked && here;
  const startWalking = useCallback(() => setAsked(true), []);
  const stopWalking = useCallback(() => setAsked(false), []);

  useEffect(() => {
    if (arrived) setAsked(true);
  }, [arrived]);

  useEffect(() => {
    if (!here) setAsked(false);
  }, [here]);

  // The button that was pressed is gone, so the keyboard goes to the one that took its place. While
  // walking, the window takes it (r3f-renderer's walkAround.ts).
  useEffect(() => {
    if (!walk) return undefined;
    const leave = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAsked(false);
    };
    addEventListener('keydown', leave);
    return () => {
      removeEventListener('keydown', leave);
      setTimeout(() => document.getElementById('start-walking')?.focus({ preventScroll: true }));
    };
  }, [walk]);

  return { walk, standing: walk ? 'walking' : here ? 'looking' : '', startWalking, stopWalking };
}
