/**
 * Somebody standing in the scene: where their feet are, and where they may go. It feels for what
 * is drawn with short rays, so a thin pole, a cone or a hole in a wall is as solid as it looks.
 *
 * They step up what is no higher than a stair, come down anything, and stop where there is
 * nothing to stand on. A scene with no ground, a ball and nothing else say, is given some that
 * cannot be seen, at its lowest point.
 */
import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type Object3D } from 'three';
import { drawnBodies, placed, unseenGround } from './sceneBodies';

/** In metres. */
export const EYES = 1.6;
export const TALL = 1.7;
export const WIDE = 0.3;
const STAIR = 0.35;
export type Pose = 'stand' | 'crouch' | 'prone';
/**
 * How tall they are in each, what they step up without jumping, how fast they go against walking,
 * and where the body is felt for, from just above that step to the head.
 */
const POSES: Record<Pose, { tall: number; stair: number; pace: number; felt: number[] }> = {
  stand: { tall: TALL, stair: STAIR, pace: 1, felt: [STAIR + 0.01, 0.75, 1.15, TALL - 0.1] },
  crouch: { tall: 1.1, stair: STAIR, pace: 0.5, felt: [STAIR + 0.01, 0.7, 1] },
  prone: { tall: 0.5, stair: 0.15, pace: 0.25, felt: [0.16, 0.4] },
};
/** How high a jump takes the feet, how fast flying goes against walking, and how high it may go above the ground. */
const JUMP = 1;
const FLYING = 2;
/** How far ahead they look for something to jump onto or duck under. */
const AHEAD = 1.6;
const HIGHEST = 30;
const ROUND = Array.from({ length: 16 }, (_, i) => new Vector3(Math.cos((i * Math.PI) / 8), 0, Math.sin((i * Math.PI) / 8)));
const DOWN = new Vector3(0, -1, 0);
const UP = new Vector3(0, 1, 0);
const GRAVITY = 9.81;
/** Nobody is let go for ever: where there is no weight a jump still comes down, in its own time. */
const LEAST = 0.1;
/** Nobody goes further than this at once, so nothing is stepped through. */
const PACE = 0.1;

type Three = [number, number, number];
/** Surfaces are felt from both sides, also where only one of them is drawn. */
const BOTH_SIDES = new MeshBasicMaterial({ side: DoubleSide });

export class Walker {
  /** Where the feet are. */
  readonly feet = new Vector3();
  /** Where the eyes are above the ground; follows the feet up a stair smoothly. */
  eyes: number;
  pose: Pose = 'stand';
  flying = false;
  /** Off the ground because they jumped or stopped flying. */
  private airborne = false;
  /** Downwards, in metres a second. */
  private falling = 0;
  private solids: Mesh[] = [];
  private feelers = new WeakMap<Mesh, Mesh>();
  /** The box each of them fits in, to skip those a ray cannot meet. */
  private reach: Box3[] = [];
  private bottom = 0;
  private groundless = true;
  private ray = new Raycaster();
  /** What brings them down, in metres a second each second. */
  private readonly pull: number;

  /** `size` is how tall they are against a person: whoever is a gull has a gull's step and jump. `gravity` is the planet's. */
  constructor(readonly size = 1, readonly gravity = GRAVITY) {
    this.eyes = EYES * size;
    this.pull = Math.max(LEAST, gravity);
  }

  /** Look again at what is drawn. Things that fall are not walls: Falling.push() deals with them. What is made of parts is. */
  see(root: Object3D): void {
    const drawn = drawnBodies(root);
    this.solids = drawn
      .filter((body) => !body.falls || body.whole)
      .map(({ mesh }) => {
        mesh.updateWorldMatrix(true, false);
        const felt = this.feelers.get(mesh) ?? new Mesh(mesh.geometry, BOTH_SIDES);
        this.feelers.set(mesh, felt);
        felt.geometry = mesh.geometry;
        felt.matrixWorld.copy(mesh.matrixWorld);
        return felt;
      });
    this.reach = this.solids.map((solid) => {
      if (!solid.geometry.boundingBox) solid.geometry.computeBoundingBox();
      return solid.geometry.boundingBox!.clone().applyMatrix4(solid.matrixWorld);
    });
    const ground = unseenGround([
      ...drawn.map((body) => ({ box: placed(body), falls: body.falls })),
    ]);
    this.groundless = ground !== null;
    this.bottom = ground ?? Math.min(...this.reach.map(({ min }) => min.y));
  }

