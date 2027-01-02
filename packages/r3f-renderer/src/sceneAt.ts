/**
 * Where everything in a scene is after so many seconds, with no screen and nobody in it.
 *
 * It runs the same window Studio shows, on a canvas that draws nothing, and then reads where the
 * drawn things are. So it has no physics of its own, and cannot disagree with what is seen.
 * `holoscript ask` is made of it (packages/cli/ask-bundle.ts).
 */
import { Component, createElement, useEffect, type ReactNode } from 'react';
import { createRoot, extend } from '@react-three/fiber';
import { Box3, Triangle, Vector3, type Mesh, type Object3D } from 'three';
import * as three from 'three';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from './components/HoloSceneIRRenderer';
import { FASTEST, STEP } from './utils/falling';
import { drawnBodies, unseenGround, type SceneBody } from './utils/sceneBodies';

const TOUCHES = 0.001; // as close as this is touching
const STILL = 0.01; // slower than this, in metres a second, is standing still
const LEVEL = 0.5; // a surface this level, or more, holds something up, as in falling.ts
const PICTURE = 3; // steps of the physics in one picture, on a screen that shows sixty a second

export interface ThingAt {
  name: string;
  partOf?: string;
  /** Across, up, deep. */
  middle: number[];
  /** How high the lowest point is, of it and its parts. */
  lowest: number;
  /** What holds it up. */
  standsOn: string[];
  /** What it is sunk into from above, and how far. */
  pushedInto: { name: string; by: number }[];
  moving: boolean;
  falls: boolean;
  /** It fell as fast as anything here can: a real one would have gone further. */
  atSpeedLimit: boolean;
}
export interface SceneAt {
  seconds: number;
  steps: number;
  things: ThingAt[];
}

interface Solid {
  mesh: Mesh;
  key: string;
  box: Box3;
  ball: { at: Vector3; radius: number } | null;
  faces: Triangle[];
}
interface Named {
  name: string;
  key: string;
  partOf?: string;
  own: Solid[];
  all: Solid[];
}

const round = (n: number) => Math.round(n * 1e4) / 1e4 + 0;
const inside = (key: string, holder: string) => key === holder || holder === '' || key.startsWith(`${holder}.`);

/** What is drawn, as it stands now. A ball is taken as round, as the physics has it, not as its corners. */
function solidsIn(scene: Object3D): Solid[] {
  scene.updateMatrixWorld(true);
  const solids: Solid[] = [];
  scene.traverseVisible((one) => {
    const mesh = one as Mesh;
    if (!mesh.isMesh || !mesh.userData.body || !mesh.geometry?.getAttribute('position')) return;
    const { geometry, matrixWorld } = mesh;
    const at = geometry.getAttribute('position');
    const corners = Array.from({ length: at.count }, (_, i) => new Vector3().fromBufferAttribute(at, i).applyMatrix4(matrixWorld));
    const sizes = new Vector3().setFromMatrixScale(matrixWorld);
    const [small, large] = [Math.min(...sizes), Math.max(...sizes)];
    const { radius } = (geometry as unknown as { parameters?: { radius?: number } }).parameters ?? {};
    const ball = geometry.type === 'SphereGeometry' && radius && large - small <= 0.02 * large ? { at: new Vector3().setFromMatrixPosition(matrixWorld), radius: radius * sizes.x } : null;
    const box = ball ? new Box3().setFromCenterAndSize(ball.at, new Vector3().setScalar(ball.radius * 2)) : new Box3().setFromPoints(corners);
    const order = geometry.index ? [...geometry.index.array] : corners.map((_, i) => i);
    const faces: Triangle[] = [];
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    // A flat thing has two sides. Turned inside out by its size, a thing's faces are the other way round.
    const [front, back] = [matrixWorld.determinant() > 0, max.z - min.z < 1e-6];
    for (let i = 0; i + 2 < order.length; i += 3) {
      const [a, b, c] = [order[i], order[i + 1], order[i + 2]].map((n) => corners[n]);
      if (front || back) faces.push(new Triangle(a, b, c));
      if (!front || back) faces.push(new Triangle(a, c, b));
    }
    solids.push({ mesh, key: String(mesh.userData.sceneKey ?? ''), box, ball, faces });
  });
  return solids;
}

