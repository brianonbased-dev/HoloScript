/**
 * useHelpers: "Who works here", ideas that wait for a yes or no, and "What happened here", on the
 * build screen (holo/build.holo). What is kept, and the rules for it, are in helpers.ts.
 *
 * A helper's idea is read by the server like any pasted scene, behind the same sign-in and with the
 * same refusals. It changes nothing: it is drawn beside the scene, with what differs worked out from
 * the two scenes (whatChanged.ts). Only Yes puts it in, and only if the way back can be kept.
 *
 * Whatever a helper wrote is shown as plain text.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  TEAM_KEY, addHelper, cardFor, forgetTeam, leaveIdea, markOf, readTeam, refuseIdea, removeHelper,
  type Change, type Helper, type NewChange, type NoSaid, type Team,
} from './helpers';
import { bringsBack } from './askMe';
import { browserStore } from './keepWorkspace';
import { MSG_IDEA_IN, MSG_OPEN_ERROR, MSG_WENT_BACK, openOutcomeOf, noteIn, type BuildOutcome } from './useBuild';
import { whatChanged } from './whatChanged';

export const MSG_NO_IDEA = 'Paste the whole changed scene first. The idea was not left.';
export const MSG_NO_WHY = 'Say in one line what you changed and why. The idea was not left.';
export const MSG_READING = 'Reading the idea…';
export const MSG_IDEA_SIGNIN = 'Please sign in to leave an idea. The idea was not left.';
export const MSG_IDEA_OFFLINE = "Studio can't reach its server right now. The idea was not left.";
export const MSG_IDEA_GONE = 'That idea is no longer waiting.';
export const MSG_SAID_NO = 'You said no. Your scene was not changed.';
export const MSG_NO_NOT_KEPT = "This browser couldn't save your no, so that idea is still waiting. Your scene was not changed.";
export const MSG_STALE =
  "Your scene has changed since this idea was left. Yes puts in the idea's whole scene, so look at what would be changed or removed.";
export const MSG_CARD_COPIED = 'Card copied. Paste it to your AI.';
export const MSG_CARD_NOT_COPIED = "Couldn't copy the card. Select it and copy it yourself.";

/** The answer to an idea Studio could not read: the server's own words, about the idea. */
export function ideaFailure(httpStatus: number, said: unknown): string {
  if (httpStatus === 401) return MSG_IDEA_SIGNIN;
  const words = (typeof said === 'string' && said) || MSG_OPEN_ERROR;
  return `${words.replace('Nothing was opened.', '').trim()} The idea was not left.`;
}

/** What the visitor is told after a No. */
export function saidNo(what: NoSaid): string {
  if (what === 'still waiting') return MSG_NO_NOT_KEPT;
  return what === 'gone' ? MSG_IDEA_GONE : MSG_SAID_NO;
}

/** A time as the visitor reads it: "today, 3:10 PM", or with the date. */
export function whenOf(at: number, now = new Date()): string {
  const then = new Date(at);
  const time = then.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return then.toDateString() === now.toDateString() ? `today, ${time}` : `${then.toLocaleDateString()}, ${time}`;
}


export function changeRow({ id, who, what, answer, at, before }: Change) {
  const answered = answer && ` · you said ${answer}`;
  return { id, what, line: `${who}${answered} · ${whenOf(at)}`, canGo: before ? 'yes' : '' };
}

export function helperRow({ id, name, mark, last }: Helper, waiting: number) {
  const ideas = waiting ? ` · ${waiting} waiting for you` : '';
  return {
    id, title: `${mark} ${name}`, last: `${last ? `Last idea ${whenOf(last)}` : 'No ideas yet'}${ideas}`,
    ideaLabel: `Leave an idea as ${name}`, cardLabel: `Card for ${name}`, removeLabel: `Remove ${name}`,
  };
}

const NOBODY: Team = { next: 1, helpers: [], ideas: [], changes: [], trimmed: false };

