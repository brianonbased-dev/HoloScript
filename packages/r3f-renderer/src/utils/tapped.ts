/**
 * What a visitor tapped in a scene window, said to the page around it as a `scene-tap` event: the
 * names of what the thing is part of, from the whole scene down to the thing. The page may do
 * something with it. Turning the view begins and ends on something too, and is not a tap.
 */
import { useEffect, useRef } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import type { Object3D } from 'three';

const STILL = 8; // pixels a finger may slip

export function namesTo(thing: Object3D, root: Object3D | null): string[] {
  const names: string[] = [];
  for (let at: Object3D | null = thing; at && at !== root; at = at.parent) {
    const name = at.userData.nodeId ?? at.name;
    if (typeof name === 'string' && name && !(at.userData.nodeId && at.userData.nodeId === at.parent?.userData.nodeId)) names.unshift(name);
  }
  return names;
}

/** Goes on the group that holds the scene. */
export function useTapped(root: { current: Object3D | null }): (event: ThreeEvent<PointerEvent>) => void {
  const canvas = useThree((state) => state.gl.domElement) as HTMLCanvasElement | undefined;
  const from = useRef<[number, number]>([NaN, NaN]);
  useEffect(() => {
    const down = ({ clientX, clientY }: PointerEvent) => void (from.current = [clientX, clientY]);
    canvas?.addEventListener('pointerdown', down);
    return () => canvas?.removeEventListener('pointerdown', down);
  }, [canvas]);
  return (event) => {
    event.stopPropagation(); // what is behind it was not tapped
    const { clientX, clientY } = event.nativeEvent;
    if (!(Math.hypot(clientX - from.current[0], clientY - from.current[1]) <= STILL)) return;
    canvas?.dispatchEvent(new CustomEvent('scene-tap', { bubbles: true, detail: namesTo(event.object, root.current) }));
  };
}
