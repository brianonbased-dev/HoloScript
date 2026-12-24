/**
 * Things with `@physics` fall, land on what is under them, bump each other and roll away when
 * pushed. The house physics (@holoscript/engine) works out where they go; this reads the shapes
 * from what is drawn and moves the drawn things to match. The scene is never written to.
 *
 * In a scene with no ground they land on the unseen one the visitor walks on (sceneBodies.ts).
 *
 * What is made of parts, and has no shape of its own, goes down as one piece until any part of it
 * touches something. Its parts keep their real shapes, for whoever walks there and for what lands on it.
 * It is not pushed along, does not bounce, and does not slide or tip.
 *
 * What it does not do: only balls roll. Anything else keeps the way up it was given, so a box
 * lands and slides but never tips over. A shape with a hole or a dent counts as filled in, except
 * a `@hollow` box that stays where it is.
 */
import { Box3, DoubleSide, MathUtils, Matrix4, Mesh, MeshBasicMaterial, Quaternion, Raycaster, Vector3, type BufferGeometry, type Object3D } from 'three';
import { PhysicsWorldImpl, type CollisionShape, type IVector3 } from '@holoscript/engine/physics';
import { cornersOf, drawnBodies, placed, unseenGround, type DrawnBody } from './sceneBodies';

const STEP = 1 / 180;
/** A tab that slept, or a slow frame, moves on by at most this much. */
const LONGEST = 0.1;
const GRAVITY = 9.81;
/** Faster than this, a small thing could pass through a thin floor between two steps. */
const FASTEST = 12;
/** A flat shape has no thickness to land on, so it is given some, behind it. */
const BEHIND = 0.2;
/** The unseen ground goes this far past everything in the scene. */
const BEYOND = 100;
/** What falls out of the scene is let go of here, below the lowest thing in it. */
const GONE = 50;
/** How quickly a rolling ball slows down on its own, in metres a second each second. */
const ROLLING = 0.35;

type Three = [number, number, number];
const UNSEEN = 'unseen ground';
const NO_TURN: [number, number, number, number] = [0, 0, 0, 1];

interface Thing {
  /** When either changes, the scene moved, reshaped or reset the thing: it starts again from there. */
  key: string;
  where: number[];
  ids: string[];
  body: DrawnBody;
  /** For what falls: the group that holds it, where it began, and how it has turned since. */
  holder: Object3D | null;
  began: Matrix4;
  /** How far from its place in the scene it was then: somebody who was it may have left it elsewhere. */
  set: Matrix4;
  from: Vector3;
  turn: Quaternion;
  /** The radius of a ball, else 0. */
  ball: number;
  /** Half its width and height, to be pushed by. */
  half: Three;
  gone: boolean;
  /** The box it fitted in where the scene put it. */
  box: Box3;
}

function near(...numbers: number[]): boolean {
  return Math.max(...numbers) - Math.min(...numbers) <= 0.02 * Math.max(...numbers);
}

function sizes(corners: number[]): { middle: Three; half: Three } {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  corners.forEach((n, i) => {
    low[i % 3] = Math.min(low[i % 3], n);
    high[i % 3] = Math.max(high[i % 3], n);
  });
  return {
    middle: low.map((n, i) => (n + high[i]) / 2) as Three,
    half: low.map((n, i) => (high[i] - n) / 2) as Three,
  };
}

