/**
 * SceneMotion: what each `animate` word means, in one place: bounce, spin, sway, float,
 * oscillate, pulse, grow-shrink and flicker.
 *
 *   object "Ball" {
 *     geometry: "sphere"
 *     animate: "bounce"
 *     animSpeed: 0.5
 *   }
 *
 * The words are the language's own (docs/language/reference-hs-basic.md). Before this file each
 * preview had its own numbers, the scene renderer played none of them, and nothing played
 * bounce. Surfaces that draw a scene read the motion with readSceneMotion and place the object
 * with sceneMotionPose, so the same scene moves the same way on each.
 *
 * What a speed of 1 is: one bounce a second; a turn in about three seconds (2 radians a second);
 * a sway side to side and back in about three seconds. 0.5 is half as fast, 0 is still. Spin and
 * sway keep the numbers @holoscript/preview-component already used, and so do float and pulse.
 *
 * Flicker never runs faster than speed 1, whatever the scene says: quick flashing can bring on
 * seizures, and at speed 1 it dims fewer than three times a second.
 *
 * Pure maths: no imports, safe in a browser. preview-component and the VS Code preview cannot
 * import core, so they repeat these formulas; preview-component's motion test holds both to them.
 */

export const SCENE_MOTIONS = [
  'bounce',
  'spin',
  'sway',
  'float',
  'oscillate',
  'pulse',
  'grow-shrink',
  'flicker',
] as const;
export type SceneMotionKind = (typeof SCENE_MOTIONS)[number];

export interface SceneMotion {
  kind: SceneMotionKind;
  /** 1 is the normal speed. Negative spins the other way. */
  speed: number;
  /**
   * animAmplitude: how far it goes. Scene units for bounce, float and oscillate, radians for a
   * sway, and a part of the whole for pulse and grow-shrink (size) and flicker (how faint).
   */
  amount: number;
}

/** How far the object is from where the scene put it, at one moment. */
export interface SceneMotionPose {
  /** Sideways and upward shift, in scene units. */
  x: number;
  y: number;
  /** Turn about the upright axis and lean to the side, in radians, about the object's position. */
  turnY: number;
  leanZ: number;
  /** How much bigger than its own size, as a part of it. Only pulse and grow-shrink have one. */
  grow?: number;
  /** How much fainter: 0 is as the scene made it, 1 is gone. Only flicker has one. */
  dim?: number;
}

const MAX_SPEED = 20;
const DEFAULT_AMOUNT: Record<SceneMotionKind, number> = {
  bounce: 1,
  spin: 0,
  sway: 0.3,
  float: 0.3,
  oscillate: 1,
  pulse: 0.15,
  'grow-shrink': 0.4,
  flicker: 0.7,
};
const MAX_AMOUNT: Record<SceneMotionKind, number> = {
  bounce: 100,
  spin: 0,
  sway: 1.5,
  float: 100,
  oscillate: 100,
  pulse: 0.9,
  'grow-shrink': 0.9,
  flicker: 1,
};
/** See the top of this file: no fast flashing. */
const MAX_FLICKER_SPEED = 1;

function numberOr(value: unknown, fallback: number): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
}

/**
 * The motion an object's properties ask for, or null when it should hold still: no `animate`, a
 * word that is not one of these, or @motion_reduced (the compiler's `motionReduced`).
 */
export function readSceneMotion(
  props: Record<string, unknown> | null | undefined
): SceneMotion | null {
  if (!props || typeof props.animate !== 'string' || props.motionReduced) return null;
  const word = props.animate.trim().toLowerCase();
  const kind = SCENE_MOTIONS.find((name) => name === word);
  if (!kind) return null;
  const fastest = kind === 'flicker' ? MAX_FLICKER_SPEED : MAX_SPEED;
  const speed = Math.min(fastest, Math.max(-fastest, numberOr(props.animSpeed, 1)));
  const amount = numberOr(props.animAmplitude, DEFAULT_AMOUNT[kind]);
  return { kind, speed, amount: Math.min(MAX_AMOUNT[kind], Math.max(0, amount)) };
}

/**
 * Where the object is after `time`. `time` is seconds already multiplied by the speed. Add up
 * `delta * speed` each frame instead of multiplying the clock, so that changing the speed of a
 * moving object does not make it jump.
 */
export function sceneMotionPose(
  motion: Pick<SceneMotion, 'kind' | 'amount'>,
  time: number
): SceneMotionPose {
  const pose: SceneMotionPose = { x: 0, y: 0, turnY: 0, leanZ: 0 };
  if (motion.kind === 'bounce') {
    // A thrown ball's path: fast off the floor, slow at the top. Never below where it was put.
    const part = time - Math.floor(time);
    pose.y = 4 * motion.amount * part * (1 - part);
  } else if (motion.kind === 'spin') {
    pose.turnY = time * 2;
  } else if (motion.kind === 'float') {
    pose.y = Math.sin(time * 2) * motion.amount;
  } else if (motion.kind === 'oscillate') {
    pose.x = Math.sin(time * 2) * motion.amount;
  } else if (motion.kind === 'pulse') {
    pose.grow = Math.sin(time * 3) * motion.amount;
  } else if (motion.kind === 'grow-shrink') {
    pose.grow = Math.sin(time) * motion.amount;
  } else if (motion.kind === 'flicker') {
    // Two slow waves that do not line up, so it looks uneven but is the same every time.
    pose.dim = Math.abs(Math.sin(time * 5) * Math.sin(time * 3.1)) * motion.amount;
  } else {
    // Leans like a reed rooted one unit below, so even a plain ball is seen to move.
    pose.leanZ = Math.sin(time * 2) * motion.amount;
    pose.x = -pose.leanZ;
  }
  return pose;
}
