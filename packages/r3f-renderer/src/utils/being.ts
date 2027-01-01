/**
 * Whose body a visitor is in, and where they see it from.
 *
 * A Way (docs/proposals/ways.md) names a body and a view. The body is their own, a thing they steer
 * (`control: "drive"`), a thing they only ride along in, or nobody's. This puts them in it, takes
 * them out again, and moves the camera from one view to the next over a moment, or at once for
 * those who asked for less motion. Their own body stays where they left it.
 *
 * A thing that was steered stays where it was left until they stop walking. The scene is never
 * written to.
 */
import { Box3, Euler, MathUtils, Matrix4, Quaternion, Raycaster, Vector2, Vector3, type Camera, type Mesh, type Object3D, type PerspectiveCamera } from 'three';
import type { SceneWay, ViewKind, WayLock } from '@holoscript/core/compiler/scene-render-helpers';
import { Figure } from './figure';
import type { Hands } from './walkAround';
import { EYES, TALL, Walker } from './walker';
import { cannot, wayNow, type WorldWays } from './ways';

/** How long a view takes to become the next, in seconds. */
export const BLEND = 0.4;
/** How far behind a person one stands to see them, in metres, and how near the wall behind may come. */
const ARM = 3.2;
const NEAR_WALL = 0.2;
/** How fast one flies free, in metres a second, and how far from the middle of everything. */
const FREE = 5;
const FARTHEST = 150;
/** Near enough to a thing to have got to it, in metres. */
const REACHED = 1;
/** Something this wide and flat is ground, not one of the things to look at. */
const GROUND = 10;
/** Anything smaller or bigger than this against a person walks as if it were this. */
const SIZES = [0.1, 4] as const;

const rad = MathUtils.degToRad;
const plain = (name: string) => name.trim().toLowerCase();

/** Something in the scene that a Way can put them in. */
export interface Thing {
  /** Its place in the scene. */
  key: string;
  name: string;
  /** What moves when it moves. */
  holder: Object3D;
  /** Its own shape, or its group where it is made of several. */
  at: Object3D;
  /** Where the eyes are, in metres from its middle. Null when it does not say it can be seen from. */
  inside: [number, number, number] | null;
  falls: boolean;
}

function insideOf(viewable: unknown): Thing['inside'] {
  if (!viewable) return null;
  const { inside } = viewable as { inside?: unknown };
  return Array.isArray(inside) && inside.length === 3 && inside.every(Number.isFinite) ? (inside as [number, number, number]) : [0, 0, 0];
}

/** Every thing with a name that is in the world now. */
export function thingsIn(root: Object3D): Thing[] {
  const found: Thing[] = [];
  root.traverseVisible((at) => {
    const { nodeId, sceneKey, body, viewable, holds } = at.userData;
    if (holds) found.push({ key: sceneKey, name: nodeId, holder: at, at, inside: insideOf(viewable), falls: holds.falls });
    else if ((at as Mesh).isMesh) {
      if (typeof nodeId === 'string' && sceneKey !== undefined && at.parent) found.push({ key: sceneKey, name: nodeId, holder: at.parent, at, inside: insideOf(viewable), falls: !!body?.falls });
    } else if (at !== root && at.name && !at.userData.door) found.push({ key: `group ${at.name}`, name: at.name, holder: at, at, inside: null, falls: false });
  });
  return found;
}

export interface Target {
  thing?: Thing;
  spot?: Vector3;
}
interface Driven {
  walker: Walker;
  holder: Object3D;
  /** Its place in the world, its feet and its heading when they took it over. */
  world: Matrix4;
  feet: Vector3;
  yaw: number;
}

export class Being {
  /** Every Way of this world. */
  ways: SceneWay[] = [];
  /** The one they are in, as the world says it. */
  way: SceneWay;
  view: ViewKind | 'fixed' = 'first_person';
  /** The thing they are, or look round. */
  thing: Thing | null = null;
  /** Said when a Way is entered or left, for the name on the screen. */
  entered = 0;
  readonly figure = new Figure();
  private start: SceneWay;
  private driven: Driven | null = null;
  /** The Way they were in as themselves. */
  private self: SceneWay | null = null;
  private selfYaw = 0;
  /** Where a view with no body is. */
  private readonly at = new Vector3();
  private far = 1;
  private readonly middle = new Vector3();
  private readonly from = { at: new Vector3(), turn: new Quaternion(), left: 0 };
  private readonly now = { at: new Vector3(), turn: new Quaternion() };
  private seen = false;
  private readonly used = new Set<string>();
  /** Where each still thing that was steered came from. */
  private readonly moved = new Map<Object3D, { position: Vector3; turn: Quaternion }>();

