/**
 * Where a scene is looked at from when it opens and does not say. The page has one place for every
 * scene, and most fit it: those are left as they are. When something would be cut off or out of
 * sight, the view goes back until everything is in the picture, from the same side; or from higher
 * up, where that shows more. It never settles for showing less than the page's own place does.
 * Things as small as a jar are looked at from close by.
 *
 * It measures where the scene puts things, not where a movement or a fall has taken them, so the
 * same scene always opens the same way. A camera the scene places itself is never touched.
 */
import { BackSide, Box3, Euler, MathUtils, Matrix4, Quaternion, Raycaster, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { unseenGround, type SceneBody } from './sceneBodies';

export type Three = [number, number, number];
export interface View {
  position: Three;
  lookAt: Three;
}
export interface Lens {
  fov: number;
  /** Width of the window over its height. */
  aspect: number;
  /** Nothing nearer than this is drawn. */
  near: number;
  /** Nothing further off than this is drawn, whether it is the lens or the fog that hides it. */
  far: number;
}
interface Thing {
  mesh: Mesh;
  box: Box3;
  corners: Vector3[];
  middle: Vector3;
  /** What it is a part of, if that falls as one piece. */
  whole?: Object3D;
}

/** How much of the picture the scene may fill. The rest keeps its foot clear of the words along the bottom. */
const FILLS = 0.8;
/** How high up the second place to look from is, in degrees. */
const HIGHER = 45;
/** A thing this flat, for how broad it is, is ground (or a wall seen from its edge)... */
const FLAT = 0.06;
/** ...and is not fitted in when it is this many times as broad as all that stands on it. */
const BROAD = 1.6;
/** Something this many times as far out as most things are is left out, if the rest would be specks beside it. */
const STRAY = 6;
/** Smaller than this share of the window's height, a thing is there but nobody would see it. */
const SPECK = 0.01;
/** Where all of a scene is that small, like the joints of a skeleton, it is dots, down to this share. */
const DOT = 0.003;
/** When all there is to see would fill the picture from this share of the way, it is small, and the view comes close. */
const SMALL = 0.25;
/** Most things looked for one by one, to see whether something is in front of them. */
const LOOKED_FOR = 60;

/** How far up `animate: "bounce"` goes (core's SceneMotion). */
const BOUNCE = 1;
const falls = ({ mesh, whole }: Thing) => !!whole || !!(mesh.userData.body as SceneBody | undefined)?.falls;

/** What bounces is seen to the top of it, and what falls to where it lands: on whatever is under its middle. */
function withItsWay(things: Thing[]): Thing[] {
  const solid = things.filter(({ mesh }) => (mesh.userData.body as SceneBody | undefined)?.solid);
  const unseen = unseenGround(solid.map((thing) => ({ box: thing.box, falls: falls(thing) })));
  // What is made of parts goes down as one: its lowest part is the first to be stopped.
  const wholes = new Map<Object3D, Box3>();
  for (const { whole, box } of things) if (whole) wholes.set(whole, box.clone().union(wholes.get(whole) ?? box));
  return things.map((thing) => {
    const { mesh } = thing;
    let to = mesh.userData.bounces ? BOUNCE : 0;
    if (falls(thing)) {
      const box = wholes.get(thing.whole!) ?? thing.box;
      const middle = box.getCenter(new Vector3());
      const under = things.filter(
        (other) =>
          other !== thing &&
          !falls(other) &&
          other.box.max.y <= middle.y &&
          other.box.min.x <= middle.x &&
          middle.x <= other.box.max.x &&
          other.box.min.z <= middle.z &&
          middle.z <= other.box.max.z
      );
      const land = Math.max(unseen ?? -Infinity, ...under.map((other) => other.box.max.y));
      if (Number.isFinite(land)) to = Math.min(0, land - box.min.y);
    }
    if (!to) return thing;
    const there = thing.corners.map((corner) => corner.clone().setY(corner.y + to));
    return { ...thing, corners: [...thing.corners, ...there], box: thing.box.clone().union(new Box3().setFromPoints(there)) };
  });
}

/** Where the scene puts it in what holds it: `rest` when an animation of its own moves it. */
function ownPlace({ position, quaternion, scale, userData }: Object3D): Matrix4 {
  const rest = userData.rest as { position: Three; rotation: Three; scale: Three } | undefined;
  if (!rest) return new Matrix4().compose(position, quaternion, scale);
  return new Matrix4().compose(new Vector3(...rest.position), new Quaternion().setFromEuler(new Euler(...rest.rotation)), new Vector3(...rest.scale));
}

/** Every thing drawn under `root`, where the scene puts it. */
export function thingsIn(root: Object3D): Thing[] {
  const found: Thing[] = [];
  const look = (thing: Object3D, around: Matrix4, whole?: Object3D) => {
    if (!thing.visible || thing.userData.driven) return;
    if ((thing.userData.holds as SceneBody | undefined)?.falls) whole ??= thing;
    const mesh = thing as Mesh;
    // What holds a moving or falling thing (MeshNode, SceneMotionGroup) is only ever moved by that.
    const holds = thing.userData.moves || thing.userData.holds || thing.children.some((child) => child.userData.body);
    const here = holds ? around : around.clone().multiply(ownPlace(thing));
    if (mesh.isMesh && mesh.geometry?.getAttribute('position') && (mesh.material as Material)?.side !== BackSide) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const { min, max } = mesh.geometry.boundingBox!;
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((n) =>
        new Vector3(n & 1 ? max.x : min.x, n & 2 ? max.y : min.y, n & 4 ? max.z : min.z).applyMatrix4(here)
      );
      if (corners.every(({ x, y, z }) => Number.isFinite(x + y + z))) {
        const box = new Box3().setFromPoints(corners);
        found.push({ mesh, box, corners, middle: box.getCenter(new Vector3()), whole });
      }
    }
    for (const child of thing.children) look(child, here, whole);
  };
  for (const child of root.children) look(child, new Matrix4());
  return withItsWay(found);
}

