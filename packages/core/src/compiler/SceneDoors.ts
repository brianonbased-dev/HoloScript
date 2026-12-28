/**
 * SceneDoors: a `portal` block, drawn as a doorway you can walk through.
 *
 *   portal "ToForest" { position: [0, 1.2, 3] destination: "Forest" label: "To the forest" }
 *
 * `position` is the middle of the doorway, as it is for every other shape: it stands on the ground
 * at a height of 1.2. It faces +z, where someone who comes out of it stands. `color` is the light
 * in it. The frame is solid; the light in it is not.
 *
 * This makes ordinary shapes, so whatever draws a scene draws the doorway. Where it leads is in the
 * group's `userData.door`; going there is up to what draws it (r3f-renderer's utils/doors.ts).
 * Pure, and browser-safe: no imports at run time.
 */
import type { SceneIRNode } from './scene-ir-types';

/** The opening, in metres, measured from the middle of the doorway. */
export interface SceneDoor {
  to: string;
  width: number;
  bottom: number;
  top: number;
}

const HIGH = 2.4;
const POST = 0.15;
const DEPTH = 0.2;
const OPEN = 1.3;
const FRAME = '#6b4f3a';
const LIGHT = '#8fd3ff';

const words = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function part(props: Record<string, unknown>): SceneIRNode {
  return { type: 'mesh', props: { hsType: 'cube', args: [1, 1, 1], ...props }, children: [], traits: new Map(), directives: [] };
}
function sign(text: string, z: number, turn: number): SceneIRNode {
  const props = { text, position: [0, HIGH / 2 + 0.3, z], rotation: [0, turn, 0], fontSize: 0.26, color: '#ffffff', oneSided: true };
  return { type: 'Text', props, children: [], traits: new Map(), directives: [] };
}

export function sceneDoor(id: string | undefined, said: Record<string, unknown>): SceneIRNode {
  const to = words(said.destination);
  const label = words(said.label) || to;
  const middle = -POST / 2;
  const post = (x: number) => part({ position: [x, middle, 0], scale: [POST, HIGH - POST, DEPTH], color: FRAME });
  const side = (OPEN + POST) / 2;
  const door: SceneDoor = { to, width: OPEN, bottom: -HIGH / 2, top: HIGH / 2 - POST };
  const props: Record<string, unknown> = {};
  if (said.position !== undefined) props.position = said.position;
  if (said.rotation !== undefined) props.rotation = said.rotation;
  if (typeof said.scale === 'number') props.scale = [said.scale, said.scale, said.scale];
  else if (said.scale !== undefined) props.scale = said.scale;
  if (to) props.userData = { door };
  return {
    type: 'group',
    id,
    props,
    children: [
      post(-side),
      post(side),
      part({ position: [0, HIGH / 2 - POST / 2, 0], scale: [OPEN + POST * 2, POST, DEPTH], color: FRAME }),
      part({
        position: [0, middle, 0],
        scale: [OPEN, HIGH - POST, 0.02],
        color: words(said.color) || LIGHT,
        materialProps: { emissive: words(said.color) || LIGHT, emissiveIntensity: 0.6, opacity: 0.6, transparent: true },
        physics: false,
        castShadow: false,
        receiveShadow: false,
      }),
      ...(label ? [sign(label, 0.02, 0), sign(label, -0.02, 180)] : []),
    ],
    traits: new Map(),
    directives: [],
  };
}
