/**
 * Clicking and pointing in a scene window: what the pointer is on, and what has changed because
 * of it. The scene's own list of reactions is core's SceneReactions; this only says when.
 *
 * What changes is kept here, for this visitor, until the page shows another scene. The scene it
 * was given is never written to.
 */
import { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { R3FNode } from '@holoscript/core';
import {
  anyReaction,
  applySceneReaction,
  firstState,
  nearerStates,
  reactingKey,
  sceneWithChanges,
  sceneWithStates,
  stateKeeper,
  type SceneChanges,
  type SceneMoment,
  type SceneStates,
  type SceneStateValues,
} from '@holoscript/core/compiler/scene-render-helpers';
import { act, Watch } from '../utils/behavior';
import { Bell } from '../utils/bell';
import { ofItself, type SceneMend } from '../utils/rehearse';
import { Works } from '../utils/works';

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

const thingAt = (node: R3FNode, key: string) => key.split('.').reduce<R3FNode>((one, i) => one.children![Number(i)], node);

/** What a scene with a `.hsplus` file keeps track of: as it is drawn, and how a click changes it. */
function useSceneState(node: R3FNode, canvas: HTMLCanvasElement | undefined): { drawn: SceneStates; now: SceneStates; bell: Bell; does(key: string, name: string): void } {
  const life = useMemo(() => {
    const bell = new Bell();
    const open = { closed: false };
    // The page around the window is told what the scene offers, and may do it when the visitor says yes.
    const offer = (mend: SceneMend | null) => void (open.closed || canvas?.dispatchEvent(new CustomEvent('scene-mend', { bubbles: true, detail: mend })));
    const itself = node.behavior && ofItself(node.behavior, () => open.closed, offer);
    const watch = node.behavior?.watch?.does ? new Watch(node.behavior, itself) : undefined;
    return { node, open, itself, now: {} as SceneStates, last: Promise.resolve(), bell, works: new Works(undefined, (across) => bell.ring(across)), watch, seen: undefined as SceneStateValues | undefined };
  }, [node, canvas]);
  useEffect(() => {
    life.open.closed = false;
    return () => {
      life.open.closed = true;
      life.bell.close();
    };
  }, [life]);
  const drawnIn = useThree((state) => state.scene);
  const [seen, setSeen] = useState({ life, drawn: life.now });
  const drawn = seen.life === life ? seen.drawn : life.now;
  useFrame((_state, seconds) => {
    if (node.behavior)
      life.works.update(
        drawnIn,
        seconds,
        (key) => life.now[stateKeeper(node, key)] ?? firstState(node, stateKeeper(node, key)),
        (key, state, fell) => {
          life.now = { ...life.now, [stateKeeper(node, key)]: state };
          for (const { on, does: name } of thingAt(node, key).whenThen ?? []) if (fell && on === 'beat' && name) does(key, name);
        }
      );
    const own = () => life.now[''] ?? firstState(node, '');
    if (life.watch && (life.now[''] !== life.seen || !life.seen)) {
      const state = (life.seen = own());
      life.last = life.last
        .then(() => life.watch!.look(state, own, (after) => void (life.now = { ...life.now, '': after })))
        .catch((stopped) => console.error('on_wrong stopped, so nothing changed.', stopped));
    }
    const next = nearerStates(node, drawn, life.now, seconds);
    if (next !== drawn) setSeen({ life, drawn: next });
  });
  const does = useCallback(
    (key: string, name: string) => {
      const keeper = stateKeeper(node, key);
      // One at a time, so that two quick clicks are two actions.
      life.last = life.last
        .then(() => act(node.behavior!, () => life.now[keeper] ?? firstState(node, keeper), name, {}, life.itself))
        .then(
          (after) => void (life.now = { ...life.now, [keeper]: after }),
          (stopped) => console.error(`"${name}" stopped, so nothing changed.`, stopped)
        );
    },
    [node, life]
  );
  return { drawn, now: life.now, bell: life.bell, does };
}

export function useSceneReactions(node: R3FNode): { scene: R3FNode; pointer: PointerListener | null } {
  const canvas = useThree((state) => state.gl.domElement) as HTMLCanvasElement | undefined;
  const reacts = useMemo(() => anyReaction(node), [node]);
  const [seen, setSeen] = useState({ node, changes: NOTHING_CHANGED });
  const changes = seen.node === node ? seen.changes : NOTHING_CHANGED;
  const { drawn, now, bell, does } = useSceneState(node, canvas);
  const scene = useMemo(() => sceneWithStates(reacts ? sceneWithChanges(node, changes) : node, drawn, now), [node, reacts, changes, drawn, now]);

  const at = useRef<string | null>(null); // the thing the pointer is on
  const pointer = useMemo<(PointerListener & { lift(): void }) | null>(() => {
    if (!reacts) return null;
    let hovering: string | null = null; // the thing that was told so
    let waiting = false;
    let held = false; // by a finger
    const happen = (key: string, moment: SceneMoment) => {
      const { whenThen = [] } = thingAt(node, key);
      for (const reaction of whenThen) if (reaction.does && reaction.on === moment) does(key, reaction.does);
      setSeen((was) => {
        const before = was.node === node ? was.changes : NOTHING_CHANGED;
        return { node, changes: applySceneReaction(node, before, key, moment) };
      });
    };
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
        bell.wake();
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
  }, [node, reacts, canvas, bell, does]);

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
