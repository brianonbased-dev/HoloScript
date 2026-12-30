/**
 * Where each control goes on the screen, and the shapes a scene may have them drawn as.
 *
 * On a phone the left thumb walks and the right one does everything else, nearest first. With keys
 * or a gamepad they are a row of keycaps from the bottom left. Sizes follow the controls design:
 * 96 for the main move, 72 for the others, 48 for help, at least 16 between them, and never nearer
 * than 16 to the edge or to what the phone keeps for itself (a notch, the home bar).
 */
import type { Hand } from './walkAround';

export interface ControlShape {
  geometry: string;
  color: string;
  /** Degrees. */
  rotation?: [number, number, number];
  scale?: [number, number, number];
}
/** The words are the language's own (`geometry: "cone"`), so a scene's maker can pick others. */
export const SHAPES: Readonly<Record<string, ControlShape>> = {
  walk: { geometry: 'sphere', color: '#ffffff' },
  run: { geometry: 'lightning', color: '#ffffff' },
  jump: { geometry: 'cone', color: '#ffd166' },
  crouch: { geometry: 'cylinder', color: '#06d6a0', scale: [1, 0.45, 1], rotation: [20, 0, 0] },
  prone: { geometry: 'capsule', color: '#4cc9f0', rotation: [0, 0, 90], scale: [0.6, 0.6, 0.6] },
  stand: { geometry: 'capsule', color: '#06d6a0', scale: [0.6, 0.6, 0.6] },
  fly: { geometry: 'diamond', color: '#c77dff' },
  interact: { geometry: 'ring', color: '#ff9f1c' },
  up: { geometry: 'cone', color: '#c77dff' },
  view: { geometry: 'torus', color: '#ffffff' },
  down: { geometry: 'cone', color: '#c77dff', rotation: [0, 0, 180] },
};
/** For a move of the world's own. */
export const OWN_SHAPE: ControlShape = { geometry: 'star', color: '#ff70a6' };

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
/** A place on the screen: its corner and its size, in pixels. */
export interface Box {
  id: string;
  x: number;
  y: number;
  size: number;
}
export const EDGE = 16;
export const GAP = 16;
export const SIZE = { main: 96, other: 72, help: 48, stick: 128, knob: 56 } as const;
const KEYCAP_GAP = 8;
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Where the stick waits, and what is pressed on the right, from the corner outwards. */
export function placesFor(controls: readonly { id: string }[], hand: Hand, width: number, height: number, insets: Insets = NO_INSETS): Box[] {
  const [left, right, top, bottom] = [insets.left + EDGE, width - insets.right - EDGE, insets.top + EDGE, height - insets.bottom - EDGE];
  const places: Box[] = [{ id: 'help', x: right - SIZE.help, y: top, size: SIZE.help }];
  if (hand !== 'touch') {
    const across = Math.max(1, Math.floor((right - left + KEYCAP_GAP) / (SIZE.other + KEYCAP_GAP)));
    controls.forEach(({ id }, i) =>
      places.push({ id, x: left + (i % across) * (SIZE.other + KEYCAP_GAP), y: bottom - SIZE.other - Math.floor(i / across) * (SIZE.other + KEYCAP_GAP), size: SIZE.other })
    );
    return places;
  }
  if (controls.some(({ id }) => id === 'walk')) places.push({ id: 'walk', x: left, y: bottom - SIZE.stick, size: SIZE.stick });
  // The stick runs too, so running has its words there. What is used on a thing comes last: it is not always there.
  const [main, ...others] = controls.filter(({ id }) => id !== 'walk' && id !== 'run');
  if (!main) return places;
  places.push({ id: main.id, x: right - SIZE.main, y: bottom - SIZE.main, size: SIZE.main });
  const next = SIZE.main + GAP;
  const step = SIZE.other + GAP;
  const middle = (SIZE.main - SIZE.other) / 2;
  // From the corner: to the left and up. Upright there is no room beside the main one.
  const spots: [number, number][] =
    width > height
      ? [[next, 0], [middle, next], [middle + step, next], [next + step, 0], [middle + 2 * step, next], [next + 2 * step, 0]]
      : [[middle, next], [middle, next + step], [middle + step, next], [middle + step, next + step], [middle, next + 2 * step], [middle + step, next + 2 * step]];
  others.slice(0, spots.length).forEach(({ id }, i) => places.push({ id, x: right - spots[i][0] - SIZE.other, y: bottom - spots[i][1] - SIZE.other, size: SIZE.other }));
  return places;
}