/** The physics shapes for something drawn, about `middle`. */
function shapesOf(body: DrawnBody, matrix: Matrix4) {
  const geometry = body.mesh.geometry as BufferGeometry & { parameters?: Record<string, number> };
  const place = new Vector3();
  const turn = new Quaternion();
  const scale = new Vector3();
  matrix.decompose(place, turn, scale);
  const [x, y, z] = scale.toArray().map(Math.abs);
  const size = geometry.parameters;
  if (geometry.type === 'SphereGeometry' && size && near(x, y, z)) {
    const ball = size.radius * x;
    return [{ shape: { type: 'sphere', radius: ball } as CollisionShape, middle: place.toArray() as Three, turn: NO_TURN, ball }];
  }
  if (!body.falls && geometry.type === 'BoxGeometry' && size) {
    const half = [(size.width * x) / 2, (size.height * y) / 2, (size.depth * z) / 2] as Three;
    return [{ shape: { type: 'box', halfExtents: half } as CollisionShape, middle: place.toArray() as Three, turn: turn.toArray() as typeof NO_TURN, ball: 0 }];
  }
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const flat = max.z - min.z < 1e-6;
  return cornersOf(geometry, matrix, !body.falls).map((corners) => {
    if (flat) {
      const back = new Vector3(0, 0, -1).applyQuaternion(turn).multiplyScalar(BEHIND);
      for (let i = 0, all = corners.length; i < all; i += 3)
        corners.push(corners[i] + back.x, corners[i + 1] + back.y, corners[i + 2] + back.z);
    }
    const { middle } = sizes(corners);
    const vertices = corners.map((n, i) => n - middle[i % 3]);
    return { shape: { type: 'convex', vertices } as CollisionShape, middle, turn: NO_TURN, ball: 0 };
  });
}

/** Something made of parts, on its way down. */
interface Whole {
  /** How far it has come from where the scene put it, how far it can still go, and how fast it is. */
  down: number;
  left: number;
  speed: number;
}
const BOTH_SIDES = new MeshBasicMaterial({ side: DoubleSide });
const DOWN = new Vector3(0, -1, 0);
const UP = new Vector3(0, 1, 0);

/** A shape as it stands now, to be felt from both sides. */
function feeler(mesh: Mesh): { felt: Mesh; box: Box3; corners: number[] } {
  mesh.updateWorldMatrix(true, false);
  const felt = new Mesh(mesh.geometry, BOTH_SIDES);
  felt.matrixWorld.copy(mesh.matrixWorld);
  const corners = cornersOf(mesh.geometry, mesh.matrixWorld, false)[0];
  return { felt, corners, box: new Box3().setFromArray(corners) };
}

/** How far these parts can go straight down before one touches something, or reaches `ground`. */
function room(parts: Mesh[], others: Mesh[], ground: number | null): number {
  const ray = new Raycaster();
  const from = new Vector3();
  let far = ground === null ? Infinity : Math.max(0, Math.min(...parts.map((part) => feeler(part).box.min.y)) - ground);
  const under = others.map(feeler);
  /** From each corner of one, that way, to the other. */
  const reach = (corners: number[], way: Vector3, to: Mesh, { min, max }: Box3) => {
    for (let i = 0; i < corners.length; i += 3) {
      const [x, y, z] = [corners[i], corners[i + 1], corners[i + 2]];
      if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
      ray.set(from.set(x, y - way.y * 1e-3, z), way);
      ray.far = far + 1e-3;
      const hit = ray.intersectObject(to, false)[0];
      if (hit) far = Math.max(0, hit.distance - 1e-3);
    }
  };
  for (const part of parts.map(feeler))
    for (const other of under) {
      const [a, b] = [part.box, other.box];
      if (b.min.y > a.max.y || a.min.x > b.max.x || b.min.x > a.max.x || a.min.z > b.max.z || b.min.z > a.max.z) continue;
      reach(part.corners, DOWN, other.felt, b);
      reach(other.corners, UP, part.felt, a);
    }
  return far;
}

function movesItself(mesh: Object3D): boolean {
  for (let one: Object3D | null = mesh; one; one = one.parent) if (one.userData.moves || one.userData.bounces) return true;
  return false;
}

export class Falling {
  private world = new PhysicsWorldImpl({ gravity: [0, -GRAVITY, 0], fixedTimestep: STEP, maxSubsteps: 1 });
  private things = new Map<Object3D, Thing>();
  private wholes = new Map<Object3D, Whole>();
  private lowest = 0;
  /** How high the unseen ground is, if the scene needs one. */
  private ground: number | null = null;
  /** How far it goes each way from the middle. */
  private wide = 0;
  private spare = 0;
  private count = 0;