/** How far a ball is above what is under it, or under what is on it. */
function gapOfBall({ at, radius }: { at: Vector3; radius: number }, other: Solid, above: boolean): number {
  const place = new Vector3();
  let least = Infinity;
  const look = (from: Vector3, size: number) => {
    const far = at.distanceTo(from);
    const up = ((at.y - from.y) / far) * (above ? 1 : -1);
    if (up > LEVEL) least = Math.min(least, far - radius - size);
  };
  if (other.ball) look(other.ball.at, other.ball.radius);
  else for (const face of other.faces) look(face.closestPointToPoint(at, place), 0);
  return least;
}

/** How far the upper is above the lower, straight down, where they are over one another: less than 0 when it is in it. */
function gapBetween(upper: Solid, lower: Solid): number {
  if (upper.ball) return gapOfBall(upper.ball, lower, true);
  if (lower.ball) return gapOfBall(lower.ball, upper, false);
  const tops = lower.faces.filter((top) => acrossOf(top) < 0 && Math.min(top.a.y, top.b.y, top.c.y) < upper.box.max.y);
  let least = Infinity;
  for (const foot of upper.faces.filter((face) => acrossOf(face) > 0))
    for (const top of tops) {
      const [feet, edges] = [[foot.a, foot.b, foot.c], [top.a, top.b, top.c]];
      if ((['x', 'z'] as const).some((way) => Math.min(...feet.map((at) => at[way])) >= Math.max(...edges.map((at) => at[way])) || Math.max(...feet.map((at) => at[way])) <= Math.min(...edges.map((at) => at[way])))) continue;
      if (![foot, top].some((face) => Math.abs(face.getNormal(new Vector3()).y) > LEVEL)) continue;
      // Seen from above, the part of the one that is over the other. Both are flat, so they are nearest at a corner of it.
      const shared = edges.reduce((left, from, i) => cut(left, from, edges[(i + 1) % 3]), feet);
      if (shared.slice(2).reduce((sum, c, i) => sum + acrossOf({ a: shared[0], b: shared[i + 1], c }), 0) < 1e-9) continue;
      for (const at of shared) least = Math.min(least, at.y - heightAt(top, at));
    }
  return least;
}

/** Twice the room a triangle takes up, seen from above: less than 0 when it is its top that is seen. */
const acrossOf = ({ a, b, c }: { a: Vector3; b: Vector3; c: Vector3 }) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);

/** What is left of a flat shape on the inner side of a line, seen from above. */
function cut(shape: Vector3[], a: Vector3, b: Vector3): Vector3[] {
  return shape.flatMap((one, i) => {
    const next = shape[(i + 1) % shape.length];
    const [here, there] = [one, next].map((c) => -acrossOf({ a, b, c }));
    const crossing = here * there < 0 ? [one.clone().lerp(next, here / (here - there))] : [];
    return here >= 0 ? [one, ...crossing] : crossing;
  });
}

const heightAt = ({ a, b, c }: Triangle, at: Vector3) =>
  (a.y * acrossOf({ a: at, b, c }) + b.y * acrossOf({ a, b: at, c }) + c.y * acrossOf({ a, b, c: at })) / acrossOf({ a, b, c });

/** Everything the scene gives a name, with what is drawn of it. */
function namedIn(node: R3FNode, solids: Solid[], key = '', partOf?: string): Named[] {
  const { id, type, children = [] } = node;
  const all = key ? solids.filter((solid) => inside(solid.key, key)) : [];
  const named = id && all.length && !id.startsWith('__') && type !== 'World' ? [{ name: id, key, partOf, own: all.filter((solid) => solid.key === key), all }] : [];
  return [...named, ...children.flatMap((child, i) => namedIn(child, solids, key ? `${key}.${i}` : `${i}`, named.length ? id : partOf))];
}

/** A scene that cannot be drawn has no answer: whoever asked is told, and not left waiting. */
class Stops extends Component<{ failed(error: unknown): void; children?: ReactNode }> {
  state = { stopped: false };
  static getDerivedStateFromError = () => ({ stopped: true });
  componentDidCatch = (error: unknown) => this.props.failed(error);
  render = () => (this.state.stopped ? null : this.props.children);
}

