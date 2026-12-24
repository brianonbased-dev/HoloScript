/**
 * The strip along the bottom of the scene window that says what can be done in it now. The window
 * draws it, so every page that shows a scene says the same thing in the same place. It lets every
 * press through to the scene. Those who hear the page get the same from the canvas's own label.
 */
import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Object3D } from 'three';
import type { R3FNode } from '@holoscript/core';
import { reactingKey } from '@holoscript/core/compiler/scene-render-helpers';
import { answersInView, controlsNow, doorAhead, type Moment } from '../utils/controls';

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

interface SceneControlsProps {
  node: R3FNode;
  root: RefObject<Object3D | null>;
  walking: boolean;
  /** Is there a world of this name to go to? */
  leads: (to: string) => boolean;
}

export function SceneControls({ node, root, walking, leads }: SceneControlsProps): null {
  const canvas = useThree((state) => state.gl.domElement);
  const answers = useMemo(() => answering(node), [node]);
  const hand = useRef<Moment['hand'] | null>(null);
  const strip = useRef<HTMLElement | null>(null);
  const waited = useRef(EVERY);

  useEffect(() => {
    hand.current ??= matchMedia('(pointer: coarse)').matches ? 'touch' : 'keys';
    const uses = (now: Moment['hand']) => {
      if (hand.current !== now) waited.current = EVERY;
      hand.current = now;
    };
    const pointer = (event: PointerEvent) => uses(event.pointerType === 'touch' ? 'touch' : 'keys');
    const key = () => uses('keys');
    canvas.addEventListener('pointerdown', pointer, true);
    canvas.addEventListener('pointermove', pointer, true);
    canvas.addEventListener('keydown', key, true);
    const made = document.createElement('div');
    made.dataset.sceneControls = '';
    made.setAttribute('aria-hidden', 'true');
    made.style.cssText = STRIP;
    canvas.parentElement?.append(made);
    strip.current = made;
    waited.current = EVERY;
    return () => {
      canvas.removeEventListener('pointerdown', pointer, true);
      canvas.removeEventListener('pointermove', pointer, true);
      canvas.removeEventListener('keydown', key, true);
      made.remove();
      strip.current = null;
    };
  }, [canvas, walking]);

  useFrame(({ camera }, seconds) => {
    waited.current += seconds;
    if (waited.current < EVERY || !strip.current || !root.current || !hand.current) return;
    waited.current = 0;
    const list = canvas.clientHeight < LOWEST ? [] : controlsNow({
      hand: hand.current,
      walking,
      focused: document.activeElement === canvas,
      reacts: answersInView(root.current, camera, walking, answers),
      door: walking ? doorAhead(root.current, camera, leads) : null,
    });
    const said = JSON.stringify(list);
    if (strip.current.dataset.sceneControls === said) return;
    strip.current.dataset.sceneControls = said;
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
