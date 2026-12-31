/**
 * useMend: a change the scene on screen offers to make to itself (`mend` in its own files), and the
 * visitor's yes or no.
 *
 * The scene can only offer, and only a change that a hidden copy of it was just rehearsed with
 * (r3f-renderer's utils/rehearse.ts). Nothing changes until the visitor presses yes. Then the server
 * changes that one number in the text, and the scene from before is kept as the way back: with no
 * room for that, nothing is changed.
 *
 * An offer is about the text it was made for. It goes when the scene is another one, when the scene
 * takes it back, and when the visitor says no; the same offer is then not made again for that text.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { NewChange } from './helpers';
import type { BuildOutcome } from './useBuild';
import { plainLine } from './whatChanged';

export type Mend = { part: string; property: string; value: number; was: number; beats: number };

export const MSG_MENDED = 'The scene is changed. The one from before is kept under "What happened here".';
export const MSG_MEND_ERROR = 'Something went wrong. Your scene was not changed.';
export const MSG_MEND_OFFLINE = "Studio can't reach its server right now. Your scene was not changed.";

/** The offer in a window's `scene-mend` event. Null for anything else, and when it takes one back. */
export function mendIn(detail: unknown): Mend | null {
  const { part, property, value, was, beats } = (detail ?? {}) as Partial<Mend>;
  const fine = typeof part === 'string' && part && typeof property === 'string' && property && [value, was, beats].every((n) => Number.isFinite(n));
  return fine ? { part, property, value, was, beats } as Mend : null;
}

/** What it would change, in words. */
export const mendLine = ({ part, property, value, was }: Mend): string => plainLine(`${part}: ${property} from ${was} to ${value}`, 160);
/** The question. A yes to a rehearsal is about a copy, for so long and no longer, and it says so. */
export const mendAsk = (mend: Mend): string =>
  `This scene offers to change itself. ${mendLine(mend)}. A copy with that change stayed right for ${mend.beats} beats. It has not been tried for longer.`;

interface Page {
  code: string;
  /** Not while an idea is being looked at: two scenes are on screen then. */
  single: boolean;
  showMade(made: BuildOutcome, change: NewChange, sure?: boolean): boolean;
  setMessage(message: string): void;
}

export function useMend({ code, single, showMade, setMessage }: Page) {
  const [offered, setOffered] = useState<{ mend: Mend; code: string } | null>(null);
  const refused = useRef(new Set<string>());
  const busy = useRef(false);
  const now = useRef(code);
  now.current = code;
  useEffect(() => {
    if (!single) return;
    const hear = (event: Event) => {
      const mend = mendIn((event as CustomEvent<unknown>).detail);
      setOffered(mend && !refused.current.has(JSON.stringify([code, mendLine(mend)])) ? { mend, code } : null);
    };
    addEventListener('scene-mend', hear);
    return () => removeEventListener('scene-mend', hear);
  }, [code, single]);

  const open = offered?.code === code && single ? offered : null;
  const sayNoMend = useCallback(() => {
    if (open) refused.current.add(JSON.stringify([open.code, mendLine(open.mend)]));
    setOffered(null);
  }, [open]);
  const sayMend = useCallback(async () => {
    if (!open || busy.current) return;
    const { mend, code: about } = open;
    busy.current = true;
    try {
      const res = await fetch('/api/build', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ open: about, mend: { part: mend.part, property: mend.property, value: mend.value } }),
      });
      const body = (await res.json().catch(() => ({}))) as { code?: unknown; scene?: unknown; message?: unknown };
      if (now.current !== about) return; // the scene is another one by now
      if (!res.ok || typeof body.code !== 'string' || !body.scene) {
        setMessage(typeof body.message === 'string' && body.message ? body.message : MSG_MEND_ERROR);
        return;
      }
      const made: BuildOutcome = { status: 'built', message: MSG_MENDED, code: body.code, scene: body.scene };
      if (showMade(made, { who: 'The scene', what: `Mended itself, with your yes. ${mendLine(mend)}`, answer: 'yes' }, true)) setOffered(null);
    } catch {
      if (now.current === about) setMessage(MSG_MEND_OFFLINE);
    } finally {
      busy.current = false;
    }
  }, [open, showMade, setMessage]);
  return { mending: { any: open ? 'yes' : '', ask: open ? mendAsk(open.mend) : '' }, sayMend, sayNoMend };
}
