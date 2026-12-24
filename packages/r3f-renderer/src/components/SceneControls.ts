/**
 * What there is to do in the scene window, and how: made from the Way people are in, and drawn over
 * the scene by utils/controlsOverlay.ts. The window does this itself, so every page that shows a
 * scene has the same controls in the same places, and none is ever written by hand.
 */
import { createElement, useEffect, useMemo, useRef, type ReactElement, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Object3D } from 'three';
import type { R3FNode } from '@holoscript/core';
import { reactingKey } from '@holoscript/core/compiler/scene-render-helpers';
import { readable, type Being } from '../utils/being';
import { nameOf, padKind } from '../utils/bindings';
import { answersInView, describeWay, doorAhead, helpRows, hintNow, lookingWords, wordsGone, type Answer, type Until } from '../utils/controls';
import type { ControlShape } from '../utils/controlShapes';
import { ControlsOverlay } from '../utils/controlsOverlay';
import type { Hand, Hands } from '../utils/walkAround';
import { WaysMenu } from '../utils/waysMenu';
import { actionOf, controlsFor, type WorldWays } from '../utils/ways';
import { SceneShapes } from './SceneShapes';

/** How often it looks again, in seconds. */
const EVERY = 0.2;
/** How long the Way's name is up, in seconds. */
const NAMED = 2;
const UNLOCKED = 4;
/** How far they can reach, in metres. */
const REACHES = 3.5;
/** A window lower than this has no room for words. */
const LOWEST = 240;
const POSES = { stand: 'standing', crouch: 'crouching', prone: 'lying down' } as const;

const STRIP =
  'position:absolute;left:8px;right:8px;bottom:8px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center;pointer-events:none;user-select:none;-webkit-user-select:none';
const CHIP =
  'padding:4px 12px;border-radius:8px;background:rgba(24,24,27,.8);color:#fff;font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif';

/** Everything in a scene that answers, by its place in it. */
export function answering(root: R3FNode): Map<string, Answer> {
  const found = new Map<string, Answer>();
  const look = (node: R3FNode, key: string, of: string) => {
    const name = node.id ?? of;
    const by = (['click', 'hover'] as const).find((moment) => reactingKey(root, key, moment) !== null);
    if (by) found.set(key, { by, name });
    node.children?.forEach((child, i) => look(child, key ? `${key}.${i}` : `${i}`, name));
  };
  look(root, '', '');
  return found;
}

/** How a scene shows what can be done in it. */
export interface ControlsLook {
  /** Line drawings, or shapes. Line drawings, unless it says so. */
  show?: 'icons' | 'shapes';
  /** When the words go: once used, unless it says so. */
  until?: Until;
  /** Another shape or colour for one of them. */
  shapes?: Partial<Record<string, Partial<ControlShape>>>;
}

/** Which hints have done their work, kept on this device. */
const LEARNED = 'holoscript.learned';
function learnedBefore(): Set<string> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(LEARNED) ?? '[]');
    return new Set(Array.isArray(kept) ? kept.filter((one) => typeof one === 'string') : []);
  } catch {
    return new Set();
  }
}
function keepLearned(learned: ReadonlySet<string>): void {
  try {
    localStorage.setItem(LEARNED, JSON.stringify([...learned]));
  } catch {
    // It is told again next time.
  }
}

interface SceneControlsProps {
  node: R3FNode;
  root: RefObject<Object3D | null>;
  walking: boolean;
  hands: { current: Hands | null };
  walker: { current: { being: Being } | null };
  ways: WorldWays;
  look?: ControlsLook;
  /** Is there a world of this name to go to? */
  leads: (to: string) => boolean;
  /** Do to a thing what a click does. */
  use: (key: string) => void;
}

export function SceneControls(props: SceneControlsProps): ReactElement | null {
  return createElement(props.walking ? WalkingControls : LookingWords, props);
}

/** For somebody who looks at the scene from outside: a few words along the bottom. */
function LookingWords({ node, root }: SceneControlsProps): null {
  const canvas = useThree((state) => state.gl.domElement);
  const answers = useMemo(() => answering(node), [node]);
  const hand = useRef<Hand>('keys');
  const strip = useRef<HTMLElement | null>(null);
  const waited = useRef(EVERY);
  useEffect(() => {
    hand.current = matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    const uses = (event: Event) => {
      hand.current = (event as PointerEvent).pointerType === 'touch' ? 'touch' : 'keys';
    };
    const events = ['pointerdown', 'pointermove', 'keydown'];
    events.forEach((type) => canvas.addEventListener(type, uses, true));
    const made = document.createElement('div');
    made.dataset.sceneWords = '';
    made.setAttribute('aria-hidden', 'true');
    made.style.cssText = STRIP;
    canvas.parentElement?.append(made);
    strip.current = made;
    waited.current = EVERY;
    return () => {
      events.forEach((type) => canvas.removeEventListener(type, uses, true));
      made.remove();
      strip.current = null;
    };
  }, [canvas]);
  useFrame(({ camera }, seconds) => {
    waited.current += seconds;
    if (waited.current < EVERY || !strip.current || !root.current) return;
    waited.current = 0;
    const answer = answersInView(root.current, camera, false, answers);
    const list = canvas.clientHeight < LOWEST ? [] : lookingWords(hand.current, document.activeElement === canvas, answer?.by ?? null);
    const said = JSON.stringify(list);
    if (strip.current.dataset.sceneWords === said) return;
    strip.current.dataset.sceneWords = said;
    strip.current.replaceChildren(
      ...list.map(({ how, does }) => {
        const chip = document.createElement('span');
        chip.style.cssText = CHIP;
        const act = document.createElement('b');
        act.textContent = how;
        chip.append(act, ` to ${does}`);
        return chip;
      })
    );
  });
  return null;
}

