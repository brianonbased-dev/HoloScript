/**
 * useBuild: the one piece of logic behind the build screen (holo/build.holo).
 *
 * Rule this file exists to keep: when a build fails, the page shows NO scene.
 * Never an old one, never a made-up one. Studio's first version (2026-02-13) fell back
 * to a canned "mock" scene when no AI answered; this must never do that.
 *
 * A build counts only when the answer carries both the scene text (code) and the scene
 * data the 3D window draws (scene). Anything less is a failure, with the scene cleared.
 *
 * Changing a scene (Job 1 step 3) follows the same rule for the answer, but a failed change
 * keeps the scene the visitor already had, and says "Your scene was not changed." That
 * scene is theirs and still true; clearing it would throw their work away. A new Build
 * still clears everything first.
 *
 * A scene the window can show only part of says so: "Your scene is ready. Studio can't show
 * this yet: fog."
 *
 * Only the newest request may change the screen: an older answer that arrives late (a
 * change sent before a new Build) is dropped.
 *
 * What the screen shows is reported apart from the status, because the screen's show/hide
 * rule matches one value: `view` is "scene" while there is a scene to show, and `signin`
 * is "yes" when the sign-in link should show.
 */
import { useCallback, useRef, useState } from 'react';
import { notShownNote } from './whatStudioShows';

export type BuildStatus = 'idle' | 'building' | 'built' | 'unavailable' | 'signin' | 'error';

export const MSG_EMPTY = 'Type what you want to see first.';
export const MSG_BUILDING = 'Building your scene…';
export const MSG_BUILT = 'Your scene is ready.';
export const MSG_UNAVAILABLE = "Studio can't build right now: no AI is connected. Nothing was made.";
export const MSG_ERROR = 'Something went wrong while building. Nothing was made.';
export const MSG_OFFLINE = "Studio can't reach its server right now. Nothing was made.";
export const MSG_SIGNIN = 'Please sign in again.';
export const MSG_CHANGE_EMPTY = 'Type what to change first. Your scene was not changed.';
export const MSG_CHANGING = 'Changing your scene…';
export const MSG_CHANGED = 'Your scene is changed.';
export const MSG_CHANGE_ERROR = 'Something went wrong while changing. Your scene was not changed.';
export const MSG_CHANGE_OFFLINE = "Studio can't reach its server right now. Your scene was not changed.";
export const MSG_CHANGE_SIGNIN = 'Please sign in again. Your scene was not changed.';

/** What a failed answer means on screen. Never a bare error code. */
export function failureFor(httpStatus: number, said: string): { status: BuildStatus; message: string } {
  if (httpStatus === 401) return { status: 'signin', message: MSG_SIGNIN };
  if (httpStatus === 503) return { status: 'unavailable', message: said || MSG_UNAVAILABLE };
  return { status: 'error', message: said || MSG_ERROR };
}

export type BuildOutcome = { status: BuildStatus; message: string; code: string; scene: unknown };

/** Scene data is an object (never a list, text or nothing). */
function isSceneData(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The sentence naming what the window will not show. A list Studio cannot read is said too, not skipped. */
function saidMissing(missing: unknown): string {
  if (missing === undefined) return '';
  if (Array.isArray(missing) && missing.every((item) => typeof item === 'string')) return notShownNote(missing);
  return ' Some of it may not show.';
}

/** What the server's answer means on screen: a built scene only with both its text and its data. */
export function outcomeOf(ok: boolean, httpStatus: number, body: { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown }): BuildOutcome {
  if (ok && typeof body.code === 'string' && body.code.trim() && isSceneData(body.scene)) {
    return { status: 'built', message: MSG_BUILT + saidMissing(body.missing), code: body.code, scene: body.scene };
  }
  const said = !ok && typeof body.message === 'string' && body.message ? body.message : '';
  return { ...failureFor(ok ? 500 : httpStatus, said), code: '', scene: null };
}

/**
 * What a change's answer means on screen. A changed scene only with both its text and its
 * data; anything else keeps the scene the visitor had (`code`, `scene`) and says it was not
 * changed.
 */
export function changeOutcomeOf(
  ok: boolean,
  httpStatus: number,
  body: { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown },
  code: string,
  scene: unknown
): BuildOutcome {
  if (ok && typeof body.code === 'string' && body.code.trim() && isSceneData(body.scene)) {
    return { status: 'built', message: MSG_CHANGED + saidMissing(body.missing), code: body.code, scene: body.scene };
  }
  if (!ok && httpStatus === 401) return { status: 'signin', message: MSG_CHANGE_SIGNIN, code, scene };
  const said = !ok && typeof body.message === 'string' && body.message ? body.message : '';
  return { status: 'built', message: said || MSG_CHANGE_ERROR, code, scene };
}

/** "scene" while there is a scene to show (text and data), else "". */
export function viewOf(code: string, scene: unknown): string {
  return code && isSceneData(scene) ? 'scene' : '';
}

export function useBuild() {
  const [status, setStatus] = useState<BuildStatus>('idle');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [scene, setScene] = useState<unknown>(null);
  // Counts requests; an answer is shown only if no newer request has started since.
  const latest = useRef(0);

  const show = useCallback((outcome: BuildOutcome) => {
    setCode(outcome.code);
    setScene(outcome.scene);
    setStatus(outcome.status);
    setMessage(outcome.message);
  }, []);

  const build = useCallback(async (prompt: string) => {
    const ticket = ++latest.current;
    const words = typeof prompt === 'string' ? prompt.trim() : '';
    // Clear any previous scene before anything else, so a failure can never leave it showing.
    setCode('');
    setScene(null);
    if (!words) {
      setStatus('idle');
      setMessage(MSG_EMPTY);
      return;
    }
    setStatus('building');
    setMessage(MSG_BUILDING);
    try {
      const res = await fetch('/api/build', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: words }),
      });
      const body = (await res.json().catch(() => ({}))) as { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown };
      if (ticket !== latest.current) return;
      show(outcomeOf(res.ok, res.status, body));
    } catch {
      if (ticket !== latest.current) return;
      setStatus('error');
      setMessage(MSG_OFFLINE);
    }
  }, [show]);

  const change = useCallback(
    async (request: string) => {
      const words = typeof request === 'string' ? request.trim() : '';
      // The scene being changed: the one on screen when the visitor pressed Change.
      const had = { code, scene };
      if (!viewOf(had.code, had.scene)) return;
      if (!words) {
        setMessage(MSG_CHANGE_EMPTY);
        return;
      }
      const ticket = ++latest.current;
      setStatus('building');
      setMessage(MSG_CHANGING);
      try {
        const res = await fetch('/api/build', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt: words, current: had.code }),
        });
        const body = (await res.json().catch(() => ({}))) as { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown };
        if (ticket !== latest.current) return;
        show(changeOutcomeOf(res.ok, res.status, body, had.code, had.scene));
      } catch {
        if (ticket !== latest.current) return;
        show({ status: 'built', message: MSG_CHANGE_OFFLINE, code: had.code, scene: had.scene });
      }
    },
    [code, scene, show]
  );

  const view = viewOf(code, scene);
  const signin = status === 'signin' ? 'yes' : '';
  return { status, message, code, scene, view, signin, build, change };
}