  constructor(
    private readonly root: Object3D,
    readonly hands: Hands,
    readonly own: Walker,
    { ways, start }: WorldWays,
    /** The names of the locked Ways that were earned. */
    private readonly open: Set<string> = new Set(),
    private readonly calm: () => boolean = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    this.ways = ways;
    this.way = this.start = start;
    this.enter(start, {}, true);
    this.from.left = 0;
  }

  /** The Ways were changed while they are here. */
  setWays({ ways, start }: WorldWays): void {
    this.ways = ways;
    this.start = start;
    const same = [...ways, start].find(({ name }) => name === this.way.name);
    if (!same || !this.enter(same, this.thing ? { thing: this.thing } : {}, same === start, true)) this.enter(start, {}, true);
  }

  /** Are they in a body of their own, whichever way they see it? */
  get isSelf(): boolean {
    return !!this.way.body && !this.way.body.of && !this.way.body.of_any;
  }
  /** Is there a way back to be told of? */
  get away(): boolean {
    return this.view === 'fixed' || (!this.isSelf && this.way !== this.start);
  }
  /** The body that is steered now. */
  get mover(): Walker | null {
    if (this.view === 'free' || this.view === 'fixed' || this.way.body?.control !== 'drive') return null;
    return this.driven?.walker ?? (this.isSelf ? this.own : null);
  }

  things(): Thing[] {
    return thingsIn(this.root);
  }

  /** The things a Way can be dropped on. */
  fits(way: SceneWay): Thing[] {
    const { body } = way;
    if (body?.of) return this.things().filter(({ name }) => plain(name) === plain(body.of!)).slice(0, 1);
    if (body && !body.of_any) return [];
    // Any that can be seen from; and those are the ones worth looking round.
    return this.things().filter(({ inside }) => inside !== null);
  }
  /** Does it need a thing to be in? */
  static needsThing({ body }: SceneWay): boolean {
    return !!(body?.of || body?.of_any);
  }

  /** Why a Way cannot be entered now, in words for people. Null when it can. */
  shut(way: SceneWay): { why: string; locked: boolean } | null {
    if (way.lockedUntil && !this.open.has(way.name)) return { why: this.lockWords(way.lockedUntil), locked: true };
    const no = way === this.start ? null : cannot(way);
    if (no) return { why: no, locked: false };
    return Being.needsThing(way) && !this.fits(way).length ? { why: 'What it is for is not here now', locked: false } : null;
  }
  private lockWords({ how, what }: WayLock): string {
    if (how === 'move') return `Do this first: ${this.ways.flatMap(({ moves }) => moves).find(({ name }) => name === what)?.label ?? what}`;
    return `${how === 'use' ? 'Use' : 'Go to'} the ${readable(what) || what} first`;
  }

  /** They used a thing: clicked it, or pressed Use by it. */
  use(name: string): void {
    this.used.add(plain(name));
  }
  /** Opens what has been earned since last time, and names it. */
  unlock(): SceneWay[] {
    const where = this.eye();
    return this.ways.filter(({ name, lockedUntil }) => {
      if (!lockedUntil || this.open.has(name)) return false;
      const { how, what } = lockedUntil;
      const done =
        how === 'move' ? (this.hands.done.get(what) ?? 0) >= 1
        : how === 'use' ? this.used.has(plain(what))
        : this.things().some((thing) => plain(thing.name) === plain(what) && this.near(thing, where));
      if (done) this.open.add(name);
      return done;
    });
  }
  private near({ at }: Thing, eye: Vector3): boolean {
    const box = new Box3().setFromObject(at);
    // From the feet to the eyes: a shell on the ground is reached standing up.
    const y = MathUtils.clamp((box.min.y + box.max.y) / 2, eye.y - TALL, eye.y);
    return box.distanceToPoint(new Vector3(eye.x, y, eye.z)) <= REACHED;
  }

