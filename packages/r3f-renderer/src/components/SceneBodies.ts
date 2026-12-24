/**
 * The part of a scene that has weight: what falls, and the visitor walking about in it.
 * Moves only what is drawn and the camera. The scene itself is never written to.
 */
import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Object3D, PerspectiveCamera } from 'three';
import { Falling } from '../utils/falling';
import { TALL, WIDE, Walker } from '../utils/walker';
import type { Hands } from '../utils/walkAround';

/** A slow frame walks no further than this, so nobody is flung across the scene. */
const LONGEST = 0.1;

/** One moment: things fall, the visitor walks, and each gets out of the other's way. */
export function liveOn(
  root: Object3D,
  seconds: number,
  falling: Falling | null,
  walking: { walker: Walker; hands: Hands; camera: PerspectiveCamera | Object3D } | null
): void {
  const time = Math.min(seconds, LONGEST);
  if (walking) {
    const { walker, hands, camera } = walking;
    walker.see(root);
    const way = hands.go(time);
    walker.walk(way[0] * time, way[1] * time);
    walker.settle(time);
    if (falling) {
      const back = falling.push(walker.feet.toArray(), TALL, WIDE, way);
      if (back[0] || back[1]) walker.walk(...back);
    }
    camera.position.set(walker.feet.x, walker.feet.y + walker.eyes, walker.feet.z);
    camera.rotation.set((hands.pitch * Math.PI) / 180, (hands.yaw * Math.PI) / 180, 0, 'YXZ');
  }
  falling?.update(root, time);
}

export interface Walking {
  walker: Walker;
  hands: Hands;
}

export function SceneBodies({ falls, walking }: { falls: boolean; walking: { current: Walking | null } }): null {
  const scene = useThree((state) => state.scene);
  const camera = useThree((state) => state.camera);
  const falling = useRef<Falling | null>(null);
  useEffect(() => {
    if (!falls) return undefined;
    const mine = (falling.current = new Falling());
    return () => {
      mine.stop();
      falling.current = null;
    };
  }, [falls]);
  useFrame((_state, seconds) => {
    if (falls || walking.current)
      liveOn(scene, seconds, falling.current, walking.current && { ...walking.current, camera });
  });
  return null;
}