  /** The things that fall, as last seen. */
  get falling(): Thing[] {
    return [...this.things.values()].filter((thing) => thing.holder && !thing.gone);
  }

  /** Move on by `seconds`, among whatever is drawn under `root` now. Says whether anything moved. */
  update(root: Object3D, seconds: number): boolean {
    this.meet(drawnBodies(root));
    const came = this.lower(Math.min(seconds, LONGEST));
    const falling = this.falling;
    if (!falling.length) return came;
    this.spare += Math.min(seconds, LONGEST);
    let steps = 0;
    for (; this.spare >= STEP; this.spare -= STEP, steps++) this.step(falling);
    return (steps > 0 && falling.map((thing) => this.show(thing)).some(Boolean)) || came;
  }

  /** What is made of parts goes further down. */
  private lower(seconds: number): boolean {
    let came = false;
    for (const [whole, on] of this.wholes) {
      if (on.left <= 0) continue;
      on.speed = Math.min(FASTEST, on.speed + GRAVITY * seconds);
      const by = Math.min(on.left, on.speed * seconds);
      on.down += by;
      on.left -= by;
      if (on.left <= 0) on.speed = 0;
      // Far below everything there is nobody left to see it.
      if (on.down > GONE + 1000) on.left = 0;
      whole.position.y -= by;
      whole.updateMatrixWorld(true);
      came = true;
    }
    return came;
  }

  /**
   * Somebody `radius` wide, with feet at `feet` and `tall`, is at x, z and going `way` (metres a
   * second). What falls and is in the way is sent off, and how far they must step back is given.
   */
  push(at: Three, tall: number, radius: number, way: [number, number]): [number, number] {
    const back: [number, number] = [0, 0];
    for (const thing of this.falling) {
      const { position, linearVelocity } = this.world.getBody(thing.ids[0])!;
      const [x, y, z] = position as unknown as Three;
      if (y + thing.half[1] < at[1] + 0.02 || y - thing.half[1] > at[1] + tall) continue;
      const wide = thing.ball || Math.max(thing.half[0], thing.half[2]);
      const away = [x - at[0], z - at[2]];
      const apart = Math.hypot(away[0], away[1]);
      const into = radius + wide - apart;
      if (into <= 0) continue;
      const [ax, az] = apart > 1e-6 ? [away[0] / apart, away[1] / apart] : [1, 0];
      const speed = Math.max(0, way[0] * ax + way[1] * az);
      // A person of 70 kg sends a coconut off at their own speed, and hardly moves a boulder.
      const sent = speed * 1.3 * Math.min(1, 70 / (thing.body.mass * 2));
      const now = linearVelocity as unknown as Three;
      const already = now[0] * ax + now[2] * az;
      if (sent > already)
        this.world.setLinearVelocity(thing.ids[0], [now[0] + ax * (sent - already), now[1], now[2] + az * (sent - already)]);
      back[0] -= ax * into;
      back[1] -= az * into;
    }
    return back;
  }

  /** Puts everything back where the scene has it. */
  stop(): void {
    for (const thing of this.things.values()) this.forget(thing);
    this.things.clear();
    for (const [whole, { down }] of this.wholes) if (!whole.userData.driven) whole.position.y += down;
    this.wholes.clear();
    this.lay(null);
  }

  private forget(thing: Thing): void {
    for (const id of thing.ids) this.world.removeBody(id);
    // Somebody is it now, or was, and it stays where they have it.
    if (!thing.holder || thing.holder.userData.driven) return;
    thing.holder.position.set(0, 0, 0);
    thing.holder.quaternion.identity();
    thing.holder.scale.setScalar(1);
    thing.holder.updateMatrixWorld(true);
  }

