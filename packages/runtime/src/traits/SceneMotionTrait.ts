/**
 * Plays an object's `animate: "bounce" | "spin" | "sway"` at its `animSpeed`, with the same
 * maths as every other HoloScript surface (core's compiler/SceneMotion.ts).
 *
 * Authors write the property, not a trait: BrowserRuntime adds this one for them through
 * withSceneMotion. The name is not a word of the language.
 */
import * as THREE from 'three';
import {
  readSceneMotion,
  sceneMotionPose,
  type SceneMotion,
} from '@holoscript/core/compiler/scene-render-helpers';
import type { TraitContext, TraitHandler } from './TraitSystem';

const NAME = '__scene_motion';
const LONGEST_FRAME_SECONDS = 0.1;

interface MotionData {
  motion: SceneMotion | null;
  time: number;
  /** Where the object rests, and where this trait last put it. */
  home: THREE.Vector3;
  homeTurn: THREE.Quaternion;
  put: THREE.Vector3;
}

const turn = new THREE.Quaternion();
const angles = new THREE.Euler();

export const SceneMotionTrait: TraitHandler = {
  name: NAME,
  onApply: (context: TraitContext) => {
    const { object } = context;
    const data: MotionData = {
      motion: readSceneMotion(context.config),
      time: 0,
      home: object.position.clone(),
      homeTurn: object.quaternion.clone(),
      put: object.position.clone(),
    };
    Object.assign(context.data, data);
  },
  onUpdate: (context: TraitContext, delta: number) => {
    const { object } = context;
    const data = context.data as unknown as MotionData;
    if (!data.motion) return;
    // Something else moved the object (a patrol, a hand): go on from where it is now.
    if (!object.position.equals(data.put)) data.home.copy(object.position);
    data.time += Math.min(delta, LONGEST_FRAME_SECONDS) * data.motion.speed;
    const pose = sceneMotionPose(data.motion, data.time);
    object.position.set(data.home.x + pose.x, data.home.y + pose.y, data.home.z);
    data.put.copy(object.position);
    if (data.motion.kind !== 'bounce') {
      turn.setFromEuler(angles.set(0, pose.turnY, pose.leanZ));
      object.quaternion.copy(data.homeTurn).premultiply(turn);
    }
  },
};

/** An object's traits, plus the motion its properties ask for (nothing added when none). */
export function withSceneMotion<T extends { name: string; config: Record<string, unknown> }>(
  traits: T[],
  getProperty: (key: string) => unknown
): Array<T | { name: string; config: Record<string, unknown> }> {
  const config = {
    animate: getProperty('animate'),
    animSpeed: getProperty('animSpeed'),
    animAmplitude: getProperty('animAmplitude'),
    motionReduced: traits.some((trait) => trait.name === 'motion_reduced'),
  };
  return readSceneMotion(config) ? [...traits, { name: NAME, config }] : traits;
}