/** Runs the scene for that long, and says where each named thing in it is then. */
export async function sceneAt(node: R3FNode, seconds: number): Promise<SceneAt> {
  const steps = Math.round(seconds / STEP);
  extend(three as never);
  const nothing = () => undefined;
  const canvas = Object.assign(new EventTarget(), { style: {}, width: 100, height: 100, clientHeight: 100 });
  const gl = { domElement: canvas, render: nothing, setSize: nothing, setPixelRatio: nothing, dispose: nothing, clear: nothing, setRenderTarget: nothing, getRenderTarget: () => null, shadowMap: {}, state: { buffers: { depth: { setMask: nothing } } }, xr: Object.assign(new EventTarget(), { setAnimationLoop: nothing }) };
  const root = createRoot(canvas as never);
  await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } });
  let stopped: { error: unknown } | undefined;
  const { scene, advance } = await new Promise<{ scene: Object3D; advance(at: number): void }>((ready, never) => {
    const failed = (error: unknown) => never((stopped = { error }).error);
    // After everything in the scene has been made, this is.
    const Ready = () => (useEffect(() => ready(store.getState()), []), null);
    const store = root.render(createElement(Stops, { failed }, createElement(HoloSceneIRRenderer, { node, falls: true }), createElement(Ready)));
  });

  const falling = () => new Set(drawnBodies(scene).flatMap(({ mesh, falls, parts = [] }) => (falls ? [mesh, ...parts] : [])));
  const [began, atFirst] = [solidsIn(scene), falling()];
  const ground = unseenGround(began.filter(({ mesh }) => mesh.userData.body.solid).map(({ mesh, box }) => ({ box, falls: atFirst.has(mesh) })));
  const fast = new Set<Object3D>();
  /** Two places on each thing, so that one turning where it stands is seen to move. */
  const marks = () => {
    scene.updateMatrixWorld(true);
    return new Map(began.map(({ mesh }) => [mesh, [new Vector3(), mesh.geometry.boundingBox!.max.clone()].map((at) => at.applyMatrix4(mesh.matrixWorld))]));
  };
  let before = marks();
  let [moved, now] = [new Map<Object3D, number>(), 0];
  advance(0);
  while (now < steps) {
    // The last step is taken by itself: how far things go in it is how fast they are going.
    const more = now + PICTURE < steps ? PICTURE : 1;
    advance((now += more) * STEP);
    await new Promise((next) => setImmediate(next));
    if (stopped) throw stopped.error;
    const after = marks();
    moved = new Map([...after].map(([mesh, at]) => [mesh, Math.max(...at.map((place, i) => place.distanceTo(before.get(mesh)![i]))) / (more * STEP)]));
    for (const [mesh, [middle]] of after) if ((before.get(mesh as Mesh)![0].y - middle.y) / (more * STEP) > FASTEST - 0.01) fast.add(mesh);
    before = after;
  }

  const solids = solidsIn(scene);
  const [named, fallsNow] = [namedIn(node, solids), falling()];
  /** The name of what this belongs to, seen from a thing that is not part of it. */
  const nameOf = ({ key }: Solid, from: string) =>
    named.find((one) => inside(key, one.key) && !(inside(from, one.key) && one.key !== key))?.name ?? 'the ground';
  const box = (of: Solid[]) => of.reduce((sum, solid) => sum.union(solid.box), new Box3());
  const things = named.map(({ name, key, partOf, own, all }): ThingAt => {
    const lowest = box(all).min.y;
    const standsOn = new Set<string>();
    const pushedInto = new Map<string, number>();
    for (const upper of all)
      for (const lower of solids) {
        if (inside(lower.key, key)) continue;
        if (!upper.box.clone().expandByScalar(TOUCHES).intersectsBox(lower.box)) continue;
        const [gap, other] = [gapBetween(upper, lower), nameOf(lower, key)];
        // Deeper than half of it, it goes through the thing, or beside it, and does not stand in it.
        if (gap > TOUCHES || -gap > (upper.box.max.y - upper.box.min.y) / 2 + TOUCHES) continue;
        // What falls is held up by what it has sunk into: the physics lets a pile settle.
        if (gap >= -TOUCHES || fallsNow.has(upper.mesh)) standsOn.add(other);
        if (gap < -TOUCHES) pushedInto.set(other, Math.max(pushedInto.get(other) ?? 0, -gap));
      }
    if (ground !== null && Math.abs(lowest - ground) <= TOUCHES) standsOn.add('unseen ground');
    return {
      name,
      ...(partOf && { partOf }),
      middle: box(own.length ? own : all).getCenter(new Vector3()).toArray().map(round),
      lowest: round(lowest),
      standsOn: [...standsOn],
      pushedInto: [...pushedInto].map(([into, by]) => ({ name: into, by: round(by) })),
      moving: all.some(({ mesh }) => (moved.get(mesh) ?? 0) > STILL),
      falls: all.some(({ mesh }) => fallsNow.has(mesh)),
      atSpeedLimit: all.some(({ mesh }) => fast.has(mesh)),
    };
  });
  root.unmount();
  return { seconds: steps * STEP, steps, things };
}
