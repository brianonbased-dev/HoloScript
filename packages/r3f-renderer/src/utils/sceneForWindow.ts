/**
 * Reads a compiled scene the way an author meant it, before HoloSceneIRRenderer draws it.
 * Pure: it returns a new tree and leaves the one it was given alone.
 *
 *   angles   the language's are degrees (docs/guides/objects.md); three.js wants radians
 *   planes   a plane with no angle lies flat as a floor, unless its own numbers make it a wall
 *   cones    round, unless the scene says how many sides
 *   shadows  things that ask to cast one do, and then everything catches them; a scene whose
 *            environment asks for them (or refuses them) speaks for all that do not say
 *   hidden   `visible: false` takes a thing and its parts out, so nothing unseen can be clicked
 *   keys     each thing carries its place in the tree, for SceneReactions
 *
 * Only HoloSceneIRRenderer does this. MeshNode on its own (old Studio's viewers) is unchanged.
 */
import type { R3FNode } from '@holoscript/core';
import { planeLiesFlat } from '@holoscript/core/compiler/scene-render-helpers';

type Props = Record<string, unknown>;
/** The ground SceneIRCompiler adds under some skies is already turned, in radians. */
const COMPILER_GROUND = '__ground';
const FLAT = [-Math.PI / 2, 0, 0];
const ROUND = 32;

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
  return firstTrue(findNode(node, 'Environment')?.props?.shadows);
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
  if (turn?.length === 3 && !isGround) props.rotation = turn.map((n) => (n * Math.PI) / 180);
  if (props.hsType === 'plane') {
    const size = isGround ? numbers(props.args) : null;
    if (size) [props.width, props.height] = size;
    else if (planeLiesFlat(node.props)) {
      props.rotation = FLAT;
      // The plane is drawn upright and laid down, so its depth is the third number, not the second.
      const scale = numbers(props.scale);
      if (scale?.length === 3) props.scale = [scale[0], scale[2], scale[1]];
    }
  }
  if (props.hsType === 'cone' && typeof props.radialSegments !== 'number') props.radialSegments = ROUND;
  if (shadows) {
    const receive = firstTrue(props.receive_shadows, props.receiveShadows, props.receiveShadow);
    props.sceneShadow = { cast: castsShadow(node) ?? all, receive: receive ?? true };
  }
  return props;
}

export function sceneForWindow(node: R3FNode, shadows = anyShadow(node), key = '', all = sceneShadows(node) ?? false): R3FNode {
  let props = node.props ?? {};
  if (node.type === 'mesh') props = meshProps(node, shadows, all);
  else if (node.type === 'group' || node.type === 'Text') {
    const turn = numbers(props.rotation);
    if (turn?.length === 3) props = { ...props, rotation: turn.map((n) => (n * Math.PI) / 180) };
  } else if (/Light$/.test(node.type) && props.castShadow) {
    // Without this, a lit side is speckled with its own shadow.
    props = { 'shadow-normalBias': 0.03, ...props };
  }
  if (node.type === 'mesh' || node.type === 'Text') props = { ...props, sceneKey: key };
  const children = node.children
    ?.map((child, i) => sceneForWindow(child, shadows, key ? `${key}.${i}` : `${i}`, all))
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
