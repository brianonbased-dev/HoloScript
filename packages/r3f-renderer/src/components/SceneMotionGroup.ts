/** Holds a whole `spatial_group` that has its own `animate`, so everything in it moves as one. */
import { createElement, useRef, type ReactElement, type ReactNode } from 'react';
import type { R3FNode } from '@holoscript/core';
import type { Object3D } from 'three';
import { useSceneAnimations } from '../hooks/useSceneAnimations';
import { useSceneMotion } from '../hooks/useSceneMotion';
import { restPlace } from '../utils/playing';

export function SceneMotionGroup(props: {
  motion: Record<string, unknown>;
  children?: ReactNode;
}): ReactElement {
  const ref = useRef<Object3D | null>(null);
  useSceneMotion(ref, props.motion);
  // `moves` tells openingView.ts that where this is comes from the motion, not from the scene.
  return createElement('group', { ref, userData: { moves: true } }, props.children);
}

/** A group with a name: it can have an animation of its own, and a click can start one. */
export function AnimatedGroup(props: {
  node: R3FNode;
  said: Record<string, unknown>;
  children?: ReactNode;
}): ReactElement {
  const ref = useRef<Object3D | null>(null);
  const { node, said } = props;
  const moves = !!node.animations || !!node.plays;
  const own = moves
    ? { userData: { ...(said.userData as object), rest: restPlace(node.props) } }
    : null;
  useSceneAnimations(node, ref);
  return createElement('group', { ...said, ...own, ref }, props.children);
}