type Around = {
  code: string;
  scene: unknown;
  showMade: (made: BuildOutcome, change: NewChange, sure?: boolean) => boolean;
  setMessage: (message: string) => void;
  /** Gone back to before something was taken away. */
  broughtBack: () => void;
};

export function useHelpers({ code, scene, showMade, setMessage, broughtBack }: Around) {
  const [team, setTeam] = useState<Team>(NOBODY);
  const [helperMessage, setHelperMessage] = useState('');
  const [cardId, setCardId] = useState(0);
  const [writerId, setWriterId] = useState(0);
  const [lookingAt, setLookingAt] = useState(0);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const removing = useRef(0);
  const reading = useRef(false);

  const refresh = useCallback(() => setTeam(readTeam(browserStore())), []);
  // Another window may be where the helper works, so its ideas show up here as they are left.
  useEffect(() => {
    refresh();
    const other = (event: StorageEvent) => {
      if (event.key === TEAM_KEY || event.key === null) refresh();
    };
    addEventListener('storage', other);
    return () => removeEventListener('storage', other);
  }, [refresh]);
  // Any new scene is in the list of changes too, and ends looking at an idea.
  useEffect(() => {
    refresh();
    setLookingAt(0);
  }, [code, refresh]);

  const say = useCallback((message: string) => {
    removing.current = 0;
    setNeedsSignIn(false);
    setHelperMessage(message);
    refresh();
  }, [refresh]);

  const add = useCallback((name: string) => {
    const said = addHelper(browserStore(), name);
    say(said.message);
    if (said.id) setCardId(said.id);
  }, [say]);

  const remove = useCallback((id: number) => {
    const { helpers, ideas } = readTeam(browserStore());
    const name = helpers.find((one) => one.id === id)?.name;
    if (name && removing.current !== id) {
      const waiting = ideas.filter((idea) => idea.helper === id).length;
      say(`Remove ${name}?${waiting ? ' Its waiting ideas go too.' : ''} Press Remove again to confirm.`);
      removing.current = id;
      return;
    }
    say(removeHelper(browserStore(), id).message);
  }, [say]);

  const showCard = useCallback((id: number) => {
    say('');
    setCardId((shown) => (shown === id ? 0 : id));
  }, [say]);
  const copyCard = useCallback(async (card: string) => {
    try {
      await navigator.clipboard.writeText(card);
      say(MSG_CARD_COPIED);
    } catch {
      say(MSG_CARD_NOT_COPIED);
    }
  }, [say]);

  const startIdea = useCallback((id: number) => {
    say('');
    setWriterId(id);
  }, [say]);
  const dropIdea = useCallback(() => setWriterId(0), []);

  const leave = useCallback(async (pasted: string, why: string) => {
    if (reading.current) return;
    if (!pasted.trim()) return say(MSG_NO_IDEA);
    if (!why.trim()) return say(MSG_NO_WHY);
    reading.current = true;
    say(MSG_READING);
    try {
      const res = await fetch('/api/build', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ open: pasted.trim() }),
      });
      const body = (await res.json().catch(() => ({}))) as { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown };
      const read = openOutcomeOf(res.ok, res.status, body, '', null);
      if (!read.scene) {
        say(ideaFailure(res.status, body.message));
        setNeedsSignIn(res.status === 401);
        return;
      }
      const made = { code: read.code, scene: read.scene, note: noteIn(read.message) };
      const said = leaveIdea(browserStore(), writerId, why, made, code, Date.now());
      say(said.message);
      if (said.ok) setWriterId(0);
    } catch {
      say(MSG_IDEA_OFFLINE);
    } finally {
      reading.current = false;
    }
  }, [code, writerId, say]);

  const look = useCallback((id: number) => {
    say('');
    setLookingAt(id);
  }, [say]);
  const stopLooking = useCallback(() => setLookingAt(0), []);

  const sayYes = useCallback((id: number) => {
    const { ideas, helpers } = readTeam(browserStore());
    const idea = ideas.find((one) => one.id === id);
    const who = helpers.find((one) => one.id === idea?.helper)?.name;
    if (!idea || !who) {
      setMessage(MSG_IDEA_GONE);
      refresh();
      setLookingAt(0);
      return;
    }
    const made: BuildOutcome = { status: 'built', message: MSG_IDEA_IN + idea.note, code: idea.code, scene: idea.scene };
    if (showMade(made, { who, what: idea.why, answer: 'yes', idea: id }, true)) setLookingAt(0);
    refresh();
  }, [showMade, setMessage, refresh]);

  const sayNo = useCallback((id: number) => {
    setMessage(saidNo(refuseIdea(browserStore(), id, Date.now())));
    setLookingAt(0);
    refresh();
  }, [setMessage, refresh]);

  const goBack = useCallback((id: number) => {
    const was = readTeam(browserStore());
    const change = was.changes.find((one) => one.id === id);
    if (!change?.before) return refresh();
    const back = bringsBack(was, id, { code, scene });
    const { note, ...before } = change.before;
    const went = showMade({ status: 'built', message: MSG_WENT_BACK + note, ...before }, { who: 'You', what: `Went back to before: ${change.what}` }, true);
    if (went && back) broughtBack();
    document.getElementById('scene-now')?.scrollIntoView({ block: 'start' });
    refresh();
  }, [code, scene, showMade, broughtBack, refresh]);

  const forget = useCallback(() => {
    forgetTeam(browserStore());
    say('');
    setCardId(0);
    setWriterId(0);
    setLookingAt(0);
  }, [say]);

  // While an idea is looked at, it takes the keyboard and the screen moves up to it.
  useEffect(() => {
    if (!lookingAt) return;
    document.getElementById('idea-no')?.focus({ preventScroll: true });
    document.getElementById('scene-now')?.scrollIntoView({ block: 'start' });
  }, [lookingAt]);

  const byId = (id: number) => team.helpers.find((one) => one.id === id);
  const idea = code ? team.ideas.find(({ id }) => id === lookingAt) : undefined;
  const writer = byId(writerId);
  const cardOf = byId(cardId);
  return {
    looking: Boolean(idea),
    anything: team.helpers.length || team.changes.length ? 'yes' : '',
    forget, add, remove, showCard, copyCard, startIdea, dropIdea, leave, look, stopLooking, sayYes, sayNo, goBack,
    /** Everything the screen draws. Plain values only. */
    shown: {
      message: helperMessage,
      signIn: needsSignIn ? 'yes' : '',
      rows: team.helpers.map((one) => helperRow(one, team.ideas.filter(({ helper }) => helper === one.id).length)),
      card: cardOf ? cardFor(cardOf.name, typeof location === 'undefined' ? '' : location.origin) : '',
      hasCard: cardOf ? 'yes' : '',
      writing: writer ? 'yes' : '',
      writingAs: writer ? `${writer.mark} ${writer.name}'s idea` : '',
      waiting: idea || !code ? [] : team.ideas.map((one) => ({
        id: one.id, title: `${byId(one.helper)?.mark} ${byId(one.helper)?.name} has an idea`, why: one.why, label: `Look at ${byId(one.helper)?.name}'s idea`,
      })),
      looking: idea ? 'yes' : '',
      id: idea?.id ?? 0,
      title: idea ? `${byId(idea.helper)?.mark} ${byId(idea.helper)?.name} has an idea` : '',
      why: idea?.why ?? '',
      differs: idea ? whatChanged({ code, scene }, idea) : '',
      stale: idea && idea.base !== markOf(code) ? MSG_STALE : '',
      isStale: idea && idea.base !== markOf(code) ? 'yes' : '',
      notShown: idea?.note.trim() ?? '',
      compared: idea ? [scene, idea.scene] : [],
      hasChanges: team.changes.length ? 'yes' : '',
      changes: team.changes.map(changeRow),
      kept: team.trimmed ? 'Older changes were removed because this browser ran out of room.' : 'The last 20 changes are listed.',
    },
  };
}
