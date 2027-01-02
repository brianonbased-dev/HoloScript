/**
 * What is solid in a scene, and what falls. Read from the words the compiler keeps:
 *
 *   everything you can see is solid, so sand holds you up without being told to
 *   `@collidable(false)` or `physics: false`   you go through it, and so does what falls
 *   `@physics`                                 it falls, with mass, friction and restitution
 *   `@physics(type: "static")`                 it stays where it is
 *   `material: "steel"`                       its weight, bounce and grip, where `@physics` does not say
 *
 * MeshNode writes the answer on each mesh it draws; Falling and Walker read it from there, so what
 * they bump into is what is on the screen.
 */
import { Box3, Matrix4, Mesh, Vector3, type BufferGeometry, type Object3D, type TorusGeometry } from 'three';
import { plainOf } from './worn';
import { readSceneMotion } from '@holoscript/core/compiler/scene-render-helpers';

export interface SceneBody {
  solid: boolean;
  falls: boolean;
  mass: number;
  /** Its weight, when the scene says one. */
  says?: number;
  /** How well it grips: 0 slides like ice. */
  friction: number;
  /** How much of its speed it keeps when it bounces, 0 to 1. Null when the scene does not say. */
  bounce: number | null;
  /** Of what it is made of, in pascals: the softer of two decides how they bounce. 0 is always the softer. */
  stiffness: number;
  /** Kilos in a cubic metre. Null when its weight is said, or what it is made of is not. */
  density: number | null;
}

type Said = Record<string, unknown>;
/** Harder than anything there is. */
const HARD = 1e15;
const STAYS = new Set(['static', 'fixed', 'kinematic', 'none']);

function number(value: unknown, least: number, most: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, least), most) : null;
}
function settings(value: unknown): Said {
  if (typeof value === 'string') return { type: value };
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Said) : {};
}

/** `animated` where it has an animation that moves it (playing.ts). */
export function bodyOf(props: Record<string, unknown>, animated = false): SceneBody {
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
  const moves = animated || !!props.keyframes || !!readSceneMotion(props);
  // The compiler writes the numbers of the stuff it is made of.
  const made = settings(props.madeOf);
  const mass = number(said.mass, 0.001, 100_000);
  const [bounce, itsBounce] = [said.restitution ?? said.bounciness, made.restitution].map((n) => number(n, 0, 0.95));
  const falls = asked && !off && !stays && !moves;
  return {
    solid: !off,
    falls,
    mass: mass ?? 1,
    ...(mass !== null && { says: mass }),
    friction: number(said.friction ?? made.friction, 0, 2) ?? 0.5,
    bounce: bounce ?? itsBounce,
    // What stays and does not say leaves the bounce to the other.
    stiffness: bounce === null ? (number(made.youngsModulus, 1, HARD) ?? (falls ? 0 : HARD)) : 0,
    density: mass === null ? number(made.density, 1, 30_000) : null,
  };
}

export interface DrawnBody extends SceneBody {
  mesh: Mesh;
  /** It is a part of this, which has no shape of its own and falls as one piece. */
  whole?: Object3D;
  /** For what falls and has a shape of its own: the solid things written inside it, which go with it and bump with it. */
  parts?: Mesh[];
}

/**
 * Everything solid now drawn under `root`. Parts of something that falls go with it, and are
 * listed with it. Writing, lights and the sky are not things to bump into.
 */
