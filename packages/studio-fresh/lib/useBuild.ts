/**
 * useBuild: the one piece of logic behind the build screen (holo/build.holo).
 *
 * Rule this file exists to keep: when a build fails, the page shows NO scene.
 * Never an old one, never a made-up one. Studio's first version (2026-02-13) fell back
 * to a canned "mock" scene when no AI answered; this must never do that.
 *
 * A build counts only when the answer carries both the scene text (code) and the scene
 * data the 3D window draws (scene). Anything less is a failure, with the scene cleared.
 */
import { useCallback, useState } from 'react';

export type BuildStatus = 'idle' | 'building' | 'built' | 'unavailable' | 'signin' | 'error';

export const MSG_EMPTY = 'Type what you want to see first.';
export const MSG_BUILDING = 'Building your scene…';
export const MSG_BUILT = 'Your scene is ready.';
export const MSG_UNAVAILABLE = "Studio can't build right now: no AI is connected. Nothing was made.";
export const MSG_ERROR = 'Something went wrong while building. Nothing was made.';
export const MSG_OFFLINE = "Studio can't reach its server right now. Nothing was made.";
export const MSG_SIGNIN = 'Please sign in again.';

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

/** What the server's answer means on screen: a built scene only with both its text and its data. */
export function outcomeOf(ok: boolean, httpStatus: number, body: { code?: unknown; scene?: unknown; message?: unknown }): BuildOutcome {
  if (ok && typeof body.code === 'string' && body.code.trim() && isSceneData(body.scene)) {
    return { status: 'built', message: MSG_BUILT, code: body.code, scene: body.scene };
  }
  const said = !ok && typeof body.message === 'string' && body.message ? body.message : '';
  return { ...failureFor(ok ? 500 : httpStatus, said), code: '', scene: null };
}

export function useBuild() {
  const [status, setStatus] = useState<BuildStatus>('idle');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [scene, setScene] = useState<unknown>(null);

  const build = useCallback(async (prompt: string) => {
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
      const body = (await res.json().catch(() => ({}))) as { code?: unknown; scene?: unknown; message?: unknown };
      const outcome = outcomeOf(res.ok, res.status, body);
      setCode(outcome.code);
      setScene(outcome.scene);
      setStatus(outcome.status);
      setMessage(outcome.message);
    } catch {
      setStatus('error');
      setMessage(MSG_OFFLINE);
    }
  }, []);

  return { status, message, code, scene, build };
}