  /**
   * Stand where the scene is looked at from, or as near as can be on the way to what it looks at.
   * Failing that, anywhere there is room, nearest first.
   */
  start(from: Three, to: Three): void {
    const [dx, dz] = [to[0] - from[0], to[2] - from[2]];
    const far = Math.hypot(dx, dz);
    const places: [number, number][] = [];
    for (let way = 0; way <= far; way += 0.25) places.push([from[0] + (dx * way) / (far || 1), from[2] + (dz * way) / (far || 1)]);
    for (let out = 0.5; out <= 20; out += out < 5 ? 0.5 : 2.5)
      for (const { x, z } of ROUND) places.push([to[0] + x * out, to[2] + z * out]);
    this.falling = 0;
    this.airborne = this.flying = false;
    this.pose = 'stand';
    this.eyes = EYES * this.size;
    for (const [x, z] of places)
      for (const y of this.groundless ? [this.bottom] : this.grounds(x, z, Math.max(from[1], to[1] + TALL * this.size)))
        if (this.fits(x, y, z) && !this.inside(x, y, z)) {
          this.feet.set(x, y, z);
          return;
        }
    this.feet.set(from[0], this.bottom, from[2]);
  }

  /** Go x, z metres, as far as may be, sliding along what is in the way. */
  walk(x: number, z: number): void {
    const paces = Math.ceil(Math.hypot(x, z) / PACE);
    for (let i = 0; i < paces; i++) this.pace(x / paces, z / paces);
  }

  /** How tall they are now. */
  get tall(): number {
    return POSES[this.pose].tall * this.size;
  }
  /** What they step up without jumping. */
  private get stair(): number {
    return POSES[this.pose].stair * this.size;
  }
  /** How fast they go now, against walking upright. */
  get speed(): number {
    const pace = this.flying ? FLYING : POSES[this.pose].pace;
    return this.size === 1 ? pace : pace * Math.min(1.5, Math.max(0.4, Math.sqrt(this.size)));
  }

  /** Lie down, crouch or stand. Says no where there is no room for it. */
  take(pose: Pose): boolean {
    const before = this.pose;
    this.pose = pose;
    if (POSES[pose].tall > POSES[before].tall && !this.fits(this.feet.x, this.feet.y, this.feet.z)) {
      this.pose = before;
      return false;
    }
    return true;
  }

  /** What is just ahead of them: something a jump gets them onto, or a gap they have to duck for. */
  ahead(yaw: number): 'step' | 'low' | null {
    const { feet } = this;
    if (this.airborne || this.flying) return null;
    const way = new Vector3(-Math.sin((yaw * Math.PI) / 180), 0, -Math.cos((yaw * Math.PI) / 180));
    const hits = (up: number) => this.first(new Vector3(feet.x, feet.y + up * this.size, feet.z), way, AHEAD * this.size) !== null;
    // Open at the knees and closed at the head, then low. Closed at the knees and open above, then a step.
    if (this.pose === 'stand' && !hits(0.45) && (hits(TALL - 0.1) || hits(1.2) || hits(0.8))) return 'low';
    return hits(STAIR + 0.05) && !hits((JUMP * GRAVITY) / this.pull + 0.05) && !hits(TALL) ? 'step' : null;
  }

  /** Jump, from the ground and not from lying down. */
  jump(): boolean {
    if (this.airborne || this.flying || this.pose === 'prone') return false;
    this.airborne = true;
    // The push is the one that lifts them so high on Earth. Where they weigh less it takes them higher.
    this.falling = -Math.sqrt(2 * GRAVITY * JUMP * this.size);
    return true;
  }