const boxOf = (things: Thing[]) => things.reduce((all, { box }) => all.union(box), new Box3());
const breadth = (box: Box3) => Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
const middling = (numbers: number[]) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

/** What a visitor came to see: not the ground, and not what is all around them. */
export function mainThings(things: Thing[], eye: Vector3): Thing[] {
  const orAll = (some: Thing[], all: Thing[]) => (some.length ? some : all);
  const outside = orAll(things.filter(({ box }) => !box.containsPoint(eye)), things);
  const isFlat = ({ box }: Thing) => box.max.y - box.min.y <= FLAT * breadth(box);
  const standing = outside.filter((thing) => !isFlat(thing));
  const across = breadth(boxOf(standing));
  return standing.length ? outside.filter((thing) => !isFlat(thing) || breadth(thing.box) <= BROAD * across) : outside;
}

/** These without the ones that are far off from most of them. */
function withoutStrays(kept: Thing[]): Thing[] {
  if (kept.length < 4) return kept;
  const heart = new Vector3(...(['x', 'y', 'z'] as const).map((way) => middling(kept.map(({ middle }) => middle[way]))));
  const far = kept.map(({ middle }) => middle.distanceTo(heart));
  const usual = Math.max(middling(far), 1);
  return kept.filter((_, i) => far[i] <= STRAY * usual);
}

/** A point as the lens has it: how far in front, and how far out from the middle, where 1 is the edge. */
function through(view: View, lens: Lens): (point: Vector3) => { ahead: number; out: number } {
  const eye = new Vector3(...view.position);
  const ahead = new Vector3(...view.lookAt).sub(eye).normalize();
  const side = new Vector3().crossVectors(ahead, new Vector3(0, 1, 0)).normalize();
  const up = new Vector3().crossVectors(side, ahead);
  const half = Math.tan(MathUtils.degToRad(lens.fov / 2));
  return (point) => {
    const to = point.clone().sub(eye);
    const on = to.dot(ahead);
    return { ahead: on, out: Math.max(Math.abs(to.dot(side)) / lens.aspect, Math.abs(to.dot(up))) / (Math.max(on, 1e-6) * half) };
  };
}

export function showsAll(things: Thing[], view: View, lens: Lens): boolean {
  const at = through(view, lens);
  return things.every(({ corners }) =>
    corners.every((corner) => {
      const { ahead, out } = at(corner);
      return ahead > 0 && ahead < lens.far && out <= 1;
    })
  );
}

/** How much of the window's height it takes up from there. */
const share = ({ box, middle }: Thing, eye: Vector3, lens: Lens) =>
  box.getSize(new Vector3()).length() / (2 * Math.tan(MathUtils.degToRad(lens.fov / 2)) * eye.distanceTo(middle));

/**
 * How many of these can be made out from there: not a speck, and with some of it in the picture and
 * nothing solid in front. The middle alone would not do: a rock's may be under the ground.
 */