export function drawnBodies(root: Object3D): DrawnBody[] {
  const found: DrawnBody[] = [];
  const look = (thing: Object3D, whole?: Object3D) => {
    // Somebody is it (being.ts): it goes where they go, and is not in its own way.
    if (!thing.visible || thing.userData.driven) return;
    if ((thing.userData.holds as SceneBody | undefined)?.falls) whole ??= thing;
    const says = (whole?.userData.holds as SceneBody | undefined)?.says;
    let falls = false;
    for (const child of thing.children) {
      const body = child.userData.body as SceneBody | undefined;
      if (!body || !(child as Mesh).isMesh || !child.visible) continue;
      falls ||= body.falls;
      if (body.solid && (child as Mesh).geometry?.getAttribute('position')) found.push({ ...body, mesh: child as Mesh, ...(whole && { whole, falls: true, says, mass: says ?? body.mass }) });
    }
    if (falls && !whole) {
      const own = found[found.length - 1];
      const parts: Mesh[] = (own.parts = []);
      thing.traverseVisible((one) => {
        if (one !== own.mesh && (one.userData.body as SceneBody | undefined)?.solid && (one as Mesh).geometry?.getAttribute('position')) parts.push(one as Mesh);
      });
      return;
    }
    for (const child of thing.children) look(child, whole);
  };
  look(root);
  return found;
}

/** Where the scene puts a solid thing: for what falls, not where it has got to. */
export function placeOf({ mesh, falls, whole }: DrawnBody): Matrix4 {
  mesh.updateWorldMatrix(true, false);
  const holder = falls ? (whole ?? mesh.parent) : null;
  if (!holder) return mesh.matrixWorld.clone();
  const place = holder.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  return holder.parent ? place.premultiply(holder.parent.matrixWorld) : place;
}

/** How much room it takes up, in cubic metres: of a hollow thing, only its walls. */
export function volumeOf({ geometry, matrixWorld }: Mesh): number {
  const [at, index] = [geometry.getAttribute('position'), geometry.index];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let six = 0;
  for (let i = 0; i < (index ?? at).count; i += 3) {
    [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(at, index ? index.getX(i + k) : i + k));
    six += a.dot(b.cross(c));
  }
  return Math.abs((six / 6) * matrixWorld.determinant());
}

/** The box a solid thing fits in, there. */
export function placed(body: DrawnBody): Box3 {
  const { geometry } = body.mesh;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  return geometry.boundingBox!.clone().applyMatrix4(placeOf(body));
}

/** How many pieces a ring is taken as, to bump into. */
const RING = 12;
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

/** A ring as short pieces of it, each of which has no hole. Its corners go round it `round` at a time, and one more to close it. */
function ringOf(position: BufferGeometry['attributes'][string], round: number): number[][] {
  return Array.from({ length: RING }, (_, piece) => {
    const [from, to] = [piece, piece + 1].map((n) => Math.round((n * round) / RING));
    const mine = Array.from({ length: position.count }, (_n, i) => i).filter((i) => i % (round + 1) >= from && i % (round + 1) <= to);
    return mine.flatMap((i) => [position.getX(i), position.getY(i), position.getZ(i)]);
  });
}

/** The corners of each solid part of a shape, placed by `matrix`. A hollow box has one part a wall, and a cut thing its own. */
export function cornersOf(drawn: BufferGeometry, matrix: Matrix4, parts: boolean, rings = false): number[][] {
  const geometry = plainOf(drawn);
  const position = geometry.getAttribute('position');
  const round = rings && geometry.type === 'TorusGeometry' ? (geometry as TorusGeometry).parameters.tubularSegments : 0;
  const each = parts && geometry.type === 'BufferGeometry' && position.count % 24 === 0 && position.count <= 24 * 6 ? 24 : position.count;
  const pieces: number[][] =
    (parts && geometry.userData.parts) ||
    (round && ringOf(position, round)) ||
    Array.from({ length: position.count / each }, (_, piece) =>
      Array.from({ length: each * 3 }, (_n, i) => position.getComponent(piece * each + Math.floor(i / 3), i % 3))
    );
  const m = matrix.elements;
  return pieces.map((piece) => {
    const seen = new Set<string>();
    const corners: number[] = [];
    for (let i = 0; i < piece.length; i += 3) {
      const [x, y, z] = piece.slice(i, i + 3);
      const at = [0, 1, 2].map((k) => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12]);
      const key = at.map((n) => n.toFixed(4)).join();
      if (seen.has(key)) continue;
      seen.add(key);
      corners.push(...at);
    }
    return corners;
  });
}
