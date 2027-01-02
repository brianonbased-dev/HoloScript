/**
 * Things with `@physics` fall, land on what is under them, bump each other and roll away when
 * pushed. The house physics (@holoscript/engine) works out where they go; this reads the shapes
 * from what is drawn and moves the drawn things to match. The scene is never written to.
 *
 * In a scene with no ground they land on the unseen one the visitor walks on (sceneBodies.ts).
 *
 * What is made of parts, and has no shape of its own, is one body with all of them in it. What bumps into it
 * moves it, but wind and the visitor do not, and it does not bounce or tip.
 *
 * Wind (wind.ts) pushes it, and turns it about its height where it blows on one side of it more. Ice that
 * melts stands on its own water, and hardly holds on.
 *
 * Things hold on to what they touch by their skin, as hard as they are pressed together and as well as what they are
 * made of grips. So a ball that turns drags the next along, and those that are wedged hold each other still.
 *
 * Rotten wood that bears too much breaks (breaks.ts).
 *
 * What it does not do: only balls roll. Anything else keeps the way up it was given, so a box
 * lands, slides and turns round but never tips over. A shape with a hole or a dent counts as filled in, except
 * a `@hollow` box, a thing with a `cut`, and a ring that is a part of something. What falls bumps with the parts written in it too,
 * but a ball does not: it has to roll.
 */
import { Box3, MathUtils, Matrix4, Quaternion, Vector3, type BufferGeometry, type Mesh, type Object3D } from 'three';
import { PhysicsWorldImpl, type CollisionShape, type IVector3 } from '@holoscript/engine/physics';
import { OBB } from 'three/examples/jsm/math/OBB.js';
import { blownOn, windsIn, type Gust, type Solid } from './wind';
import { breaks } from './breaks';
import { wornOf } from './worn';
import { cornersOf, drawnBodies, placed, unseenGround, volumeOf, type DrawnBody, type SceneBody } from './sceneBodies';

const STEP = 1 / 180;
/** A tab that slept, or a slow frame, moves on by at most this much. */
const LONGEST = 0.1;
const GRAVITY = 9.81;
/** How far things may rest in each other: less than can be seen, or a lid sinks into its jar. */
const SLOP = 0.0005;
/** How many more times each touch is worked out, so that those in a heap agree. */
const PASSES = 10;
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
/** The grip of what stands on water it has melted into. On melting ice 0.002 to 0.1 was measured. */
const WET = 0.02;
/** The wind is this much faster than the corners of what it turns can get. */
const TIPS = 3;
/** What goes no further than this, in metres, for so many seconds lies still. Round things in a bowl would tremble for ever, and turn
 * against each other on the spot. */
const TREMBLES = 0.002;
const RESTS = 0.5;
/** How often it is looked at what the wind reaches, in seconds. */
const LOOKS = 0.05;
/** And whether something bears too much. */
const BENDS = 0.25;

type Three = [number, number, number];
const UNSEEN = 'unseen ground';
const UP = new Vector3(0, 1, 0);
const NO_TURN: [number, number, number, number] = [0, 0, 0, 1];

