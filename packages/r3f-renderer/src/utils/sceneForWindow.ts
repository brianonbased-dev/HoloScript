/**
 * Reads a compiled scene the way an author meant it, before HoloSceneIRRenderer draws it.
 * Pure: it returns a new tree and leaves the one it was given alone.
 *
 *   angles   the language's are degrees (docs/guides/objects.md); three.js wants radians
 *   planes   lie flat as a floor or stand as a wall, as core's planeLiesFlat has it
 *   cones    round, unless the scene says how many sides
 *   shadows  things that ask to cast one do, and then everything catches them; a scene whose
 *            environment asks for them (or refuses them) speaks for all that do not say
 *   places   one that is not three numbers is left out: three.js throws on it, and the page goes with it
 *   kinds    a material's own `type`, and a shadow asked of a light that casts none, are left out: three.js
 *            has its own use for the one and trips on the other, and then nothing in the scene is drawn
 *   hidden   `visible: false` takes a thing and its parts out, so nothing unseen can be clicked
 *   keys     each thing carries its place in the tree, for SceneReactions
 *
 * Only HoloSceneIRRenderer does this. MeshNode on its own (old Studio's viewers) is unchanged.
 */
import { Euler, Matrix4 } from 'three';
import type { R3FNode } from '@holoscript/core';
import { planeLiesFlat } from '@holoscript/core/compiler/scene-render-helpers';

type Props = Record<string, unknown>;
/** The ground SceneIRCompiler adds under some skies is already turned, in radians. */
const COMPILER_GROUND = '__ground';
const FLAT = [-Math.PI / 2, 0, 0];
const ROUND = 32;

/** The turn that lays an upright plane down, and then turns it. */
export function laidThenTurned([x, y, z]: number[]): number[] {
  const turn = new Matrix4().makeRotationFromEuler(new Euler(x, y, z));
  const { x: a, y: b, z: c } = new Euler().setFromRotationMatrix(turn.multiply(new Matrix4().makeRotationX(FLAT[0])));
  return [a, b, c];
}
/** The lights that three.js can cast a shadow from. */
const CASTS = ['directionalLight', 'pointLight', 'spotLight'];

function numbers(value: unknown): number[] | null {
  return Array.isArray(value) && value.every((n) => typeof n === 'number' && Number.isFinite(n))
    ? (value as number[])
    : null;
}

function firstTrue(...values: unknown[]): boolean | undefined {
  const said = values.find((v) => typeof v === 'boolean');
  return said as boolean | undefined;
}

/** Does the scene ask this thing to cast a shadow? Undefined when it does not say. */
function castsShadow(node: R3FNode): boolean | undefined {
  const { props } = node;
  const said = firstTrue(props.cast_shadows, props.castShadows, props.castShadow);
  if (said !== undefined) return said;
  // The compiler makes castShadow of @shadow, and leaves @cast_shadow as its (empty) settings.
  return props.cast_shadow && typeof props.cast_shadow === 'object' ? true : undefined;
}

/** What the scene's environment says about shadows for everything in it. Undefined when it does not. */
function sceneShadows(node: R3FNode): boolean | undefined {
  const around = findNode(node, 'Environment')?.props;
  // Where the sun goes round, its shadows do too.
  return firstTrue(around?.shadows, around?.planet && !around.preset ? true : undefined);
}

function castsAny(node: R3FNode, all: boolean): boolean {
  return (node.type === 'mesh' && (castsShadow(node) ?? all)) || (node.children ?? []).some((child) => castsAny(child, all));
}

export function anyShadow(node: R3FNode): boolean {
  const all = sceneShadows(node);
  return all !== false && castsAny(node, all ?? false);
}

function meshProps(node: R3FNode, shadows: boolean, all: boolean): Props {
  const props: Props = { ...node.props };
  const isGround = node.id === COMPILER_GROUND;
  const turn = numbers(props.rotation);
  if (turn?.length === 3 && !isGround) props.rotation = props.partsTurn = turn.map((n) => (n * Math.PI) / 180);
  if (props.hsType === 'plane') {
    const size = isGround ? numbers(props.args) : null;
    if (size) [props.width, props.height] = size;
    else if (planeLiesFlat(node.props)) {
      props.laidFlat = true;
      props.rotation = turn?.length === 3 ? laidThenTurned(props.partsTurn as number[]) : FLAT;
      // The plane is drawn upright and laid down, so its depth is the third number, not the second.
      const scale = numbers(props.scale);
      if (scale?.length === 3) props.scale = [scale[0], scale[2], scale[1]];
    }
  }
  if (props.hsType === 'cone' && typeof props.radialSegments !== 'number') props.radialSegments = ROUND;
  const material = props.materialProps as Props | undefined;
  if (material && 'type' in material) props.materialProps = Object.fromEntries(Object.entries(material).filter(([word]) => word !== 'type'));
  if (shadows) {
    const receive = firstTrue(props.receive_shadows, props.receiveShadows, props.receiveShadow);
    props.sceneShadow = { cast: castsShadow(node) ?? all, receive: receive ?? true };
  }
  return props;
}

/** Can the window put a thing here, turn it so, or make it this size? One number is a size. */
function usable(word: string, value: unknown): boolean {
  return value === undefined || numbers(value)?.length === 3 || (word === 'scale' && Number.isFinite(value));
}

/** The node without a place, turn or size the window cannot use. Studio names each (its sceneFromCode.ts). */
function placeable(node: R3FNode): R3FNode {
  const odd = ['position', 'rotation', 'scale'].filter((word) => !usable(word, node.props?.[word]));
  if (!odd.length) return node;
  return { ...node, props: Object.fromEntries(Object.entries(node.props).filter(([word]) => !odd.includes(word))) };
}

/** In a scene of real sizes (core's SceneWorldMode) parts come in a group at their owner's place. MeshNode puts them there too. */
function withoutPlaceOf({ type, props }: R3FNode, part: R3FNode): R3FNode {
  const place = (of: Props) => JSON.stringify([of?.position, of?.rotation]);
  return type === 'mesh' && part.type === 'group' && !part.id && place(part.props) === place(props) ? { ...part, props: {} } : part;
}

export function sceneForWindow(said: R3FNode, shadows = anyShadow(said), key = '', all = sceneShadows(said) ?? false): R3FNode {
  const node = placeable(said);
  let props = node.props ?? {};
  if (node.type === 'mesh') props = meshProps(node, shadows, all);
  else if (node.type === 'group' || node.type === 'Text') {
    const turn = numbers(props.rotation);
    if (turn?.length === 3) props = { ...props, rotation: turn.map((n) => (n * Math.PI) / 180) };
  } else if (/Light$/.test(node.type) && props.castShadow) {
    // Without the bias, a lit side is speckled with its own shadow.
    props = CASTS.includes(node.type) ? { 'shadow-normalBias': 0.03, ...props } : { ...props, castShadow: false };
  }
  if (node.type === 'mesh' || node.type === 'Text') props = { ...props, sceneKey: key };
  const children = node.children
    ?.map((child, i) => sceneForWindow(withoutPlaceOf(said, child), shadows, key ? `${key}.${i}` : `${i}`, all))
    .filter((child) => child.props.visible !== false);
  return { ...node, props, children };
}

/** The first node of a type anywhere in the scene. */
export function findNode(node: R3FNode, type: string): R3FNode | undefined {
  if (node.type === type) return node;
  for (const child of node.children ?? []) {
    const hit = findNode(child, type);
    if (hit) return hit;
  }
  return undefined;
}
