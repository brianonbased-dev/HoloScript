/**
 * What says how to do things in the scene window: words in a strip along the bottom, or shapes on
 * the glass (SceneShapes). It goes away again when the scene asks for that. The window draws it, so every page that shows a scene says the same thing in the same place. It lets every
 * press through to the scene. Those who hear the page get the same from the canvas's own label.
 */
import { createElement, useEffect, useMemo, useRef, useState, type ReactElement, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { MathUtils, Vector3, type Object3D } from 'three';
import type { R3FNode } from '@holoscript/core';
import { reactingKey } from '@holoscript/core/compiler/scene-render-helpers';
import { answersInView, controlsNow, doorAhead, stillSaid, type Moment, type Until } from '../utils/controls';
import type { ControlShape, ShapeOf } from '../utils/controlShapes';
import type { Act, Hands, Pressable } from '../utils/walkAround';
import { SceneShapes } from './SceneShapes';

/** How often it looks again, in seconds. */
const EVERY = 0.25;
/** A window lower than this has no room for it. */
const LOWEST = 240;

const STRIP =
  'position:absolute;left:8px;right:8px;bottom:8px;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;pointer-events:none;user-select:none;-webkit-user-select:none';
const CHIP =
  'padding:5px 10px;border-radius:8px;background:rgba(24,24,27,.78);color:#fff;font:14px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif';

/** Everything in a scene that answers, by its place in it. */
export function answering(root: R3FNode): Map<string, 'click' | 'hover'> {
  const found = new Map<string, 'click' | 'hover'>();
  const look = (node: R3FNode, key: string) => {
    const by = (['click', 'hover'] as const).find((moment) => reactingKey(root, key, moment) !== null);
    if (by) found.set(key, by);
    node.children?.forEach((child, i) => look(child, key ? `${key}.${i}` : `${i}`));
  };
  look(root, '');
  return found;
}

/** How a scene shows what can be done in it. */
export interface ControlsLook {
  /** What visitors may do besides walk. Nothing else, unless it says so. */
  moves?: readonly Act[];
  /** Words along the bottom, shapes on the glass, both, or nothing. Words, unless it says so. */
  show?: 'words' | 'shapes' | 'both' | 'none';
  /** How long they stay. Always, unless it says so. */
  until?: Until;
  /** Another shape or colour for one of them. */
  shapes?: Partial<Record<ShapeOf, Partial<ControlShape>>>;
}

/** Used in full: this far walked (metres), turned or looked (degrees), or come closer (a share). */
const ENOUGH = { walk: 1.5, turn: 45, look: 15, closer: 0.15 };

interface SceneControlsProps {
  node: R3FNode;
  root: RefObject<Object3D | null>;
  walking: boolean;
  hands: { current: Hands | null };
  look?: ControlsLook;
  /** Is there a world of this name to go to? */
  leads: (to: string) => boolean;
}

export function SceneControls({ node, root, walking, hands, look = {}, leads }: SceneControlsProps): ReactElement | null {
  const { show = 'words', until = 'always' } = look;
  const canvas = useThree((state) => state.gl.domElement);
  const answers = useMemo(() => answering(node), [node]);
  const hand = useRef<Moment['hand'] | null>(null);
  const strip = useRef<HTMLElement | null>(null);
  const waited = useRef(EVERY);
  /** For somebody who is not walking; a walker's hands remember for themselves. */
  const [looked] = useState(() => new Set<string>());
  const since = useRef(0);
  const before = useRef<{ x: number; z: number; far: number; yaw: number; pitch: number } | null>(null);
  const gone = useRef({ walk: 0, turn: 0, look: 0, closer: 0 });
  const reacts = useRef<Moment['reacts']>(null);
  const done = () => (walking ? hands.current?.done : undefined) ?? looked;

  useEffect(() => {
    hand.current ??= matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    const uses = (now: Moment['hand']) => {
      if (hand.current !== now) waited.current = EVERY;
      hand.current = now;
    };
    const pointer = (event: PointerEvent) => uses(event.pointerType === 'touch' ? 'touch' : 'keys');
    const key = () => uses('keys');
    const click = () => {
      if (reacts.current) done().add('react');
    };
    canvas.addEventListener('pointerdown', pointer, true);
    canvas.addEventListener('pointermove', pointer, true);
    canvas.addEventListener('keydown', key, true);
    canvas.addEventListener('click', click);
    const made = document.createElement('div');
    made.dataset.sceneControls = '';
    made.setAttribute('aria-hidden', 'true');
    made.style.cssText = STRIP;
    canvas.parentElement?.append(made);
    strip.current = made;
    waited.current = EVERY;
    since.current = 0;
    before.current = null;
    return () => {
      canvas.removeEventListener('pointerdown', pointer, true);
      canvas.removeEventListener('pointermove', pointer, true);
      canvas.removeEventListener('keydown', key, true);
      canvas.removeEventListener('click', click);
      made.remove();
      strip.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- done() is looked up when it is needed
  }, [canvas, walking]);

  /** Adds up what they have done, from how the view has moved. */
  const watch = (camera: Object3D) => {
    const { x, y, z } = camera.position;
    const [ahead, up] = [camera.getWorldDirection(new Vector3()), hands.current];
    const now = {
      x,
      z,
      far: Math.hypot(x, y, z),
      yaw: up?.yaw ?? MathUtils.radToDeg(Math.atan2(-ahead.x, -ahead.z)),
      pitch: up?.pitch ?? MathUtils.radToDeg(Math.asin(MathUtils.clamp(ahead.y, -1, 1))),
    };
    const was = before.current;
    before.current = now;
    if (!was) return;
    const turned = Math.abs(MathUtils.euclideanModulo(now.yaw - was.yaw + 180, 360) - 180);
    // Coming out of a door is not a walk.
    const walked = Math.hypot(now.x - was.x, now.z - was.z);
    if (walked < 2) gone.current.walk += walked;
    gone.current.turn += turned;
    gone.current.look += Math.abs(now.pitch - was.pitch);
    gone.current.closer += Math.abs(Math.log(now.far / was.far) || 0);
    for (const what of ['walk', 'turn', 'look', 'closer'] as const) if (gone.current[what] >= ENOUGH[what]) done().add(what);
  };

  useFrame(({ camera }, seconds) => {
    waited.current += seconds;
    since.current += seconds;
    if (waited.current < EVERY || !strip.current || !root.current || !hand.current) return;
    waited.current = 0;
    watch(camera);
    const mine = walking ? hands.current : null;
    reacts.current = answersInView(root.current, camera, walking, answers);
    const all = controlsNow({
      hand: hand.current,
      walking,
      focused: document.activeElement === canvas,
      reacts: reacts.current,
      door: walking ? doorAhead(root.current, camera, leads) : null,
      may: mine?.may,
      flying: mine?.flying,
      pose: mine?.pose,
    });
    const wordy = show === 'words' || (show !== 'none' && !walking);
    // With shapes on the glass, only what has no shape is put in words, out of their way.
    const words = wordy ? all : show === 'both' ? all.filter(({ id }) => ['react', 'door', 'look'].includes(id)) : [];
    const list = canvas.clientHeight < LOWEST ? [] : stillSaid(words, until, done(), since.current);
    const said = JSON.stringify(list);
    if (strip.current.dataset.sceneControls === said) return;
    strip.current.dataset.sceneControls = said;
    strip.current.style.inset = wordy ? 'auto 8px 8px 8px' : '8px 8px auto 8px';
    strip.current.replaceChildren(
      ...list.map(({ how, does, press }) => {
        const chip = document.createElement('span');
        chip.style.cssText = CHIP;
        const act = document.createElement('b');
        act.textContent = press ? does[0].toUpperCase() + does.slice(1) : how;
        chip.append(act, press ? '' : ` to ${does}`);
        if (press) chip.dataset.press = press;
        return chip;
      })
    );
    if (show === 'words' && mine) {
      // Words that are pressed: the finger still goes to the scene, which looks for it here.
      const { left, top } = canvas.getBoundingClientRect();
      mine.buttons = Array.from(strip.current.querySelectorAll<HTMLElement>('[data-press]'), (chip) => {
        const at = chip.getBoundingClientRect();
        return { press: chip.dataset.press as Pressable, x: at.left - left + at.width / 2, y: at.top - top + at.height / 2, reach: Math.min(48, Math.max(at.height, at.width) / 2) };
      });
    }
  });

  if (!walking || (show !== 'shapes' && show !== 'both')) return null;
  const over = (what: ShapeOf) =>
    until === 'always' ? false : typeof until === 'number' ? since.current >= until : what === 'walk' ? done().has('walk') && done().has('turn') : done().has(what);
  return createElement(SceneShapes, { hands, hand, words: show === 'both', over, shapes: look.shapes });
}
