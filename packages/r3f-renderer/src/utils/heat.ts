/**
 * Things have a temperature. What touches evens out, everything goes towards the warmth of the
 * air, and what is said to be of something glows when it is very hot. Read from the words the
 * compiler keeps:
 *
 *   `temperature: 400`   how warm it is when the scene opens, in °C
 *   `stays_at: true`     it keeps that temperature, as a stove does
 *   `material: "steel"`  how fast heat goes through it, and how much it takes in
 *
 * Each thing drawn has one temperature all through, and so has each part. That is fair for metal,
 * stone, glass and ice. Something thick of wood or foam would really be hot outside long before the
 * middle. Nothing melts, burns or boils here, and hot air does not rise.
 */
import { Box3, Color, Vector3, type Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import { OBB } from 'three/examples/jsm/math/OBB.js';
import { volumeOf } from './sceneBodies';

/** The air of a scene, and how many times faster than in real life heat goes in it. */
export interface Air {
  temperature: number;
  clock: number;
}
export interface Warmth {
  /** In °C. Null when the scene does not say. */
  temperature: number | null;
  stays: boolean;
  /** Watts through a metre of it, for each degree. */
  conductivity: number;
  /** Joules that warm a cubic metre of it by a degree. */
  holds: number;
  /** Said to be of something, so it glows as that does. A flame has a colour of its own, and keeps it. */
  glows: boolean;
}

/** What says nothing of what it is made of takes heat as a plastic does. */
const PLAIN = { conductivity: 0.2, specificHeat: 1500, density: 1050 };
const ROOM = 20;
const COLDEST = -273.15;
/** How often heat is moved on, in seconds. The eye does not see it go faster. */
const EVERY = 0.1;
/** Closer than this they touch, in metres. */
const TOUCH = 0.005;
/** Between two dry things that touch there is still some air: watts a square metre, for each degree. */
const JOINT = 2000;
/** Still air takes this much from a warm side: watts a square metre, for each degree. */
const STILL_AIR = 5;
/** What any warm side sends out as light, seen or not: 0.9 of the most there can be. */
const SENDS = 0.9 * 5.67e-8;
/** A flat shape is taken to be this thick, in metres. */
const THIN = 0.01;
/** Below this nothing can be seen to glow, in °C. */
const DARK = 500;

const between = (value: unknown, least: number, most: number, otherwise: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(Math.max(value, least), most) : otherwise;

export function airOf(props: Record<string, unknown> = {}): Air {
  return { temperature: between(props.temperature, COLDEST, 5000, ROOM), clock: between(props.clock, 0, 100_000, 1) };
}

export function warmthOf(props: Record<string, unknown>): Warmth {
  const made = (props.madeOf ?? {}) as Partial<typeof PLAIN>;
  const said = between(props.temperature, COLDEST, 5000, NaN);
  return {
    temperature: Number.isNaN(said) ? null : said,
    stays: props.stays_at === true,
    conductivity: between(made.conductivity, 0.001, 5000, PLAIN.conductivity),
    holds: between(made.density, 1, 30_000, PLAIN.density) * between(made.specificHeat, 1, 20_000, PLAIN.specificHeat),
    glows: !!props.madeOf,
  };
}

/** The colour of something that hot, by itself in the dark: dull red, then orange, then nearly white. */
export function glowOf(degrees: number): Color {
  const over = Math.max(0, degrees - DARK);
  const strong = Math.min((over / 400) ** 2, 3);
  return new Color(1, Math.min((over / 1500) ** 1.5, 1), Math.min((Math.max(0, over - DARK) / 3000) ** 1.5, 1)).multiplyScalar(strong);
}

function sideOf({ geometry, matrixWorld }: Mesh): number {
  const [at, index] = [geometry.getAttribute('position'), geometry.index];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let twice = 0;
  for (let i = 0; i < (index ?? at).count; i += 3) {
    [a, b, c].forEach((corner, k) => corner.fromBufferAttribute(at, index ? index.getX(i + k) : i + k).applyMatrix4(matrixWorld));
    twice += b.sub(a).cross(c.sub(a)).length();
  }
  return twice / 2;
}

interface Warm extends Warmth {
  mesh: Mesh;
  /** When the first changes it starts again from what the scene says; the second, only its size did. */
  said: string;
  size: string;
  now: number;
  /** Joules that warm all of it by a degree, and the square metres the air can reach. */
  takes: number;
  side: number;
  box: Box3;
  turned: OBB;
  /** The radius of a ball, else 0. */
  ball: number;
  /** Its own light, and what it was given here. */
  own?: Color;
  given?: Color;
}

function touching(a: Warm, b: Warm): boolean {
  if (!a.box.intersectsBox(b.box)) return false;
  if (a.ball && b.ball) return a.turned.center.distanceTo(b.turned.center) <= a.ball + b.ball + TOUCH;
  const [one, other] = a.ball ? [a, b] : [b, a];
  if (one.ball) return other.turned.clampPoint(one.turned.center, new Vector3()).distanceTo(one.turned.center) <= one.ball + TOUCH;
  return a.turned.intersectsOBB(b.turned);
}

/** How many watts go from one to the other for each degree between them. */
function passes(a: Warm, b: Warm): number {
  const over = a.box.clone().intersect(b.box).getSize(new Vector3()).toArray();
  const way = over.indexOf(Math.min(...over));
  // A ball touches with next to nothing of itself.
  const wide = Math.min(over[(way + 1) % 3] * over[(way + 2) % 3], ...[a, b].map(({ ball }) => (ball ? 2 * Math.PI * ball * TOUCH : Infinity)));
  // From its middle to its side. What stays at a warmth has it at its side too.
  const deep = [a, b].map(({ box, conductivity, stays }) => (stays ? 0 : box.getSize(new Vector3()).getComponent(way) / 2 / conductivity));
  return wide / (deep[0] + 1 / JOINT + deep[1]);
}

export class Heat {
  private things = new Map<Mesh, Warm>();
  private spare = 0;

  /** Move on by `seconds`, among whatever is drawn under `root` now. */
  update(root: Object3D, seconds: number, air: Air): void {
    this.spare += seconds;
    if (this.spare < EVERY && this.things.size) return;
    const time = this.spare * air.clock;
    this.spare = 0;
    let any = false;
    root.traverse(({ userData }) => (any ||= typeof userData.warmth?.temperature === 'number'));
    if (!any) return this.stop();
    const all = this.meet(root, air);
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => touching(a, b) && this.even(a, b, passes(a, b) * time)));
    for (const one of all) {
      const kelvin = [one.now, air.temperature].map((degrees) => degrees - COLDEST);
      const light = SENDS * (kelvin[0] ** 2 + kelvin[1] ** 2) * (kelvin[0] + kelvin[1]);
      const left = Math.exp((-(STILL_AIR + light) * one.side * time) / one.takes);
      if (!one.stays) one.now = air.temperature + (one.now - air.temperature) * left;
      this.show(one);
    }
  }

  /** How warm it is now, in °C. */
  of(mesh: Object3D): number | undefined {
    return this.things.get(mesh as Mesh)?.now;
  }

  /** Everything looks as the scene has it. */
  stop(): void {
    for (const one of this.things.values()) this.dim(one);
    this.things.clear();
  }

  /** What leaves one comes to the other, however long the step is, and they never pass each other. */
  private even(a: Warm, b: Warm, each: number): void {
    const [slowA, slowB] = [a, b].map(({ stays, takes }) => (stays ? 0 : 1 / takes));
    const both = slowA + slowB;
    if (!both) return;
    const goes = ((a.now - b.now) * (1 - Math.exp(-each * both))) / both;
    a.now -= goes * slowA;
    b.now += goes * slowB;
  }

  private meet(root: Object3D, air: Air): Warm[] {
    const all: Warm[] = [];
    root.updateWorldMatrix(true, true);
    // What a thing without a shape of its own says is so for each of its parts.
    const look = (one: Object3D, whole?: Warmth) => {
      if (!one.visible) return;
      const own = one.userData.warmth as Warmth | undefined;
      const mesh = one as Mesh;
      if (own && !mesh.isMesh) whole = { ...own, temperature: own.temperature ?? whole?.temperature ?? null, stays: own.stays || !!whole?.stays };
      if (own && mesh.isMesh && mesh.geometry?.getAttribute('position')) all.push(this.take(mesh, own.temperature === null && whole ? { ...own, temperature: whole.temperature, stays: own.stays || whole.stays } : own, air));
      for (const child of one.children) look(child, whole);
    };
    look(root);
    const here = new Set(all.map(({ mesh }) => mesh));
    for (const [mesh, one] of this.things) if (!here.has(mesh)) (this.dim(one), this.things.delete(mesh));
    return all;
  }

  /** As it was, or anew when the scene changed what it is. */
  private take(mesh: Mesh, warmth: Warmth, air: Air): Warm {
    const { geometry, matrixWorld } = mesh;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!.clone().applyMatrix4(matrixWorld).expandByScalar(TOUCH / 2);
    const turned = new OBB().fromBox3(geometry.boundingBox!).applyMatrix4(matrixWorld);
    turned.halfSize.addScalar(TOUCH / 2);
    const said = Object.values(warmth).join();
    const size = [geometry.uuid, ...turned.halfSize.toArray().map((n) => n.toFixed(4))].join();
    let one = this.things.get(mesh);
    if (one?.said !== said || one.size !== size) {
      const now = one?.said === said ? one.now : (warmth.temperature ?? air.temperature);
      const side = sideOf(mesh);
      const takes = Math.max((volumeOf(mesh) || (side / 2) * THIN) * warmth.holds, 1e-6);
      const radius = geometry.type === 'SphereGeometry' ? turned.halfSize.toArray() : [0, 1];
      one = { ...one, ...warmth, mesh, said, size, now, takes, side, box, turned, ball: Math.max(...radius) - Math.min(...radius) < 1e-3 ? radius[0] : 0 };
      this.things.set(mesh, one);
    }
    return Object.assign(one, { box, turned });
  }

  private show(one: Warm): void {
    const surface = one.mesh.material as MeshPhysicalMaterial;
    if (!surface.emissive) return;
    if (one.now <= DARK || !one.glows) return this.dim(one);
    // A light it was given by somebody else since is its own from now on.
    if (!one.given?.equals(surface.emissive)) one.own = surface.emissive.clone().multiplyScalar(surface.emissiveIntensity);
    one.given = glowOf(one.now).add(one.own!);
    surface.emissive.copy(one.given);
    surface.emissiveIntensity = 1;
    surface.userData.glows = true; // so it is drawn by itself (drawnTogether.ts)
  }

  private dim(one: Warm): void {
    if (!one.given) return;
    const surface = one.mesh.material as MeshPhysicalMaterial;
    if (surface.emissive && one.given.equals(surface.emissive)) surface.emissive.copy(one.own!);
    delete surface.userData.glows;
    one.given = undefined;
  }
}
