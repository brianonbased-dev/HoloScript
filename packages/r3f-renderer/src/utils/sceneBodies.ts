/**
 * What is solid in a scene, and what falls. Read from the words the compiler keeps:
 *
 *   everything you can see is solid, so sand holds you up without being told to
 *   `@collidable(false)` or `physics: false`   you go through it, and so does what falls
 *   `@physics`                                 it falls, with mass, friction and restitution
 *   `@physics(type: "static")`                 it stays where it is
 *
 * MeshNode writes the answer on each mesh it draws; Falling and Walker read it from there, so what
 * they bump into is what is on the screen.
 */
import { Box3, Matrix4, Mesh, type BufferGeometry, type Object3D } from 'three';
import { readSceneMotion } from '@holoscript/core/compiler/scene-render-helpers';

export interface SceneBody {
  solid: boolean;
  falls: boolean;
  mass: number;
  /** How well it grips: 0 slides like ice. */
  friction: number;
  /** How much of its speed it keeps when it bounces, 0 to 1. Null when the scene does not say. */
  bounce: number | null;
}

type Said = Record<string, unknown>;
const STAYS = new Set(['static', 'fixed', 'kinematic', 'none']);

function number(value: unknown, least: number, most: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, least), most) : null;
}
function settings(value: unknown): Said {
  if (typeof value === 'string') return { type: value };
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Said) : {};
}

export function bodyOf(props: Record<string, unknown>): SceneBody {
  // `physics: { … }` on the thing says the same as `@physics(…)`; the compiler keeps them apart.
  const written = settings(props.physics);
  const said: Said = { ...settings(props.rigidBody), ...written };
  const off = [props.physics, props.collidable, said.enabled, said._arg0].includes(false);
  const asked =
    props.physics === true || !!written.type || (!!props.physics && typeof props.physics === 'object') || !!props.rigidBody;
  const stays =
    STAYS.has(String(said.type ?? 'dynamic').toLowerCase()) ||
    [said.static, said.isStatic, said.kinematic, said.isKinematic].includes(true) ||
    [said.gravity, said.useGravity].includes(false);
  // A thing with a movement of its own keeps to it.
  const moves = !!props.keyframes || !!readSceneMotion(props);
  return {
    solid: !off,
    falls: asked && !off && !stays && !moves,
    mass: number(said.mass, 0.001, 100_000) ?? 1,
    friction: number(said.friction, 0, 2) ?? 0.5,
    bounce: number(said.restitution ?? said.bounciness, 0, 0.95),
  };
}

export interface DrawnBody extends SceneBody {
  mesh: Mesh;
  /** It is a part of this, which has no shape of its own and falls as one piece. */
  whole?: Object3D;
}

/**
 * Everything solid now drawn under `root`. Parts of something that falls go with it and are not
 * listed on their own. Writing, lights and the sky are not things to bump into.
 */
export function drawnBodies(root: Object3D): DrawnBody[] {
  const found: DrawnBody[] = [];
  const look = (thing: Object3D, whole?: Object3D) => {
    // Somebody is it (being.ts): it goes where they go, and is not in its own way.
    if (!thing.visible || thing.userData.driven) return;
    if ((thing.userData.holds as SceneBody | undefined)?.falls) whole ??= thing;
    let falls = false;
    for (const child of thing.children) {
      const body = child.userData.body as SceneBody | undefined;
      if (!body || !(child as Mesh).isMesh || !child.visible) continue;
      falls ||= body.falls;
      if (body.solid && (child as Mesh).geometry?.getAttribute('position')) found.push({ ...body, mesh: child as Mesh, ...(whole && { whole, falls: true }) });
    }
    if (falls && !whole) return;
    for (const child of thing.children) look(child, whole);
  };
  look(root);
  return found;
}

/** The box a solid thing fits in. What falls is measured where the scene puts it, not where it has got to. */
export function placed({ mesh, falls, whole }: DrawnBody): Box3 {
  mesh.updateWorldMatrix(true, false);
  const matrix = mesh.matrixWorld.clone();
  if (whole) {
    matrix.premultiply(whole.matrixWorld.clone().invert());
    if (whole.parent) matrix.premultiply(whole.parent.matrixWorld);
  } else if (falls && mesh.parent) {
    mesh.updateMatrix();
    matrix.copy(mesh.matrix);
    if (mesh.parent.parent) matrix.premultiply(mesh.parent.parent.matrixWorld);
  }
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox!.clone().applyMatrix4(matrix);
}

/** Something that stays and is this wide both ways is a ground. */
const GROUND = 2;

/**
 * A scene with nothing to stand on is given a ground that cannot be seen, and this is how high it
 * is: level with the foot of the lowest thing, and at 0 if everything falls and starts higher up.
 * Null when the scene has a ground of its own, and then its edge is an edge.
 */
export function unseenGround(solid: { box: Box3; falls: boolean }[]): number | null {
  const stays = solid.filter(({ falls }) => !falls);
  if (stays.some(({ box: { min, max } }) => max.x - min.x >= GROUND && max.z - min.z >= GROUND)) return null;
  return solid.reduce((low, { box }) => Math.min(low, box.min.y), stays.length ? stays[0].box.min.y : 0);
}

/** The corners of each solid part of a shape, placed by `matrix`. A hollow box has one part a wall. */
export function cornersOf(geometry: BufferGeometry, matrix: Matrix4, parts: boolean): number[][] {
  const position = geometry.getAttribute('position');
  const each = parts && geometry.type === 'BufferGeometry' && position.count % 24 === 0 && position.count <= 24 * 6 ? 24 : position.count;
  const m = matrix.elements;
  const all: number[][] = [];
  for (let from = 0; from < position.count; from += each) {
    const seen = new Set<string>();
    const corners: number[] = [];
    for (let i = from; i < from + each; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const at = [0, 1, 2].map((k) => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12]);
      const key = at.map((n) => n.toFixed(4)).join();
      if (seen.has(key)) continue;
      seen.add(key);
      corners.push(...at);
    }
    all.push(corners);
  }
  return all;
}
