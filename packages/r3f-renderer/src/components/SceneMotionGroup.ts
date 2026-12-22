/** Holds a whole `spatial_group` that has its own `animate`, so everything in it moves as one. */
import { createElement, useRef, type ReactElement, type ReactNode } from 'react';
import type { Object3D } from 'three';
import { useSceneMotion } from '../hooks/useSceneMotion';

export function SceneMotionGroup(props: {
  motion: Record<string, unknown>;
  children?: ReactNode;
}): ReactElement {
  const ref = useRef<Object3D | null>(null);
  useSceneMotion(ref, props.motion);
  return createElement('group', { ref }, props.children);
}
