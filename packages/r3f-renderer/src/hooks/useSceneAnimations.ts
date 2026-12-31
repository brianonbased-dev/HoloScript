/**
 * useSceneAnimations: plays the animations a thing has, and those clicks start (utils/playing.ts), on
 * what is drawn for it and on the group its parts are in.
 */
import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import type { Object3D } from 'three';
import type { R3FNode } from '@holoscript/core';
import { Playing3D, restOf } from '../utils/playing';

export function useSceneAnimations(
  node: R3FNode,
  mesh: RefObject<Object3D | null>,
  parts?: RefObject<Object3D | null>,
  looks?: Record<string, unknown>
): void {
  const player = useMemo(() => new Playing3D(), []);
  const { animations, plays } = node;
  const written = useMemo(() => JSON.stringify(animations ?? null), [animations]);
  /** How many a click has started here so far. */
  const heard = useRef(0);

  useLayoutEffect(() =>
    player.settle(restOf(node.props, looks), mesh.current, parts?.current ?? null)
  );

  // Another scene, or the same one opened again: what clicks did is gone.
  const fresh = !plays;
  useLayoutEffect(() => {
    if (!fresh) return;
    heard.current = 0;
    player.begin(node, mesh.current, parts?.current ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new node with the same animations goes on
  }, [player, written, fresh]);

  useLayoutEffect(() => {
    for (const { move, count } of plays ?? []) {
      if (count <= heard.current) continue;
      heard.current = count;
      player.start(node, move);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- each is started once, when it is new
  }, [player, plays]);

  useFrame((_state, delta) => {
    // Whoever is it moves it.
    if (mesh.current && !mesh.current.parent?.userData.driven)
      player.update(delta, mesh.current, parts?.current ?? null);
  });
}