interface Thing {
  /** When either changes, the scene moved, reshaped or reset the thing: it starts again from there. */
  key: string;
  where: number[];
  /** How much of it, and of each part, has not melted, how much rot has eaten (heat.ts), and how it broke (breaks.ts). */
  left: string;
  /** Some of it has melted, and it stands on that. */
  wet?: boolean;
  ids: string[];
  body: DrawnBody;
  /** For what falls: the group that holds it, where it began, and how it has turned since. */
  holder: Object3D | null;
  began: Matrix4;
  /** How far from its place in the scene it was then: somebody who was it may have left it elsewhere. */
  set: Matrix4;
  from: Vector3;
  turn: Quaternion;
  /** How fast it turns round, in radians a second, what blows on it, and its half widths squared, for how hard that is. */
  spin: number;
  gusts: Gust[];
  round: number;
  /** The radius of a ball, else 0. */
  ball: number;
  /** Half its width and height, to be pushed by. */
  half: Three;
  gone: boolean;
  /** Where it was when they last began to lie still, and how it was turned. */
  stood?: { at: Vector3; turn: Quaternion };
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
  if (!body.whole && geometry.type === 'SphereGeometry' && size && near(x, y, z)) {
    const ball = size.radius * x;
    return [{ shape: { type: 'sphere', radius: ball } as CollisionShape, middle: place.toArray() as Three, turn: NO_TURN, ball }];
  }
  if (!body.falls && geometry.type === 'BoxGeometry' && size) {
    const half = [(size.width * x) / 2, (size.height * y) / 2, (size.depth * z) / 2] as Three;
    return [{ shape: { type: 'box', halfExtents: half } as CollisionShape, middle: place.toArray() as Three, turn: turn.toArray() as typeof NO_TURN, ball: 0 }];
  }
  const pieces = [body.mesh, ...(body.parts ?? [])].flatMap((mesh) => cornersOf(mesh.geometry, mesh.matrixWorld, true, !!body.whole).map((corners) => {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox!;
    if (max.z - min.z < 1e-6) {
      const back = new Vector3(0, 0, -1).transformDirection(mesh.matrixWorld).multiplyScalar(BEHIND);
      for (let i = 0, all = corners.length; i < all; i += 3)
        corners.push(corners[i] + back.x, corners[i + 1] + back.y, corners[i + 2] + back.z);
    }
    const { middle } = sizes(corners);
    const vertices = corners.map((n, i) => n - middle[i % 3]);
    return { shape: { type: 'convex', vertices } as CollisionShape, middle, turn: NO_TURN, ball: 0 };
  }));
  if (!body.falls || pieces.length === 1) return pieces;
  // What stays can be many bodies. What falls is one, so that all of it moves together.
  const { middle } = pieces[0];
  const children = pieces.map(({ shape, middle: at }) => ({ shape, offset: at.map((n, k) => n - middle[k]) as Three, rotation: NO_TURN }));
  return [{ shape: { type: 'compound', children } as CollisionShape, middle, turn: NO_TURN, ball: 0 }];
}

/** What is made of parts, as one body: the first of them, with the others going along. */
function asOne(drawn: DrawnBody[]): DrawnBody[] {
  const wholes = new Map<Object3D, DrawnBody>();
  return drawn.filter((one) => {
    if (!one.whole) return true;
    const first = wholes.get(one.whole);
    if (first) return void first.parts!.push(one.mesh);
    Object.assign(one, { parts: [], bounce: 0, stiffness: 0 });
    return wholes.set(one.whole, one);
  });
}

function movesItself(mesh: Object3D): boolean {
  for (let one: Object3D | null = mesh; one; one = one.parent) if (one.userData.moves || one.userData.bounces || one.userData.rest) return true;
  return false;
}

/** Metres a second, as after a drop of 1 cm. Nobody measured what less does to an apple. */
const GENTLE = 0.44;

export class Falling {
  /** What hit something since these were last taken: which way of it that was, and how hard, in joules. */
  readonly hits: { mesh: Mesh; way: Vector3; joules: number }[] = [];
  private world = new PhysicsWorldImpl({ gravity: [0, -GRAVITY, 0], fixedTimestep: STEP, maxSubsteps: 1, contactSlop: SLOP, contactPasses: PASSES });
  private things = new Map<Object3D, Thing>();
  private lowest = 0;
  /** How high the unseen ground is, if the scene needs one. */
  private ground: number | null = null;
  /** How far it goes each way from the middle. */
  private wide = 0;
  private spare = 0;
  private count = 0;
  private looked = Infinity;
  private bent = 0;
  /** For how long all of it has lain still, in seconds. */
  private still = 0;

  /** The things that fall, as last seen. */
  get falling(): Thing[] {
    return [...this.things.values()].filter((thing) => thing.holder && !thing.gone);
  }

