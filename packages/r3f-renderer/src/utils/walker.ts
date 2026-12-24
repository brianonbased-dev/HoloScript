/**
 * Somebody standing in the scene: where their feet are, and where they may go. It feels for what
 * is drawn with short rays, so a thin pole, a cone or a hole in a wall is as solid as it looks.
 *
 * They step up what is no higher than a stair, come down anything, and stop where there is
 * nothing to stand on. A scene with no ground, a ball and nothing else say, is given some that
 * cannot be seen, at its lowest point.
 */
import { Box3, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type Object3D } from 'three';
import { drawnBodies } from './sceneBodies';

/** In metres. */
export const EYES = 1.6;
export const TALL = 1.7;
export const WIDE = 0.3;
const STAIR = 0.35;
/** Where the body is felt for, from just above a stair to the head. */
const FELT_AT = [STAIR + 0.01, 0.75, 1.15, TALL - 0.1];
const ROUND = Array.from({ length: 16 }, (_, i) => new Vector3(Math.cos((i * Math.PI) / 8), 0, Math.sin((i * Math.PI) / 8)));
/** Something this wide both ways is a ground. */
const GROUND = 2;
const DOWN = new Vector3(0, -1, 0);
const UP = new Vector3(0, 1, 0);
const GRAVITY = 9.81;
/** Nobody goes further than this at once, so nothing is stepped through. */
const PACE = 0.1;

type Three = [number, number, number];
/** Surfaces are felt from both sides, also where only one of them is drawn. */
const BOTH_SIDES = new MeshBasicMaterial({ side: DoubleSide });

export class Walker {
  /** Where the feet are. */
  readonly feet = new Vector3();
  /** Where the eyes are above the ground; follows the feet up a stair smoothly. */
  eyes = EYES;
  private falling = 0;
  private solids: Mesh[] = [];
  private feelers = new WeakMap<Mesh, Mesh>();
  /** The box each of them fits in, to skip those a ray cannot meet. */
  private reach: Box3[] = [];
  private bottom = 0;
  private groundless = true;
  private ray = new Raycaster();

  /** Look again at what is drawn. Things that fall are not walls: Falling.push() deals with them. */
  see(root: Object3D): void {
    const box = new Box3();
    this.solids = drawnBodies(root)
      .filter((body) => !body.falls)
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
      const reach = solid.geometry.boundingBox!.clone().applyMatrix4(solid.matrixWorld);
      box.union(reach);
      return reach;
    });
    this.bottom = box.isEmpty() ? 0 : box.min.y;
    this.groundless = !this.reach.some(({ min, max }) => max.x - min.x >= GROUND && max.z - min.z >= GROUND);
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
    this.eyes = EYES;
    for (const [x, z] of places)
      for (const y of this.groundless ? [this.bottom] : this.grounds(x, z, Math.max(from[1], to[1] + TALL)))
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

  /** Come down to the ground, or up with it, over `seconds`. */
  settle(seconds: number): void {
    const ground = this.ground(this.feet.x, this.feet.z, this.feet.y);
    const before = this.feet.y;
    if (ground === null || ground >= before - STAIR) {
      this.feet.y = ground ?? before;
      this.falling = 0;
      // The eyes catch up with a stair instead of jumping.
      const eyes = this.eyes + before - this.feet.y;
      this.eyes = EYES + (eyes - EYES) * Math.exp(-12 * seconds);
      return;
    }
    this.falling += GRAVITY * seconds;
    this.feet.y = Math.max(ground, before - this.falling * seconds);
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
      if (!stuck && !this.fits(to.x, Math.max(ground, feet.y - STAIR), to.z)) continue;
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
    for (const up of FELT_AT) {
      const hit = this.first(new Vector3(x, y + up, z), way, far);
      if (hit !== null && (nearest === null || hit < nearest)) nearest = hit;
    }
    return nearest;
  }

  /** Where they stand once what is too near has pushed them off it. Null when nothing is. */
  private pushedBack(at: Vector3, y: number): Vector3 | null {
    let deepest = 1e-4;
    let back: Vector3 | null = null;
    for (const way of ROUND) {
      const hit = this.felt(at.x, y, at.z, way, WIDE);
      if (hit === null || WIDE - hit <= deepest) continue;
      deepest = WIDE - hit;
      back = at.clone().addScaledVector(way, -deepest);
    }
    return back;
  }

  /** Is there room for a body here, nearly as wide as it is? */
  private fits(x: number, y: number, z: number): boolean {
    if (ROUND.some((way) => this.felt(x, y, z, way, WIDE * 0.9) !== null)) return false;
    return this.first(new Vector3(x, y + STAIR, z), UP, TALL - STAIR) === null;
  }

  /** Is this place in the middle of something solid? Then the first way out of it, going up, is its top. */
  private inside(x: number, y: number, z: number): boolean {
    this.ray.set(new Vector3(x, y + STAIR + 0.01, z), UP);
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
    const from = feet + STAIR;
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