  /** Step into a Way: where it starts, or on a thing or a spot. Says no, and changes nothing, where that cannot be. */
  enter(way: SceneWay, { thing, spot }: Target = {}, always = false, quiet = false): boolean {
    if (!always && this.shut(way)) return false;
    let into: Thing | null = null;
    if (Being.needsThing(way)) {
      const fits = this.fits(way);
      into = (thing && fits.find(({ at }) => at === thing.at)) ?? (thing ? null : this.nearest(fits));
      if (!into && !always) return false;
      // The one they start in has nobody here to be: they are themselves in it.
    }
    const on = into ?? (way.body ? null : thing ?? null);
    const again = quiet && this.thing?.at === on?.at;
    if (!again) this.leave();
    this.way = way;
    this.thing = on;
    if (!again) {
      if (into && way.body?.control === 'drive') this.take(into);
      else if (into) this.face(into);
    }
    if (this.isSelf) {
      this.self = way;
      if (!again) this.hands.yaw = this.selfYaw;
      if (spot) this.own.start([spot.x, spot.y + EYES, spot.z], spot.toArray());
      if (this.own.flying && !way.moves.some(({ name }) => name === 'fly')) this.own.fly(false);
    }
    if (spot && !way.body) {
      this.at.copy(spot).setY(spot.y + EYES);
      this.seeFrom(way.view.kind === 'free' ? 'free' : 'fixed', true);
    } else if (!again || (this.view !== 'fixed' && ![way.view.kind, ...way.view.also].includes(this.view))) this.seeFrom(way.view.kind);
    else this.hands.way = wayNow(way, this.view);
    if (!quiet) this.entered++;
    return true;
  }

  /** Back to themselves, from anywhere. */
  home(): void {
    this.enter(this.self ?? this.start, {}, true);
  }

  /** The view after this one, if the Way has another. */
  get next(): ViewKind | null {
    const all = [this.way.view.kind, ...this.way.view.also];
    if (all.length < 2 || this.view === 'fixed') return null;
    return all[(all.indexOf(this.view as ViewKind) + 1) % all.length];
  }
  nextView(): void {
    if (this.next) this.seeFrom(this.next);
  }

  /** Give everything back that was moved, and take the figure away. */
  stop(): void {
    this.leave();
    for (const [holder, { position, turn }] of this.moved) {
      holder.position.copy(position);
      holder.quaternion.copy(turn);
    }
    this.moved.clear();
    this.figure.dispose();
  }

  /** Out of whatever they are in. */
  private leave(): void {
    if (this.isSelf && this.seen) this.selfYaw = this.hands.yaw;
    if (this.driven) delete this.driven.holder.userData.driven;
    this.driven = null;
    this.thing = null;
  }

  private seeFrom(view: ViewKind | 'fixed', placed = false): void {
    const { hands } = this;
    this.view = view;
    hands.way = wayNow(this.way, view);
    hands.zooms = view === 'third_person' || view === 'overview';
    hands.zoom = this.far = 1;
    hands.pitch = view === 'overview' ? -30 : view === 'third_person' ? -12 : 0;
    if (view === 'overview' || view === 'free') this.measure();
    if (view === 'free' && !placed) this.at.copy(this.seen ? this.now.at : this.own.feet.clone().setY(this.own.feet.y + this.own.eyes));
    hands.flying = view === 'free';
    hands.pose = 'stand';
    if (this.seen && !this.calm()) {
      this.from.at.copy(this.now.at);
      this.from.turn.copy(this.now.turn);
      this.from.left = BLEND;
    } else this.from.left = 0;
  }

  /** What there is to look round, and how big it is. */
  private size = 1;
  private measure(): void {
    const box = new Box3();
    if (this.thing) box.setFromObject(this.thing.holder);
    else if (this.way.body) box.setFromCenterAndSize(new Vector3(), new Vector3(1, TALL, 1));
    else {
      const all = this.things().map(({ at }) => new Box3().setFromObject(at)).filter((one) => !one.isEmpty());
      const things = all.filter(({ min, max }) => Math.max(max.x - min.x, max.z - min.z) < Math.max(GROUND, (max.y - min.y) * 10));
      for (const one of things.length ? things : all) box.union(one);
    }
    if (box.isEmpty()) box.setFromCenterAndSize(this.own.feet, new Vector3(4, 4, 4));
    box.getCenter(this.middle);
    this.size = Math.max(box.getSize(new Vector3()).length() / 2, 0.2);
  }