function seenFrom(things: Thing[], view: View, lens: Lens, solid: Mesh[], speck: number): number {
  const at = through(view, lens);
  const eye = new Vector3(...view.position);
  const ray = new Raycaster();
  ray.near = lens.near; // what is nearer than this is not drawn, so it hides nothing
  return things.filter((thing) => {
    const { mesh, box, middle } = thing;
    if (share(thing, eye, lens) < speck) return false;
    const { min, max } = box;
    const [x, y, z] = middle.toArray();
    const spots = [[x, y, z], [x, max.y, z], [x, y, max.z], [min.x, y, z], [max.x, y, z], [x, (y + max.y) / 2, max.z]];
    return spots.some((spot) => {
      const point = new Vector3(...spot);
      const { ahead, out } = at(point);
      if (ahead <= 0 || ahead > lens.far || out > 1) return false;
      ray.set(eye, point.clone().sub(eye).normalize());
      ray.far = eye.distanceTo(point) - 1e-3;
      const first = ray.intersectObjects(solid, false)[0];
      return !first || first.object === mesh;
    });
  }).length;
}

/** Back from `lookAt` along `way` until every corner is in the picture. */
function backUntilAllIn(things: Thing[], lookAt: Vector3, way: Vector3, lens: Lens, furthest: number, nearest = 0): View {
  const side = new Vector3().crossVectors(new Vector3(0, 1, 0), way).normalize();
  const up = new Vector3().crossVectors(way, side);
  const half = Math.tan(MathUtils.degToRad(lens.fov / 2)) * FILLS;
  let back = 0;
  for (const { corners } of things)
    for (const corner of corners) {
      const to = corner.clone().sub(lookAt);
      back = Math.max(back, to.dot(way) + Math.max(Math.abs(to.dot(side)) / lens.aspect, Math.abs(to.dot(up))) / half);
    }
  const tidy = (v: Vector3) => v.toArray().map((n) => Math.round(n * 1000) / 1000 + 0) as Three;
  return { position: tidy(lookAt.clone().addScaledVector(way, Math.min(Math.max(back, nearest), furthest))), lookAt: tidy(lookAt) };
}

/**
 * Where to look from, or null to stay where the page looks from (`first`).
 * `said` is what the scene does say of its view: what it looks at, and the furthest away and the nearest it may be.
 */
export function openingView(root: Object3D, first: View, lens: Lens, said: { lookAt?: Three | null; furthest?: unknown; nearest?: unknown } = {}): View | null {
  const things = thingsIn(root);
  const eye = new Vector3(...first.position);
  const main = mainThings(things, eye);
  if (!main.length) return null;
  const fits = showsAll(main, first, lens);

  const way = eye.clone().sub(new Vector3(...first.lookAt)).normalize();
  if (!(way.lengthSq() > 0) || Math.abs(way.y) > 0.99) return null;
  const level = new Vector3(way.x, 0, way.z).normalize();
  const up = MathUtils.degToRad(HIGHER);
  const higher = level.multiplyScalar(Math.cos(up)).setY(Math.sin(up));
  const furthest = typeof said.furthest === 'number' && said.furthest > 0 ? said.furthest : Infinity;

  if (fits) {
    const box = boxOf(main);
    const middle = said.lookAt ? new Vector3(...said.lookAt) : box.getCenter(new Vector3());
    const least = Math.max(Number(said.nearest) || 0, box.getSize(new Vector3()).length() + 2 * lens.near);
    const close = backUntilAllIn(main, middle, way, lens, furthest, least);
    return middle.distanceTo(new Vector3(...close.position)) < SMALL * middle.distanceTo(eye) ? close : null;
  }
  root.updateWorldMatrix(true, true);
  const solid = things.map(({ mesh }) => mesh).filter((mesh) => !(mesh.material as Material)?.transparent);
  const step = Math.max(1, main.length / LOOKED_FOR);
  const some = Array.from({ length: Math.min(main.length, LOOKED_FOR) }, (_, i) => main[Math.floor(i * step)]);
  const near = withoutStrays(main);
  const whole = backUntilAllIn(near, boxOf(near).getCenter(new Vector3()), way, lens, furthest);
  const allDots = near.every((thing) => share(thing, new Vector3(...whole.position), lens) < SPECK);
  const speck = allDots ? DOT : SPECK;
  let best: View | null = null;
  let most = seenFrom(some, first, lens, solid, speck);
  // All of it if that can be, and else all but what is far off.
  for (const fitted of near.length < main.length && !showsAll(near, first, lens) ? [main, near] : [main]) {
    const lookAt = said.lookAt ? new Vector3(...said.lookAt) : boxOf(fitted).getCenter(new Vector3());
    for (const from of [way, higher]) {
      const view = backUntilAllIn(fitted, lookAt, from, lens, furthest);
      const seen = seenFrom(some, view, lens, solid, speck);
      if (seen > most || (!best && seen === most)) [best, most] = [view, seen];
    }
  }
  return best;
}