  /** Take in what is new or changed, and let go of what is no longer there. */
  private meet(drawn: DrawnBody[]): void {
    const here = new Set<Object3D>();
    let changed = false;
    /** Nothing but things that move by themselves has changed. */
    let same = true;
    /** Something other than what is on its way down has changed. */
    let disturbed = false;
    if (!drawn.some((one) => one.falls)) {
      this.stop();
      return;
    }
    for (const one of drawn) {
      const { mesh, whole } = one;
      const falls = one.falls && !whole;
      here.add(mesh);
      const holder = falls ? mesh.parent : null;
      // What falls is known by its place in the scene, not by where it has got to.
      mesh.updateWorldMatrix(true, false);
      if (falls) mesh.updateMatrix();
      const where = (falls ? mesh.matrix : mesh.matrixWorld).elements;
      const key = [mesh.geometry.uuid, falls, one.mass, one.friction, one.bounce].join();
      const had = this.things.get(mesh);
      if (!had || !(whole || movesItself(mesh))) disturbed = true;
      if (had?.key === key && had.where.every((n, i) => Math.abs(n - where[i]) < 1e-5)) continue;
      if (had) this.forget(had);
      if (!had || !(whole || movesItself(mesh))) same = false;
      this.things.set(mesh, this.make(one, holder, key));
      changed = true;
    }
    for (const [mesh, thing] of this.things) {
      if (here.has(mesh)) continue;
      this.forget(thing);
      this.things.delete(mesh);
      changed = true;
      same = false;
      disturbed = true;
    }
    if (!changed) return;
    const ground = unseenGround([...this.things.values()].map(({ box, body }) => ({ box, falls: body.falls })));
    // The ground does not bob up and down with a thing that does.
    this.lay(same && ground !== null && this.ground !== null ? Math.min(ground, this.ground) : ground);
    if (disturbed) this.support(drawn);
    const floors = [...this.things.values()].filter((thing) => !thing.holder);
    this.lowest = Math.min(...[...this.things.values()].map((t) => t.from.y - t.half[1]), ...floors.map((t) => t.from.y));
    // Nothing sleeps through the floor being taken away.
    for (const { ids } of this.falling) this.world.setLinearVelocity(ids[0], this.world.getBody(ids[0])!.linearVelocity as IVector3);
  }

  /** Work out how far each thing made of parts can go from where it is now. */
  private support(drawn: DrawnBody[]): void {
    const here = new Set(drawn.flatMap(({ whole }) => whole ?? []));
    for (const whole of this.wholes.keys()) if (!here.has(whole)) this.wholes.delete(whole);
    for (const whole of here) {
      const on = this.wholes.get(whole) ?? { down: 0, left: 0, speed: 0 };
      const parts = drawn.filter((one) => one.whole === whole).map(({ mesh }) => mesh);
      const others = drawn.filter((one) => one.whole !== whole && (!one.falls || one.whole)).map(({ mesh }) => mesh);
      on.left = room(parts, others, this.ground);
      this.wholes.set(whole, on);
    }
  }

  /** Put the unseen ground at this height, or take it away. */
  private lay(height: number | null): void {
    const far = [...this.things.values()].flatMap(({ box: { min, max } }) => [min.x, min.z, max.x, max.z].map(Math.abs));
    const wide = Math.max(0, ...far) + BEYOND;
    if (height === this.ground && (height === null || wide <= this.wide)) return;
    if (this.ground !== null) this.world.removeBody(UNSEEN);
    this.ground = height;
    this.wide = wide;
    if (height === null) return;
    this.world.createBody({
      id: UNSEEN,
      type: 'static',
      shape: { type: 'box', halfExtents: [wide, 1, wide] },
      transform: { position: [0, height - 1, 0], rotation: NO_TURN },
      material: { friction: 0.5, restitution: 1 },
    });
  }