  /** The way a thing faces: its front is towards +z, as a door's is. */
  private face({ at }: Thing): void {
    const front = new Vector3(0, 0, 1).applyQuaternion(at.getWorldQuaternion(new Quaternion())).setY(0);
    if (front.lengthSq() > 1e-6) this.hands.yaw = MathUtils.radToDeg(Math.atan2(-front.x, -front.z));
  }

  private take(thing: Thing): void {
    const { holder } = thing;
    this.face(thing);
    holder.updateWorldMatrix(true, true);
    const box = new Box3().setFromObject(holder);
    const middle = box.getCenter(new Vector3());
    const walker = new Walker(MathUtils.clamp((box.max.y - box.min.y) / TALL, ...SIZES), this.own.gravity);
    if (!thing.falls && !this.moved.has(holder)) this.moved.set(holder, { position: holder.position.clone(), turn: holder.quaternion.clone() });
    holder.userData.driven = true;
    const feet = new Vector3(middle.x, box.min.y, middle.z);
    walker.see(this.root);
    walker.feet.copy(feet);
    this.driven = { walker, holder, world: holder.matrixWorld.clone(), feet, yaw: this.hands.yaw };
  }

  /** The thing they steer goes where they go. */
  carry(): void {
    if (!this.driven) return;
    const { walker, holder, world, feet, yaw } = this.driven;
    const to = new Matrix4()
      .makeTranslation(walker.feet.x, walker.feet.y, walker.feet.z)
      .multiply(new Matrix4().makeRotationY(rad(this.hands.yaw - yaw)))
      .multiply(new Matrix4().makeTranslation(-feet.x, -feet.y, -feet.z))
      .multiply(world);
    if (holder.parent) {
      holder.parent.updateWorldMatrix(true, false);
      to.premultiply(holder.parent.matrixWorld.clone().invert());
    }
    to.decompose(holder.position, holder.quaternion, holder.scale);
    holder.updateMatrixWorld(true);
  }

  /** With no body to steer, what is pushed moves the view: nearer and round, or anywhere. */
  drift([on, side]: readonly [number, number], climb: number, seconds: number): void {
    const { hands, view, at } = this;
    if (view === 'overview') {
      hands.zoom *= Math.exp(on * seconds);
      hands.yaw += side * 60 * seconds;
    }
    if (view !== 'free') return;
    const turn = new Quaternion().setFromEuler(new Euler(rad(hands.pitch), rad(hands.yaw), 0, 'YXZ'));
    const go = new Vector3(side, 0, -on).applyQuaternion(turn);
    go.y += climb;
    at.addScaledVector(go, FREE * seconds);
    if (at.distanceTo(this.middle) > FARTHEST) at.sub(this.middle).setLength(FARTHEST).add(this.middle);
  }

  /** The eyes of whoever they are. */
  eye(): Vector3 {
    const walker = this.mover;
    if (walker) return walker.feet.clone().setY(walker.feet.y + walker.eyes);
    if (this.thing && this.way.body) {
      const { at, inside, falls } = this.thing;
      const point = new Vector3(...(inside ?? [0, 0, 0]));
      // What rolls would roll the eyes.
      if (!falls) point.applyQuaternion(at.getWorldQuaternion(new Quaternion()));
      return at.getWorldPosition(new Vector3()).add(point);
    }
    return this.isSelf && this.view !== 'free' && this.view !== 'fixed' ? this.own.feet.clone().setY(this.own.feet.y + this.own.eyes) : this.at.clone();
  }