  /** Move on by `seconds`, among whatever is drawn under `root` now. Says whether anything moved. */
  update(root: Object3D, seconds: number): boolean {
    this.meet(drawnBodies(root));
    const falling = this.falling;
    if (!falling.length) return false;
    if ((this.bent += seconds) >= BENDS) {
      this.bent = 0;
      breaks([...this.things.values()].filter(({ gone }) => !gone).map(({ body: { mesh, mass }, holder }) => ({ mesh, mass, falls: !!holder })), this.ground);
    }
    for (const { body } of falling) if (wornOf(body.mesh.geometry).broke?.move(Math.min(seconds, LONGEST))) this.still = 0;
    this.spare += Math.min(seconds, LONGEST);
    if ((this.looked += seconds) >= LOOKS) this.feelWind(root, falling);
    if (falling.some(({ gusts, spin }) => gusts.length || spin)) this.still = 0;
    if (this.still >= RESTS) return (this.spare = 0) > 0;
    let steps = 0;
    for (; this.spare >= STEP; this.spare -= STEP, steps++) this.step(falling);
    this.still += steps * STEP;
    for (const thing of falling) {
      const body = this.world.getBody(thing.ids[0]);
      if (!body) continue;
      const at = new Vector3(...(body.position as unknown as Three));
      if (thing.stood && thing.stood.at.distanceTo(at) + thing.stood.turn.angleTo(thing.turn) * thing.ball < TREMBLES) continue;
      thing.stood = { at, turn: thing.turn.clone() };
      this.still = 0;
    }
    return steps > 0 && falling.map((thing) => this.show(thing)).some(Boolean);
  }

  private feelWind(root: Object3D, falling: Thing[]): void {
    this.looked = 0;
    const winds = windsIn(root);
    const solid = ({ mesh, ball }: { mesh: Mesh; ball: number }): Solid => {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      return { mesh, ball, turned: new OBB().fromBox3(mesh.geometry.boundingBox!).applyMatrix4(mesh.matrixWorld) };
    };
    const all = winds.length ? [...this.things.values()].map(({ body, ball }) => solid({ mesh: body.mesh, ball })) : [];
    for (const thing of falling) {
      // What is made of parts is not pushed along by a visitor either.
      if (thing.body.whole) continue;
      const own = all.find(({ mesh }) => mesh === thing.body.mesh);
      thing.gusts = own ? blownOn(winds, own, all) : [];
      if (!thing.gusts.length) continue;
      const { halfSize, rotation } = own!.turned;
      thing.round = halfSize.toArray().reduce((sum, half, i) => sum + half * half * (1 - rotation.elements[i * 3 + 1] ** 2), 0);
    }
  }

  /**
   * Somebody `radius` wide, with feet at `feet` and `tall`, is at x, z and going `way` (metres a
   * second). What falls and is in the way is sent off, and how far they must step back is given.
   */
  push(at: Three, tall: number, radius: number, way: [number, number]): [number, number] {
    const back: [number, number] = [0, 0];
    for (const thing of this.falling) {
      // They walk round its parts, and through its gate (walker.ts).
      if (thing.body.whole) continue;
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
      this.still = 0;
      if (sent > already) {
        const [x, z] = [now[0] + ax * (sent - already), now[2] + az * (sent - already)];
        this.world.setLinearVelocity(thing.ids[0], [x, now[1], z]);
        // Who walks into a ball rolls it along.
        if (thing.ball) this.world.setAngularVelocity(thing.ids[0], [z / thing.ball, 0, -x / thing.ball]);
      }
      back[0] -= ax * into;
      back[1] -= az * into;
    }
    return back;
  }