  /** Take off, or stop flying and come down. Says no where there is no room to stand up for it. */
  fly(on: boolean): boolean {
    if (on && !this.take('stand')) return false;
    this.flying = on;
    this.airborne = !on;
    this.falling = 0;
    return true;
  }

  /** Go up or down, flying. Coming down to the ground ends the flight. */
  climb(metres: number): void {
    if (!this.flying || !metres) return;
    const { feet } = this;
    const ground = this.ground(feet.x, feet.z, feet.y);
    if (metres > 0) {
      const room = this.first(new Vector3(feet.x, feet.y + this.stair, feet.z), UP, this.tall - this.stair + metres);
      if (room === null && (ground === null || feet.y + metres - ground <= HIGHEST)) feet.y += metres;
      return;
    }
    feet.y += metres;
    if (ground === null || feet.y > ground) return;
    feet.y = ground;
    this.flying = false;
  }

  /** Come down to the ground, or up with it, over `seconds`. */
  settle(seconds: number): void {
    const ground = this.ground(this.feet.x, this.feet.z, this.feet.y);
    const before = this.feet.y;
    // The eyes catch up with a stair, or with lying down, instead of jumping.
    const level = this.tall - (TALL - EYES) * this.size;
    const catchUp = () => (this.eyes = level + (this.eyes - level) * Math.exp(-12 * seconds));
    if (this.flying) return void catchUp();
    if (this.falling < 0) {
      // As far as they really go in that time, so that a slow phone jumps no higher than a fast one.
      const rising = Math.min(seconds, -this.falling / this.pull);
      const up = -this.falling * rising - (this.pull * rising * rising) / 2;
      this.falling = rising < seconds ? 0 : this.falling + this.pull * seconds;
      const room = this.first(new Vector3(this.feet.x, before + this.stair, this.feet.z), UP, this.tall - this.stair + up);
      if (room === null) this.feet.y += up;
      else this.falling = 0;
      return void catchUp();
    }
    if (ground === null || ground >= before - (this.airborne ? 0 : STAIR * this.size)) {
      this.feet.y = ground ?? before;
      this.falling = 0;
      this.airborne = false;
      this.eyes += before - this.feet.y;
      catchUp();
      return;
    }
    catchUp();
    this.falling += this.pull * seconds;
    this.feet.y = Math.max(ground, before - this.falling * seconds);
  }

  /** How far there is nothing in the way, from a point, up to `far` metres. For whoever looks from behind them. */
  clear(from: Vector3, way: Vector3, far: number): number {
    return this.first(from, way, far) ?? far;
  }

  private pace(x: number, z: number): void {
    const { feet } = this;
    // Something may have come to stand too near them, or where they are. Then any way out will do.
    const inside = this.inside(feet.x, feet.y, feet.z);
    const stuck = inside || !this.fits(feet.x, feet.y, feet.z);
    for (const [dx, dz] of [[x, z], [x, 0], [0, z]]) {
      if (!dx && !dz) continue;
      if (!inside && this.felt(feet.x, feet.y, feet.z, new Vector3(dx, 0, dz).normalize(), Math.hypot(dx, dz) + 0.02) !== null) continue;
      let to = new Vector3(feet.x + dx, 0, feet.z + dz);
      for (let i = 0; i < 4 && !stuck; i++) {
        const back = this.pushedBack(to, feet.y);
        if (!back) break;
        to = back;
      }
      // Never further than the pace asked for, whatever pushed.
      if (Math.hypot(to.x - feet.x, to.z - feet.z) > PACE * 1.5) continue;
      const ground = this.ground(to.x, to.z, feet.y);
      if (ground === null) continue;
      if (!stuck && !this.fits(to.x, this.airborne || this.flying ? Math.max(ground, feet.y) : Math.max(ground, feet.y - STAIR * this.size), to.z)) continue;
      feet.x = to.x;
      feet.z = to.z;
      if (ground > feet.y) {
        this.eyes -= ground - feet.y;
        feet.y = ground;
      }
      return;
    }
  }