  /** Put the camera where they see from now. */
  see(camera: Camera, seconds: number): void {
    const { hands, now, from } = this;
    // The thing they were in was taken away.
    if (this.thing && !this.thing.at.parent) this.home();
    if (hands.zooms) {
      this.far = MathUtils.clamp(this.far / hands.zoom, 0.35, 3);
      if (hands.zoom !== 1) hands.done.set('closer', 1);
    }
    hands.zoom = 1;
    if (this.view === 'overview') hands.pitch = Math.min(hands.pitch, this.thing || this.way.body ? 10 : -4);
    now.turn.setFromEuler(new Euler(rad(hands.pitch), rad(hands.yaw), 0, 'YXZ'));
    const back = new Vector3(0, 0, 1).applyQuaternion(now.turn);
    if (this.view === 'third_person') {
      const size = this.mover?.size ?? this.bigness();
      const eye = this.eye();
      if (this.mover) eye.y += 0.1 * size;
      // It starts outside what is looked at, so that it is not in its own way.
      const out = this.mover ? 0 : size * TALL * 0.6;
      const arm = Math.max(ARM * size, 0.9) * this.far;
      const clear = this.own.clear(eye.clone().addScaledVector(back, out), back, arm + NEAR_WALL);
      now.at.copy(eye).addScaledVector(back, out + Math.max(clear - NEAR_WALL, 0.05));
    } else if (this.view === 'overview') {
      if (this.thing) this.thing.at.getWorldPosition(this.middle);
      else if (this.way.body) this.middle.copy(this.eye());
      const { fov = 50, aspect = 1 } = camera as PerspectiveCamera;
      const half = Math.min(rad(fov) / 2, Math.atan(Math.tan(rad(fov) / 2) * aspect));
      now.at.copy(this.middle).addScaledVector(back, Math.max((this.size * 1.15) / Math.sin(half), 0.6) * this.far);
    } else now.at.copy(this.eye());

    this.seen = true;
    if (from.left > 0) {
      from.left = Math.max(0, from.left - seconds);
      const t = 1 - from.left / BLEND;
      const ease = t * t * (3 - 2 * t);
      now.at.lerpVectors(from.at, now.at, ease);
      now.turn.slerpQuaternions(from.turn, now.turn, ease);
    }
    camera.position.copy(now.at);
    camera.quaternion.copy(now.turn);
    this.draw(seconds);
  }
  private bigness(): number {
    if (!this.thing) return 1;
    const size = new Box3().setFromObject(this.thing.holder).getSize(new Vector3());
    return MathUtils.clamp(size.length() / Math.sqrt(3) / TALL, ...SIZES);
  }

  /** Their own body, wherever it can be seen from outside. */
  private draw(seconds: number): void {
    const { figure, own } = this;
    const inIt = this.isSelf && this.view === 'first_person';
    figure.group.visible = !!this.self && !inIt;
    figure.follow(own, this.isSelf && this.mover ? this.hands.yaw : this.selfYaw, seconds);
  }

  private nearest(things: Thing[]): Thing | null {
    const from = this.seen ? this.now.at : this.own.feet;
    const far = ({ at }: Thing) => at.getWorldPosition(new Vector3()).distanceTo(from);
    return [...things].sort((a, b) => far(a) - far(b))[0] ?? null;
  }

  /**
   * What is at a point of the window: one of the things a Way fits, or a spot to stand on. A finger
   * is wide, so a small thing near it counts as touched. `x` and `y` are from -1 to 1.
   */
  under(way: SceneWay | null, x: number, y: number, camera: Camera, wide: { x: number; y: number }): Target {
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(x, y), camera);
    const things = way ? this.fits(way) : this.things().filter((thing) => this.ways.some((one) => this.suits(one, thing)));
    const hits = things.flatMap((thing) => ray.intersectObject(thing.at, true).slice(0, 1).map(({ distance }) => ({ thing, distance })));
    hits.sort((a, b) => a.distance - b.distance);
    if (hits[0]) return { thing: hits[0].thing };
    const close = things
      .map((thing) => ({ thing, on: thing.at.getWorldPosition(new Vector3()).project(camera) }))
      .map(({ thing, on }) => ({ thing, far: Math.hypot((on.x - x) / wide.x, (on.y - y) / wide.y), ahead: on.z < 1 }))
      .filter(({ far, ahead }) => ahead && far <= 1)
      .sort((a, b) => a.far - b.far)[0];
    if (close) return { thing: close.thing };
    const solid: Object3D[] = [];
    this.root.traverseVisible((at) => void (at.userData.body?.solid && solid.push(at)));
    const spot = ray.intersectObjects(solid, false)[0]?.point;
    return spot ? { spot } : {};
  }
  /** Can this Way be put on this very thing, and entered? */
  suits(way: SceneWay, thing: Thing): boolean {
    return Being.needsThing(way) && !this.shut(way) && this.fits(way).some(({ at }) => at === thing.at);
  }
}

/** "BeachBall" and "beach_ball" as people read them. */
export const readable = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s*\d+$/, '').trim().toLowerCase();