  /** Puts everything back where the scene has it. */
  stop(): void {
    for (const thing of this.things.values()) this.forget(thing);
    this.things.clear();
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
    if (!drawn.some((one) => one.falls)) {
      this.stop();
      return;
    }
    for (const one of asOne(drawn)) {
      const { mesh, falls } = one;
      here.add(mesh);
      const holder = falls ? (one.whole ?? mesh.parent) : null;
      const parts = one.parts ?? [];
      const all = [mesh, ...parts];
      all.forEach((each) => each.updateWorldMatrix(true, false));
      // What falls is known by its place in the scene, not by where it has got to.
      const home = holder ? holder.matrixWorld.clone().invert() : new Matrix4();
      const where = all.flatMap((each) => (each !== mesh && movesItself(each) ? [] : home.clone().multiply(each.matrixWorld).elements));
      const key = [...all.map(({ geometry }) => geometry.uuid), falls, one.mass, one.friction, one.bounce, one.density].join();
      const left = all.flatMap(({ userData, geometry }) => [userData.left ?? 1, userData.eaten ?? 0, wornOf(geometry).broke?.times]).join();
      const had = this.things.get(mesh);
      // It got smaller where it is, and goes on from there.
      const melted = had?.key === key && had.left !== left;
      if (!melted && had?.key === key && had.where.every((n, i) => Math.abs(n - where[i]) < 1e-5)) continue;
      const went = melted && !had.gone && this.world.getBody(had.ids[0])!;
      if (melted) had.ids.forEach((id) => this.world.removeBody(id));
      else if (had) this.forget(had);
      if (!melted && (!had || !movesItself(mesh))) same = false;
      const now = { ...this.make(one, holder, key, where), left };
      this.things.set(mesh, now);
      if (went && holder) {
        this.world.setLinearVelocity(now.ids[0], went.linearVelocity as IVector3);
        this.world.setAngularVelocity(now.ids[0], went.angularVelocity as IVector3);
        Object.assign(now, { spin: had.spin, gusts: had.gusts, round: had.round });
      }
      changed = true;
    }
    for (const [mesh, thing] of this.things) {
      if (here.has(mesh)) continue;
      this.forget(thing);
      this.things.delete(mesh);
      changed = true;
      same = false;
    }
    if (!changed) return;
    this.still = 0;
    // A floor of something answers before a plain ground that is level with it, however late it was made.
    const says = [...this.things.values()].filter(({ body, holder }) => !holder && body.bounce !== null);
    this.world.askFirst(new Set(says.flatMap(({ ids }) => ids)));
    const ground = unseenGround([...this.things.values()].map(({ box, body }) => ({ box, falls: body.falls })));
    // The ground does not bob up and down with a thing that does.
    this.lay(same && ground !== null && this.ground !== null ? Math.min(ground, this.ground) : ground);
    const floors = [...this.things.values()].filter((thing) => !thing.holder);
    this.lowest = Math.min(...[...this.things.values()].map((t) => t.from.y - t.half[1]), ...floors.map((t) => t.from.y));
    // Nothing sleeps through the floor being taken away.
    for (const { ids } of this.falling) this.world.setLinearVelocity(ids[0], this.world.getBody(ids[0])!.linearVelocity as IVector3);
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

  private make(one: DrawnBody, holder: Object3D | null, key: string, where: number[]): Omit<Thing, 'left'> {
    one.mesh.updateWorldMatrix(true, false);
    const shapes = shapesOf(one, one.mesh.matrixWorld);
    const all = cornersOf(one.mesh.geometry, one.mesh.matrixWorld, false)[0];
    if (holder && (one.whole ? one.says === undefined : one.density !== null)) {
      const kilos = [one.mesh, ...(one.parts ?? [])].map((mesh) => ((mesh.userData.body as SceneBody).density ?? 0) * volumeOf(mesh) * (1 - (mesh.userData.eaten ?? 0)));
      one.mass = MathUtils.clamp(kilos.reduce((sum, each) => sum + each), 0, 100_000) || one.mass;
    }
    const wet = !!one.mesh.userData.warmth?.melts && one.mesh.userData.left < 1;
    const ids = shapes.map(({ shape, middle, turn }) =>
      this.world.createBody({
        id: `thing ${++this.count}`,
        type: holder ? 'dynamic' : 'static',
        mass: one.mass,
        shape,
        transform: { position: middle, rotation: turn },
        material: { friction: wet ? Math.min(WET, one.friction) : one.friction, restitution: one.bounce ?? (holder ? 0.1 : 1), stiffness: one.stiffness },
        linearDamping: 0,
      })
    );
    return {
      key,
      where,
      wet,
      ids,
      body: one,
      holder,
      began: holder?.parent ? holder.parent.matrixWorld.clone() : new Matrix4(),
      set: holder ? (holder.updateMatrix(), holder.matrix.clone()) : new Matrix4(),
      from: new Vector3(...shapes[0].middle),
      turn: new Quaternion(),
      spin: 0,
      gusts: [],
      round: 1,
      ball: shapes[0].ball,
      half: sizes(all).half,
      gone: false,
      // With what bumps with it, so that it does not begin with its feet in the ground.
      box: (shapes[0].ball ? [] : (one.parts ?? [])).reduce((box, mesh) => box.union(placed({ ...one, mesh, whole: holder! })), placed(one)),
    };
  }

  private step(falling: Thing[]): void {
    const goes = ({ ids }: Thing) => new Vector3(...(this.world.getBody(ids[0])!.linearVelocity as unknown as Three));
    const before = falling.map((thing) => !thing.gone && goes(thing));
    this.world.step(STEP + 1e-9);
    falling.forEach((thing, i) => {
      if (!before[i]) return;
      const way = before[i].sub(goes(thing));
      way.y -= GRAVITY * STEP;
      const speed = way.length() / (1 + (thing.body.bounce ?? 0));
      if (speed > GENTLE) this.hits.push({ mesh: thing.body.mesh, way: way.normalize(), joules: (thing.body.mass * speed * speed) / 2 });
    });
    const touching = new Map<string, number>();
    const leans = new Map<string, Vector3>();
    const moving = new Set(falling.map(({ ids }) => ids[0]));
    for (const { bodyA, bodyB, contacts } of this.world.getContacts())
      for (const { normal } of contacts) {
        // From A to B: it holds B up when it points up, and A up when it points down.
        const up = (normal as unknown as Three)[1];
        // What lies on more than one thing, or on one that can fall too, has no slope to roll along.
        for (const [id, other] of [[bodyA, bodyB], [bodyB, bodyA]]) leans.set(id, leans.has(id) || moving.has(other) ? UP : new Vector3(...(normal as unknown as Three)));
        if (up > 0.5) touching.set(bodyB, this.grip(bodyA));
        if (up < -0.5) touching.set(bodyA, this.grip(bodyB));
        if (Math.abs(up) > 0.5) continue;
        this.catch(falling, bodyA, bodyB, new Vector3(...(normal as unknown as Three)));
        this.catch(falling, bodyB, bodyA, new Vector3(...(normal as unknown as Three)).negate());
      }
    for (const thing of falling) {
      const id = thing.ids[0];
      const now = this.world.getBody(id);
      if (!now || thing.gone) continue;
      let [x, y, z] = now.linearVelocity as unknown as Three;
      const was = [x, y, z];
      const whirl = new Vector3(...(now.angularVelocity as unknown as Three)).multiplyScalar(thing.ball && 1);
      const under = touching.get(id);
      const held = under && Math.min(under, thing.body.friction, thing.wet ? WET : Infinity);
      for (const { wind, push, off } of thing.gusts) {
        // The faster it goes along already, the less of the wind it feels. It never gets past it in one step: a last
        // sliver of ice weighs next to nothing.
        const { way, speed } = wind;
        const feels = (goes: number, arm = 1) => Math.min((push * Math.max(0, 1 - goes / speed) ** 2 * STEP * arm) / thing.body.mass, Math.max(0, speed - goes));
        const more = feels(x * way.x + y * way.y + z * way.z);
        [x, y, z] = [x + way.x * more, y + way.y * more, z + way.z * more];
        // Its weight is taken to be spread evenly in a box. Its corners get to a third of the wind's speed, as the
        // cups of a wind meter do: the side that comes back holds it up.
        const corner = TIPS * Math.sqrt(thing.round);
        if (!thing.ball && off) thing.spin += (Math.sign(off) * feels(Math.abs(thing.spin) * corner, (Math.abs(off) * 3 * corner) / thing.round)) / corner;
      }
      if (held !== undefined) {
        // What lies flat holds on all over, on average 0.54 of the way out to its corners.
        const slow = (3 * 0.54 * held * GRAVITY * STEP) / Math.sqrt(thing.round);
        thing.spin = Math.sign(thing.spin) * Math.max(0, Math.abs(thing.spin) - slow);
      }
      if (thing.spin) thing.turn.premultiply(new Quaternion().setFromAxisAngle(UP, thing.spin * STEP)).normalize();
      const speed = Math.hypot(x, z);
      if (thing.ball && held !== undefined) {
        // Along what it is on. How it bounces off that is not rolling.
        const along = new Vector3(x, y, z).projectOnPlane(leans.get(id)!);
        const goes = Math.max(speed, along.length(), whirl.length() * thing.ball);
        const left = goes && Math.max(0, goes - (ROLLING + goes * 0.4) * STEP) / goes;
        whirl.multiplyScalar(left);
        [x, y, z] = [x * left, y + along.y * (left - 1), z * left];
      }
      const whirls = whirl.length();
      if (whirls) thing.turn.premultiply(new Quaternion().setFromAxisAngle(whirl.clone().divideScalar(whirls), whirls * STEP)).normalize();
      y = MathUtils.clamp(y, -FASTEST, FASTEST);
      if (x !== was[0] || y !== was[1] || z !== was[2]) this.world.setLinearVelocity(id, [x, y, z]);
      this.world.setAngularVelocity(id, whirl.toArray());
      const q = now.rotation as unknown as number[];
      const turned = thing.turn.toArray();
      if (!thing.ball && turned.some((n, i) => n !== q[i])) this.world.setRotation(id, turned);
      if ((now.position as unknown as Three)[1] < this.lowest - GONE) {
        thing.gone = true;
        this.world.removeBody(id);
      }
    }
  }

  /** What turns and hits another, which is that way of it, is held back where it does: it turns less, and is pushed off. */
  private catch(falling: Thing[], id: string, other: string, way: Vector3): void {
    const thing = falling.find(({ ids, spin }) => spin && ids[0] === id);
    const hit = thing && [...this.things.values()].find(({ ids }) => ids.includes(other));
    if (!hit) return;
    const { position, linearVelocity } = this.world.getBody(id)!;
    const [middle, now] = [position, linearVelocity] as unknown as Three[];
    const { x, z } = way;
    // They meet at the sharper of the two: a corner against a wall, or a post against a side.
    const [mine, its] = [foremost(thing, way), foremost(hit, way.clone().negate())];
    const at = (mine.wide <= its.wide ? mine : its).at.toArray();
    const arm = (at[2] - middle[2]) * x - (at[0] - middle[0]) * z;
    const into = now[0] * x + now[2] * z + thing.spin * arm;
    if (into <= 0) return;
    const push = into / (1 + (3 * arm * arm) / thing.round);
    thing.spin -= (3 * push * arm) / thing.round;
    this.world.setLinearVelocity(id, [now[0] - push * x, now[1], now[2] - push * z]);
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


/** The middle of what of it is furthest that way, and how wide that is. */
function foremost({ body: { mesh }, ball }: Thing, way: Vector3): { at: Vector3; wide: number } {
  if (ball) return { at: mesh.getWorldPosition(new Vector3()).addScaledVector(way, ball), wide: 0 };
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const { min, max } = mesh.geometry.boundingBox!;
  const all = Array.from({ length: 8 }, (_, i) => new Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(mesh.matrixWorld));
  const most = Math.max(...all.map((one) => one.dot(way)));
  const box = new Box3().setFromPoints(all.filter((one) => most - one.dot(way) < 0.001));
  return { at: box.getCenter(new Vector3()), wide: Math.hypot(box.max.x - box.min.x, box.max.z - box.min.z) };
}
