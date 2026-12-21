/**
 * useBuild: the one piece of logic behind the build screen (holo/build.holo).
 *
 * Rule this file exists to keep: when a build fails, the page shows NO scene.
 * Never an old one, never a made-up one. Studio's first version (2026-02-13) fell back
 * to a canned "mock" scene when no AI answered; this must never do that.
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

export function useBuild() {
  const [status, setStatus] = useState<BuildStatus>('idle');
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');

  const build = useCallback(async (prompt: string) => {
    const words = typeof prompt === 'string' ? prompt.trim() : '';
    // Clear any previous scene before anything else, so a failure can never leave it showing.
    setCode('');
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
      const body = (await res.json().catch(() => ({}))) as { code?: unknown; message?: unknown };
      if (res.ok && typeof body.code === 'string' && body.code.trim()) {
        setCode(body.code);
        setStatus('built');
        setMessage(MSG_BUILT);
        return;
      }
      const said = typeof body.message === 'string' && body.message ? body.message : '';
      const failed = failureFor(res.status, said);
      setStatus(failed.status);
      setMessage(failed.message);
    } catch {
      setStatus('error');
      setMessage(MSG_OFFLINE);
    }
  }, []);

  return { status, message, code, build };
}
