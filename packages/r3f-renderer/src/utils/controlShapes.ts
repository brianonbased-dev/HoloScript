/**
 * Controls drawn as shapes: which one stands for what, and where each goes on the glass. The words
 * for the shapes are the language's own (`geometry: "cone"`), so a scene's maker can pick others.
 */
import type { Hands, Pressable } from './walkAround';

export type ShapeOf = 'walk' | Pressable;
export interface ControlShape {
  geometry: string;
  color: string;
  /** Degrees. */
  rotation?: [number, number, number];
  scale?: [number, number, number];
}

export const SHAPES: Record<ShapeOf, ControlShape> = {
  walk: { geometry: 'sphere', color: '#ffffff' },
  jump: { geometry: 'cone', color: '#ffd166' },
  crouch: { geometry: 'cylinder', color: '#06d6a0', scale: [1, 0.45, 1], rotation: [20, 0, 0] },
  prone: { geometry: 'capsule', color: '#4cc9f0', rotation: [0, 0, 90], scale: [0.6, 0.6, 0.6] },
  fly: { geometry: 'diamond', color: '#c77dff' },
  up: { geometry: 'cone', color: '#c77dff' },
  down: { geometry: 'cone', color: '#c77dff', rotation: [0, 0, 180] },
};
const KEYS: Record<ShapeOf, string> = { walk: '↑ ↓ ← →', jump: 'Space', crouch: 'C', prone: 'X', fly: 'F', up: 'Space', down: 'C' };
const NAMES: Record<ShapeOf, string> = { walk: 'walk', jump: 'jump', crouch: 'crouch', prone: 'lie down', fly: 'fly', up: 'up', down: 'down' };

/** Which are there now: flying swaps jumping and crouching for up and down. */
export function shapesNow(may: Hands['may'], flying: boolean): ShapeOf[] {
  const list: ShapeOf[] = ['walk'];
  if (flying) return may.has('fly') ? [...list, 'up', 'down', 'fly'] : list;
  for (const act of ['jump', 'crouch', 'prone', 'fly'] as const) if (may.has(act)) list.push(act);
  return list;
}

/** What is written under one: its key for those who use keys, its name where words are wanted too. */
export function shapeLabel(of: ShapeOf, hand: 'touch' | 'keys', words: boolean): string {
  return [hand === 'keys' ? KEYS[of] : '', words ? NAMES[of] : ''].filter(Boolean).join(' ');
}

export interface Spot {
  x: number;
  y: number;
  /** Half its size, in pixels. */
  half: number;
}
const HALF = 25;
/** Room for the thumb: the stick to the left, everything else to the right, lowest first. */
export function spotOf(place: number, width: number, height: number): Spot {
  if (place === 0) return { x: 72, y: height - 84, half: 20 };
  const [column, row] = [(place - 1) % 2, Math.floor((place - 1) / 2)];
  return { x: width - 48 - column * 90, y: height - 50 - row * 92 - column * 22, half: HALF };
}
