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
 * Everyone arrives in a ready-made starter workspace (Joseph's ruling, 2026-12-22): it is there
 * before any request or sign-in, says it is a starter, and can be changed like any scene. It is
 * never used to cover for a failed build; then the page shows no scene and a button to open it.
 *
 * What a build or a change makes is kept in the visitor's own browser (keepWorkspace.ts), and opens
 * again on their next visit in place of the starter. A failed build leaves it kept: the button then
 * opens it, instead of the starter. "Start over" asks, removes it, and opens the starter.
 *
 * Helpers (Joseph's yes, 2026-12-23): the visitor's own AI agents have a name here and leave ideas,
 * which change nothing until the visitor says yes. Every change keeps the scene from before it, so
 * there is a way back. The lists and buttons for that are in useHelpers.ts.
 *
 * What the screen shows is reported apart from the status, because the screen's show/hide
 * rule matches one value: `view` is "scene" while there is a scene to show, and `signin`
 * is "yes" when the sign-in link should show, and `home` when the way back to the starter should.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KEPT_KEY, browserStore, forgetKept, isSceneData, keep, openKept, peekKept, settled, type Workspace } from './keepWorkspace';
import { chooseControl, controlChoices } from './controls';
import { record, type NewChange } from './helpers';
import { afterwards, planFor, unasked, type Last, type Offer } from './askFirst';
import { CHANGED, askMe, keepAskMe, readAskMe, takesMore, yesSoFar, type AskMe } from './askMe';
import { useHelpers } from './useHelpers';
import { plainLine } from './whatChanged';
import { thingsIn } from './whichOne';
import { useWalk } from './useWalk';
import { STARTER_CODE, STARTER_SCENE } from './starterWorkspace';
import { BEACH_CODE, BEACH_SCENE } from './beach';
import { notShownNote } from './whatStudioShows';

export type BuildStatus = 'idle' | 'building' | 'built' | 'unavailable' | 'signin' | 'error';

export const MSG_STARTER =
  "This is your starter workspace. Say what to change in it, or describe something new.";
export const MSG_BACK = 'Welcome back. This is the scene you had last time.';
export const MSG_BROKEN =
  "The scene saved in this browser wouldn't open, so this is the starter workspace. Say what to change in it, or describe something new.";
export const MSG_KEPT = 'Saved in this browser only. Anyone who uses this browser can open it.';
export const MSG_NOT_KEPT = "Studio couldn't save this scene in this browser. It will be gone when you leave.";
export const MSG_NO_WAY_BACK = 'Saved in this browser only, but there was no room to keep the scene from before.';
export const MSG_OTHER_WINDOW = 'Your scene was changed in another window. This is the newest one.';
export const MSG_IDEA_IN = 'The idea is in your scene.';
export const MSG_WENT_BACK = "You're back to the scene from before that change.";
export const MSG_NO_ROOM = "This browser has no room to keep the scene you have now, so nothing was changed.";
export const MSG_ASK_ME_ON = 'Studio will ask you before a change takes anything away.';
export const MSG_ASK_ME_OFF = "Studio won't ask before a change takes something away, unless the scene says to.";
export const MSG_ASK_ME_NOT_KEPT = "This browser couldn't save that, so nothing was switched.";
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

export const MSG_BEACH = 'This is a beach to walk on. It is yours now: say what to change in it.';
export const MSG_CONTROLS = 'The controls are changed.';
export const MSG_OPEN_EMPTY = 'Paste a scene written in HoloScript first. Nothing was opened.';
export const MSG_OPENING = 'Opening your scene…';
export const MSG_OPENED = 'Your scene is open.';
export const MSG_OPEN_ERROR = 'Something went wrong while opening. Nothing was opened.';
export const MSG_OPEN_OFFLINE = "Studio can't reach its server right now. Nothing was opened.";
export const MSG_OPEN_SIGNIN = 'Please sign in to open a scene. Nothing was opened.';

/** What a failed answer means on screen. Never a bare error code. */
export function failureFor(httpStatus: number, said: string): { status: BuildStatus; message: string } {
  if (httpStatus === 401) return { status: 'signin', message: MSG_SIGNIN };
  if (httpStatus === 503) return { status: 'unavailable', message: said || MSG_UNAVAILABLE };
  return { status: 'error', message: said || MSG_ERROR };
}

export type BuildOutcome = { status: BuildStatus; message: string; code: string; scene: unknown };

/** The sentence naming what the window will not show. A list Studio cannot read is said too, not skipped. */
function saidMissing(missing: unknown): string {
  if (missing === undefined) return '';
  if (Array.isArray(missing) && missing.every((item) => typeof item === 'string')) return notShownNote(missing);
  return ' Some of it may not show.';
}

/** What a message adds about things the window does not show, to say again on the next visit. */
export function noteIn(message: string): string {
  return [MSG_BUILT, MSG_CHANGED, MSG_OPENED, MSG_BEACH, MSG_IDEA_IN, MSG_WENT_BACK, MSG_CONTROLS].reduce((left, said) => left.replace(said, ''), message);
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

/** What the answer to opening a pasted scene means. Like a failed change, a failed opening keeps what was there. */
export function openOutcomeOf(
  ok: boolean,
  httpStatus: number,
  body: { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown },
  code: string,
  scene: unknown
): BuildOutcome {
  if (ok && typeof body.code === 'string' && body.code.trim() && isSceneData(body.scene)) {
    return { status: 'built', message: MSG_OPENED + saidMissing(body.missing), code: body.code, scene: body.scene };
  }
  if (!ok && httpStatus === 401) return { status: 'signin', message: MSG_OPEN_SIGNIN, code, scene };
  const said = !ok && typeof body.message === 'string' && body.message ? body.message : '';
  return { status: viewOf(code, scene) ? 'built' : 'error', message: said || MSG_OPEN_ERROR, code, scene };
}

/** "scene" while there is a scene to show (text and data), else "". */
export function viewOf(code: string, scene: unknown): string {
  return code && isSceneData(scene) ? 'scene' : '';
}

/** "yes" when there is no scene on screen and none being made: a way back is offered then. */
export function homeOf(status: BuildStatus, view: string): string {
  return view || status === 'building' ? '' : 'yes';
}

export function useBuild() {
  const [status, setStatus] = useState<BuildStatus>('idle');
  const [message, setMessage] = useState(MSG_STARTER);
  const [code, setCode] = useState(STARTER_CODE);
  const [scene, setScene] = useState<unknown>(STARTER_SCENE);
  // Whether what is on screen was saved ("yes"), could not be ("no"), or is Studio's own ("").
  const [kept, setKept] = useState('');
  // "yes" while this browser holds a scene of the visitor's.
  const [saved, setSaved] = useState('');
  const [startingOver, setStartingOver] = useState(false);
  // The scene in this workspace: the one on screen, or the last there was while none is.
  const now = useRef<Workspace>({ code: STARTER_CODE, scene: STARTER_SCENE, note: '' });
  // Counts requests; an answer is shown only if no newer request has started since.
  const latest = useRef(0);

  // What was changed or tapped last, and what the visitor can press to have it another way.
  const last = useRef<Last | undefined>(undefined);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [tapped, setTapped] = useState('');

  // The visitor's own "ask me first" (askMe.ts), and whether they are being asked if they want it.
  const [asksMe, setAsksMe] = useState<AskMe>('');
  const [askNext, setAskNext] = useState('');
  useEffect(() => {
    const look = () => setAsksMe(readAskMe(browserStore()));
    look();
    // Another window of this browser may switch it.
    addEventListener('storage', look);
    return () => removeEventListener('storage', look);
  }, []);
  const setAskMe = useCallback((answer: 'yes' | 'no') => {
    const done = keepAskMe(browserStore(), answer);
    setAskNext('');
    setAsksMe(readAskMe(browserStore()));
    setMessage(!done ? MSG_ASK_ME_NOT_KEPT : answer === 'yes' ? MSG_ASK_ME_ON : MSG_ASK_ME_OFF);
  }, []);
  const broughtBack = useCallback(() => {
    if (!readAskMe(browserStore())) setAskNext('yes');
  }, []);

  const show = useCallback((outcome: BuildOutcome) => {
    setAskNext('');
    setOffers([]);
    setTapped('');
    setCode(outcome.code);
    setScene(outcome.scene);
    setStatus(outcome.status);
    setMessage(outcome.message);
    setStartingOver(false);
  }, []);

  /**
   * Shows something just made, and keeps it with the scene from before it. With `sure`, it is not
   * shown at all unless both were kept.
   */
  const showMade = useCallback((made: BuildOutcome, change: NewChange, sure = false): boolean => {
    const workspace = { code: made.code, scene: made.scene, note: noteIn(made.message) };
    const kept = record(browserStore(), workspace, now.current, change, Date.now(), sure);
    if (sure && kept !== 'kept') {
      setMessage(MSG_NO_ROOM);
      return false;
    }
    now.current = workspace;
    show(made);
    setKept(kept === 'kept' ? 'yes' : kept === 'not kept' ? 'no' : 'no way back');
    if (kept !== 'not kept') setSaved('yes');
    return true;
  }, [show]);

  useEffect(() => {
    const store = browserStore();
    const opened = openKept(store);
    if (opened.found === 'broken') setMessage(MSG_BROKEN);
    if (opened.found !== 'kept') return;
    const { code, scene, note } = opened.workspace;
    now.current = opened.workspace;
    show({ status: 'built', message: MSG_BACK + note, code, scene });
    setKept('yes');
    setSaved('yes');
    // If the scene breaks the page, React takes these away first and the opening stays counted.
    const fine = () => settled(store);
    const timer = setTimeout(fine, 3000);
    addEventListener('pagehide', fine);
    return () => {
      clearTimeout(timer);
      removeEventListener('pagehide', fine);
    };
  }, [show]);

  const openStarter = useCallback(() => {
    latest.current++; // an answer still on its way must not replace it
    now.current = { code: STARTER_CODE, scene: STARTER_SCENE, note: '' };
    show({ status: 'idle', message: MSG_STARTER, code: STARTER_CODE, scene: STARTER_SCENE });
    setKept('');
  }, [show]);

  // Counts the times a visitor went to a ready-made world: they arrive standing in it (useWalk.ts),
  // and it starts afresh, from its first world (the window's `visit`).
  const [arrived, setArrived] = useState(0);
  /** A ready-made world, opened as the visitor's own. Like the starter it needs no sign-in and no request. */
  const openBeach = useCallback(() => {
    latest.current++; // an answer still on its way must not replace it
    const beach: BuildOutcome = { status: 'built', message: MSG_BEACH, code: BEACH_CODE, scene: BEACH_SCENE };
    showMade(beach, { who: 'You', what: 'Opened the beach' });
    setArrived((times) => times + 1);
  }, [showMade]);

  /**
   * Another way of showing the controls, or another thing visitors may do (controls.ts). It is kept
   * like any scene, but is not one of the changes to go back from: pressing again undoes it.
   */
  const setControl = useCallback((kind: string, id: string) => {
    const made = chooseControl(code, scene, kind, id);
    if (made.code === code) return;
    latest.current++;
    const workspace = { ...made, note: now.current.note };
    now.current = workspace;
    const kept = keep(browserStore(), workspace);
    show({ status: 'built', message: MSG_CONTROLS + workspace.note, ...made });
    setKept(kept ? 'yes' : 'no');
    if (kept) setSaved('yes');
  }, [code, scene, show]);

  const openSaved = useCallback(() => {
    const workspace = peekKept(browserStore());
    if (!workspace) {
      // Removed since, in another tab say.
      setSaved('');
      openStarter();
      return;
    }
    latest.current++;
    now.current = workspace;
    show({ status: 'built', message: MSG_BACK + workspace.note, code: workspace.code, scene: workspace.scene });
    setKept('yes');
  }, [show, openStarter]);

  // Another window of this browser changed the scene: an AI agent working in one, say. Showing it
  // here stops this window from putting its older scene over the newer one.
  useEffect(() => {
    const other = (event: StorageEvent) => {
      if (event.key !== KEPT_KEY && event.key !== null) return;
      const workspace = peekKept(browserStore());
      if (workspace?.code === now.current.code) return;
      latest.current++;
      if (!workspace) {
        setSaved('');
        openStarter();
        return;
      }
      now.current = workspace;
      show({ status: 'built', message: MSG_OTHER_WINDOW + workspace.note, code: workspace.code, scene: workspace.scene });
      setKept('yes');
      setSaved('yes');
    };
    addEventListener('storage', other);
    return () => removeEventListener('storage', other);
  }, [show, openStarter]);

  const helpers = useHelpers({ code, scene, showMade, setMessage, broughtBack });

  const askStartOver = useCallback(() => setStartingOver(true), []);
  const dontStartOver = useCallback(() => setStartingOver(false), []);
  useEffect(() => {
    if (startingOver) document.getElementById('start-over-cancel')?.focus();
  }, [startingOver]);
  const startOver = useCallback(() => {
    forgetKept(browserStore());
    helpers.forget();
    setSaved('');
    openStarter();
  }, [openStarter, helpers.forget]);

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
      const outcome = outcomeOf(res.ok, res.status, body);
      if (outcome.status === 'built') showMade(outcome, { who: 'You', what: `Built: ${words}` });
      else show(outcome);
    } catch {
      if (ticket !== latest.current) return;
      setStatus('error');
      setMessage(MSG_OFFLINE);
    }
  }, [show, showMade]);

  const change = useCallback(
    async (request: string, picked?: Offer) => {
      // The scene being changed: the one on screen when the visitor pressed Change.
      const had = { code, scene };
      if (!viewOf(had.code, had.scene)) return;
      const asked = typeof request === 'string' ? request.trim() : '';
      if (!asked && !picked) {
        setMessage(MSG_CHANGE_EMPTY);
        return;
      }
      // Read now, so that a switch made in another window counts. The scene's own questions come first.
      const mine = readAskMe(browserStore()) === 'yes';
      const planned = planFor(had, asked, last.current, picked);
      const plan = mine ? askMe(planned, picked) : planned;
      setAskNext('');
      const { words } = plan;
      setOffers(plan.stop ? plan.offers : []);
      if (plan.stop) {
        setMessage(plan.say);
        return;
      }
      const ticket = ++latest.current;
      setStatus('building');
      setMessage(MSG_CHANGING);
      try {
        const res = await fetch('/api/build', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt: words, current: plan.had.code, about: plan.paths, after: plan.after }),
        });
        const body = (await res.json().catch(() => ({}))) as { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown };
        if (ticket !== latest.current) return;
        const outcome = changeOutcomeOf(res.ok, res.status, body, had.code, had.scene);
        // What the scene asks about first is not changed until it is answered, by the AI either.
        const question = outcome.scene === had.scene ? null : (unasked(plan, outcome) ?? (mine ? takesMore(plan, outcome, picked) : null));
        if (question) {
          show({ status: 'built', message: question.say, code: had.code, scene: had.scene });
          // A yes already given still counts after the next question.
          setOffers(question.offers.map((one) => ({ ...one, takes: one.takes ?? yesSoFar(plan, picked) })));
        } else if (outcome.scene === had.scene) show(outcome);
        else {
          showMade(outcome, { who: 'You', what: CHANGED + words });
          const { fresh, say } = afterwards(plan, outcome);
          last.current = { scene: outcome.scene, words, had: plan.had, paths: plan.paths.length ? plan.paths : fresh, all: plan.all };
          setMessage(outcome.message + plan.say + say);
          setOffers(plan.offers);
        }
      } catch {
        if (ticket !== latest.current) return;
        show({ status: 'built', message: MSG_CHANGE_OFFLINE, code: had.code, scene: had.scene });
      }
    },
    [code, scene, show, showMade]
  );

  const pick = useCallback((id: number) => change('', offers.find((offer) => offer.id === id)), [change, offers]);
  useEffect(() => {
    if (offers.length) document.querySelector('[data-offers]')?.scrollIntoView({ block: 'center' });
  }, [offers]);
  // The window says what was tapped (r3f-renderer's utils/tapped.ts), by its names from the whole scene down.
  useEffect(() => {
    const tap = (event: Event) => {
      // A finger on a lamp's post means the lamp. Its parts are reached by their names.
      const [, path] = (event as CustomEvent<string[]>).detail ?? [];
      if (!thingsIn(scene, code).some((one) => one.path === path)) return;
      last.current = { scene, words: '', had: { code, scene }, paths: [path] };
      setTapped(`You tapped ${plainLine(path, 80)}. Say what to do with it.`);
    };
    addEventListener('scene-tap', tap);
    return () => removeEventListener('scene-tap', tap);
  }, [code, scene]);

  /** Opens a scene the visitor, or their own AI agent, already wrote. */
  const openScene = useCallback(
    async (pasted: string) => {
      const text = typeof pasted === 'string' ? pasted.trim() : '';
      if (!text) {
        setMessage(MSG_OPEN_EMPTY);
        return;
      }
      const had = { code, scene };
      const ticket = ++latest.current;
      setStatus('building');
      setMessage(MSG_OPENING);
      try {
        const res = await fetch('/api/build', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ open: text }),
        });
        const body = (await res.json().catch(() => ({}))) as { code?: unknown; scene?: unknown; missing?: unknown; message?: unknown };
        if (ticket !== latest.current) return;
        const outcome = openOutcomeOf(res.ok, res.status, body, had.code, had.scene);
        if (outcome.scene === had.scene) show(outcome);
        else showMade(outcome, { who: 'You', what: 'Opened a scene' });
      } catch {
        if (ticket !== latest.current) return;
        show({ ...openOutcomeOf(false, 0, { message: MSG_OPEN_OFFLINE }, had.code, had.scene) });
      }
    },
    [code, scene, show, showMade]
  );

  const view = viewOf(code, scene);
  const signin = status === 'signin' ? 'yes' : '';
  const wayBack = homeOf(status, view);
  const home = saved ? '' : wayBack;
  const back = saved ? wayBack : '';
  const keptMessage = kept === 'yes' ? MSG_KEPT : kept === 'no way back' ? MSG_NO_WAY_BACK : kept === 'no' ? MSG_NOT_KEPT : '';
  const askingStartOver = startingOver ? 'yes' : '';
  // One scene, or two side by side while an idea is being looked at.
  const single = view && !helpers.looking ? 'scene' : '';
  const canStartOver = saved || helpers.anything;
  const walking = useWalk(single, arrived);
  const controls = useMemo(() => controlChoices(scene), [scene]);
  return {
    status, message, code, scene, view, signin, home, build, change, openScene, openStarter, openBeach, visit: arrived, ...walking, controls, setControl,
    offers: { any: offers.length ? 'yes' : '', all: offers }, pick, tapped,
    single, canStartOver, helpers: helpers.shown, addHelper: helpers.add, removeHelper: helpers.remove, showCard: helpers.showCard,
    startIdea: helpers.startIdea, dropIdea: helpers.dropIdea, leaveIdea: helpers.leave, lookAt: helpers.look, stopLooking: helpers.stopLooking,
    sayYes: helpers.sayYes, sayNo: helpers.sayNo, goBack: helpers.goBack, copyCard: helpers.copyCard,
    asksMe: asksMe === 'yes' ? 'on' : 'off', askNext, setAskMe,
    back, saved, keptMessage, askingStartOver, openSaved, askStartOver, dontStartOver, startOver,
  };
}