  private make(one: DrawnBody, holder: Object3D | null, key: string): Thing {
    one.mesh.updateWorldMatrix(true, false);
    const shapes = shapesOf(one, one.mesh.matrixWorld);
    const all = cornersOf(one.mesh.geometry, one.mesh.matrixWorld, false)[0];
    const ids = shapes.map(({ shape, middle, turn }) =>
      this.world.createBody({
        id: `thing ${++this.count}`,
        type: holder ? 'dynamic' : 'static',
        mass: one.mass,
        shape,
        transform: { position: middle, rotation: turn },
        // The physics takes the smaller bounce of the two, so what does not say leaves it to the other.
        material: { friction: one.friction, restitution: one.bounce ?? (holder ? 0.1 : 1) },
        linearDamping: 0,
      })
    );
    return {
      key,
      where: [...(holder ? one.mesh.matrix : one.mesh.matrixWorld).elements],
      ids,
      body: one,
      holder,
      began: holder?.parent ? holder.parent.matrixWorld.clone() : new Matrix4(),
      set: holder ? (holder.updateMatrix(), holder.matrix.clone()) : new Matrix4(),
      from: new Vector3(...shapes[0].middle),
      turn: new Quaternion(),
      ball: shapes[0].ball,
      half: sizes(all).half,
      gone: false,
      box: placed(one),
    };
  }

  private step(falling: Thing[]): void {
    this.world.step(STEP + 1e-9);
    const touching = new Map<string, number>();
    for (const { bodyA, bodyB, contacts } of this.world.getContacts())
      for (const { normal } of contacts) {
        // From A to B: it holds B up when it points up, and A up when it points down.
        const up = (normal as unknown as Three)[1];
        if (up > 0.5) touching.set(bodyB, this.grip(bodyA));
        if (up < -0.5) touching.set(bodyA, this.grip(bodyB));
      }
    for (const thing of falling) {
      const id = thing.ids[0];
      const now = this.world.getBody(id);
      if (!now || thing.gone) continue;
      let [x, y, z] = now.linearVelocity as unknown as Three;
      const was = [x, y, z];
      const held = touching.get(id);
      const speed = Math.hypot(x, z);
      if (held !== undefined && speed > 0) {
        const slow = thing.ball ? ROLLING + speed * 0.4 : Math.min(held, thing.body.friction) * GRAVITY;
        const left = Math.max(0, speed - slow * STEP) / speed;
        if (thing.ball) roll(thing, x, z);
        x *= left;
        z *= left;
      }
      y = MathUtils.clamp(y, -FASTEST, FASTEST);
      if (x !== was[0] || y !== was[1] || z !== was[2]) this.world.setLinearVelocity(id, [x, y, z]);
      const [ax, ay, az] = now.angularVelocity as unknown as Three;
      if (ax || ay || az) this.world.setAngularVelocity(id, [0, 0, 0]);
      const q = now.rotation as unknown as number[];
      if (!thing.ball && Math.abs(q[3]) < 1) this.world.setRotation(id, NO_TURN);
      if ((now.position as unknown as Three)[1] < this.lowest - GONE) {
        thing.gone = true;
        this.world.removeBody(id);
      }
    }
  }

  private grip(id: string): number {
    for (const thing of this.things.values()) if (thing.ids.includes(id)) return thing.body.friction;
    return 0.5;
  }

  /** Put the drawn thing where the physics has it. */
  private show(thing: Thing): boolean {
    const now = this.world.getBody(thing.ids[0]);
    if (!now || !thing.holder) return false;
    const at = new Vector3(...(now.position as unknown as Three));
    // Turned about its own middle, then moved, all as seen from the thing that holds it.
    const moved = new Matrix4()
      .makeTranslation(at.x, at.y, at.z)
      .multiply(new Matrix4().makeRotationFromQuaternion(thing.turn))
      .multiply(new Matrix4().makeTranslation(-thing.from.x, -thing.from.y, -thing.from.z));
    const { holder } = thing;
    const before = holder.position.clone();
    thing.began.clone().invert().multiply(moved).multiply(thing.began).multiply(thing.set).decompose(holder.position, holder.quaternion, holder.scale);
    holder.updateMatrixWorld(true);
    return before.distanceToSquared(holder.position) > 1e-10;
  }
}


/** A ball going x, z for one step turns by as much as the ground it covers. */
function roll(thing: Thing, x: number, z: number): void {
  const speed = Math.hypot(x, z);
  const turn = new Quaternion().setFromAxisAngle(new Vector3(z / speed, 0, -x / speed), (speed * STEP) / thing.ball);
  thing.turn.premultiply(turn).normalize();
}
