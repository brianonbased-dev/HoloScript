/**
 * SceneControlWords: a `controls` block, which says what visitors may do besides walk, and how
 * that is shown to them.
 *
 *   controls {
 *     moves: ["jump", "crouch", "prone", "fly"]
 *     show: "shapes"            // or "words", "both", "none"
 *     until: "used"             // or "always", or a number of seconds
 *     jump: { geometry: "star" color: "#ffd166" }
 *   }
 *
 * What it does not say stays as it is without the block: walking only, in words, always. What it
 * says that cannot be followed is named in `controlsLeftOut`, never guessed at.
 * Drawing it is up to what draws the scene (r3f-renderer's SceneControls.ts).
 * Pure, and browser-safe: no imports at run time.
 */
import type { SceneIRNode } from './scene-ir-types';

export const CONTROL_MOVES = ['jump', 'crouch', 'prone', 'fly'] as const;
export const CONTROL_SHOWS = ['words', 'shapes', 'both', 'none'] as const;
/** What has a shape of its own: those, walking, and going up and down while flying. */
export const CONTROL_PARTS = ['walk', ...CONTROL_MOVES, 'up', 'down'] as const;
/** Shapes that need nothing said but their name. */
export const CONTROL_GEOMETRIES = [
  'cube', 'box', 'sphere', 'orb', 'cylinder', 'pyramid', 'cone', 'torus', 'ring', 'capsule',
  'circle', 'disc', 'star', 'heart', 'gear', 'lightning', 'crystal', 'gem', 'diamond',
] as const;
/** The longest a scene may ask for, in seconds. */
const LONGEST = 3600;
/** Against its usual size: never too small to hit, nor so big that it hides the scene. */
const SIZES = [0.2, 1.5] as const;

export type ControlMove = (typeof CONTROL_MOVES)[number];
export type ControlPart = (typeof CONTROL_PARTS)[number];
export interface ControlShapeSaid {
  geometry?: string;
  color?: string;
  /** Degrees. */
  rotation?: [number, number, number];
  scale?: [number, number, number];
}
export interface SceneControlsSaid {
  moves: ControlMove[];
  show: (typeof CONTROL_SHOWS)[number];
  until: 'always' | 'used' | number;
  shapes?: Partial<Record<ControlPart, ControlShapeSaid>>;
}

const among = <T extends string>(list: readonly T[], said: unknown): said is T => list.includes(said as T);
function three(said: unknown): [number, number, number] | null {
  const all = typeof said === 'number' ? [said, said, said] : said;
  return Array.isArray(all) && all.length === 3 && all.every((n) => Number.isFinite(n)) ? (all as [number, number, number]) : null;
}

function shapeSaid(part: ControlPart, said: Record<string, unknown>, lost: string[]): ControlShapeSaid {
  const shape: ControlShapeSaid = {};
  for (const [key, value] of Object.entries(said)) {
    const sizes = key === 'scale' ? three(value) : null;
    const turn = key === 'rotation' && Array.isArray(value) ? three(value) : null;
    if (key === 'geometry' && among(CONTROL_GEOMETRIES, value)) shape.geometry = value;
    else if (key === 'color' && typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) shape.color = value;
    else if (turn) shape.rotation = turn;
    else if (sizes?.every((n) => n >= SIZES[0] && n <= SIZES[1])) shape.scale = sizes;
    else lost.push(`${part} ${key}`);
  }
  return shape;
}

/** Leaves on the scene what its `controls` block says. */
export function settleSceneControls(root: Pick<SceneIRNode, 'controls' | 'controlsLeftOut'>, said: Record<string, unknown>): void {
  const lost: string[] = [];
  const controls: SceneControlsSaid = { moves: [], show: 'words', until: 'always' };
  const shapes: SceneControlsSaid['shapes'] = {};
  for (const [key, value] of Object.entries(said)) {
    if (key === 'moves') {
      const asked = Array.isArray(value) ? value : [value];
      controls.moves = CONTROL_MOVES.filter((move) => asked.includes(move));
      // Walking is there without being asked for.
      lost.push(...asked.filter((move) => move !== 'walk' && !among(CONTROL_MOVES, move)).map(String));
    } else if (key === 'show' && among(CONTROL_SHOWS, value)) controls.show = value;
    else if (key === 'until' && (value === 'always' || value === 'used')) controls.until = value;
    else if (key === 'until' && typeof value === 'number' && value > 0 && value <= LONGEST) controls.until = value;
    else if (among(CONTROL_PARTS, key) && value && typeof value === 'object' && !Array.isArray(value)) {
      const shape = shapeSaid(key, value as Record<string, unknown>, lost);
      if (Object.keys(shape).length) shapes[key] = shape;
    } else lost.push(key);
  }
  if (Object.keys(shapes).length) controls.shapes = shapes;
  root.controls = controls;
  if (lost.length) root.controlsLeftOut = [...new Set(lost)];
}
