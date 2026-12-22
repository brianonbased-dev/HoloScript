/**
 * useSceneMotion: plays an object's `animate` / `animSpeed` (core's SceneMotion) on the group
 * that holds it, about the object's own position. Whatever sits inside the group moves with it.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3, type Object3D } from 'three';
import {
  readSceneMotion,
  sceneMotionPose,
  type SceneMotion,
} from '@holoscript/core/compiler/scene-render-helpers';

/** A tab that slept, or a slow frame, moves on by at most this much. */
const LONGEST_FRAME_SECONDS = 0.1;
const pivot = new Vector3();

/** Put `holder` where the motion says it is after `time`, moving about `position`. */
export function placeSceneMotion(
  holder: Object3D,
  motion: SceneMotion | null,
  time: number,
  position: unknown
): void {
  if (!motion) {
    holder.position.set(0, 0, 0);
    holder.rotation.set(0, 0, 0);
    return;
  }
  const pose = sceneMotionPose(motion, time);
  const [x, y, z] = Array.isArray(position) ? position.map((n) => Number(n) || 0) : [0, 0, 0];
  holder.rotation.set(0, pose.turnY, pose.leanZ);
  // Turn about the object, not about the middle of the scene: position - R(position) + shift.
  pivot.set(x || 0, y || 0, z || 0).applyEuler(holder.rotation);
  holder.position.set((x || 0) - pivot.x + pose.x, (y || 0) - pivot.y + pose.y, (z || 0) - pivot.z);
}

export function useSceneMotion(
  holderRef: RefObject<Object3D | null>,
  props: Record<string, unknown> | undefined
): void {
  const motion = readSceneMotion(props);
  const time = useRef(0);
  const kind = motion?.kind;

  // A new kind of motion starts from rest, and an object told to stop goes back to its place.
  useEffect(() => {
    time.current = 0;
    return () => {
      if (kind && holderRef.current) placeSceneMotion(holderRef.current, null, 0, null);
    };
  }, [kind, holderRef]);

  useFrame((_state, delta) => {
    if (!motion || !holderRef.current) return;
    time.current += Math.min(delta, LONGEST_FRAME_SECONDS) * motion.speed;
    placeSceneMotion(holderRef.current, motion, time.current, props?.position);
  });
}
