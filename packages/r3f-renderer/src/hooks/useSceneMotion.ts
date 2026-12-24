/**
 * useSceneMotion: plays an object's `animate` / `animSpeed` (core's SceneMotion) on the group
 * that holds it, about the object's own position. Whatever sits inside the group moves with it.
 */
import { useEffect, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import { Vector3, type Material, type Mesh, type Object3D } from 'three';
import {
  readSceneMotion,
  sceneMotionPose,
  type SceneMotion,
} from '@holoscript/core/compiler/scene-render-helpers';

/** A tab that slept, or a slow frame, moves on by at most this much. */
const LONGEST_FRAME_SECONDS = 0.1;
const pivot = new Vector3();

type Look = { opacity: number; transparent: boolean };

/** Make everything in `holder` fainter than the scene made it; null puts it back. */
function dimHolder(holder: Object3D, dim: number | null): void {
  holder.traverse((part) => {
    const material = (part as Mesh).material as Material | Material[] | undefined;
    for (const one of Array.isArray(material) ? material : material ? [material] : []) {
      let own = one.userData.beforeFlicker as Look | undefined;
      if (dim === null) {
        if (!own) continue;
        one.opacity = own.opacity;
        one.transparent = own.transparent;
        delete one.userData.beforeFlicker;
        one.needsUpdate = true;
        continue;
      }
      if (!own) {
        own = { opacity: one.opacity, transparent: one.transparent };
        one.userData.beforeFlicker = own;
        one.transparent = true;
        one.needsUpdate = true;
      }
      one.opacity = own.opacity * (1 - dim);
    }
  });
}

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
    holder.scale.setScalar(1);
    dimHolder(holder, null);
    return;
  }
  const pose = sceneMotionPose(motion, time);
  const [x, y, z] = Array.isArray(position) ? position.map((n) => Number(n) || 0) : [0, 0, 0];
  const size = 1 + (pose.grow ?? 0);
  holder.scale.setScalar(size);
  if (pose.dim !== undefined) dimHolder(holder, pose.dim);
  holder.rotation.set(0, pose.turnY, pose.leanZ);
  // Turn and grow about the object, not about the middle of the scene: position - R(position) + shift.
  pivot.set(x || 0, y || 0, z || 0).multiplyScalar(size).applyEuler(holder.rotation);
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
    // Whoever is it moves it.
    if (!motion || !holderRef.current || holderRef.current.userData.driven) return;
    time.current += Math.min(delta, LONGEST_FRAME_SECONDS) * motion.speed;
    placeSceneMotion(holderRef.current, motion, time.current, props?.position);
  });
}