  /** How far to the first solid thing that way at any height of the body, within `far`. Null: clear. */
  private felt(x: number, y: number, z: number, way: Vector3, far: number): number | null {
    let nearest: number | null = null;
    for (const up of POSES[this.pose].felt) {
      const hit = this.first(new Vector3(x, y + up * this.size, z), way, far);
      if (hit !== null && (nearest === null || hit < nearest)) nearest = hit;
    }
    return nearest;
  }

  /** Where they stand once what is too near has pushed them off it. Null when nothing is. */
  private pushedBack(at: Vector3, y: number): Vector3 | null {
    let deepest = 1e-4;
    let back: Vector3 | null = null;
    for (const way of ROUND) {
      const hit = this.felt(at.x, y, at.z, way, WIDE * this.size);
      if (hit === null || WIDE * this.size - hit <= deepest) continue;
      deepest = WIDE * this.size - hit;
      back = at.clone().addScaledVector(way, -deepest);
    }
    return back;
  }

  /** Is there room for a body here, nearly as wide as it is? */
  private fits(x: number, y: number, z: number): boolean {
    if (ROUND.some((way) => this.felt(x, y, z, way, WIDE * 0.9 * this.size) !== null)) return false;
    return this.first(new Vector3(x, y + this.stair, z), UP, this.tall - this.stair) === null;
  }

  /** Is this place in the middle of something solid? Then the first way out of it, going up, is its top. */
  private inside(x: number, y: number, z: number): boolean {
    this.ray.set(new Vector3(x, y + (STAIR + 0.01) * this.size, z), UP);
    this.ray.far = Infinity;
    const met = new Set<Object3D>();
    const over = this.solids.filter((_, i) => {
      const { min, max } = this.reach[i];
      return x >= min.x && x <= max.x && z >= min.z && z <= max.z && y <= max.y;
    });
    for (const { face, object } of this.ray.intersectObjects(over, false)) {
      if (met.has(object)) continue;
      met.add(object);
      const { min, max } = (object as Mesh).geometry.boundingBox!;
      const flat = max.z - min.z < 1e-6;
      if (!flat && face!.normal.clone().transformDirection(object.matrixWorld).y > 1e-3) return true;
    }
    return false;
  }

  /** The ground to stand on here, no more than a stair above `feet`. Null where there is none. */
  private ground(x: number, z: number, feet: number): number | null {
    const from = feet + this.stair;
    let best: number | null = null;
    // A crack between two boards is not the end of the floor.
    for (const [dx, dz] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]]) {
      const down = this.first(new Vector3(x + dx, from, z + dz), DOWN, Infinity);
      if (down === null) continue;
      if (dx === 0 && dz === 0) return from - down;
      if (best === null || from - down > best) best = from - down;
    }
    return best ?? (this.groundless ? this.bottom : null);
  }

  /** Every flat enough place to stand at x, z below `under`, highest first. */
  private grounds(x: number, z: number, under: number): number[] {
    this.ray.set(new Vector3(x, under, z), DOWN);
    this.ray.far = Infinity;
    return this.ray
      .intersectObjects(this.solids, false)
      .filter(({ face, object }) => Math.abs(face!.normal.clone().transformDirection(object.matrixWorld).y) > 0.7)
      .map(({ point }) => point.y);
  }

  private first(from: Vector3, way: Vector3, far: number): number | null {
    this.ray.set(from, way);
    this.ray.far = far;
    // As far down as there is anything, or as far up: the rays that go on for ever are straight ones.
    const end = Number.isFinite(far) ? from.clone().addScaledVector(way, far) : from.clone().setY(way.y * 1e9);
    const along = new Box3().setFromPoints([from, end]);
    const near = this.solids.filter((_, i) => along.intersectsBox(this.reach[i]));
    return this.ray.intersectObjects(near, false)[0]?.distance ?? null;
  }
}
