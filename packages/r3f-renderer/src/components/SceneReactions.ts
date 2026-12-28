/**
 * Clicking and pointing in a scene window: what the pointer is on, and what has changed because
 * of it. The scene's own list of reactions is core's SceneReactions; this only says when.
 *
 * What changes is kept here, for this visitor, until the page shows another scene. The scene it
 * was given is never written to.
 */
import { createContext, useEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import type { R3FNode } from '@holoscript/core';
import {
  anyReaction,
  applySceneReaction,
  reactingKey,
  sceneWithChanges,
  type SceneChanges,
  type SceneMoment,
} from '@holoscript/core/compiler/scene-render-helpers';

export interface PointerListener {
  click(key: string): void;
  /** A finger cannot point without touching, so holding it on a thing is pointing at it. */
  down(key: string, pointerType: string): void;
  over(key: string): void;
  out(key: string): void;
}
/** Null where nothing reacts: a scene with no reactions, or a MeshNode on its own. */
export const ReactionsContext = createContext<PointerListener | null>(null);

const NOTHING_CHANGED: SceneChanges = {};

export function useSceneReactions(node: R3FNode): { scene: R3FNode; pointer: PointerListener | null } {
  const canvas = useThree((state) => state.gl.domElement) as HTMLCanvasElement | undefined;
  const reacts = useMemo(() => anyReaction(node), [node]);
  const [seen, setSeen] = useState({ node, changes: NOTHING_CHANGED });
  const changes = seen.node === node ? seen.changes : NOTHING_CHANGED;
  const scene = useMemo(() => (reacts ? sceneWithChanges(node, changes) : node), [node, reacts, changes]);

  const at = useRef<string | null>(null); // the thing the pointer is on
  const pointer = useMemo<(PointerListener & { lift(): void }) | null>(() => {
    if (!reacts) return null;
    let hovering: string | null = null; // the thing that was told so
    let waiting = false;
    let held = false; // by a finger
    const happen = (key: string, moment: SceneMoment) =>
      setSeen((was) => {
        const before = was.node === node ? was.changes : NOTHING_CHANGED;
        return { node, changes: applySceneReaction(node, before, key, moment) };
      });
    // Crossing from one thing to the next is an out and then an over. Looking only once both are
    // in keeps a move between a thing and its own part from counting as leaving it.
    const settle = () => {
      if (waiting) return;
      waiting = true;
      queueMicrotask(() => {
        waiting = false;
        const now = at.current === null ? null : reactingKey(node, at.current, 'hover');
        if (canvas) canvas.style.cursor = at.current !== null && reactingKey(node, at.current, 'click') !== null ? 'pointer' : '';
        if (now === hovering) return;
        const left = hovering;
        hovering = now;
        if (left !== null) happen(left, 'hover_exit');
        if (now !== null) happen(now, 'hover_enter');
      });
    };
    return {
      click(key) {
        const who = reactingKey(node, key, 'click');
        if (who !== null) happen(who, 'click');
      },
      down(key, pointerType) {
        if (pointerType !== 'touch') return;
        at.current = key;
        held = true;
        settle();
      },
      lift() {
        if (!held) return;
        held = false;
        at.current = null;
        settle();
      },
      over(key) {
        at.current = key;
        settle();
      },
      out(key) {
        if (at.current === key) at.current = null;
        settle();
      },
    };
  }, [node, reacts, canvas]);

  useEffect(() => {
    if (!pointer || !canvas) return undefined;
    canvas.addEventListener('pointerup', pointer.lift);
    canvas.addEventListener('pointercancel', pointer.lift); // the page began to scroll
    return () => {
      canvas.removeEventListener('pointerup', pointer.lift);
      canvas.removeEventListener('pointercancel', pointer.lift);
      at.current = null;
      canvas.style.cursor = '';
    };
  }, [pointer, canvas]);

  return { scene, pointer };
}