function WalkingControls({ node, root, hands, walker, ways, look = {}, leads, use }: SceneControlsProps): ReactElement | null {
  const { show = 'icons', until = 'used' } = look;
  const canvas = useThree((state) => state.gl.domElement);
  const setEvents = useThree((state) => state.setEvents);
  const compute = useThree((state) => state.events.compute);
  const answers = useMemo(() => answering(node), [node]);
  const overlay = useRef<ControlsOverlay | null>(null);
  const menu = useRef<WaysMenu | null>(null);
  const scene = useThree((state) => state.scene);
  const eyes = useThree((state) => state.camera);
  /** Which time they stepped into a Way this was drawn for, and a Way that has just opened. */
  const entered = useRef(-1);
  const opened = useRef<{ name: string; left: number } | null>(null);
  const waited = useRef(EVERY);
  const since = useRef(0);
  const walked = useRef(0);
  const before = useRef<{ x: number; z: number; yaw: number; pitch: number } | null>(null);
  const turned = useRef(0);
  const learned = useRef<Set<string>>(new Set());
  const help = useRef(false);
  /** The thing in reach, by its place in the scene. */
  const reach = useRef<string | null>(null);

  /** Everything is told afresh, and the list of it all is there. */
  const askHelp = () => {
    help.current = !help.current;
    waited.current = EVERY;
    if (!help.current) return;
    // Closed again, everything is told as if for the first time.
    learned.current = new Set();
    keepLearned(learned.current);
    hands.current?.done.clear();
    since.current = 0;
    walked.current = turned.current = 0;
  };
  const doHelp = useRef(askHelp);
  doHelp.current = askHelp;
  const doUse = useRef(use);
  doUse.current = use;

  /** The controls on the page for these hands. The hands are there only after this has been drawn once. */
  const pageFor = (mine: Hands, being: Being): ControlsOverlay => {
    if (overlay.current?.hands !== mine) {
      menu.current?.remove();
      menu.current = null;
      overlay.current?.remove();
      overlay.current = new ControlsOverlay(canvas, mine, () => doHelp.current());
      entered.current = -1;
    }
    if (menu.current?.being !== being) {
      menu.current?.remove();
      menu.current = new WaysMenu(overlay.current.root, canvas, being, () => eyes, scene);
      entered.current = -1;
    }
    if (entered.current !== being.entered) {
      entered.current = being.entered;
      learned.current = learnedBefore();
      since.current = walked.current = turned.current = 0;
      before.current = null;
      waited.current = EVERY;
    }
    return overlay.current;
  };
  useEffect(
    () => () => {
      menu.current?.remove();
      menu.current = null;
      overlay.current?.remove();
      overlay.current = null;
    },
    [canvas]
  );
  // What reacts changes the scene, so a changed scene is one that somebody has made react.
  const first = useRef(node);
  useEffect(() => {
    if (first.current !== node) hands.current?.done.set('react', 1);
  }, [node, hands]);

  // A mouse that turns the view has no place of its own: what it is on is in the middle.
  useEffect(() => {
    if (!compute) return undefined;
    setEvents({
      compute(event, state, previous) {
        if (document.pointerLockElement !== canvas) return compute(event, state, previous);
        state.pointer.set(0, 0);
        state.raycaster.setFromCamera(state.pointer, state.camera);
      },
    });
    return () => setEvents({ compute });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- what was there before this
  }, [canvas, setEvents]);

  useFrame(({ camera }, seconds) => {
    const mine = hands.current;
    const being = walker.current?.being;
    if (!mine || !being || !root.current) return;
    const page = pageFor(mine, being);
    const square = menu.current!;
    page.follow();
    square.follow(camera);
    waited.current += seconds;
    since.current += seconds;
    for (const what of mine.asked()) {
      if (square.ask(what)) continue;
      if (what === 'help') askHelp();
      else if (what === 'stop') canvas.dispatchEvent(new CustomEvent('scene-stop', { bubbles: true }));
      else if (what === 'interact' && reach.current) {
        doUse.current(reach.current);
        mine.done.set('interact', (mine.done.get('interact') ?? 0) + 1);
      } else if (mine.way.moves.some(({ name }) => name === what)) {
        // The world's own move: said to the page, which may do something with it.
        canvas.dispatchEvent(new CustomEvent('scene-move', { bubbles: true, detail: what }));
        mine.done.set(what, (mine.done.get(what) ?? 0) + 1);
      }
    }
    const open = opened.current;
    if (open && (open.left -= seconds) <= 0) opened.current = null;
    if (waited.current < EVERY && !square.stale) return;
    waited.current = 0;
    for (const { name } of being.unlock()) opened.current = { name, left: UNLOCKED };

    // What they have done, from how they have moved.
    const at = { x: camera.position.x, z: camera.position.z, yaw: mine.yaw, pitch: mine.pitch };
    if (before.current) {
      const far = Math.hypot(at.x - before.current.x, at.z - before.current.z);
      if (far < 2 && being.mover) walked.current += far; // coming out of a door is not a walk, nor is being carried
      turned.current += Math.abs(at.yaw - before.current.yaw) + Math.abs(at.pitch - before.current.pitch);
    }
    before.current = at;
    if (walked.current > 1 && being.mover) mine.done.set('walk', Math.max(2, mine.done.get('walk') ?? 0));
    if (turned.current > 25) mine.done.set('look', 2);
    const fresh = [...mine.done].flatMap(([what, times]) => (times >= 1 && !learned.current.has(what) ? [what] : []));
    if (fresh.length && !help.current) {
      fresh.forEach((what) => learned.current.add(what));
      keepLearned(learned.current);
    }

    const { hand, flying, pose, bindings } = mine;
    const { next, away } = being;
    const controls = controlsFor(mine.way, { flying, pose, next });
    const standing = controlsFor(mine.way, { flying: being.view === 'free', pose: 'stand', next });
    const choice = { ways: square.many, away, zooms: being.view === 'overview' && !being.mover };
    const answer = answersInView(root.current, camera, true, answers);
    const near = answer && answer.by === 'click' && answer.far <= REACHES ? answer : null;
    reach.current = near?.key ?? null;
    const thing = near ? readable(near.name) || 'this' : null;
    const pad = padKind(mine.pad);
    const told = { hand, bindings, pad };
    const uses = controls.some(({ id }) => id === 'interact');
    const hint = square.open ? null : hintNow({
      ...told,
      ...choice,
      controls,
      learned: learned.current,
      idle: mine.idle,
      focused: document.activeElement === canvas || page.root.contains(document.activeElement),
      taken: mine.taken,
      walked: walked.current,
      ahead: being.mover?.ahead(mine.yaw) ?? null,
      reach: thing,
      door: doorAhead(root.current, camera, leads),
    });
    page.draw({
      hand,
      name: help.current ? null : opened.current ? `You can now: ${opened.current.name}` : since.current < NAMED ? mine.way.name : null,
      controls: controls.map(({ id, label, icon, part, moves }) => ({
        id,
        part,
        icon,
        label,
        key: hand === 'touch' ? '' : nameOf(bindings, actionOf(id), hand, pad),
        words: help.current || hint?.id === id || !wordsGone(until, mine.done.get(id === 'stance' ? doneStance(mine.done, moves) : id) ?? 0, since.current, hand),
        aria: id === 'stance' ? `${label}. You are ${POSES[pose]}` : id === 'interact' ? `${label} ${thing ?? ''}`.trim() : label,
        away: id === 'interact' && !near,
      })),
      // One thing is said at a time.
      hint: canvas.clientHeight < LOWEST || help.current ? null : hint,
      help: help.current ? helpRows(mine.way, flying ? controls : standing, { ...told, ...choice }) : null,
      shapes: show === 'shapes',
      aim: mine.taken && !square.open,
      aside: answer && !hint && !help.current && !square.open && !(uses && near) && !learned.current.has('react') ? `${hand === 'touch' ? 'Tap' : 'Click'}: ${readable(answer.name) || 'this'}` : null,
    });
    square.draw({ hand, pad, insets: page.insets() });
    const said = describeWay(mine.way, standing, bindings, choice);
    if (canvas.getAttribute('aria-label') !== said) canvas.setAttribute('aria-label', said);
  });

  if (show !== 'shapes') return null;
  return createElement(SceneShapes, { faces: () => overlay.current?.faces ?? [], own: [...new Set([ways.start, ...ways.ways].flatMap(({ moves }) => moves.map(({ name }) => name)))], shapes: look.shapes });
}

/** Crouching and lying down share a button, whose words stay until each has been done. */
function doneStance(done: ReadonlyMap<string, number>, moves: readonly string[]): string {
  return [...moves].sort((a, b) => (done.get(a) ?? 0) - (done.get(b) ?? 0))[0];
}
