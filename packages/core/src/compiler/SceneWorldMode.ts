/**
 * SceneWorldMode: reads sizes and places the way a phone's plain 3D view does.
 *
 * `environment { render_mode: "world" }` says a scene is drawn in metres, as real things:
 *
 *   - what is written inside a thing is part of it: placed from its middle, turned and moved with
 *     it, hidden with it, and never stretched by its size;
 *   - a cylinder's `scale` is [radius, height, radius].
 *
 * Other scenes keep the reading they had. Worked out here as ordinary groups and numbers, so
 * whatever draws the scene needs to know nothing about it.
 *
 * The camera words `target` + `distance_m` (with `pitch_deg` and `yaw_deg`) work in any scene.
 *
 * Pure, and browser-safe: no imports at run time.
 */
import type { SceneIRNode } from './scene-ir-types';

type Three = [number, number, number];
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isThree = (v: unknown): v is Three => Array.isArray(v) && v.length === 3 && v.every(isNumber);

/** Does the scene say it is drawn in world mode? */
export function isWorldMode(environment: unknown): boolean {
  const { properties } = (environment ?? {}) as { properties?: unknown };
  return (
    Array.isArray(properties) && properties.some((p) => p?.key === 'render_mode' && p.value === 'world')
  );
}

/** Attaches the parts of every thing to it, and sizes round things. */
export function settleWorldMode(node: SceneIRNode, hidden = false): void {
  const { type, props } = node;
  const hide = hidden || (type === 'mesh' && props.visible === false);
  if (hide && type === 'mesh') props.visible = false;
  if (type === 'mesh' && props.hsType === 'cylinder' && props.size === undefined && props.height === undefined) {
    props.radius = 1;
    props.height = 1;
  }
  const parts = node.children ?? [];
  for (const part of parts) settleWorldMode(part, hide);
  if (type !== 'mesh' || !parts.length) return;
  // A window draws the parts of a thing beside it, so a group stands where the thing stands.
  const place: Record<string, unknown> = {};
  if (props.position !== undefined) place.position = props.position;
  if (props.rotation !== undefined) place.rotation = props.rotation;
  // One that follows the state takes its parts along.
  const bound = node.bound?.position ? { bound: { position: node.bound.position } } : {};
  node.children = [{ type: 'group', props: place, children: parts, ...bound }];
}

/** Puts the camera at its distance from what it looks at. What cannot be worked out is left alone. */
export function settleSceneCamera(root: SceneIRNode): void {
  const camera = root.children?.find((node) => node.type === 'Camera');
  if (!camera || camera.props.position !== undefined) return;
  const { target, distance_m: far, pitch_deg: pitch = 0, yaw_deg: yaw = 0 } = camera.props;
  if (!isNumber(far) || far <= 0 || !isNumber(pitch) || !isNumber(yaw)) return;
  const named =
    typeof target === 'string' ? (root.children ?? []).filter((node) => node.id === target && node !== camera) : [];
  const at = named.length === 1 ? (named[0].props.position ?? [0, 0, 0]) : target;
  if (!isThree(at)) return;
  const [up, round] = [(pitch * Math.PI) / 180, (yaw * Math.PI) / 180];
  const from = [Math.cos(up) * Math.sin(round), Math.sin(up), Math.cos(up) * Math.cos(round)];
  camera.props.position = at.map((n, i) => Math.round((n + from[i] * far) * 1e6) / 1e6 + 0);
  camera.props.lookAt = [...at];
}
