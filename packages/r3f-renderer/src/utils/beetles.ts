/**
 * The deathwatch beetle (docs/proposals/wet.md). Its grubs live for years in wood that a fungus has softened, and are not
 * seen there but where it was cut (tunnels.ts). What is seen is where the beetles come out: round holes, a little heap of dust under each, and for some
 * weeks the beetle.
 */
import { BoxGeometry, CircleGeometry, ConeGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, Triangle, Vector3, type BufferGeometry, type Group, type Mesh } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heldAt } from './damp';
import { drawnFrom, nameOf } from './rot';
import type { Ground } from './threads';
import { nowAt, plainOf } from './worn';
import { Tunnels, sidesOf, tunnelTo, wallsOf, type Tunnel } from './tunnels';

const YEAR = 365 * 86_400;
/** How long a grub eats at 20 °C: a middle one, and how many times more or less two in three stay within. One to 13 years were seen. */
const EATS = [3 * YEAR, 1.6] as const;
/** The share of the wood that the fungus has to have eaten for them to live on it. A guess. */
const SOFT = 0.1;
/** The water, for each of its own weight, that wood has to hold for them to go on. */
const LIVES = 0.14;
/** So warm inside, and they die. */
const DIES = 55;
/** How long a beetle lives once it is out. */
const WALKS = 45 * 86_400;
/** Holes on a square metre, by and by, and the most on one thing. A guess. */
const HOLES = 500;
const MOST = 60;

interface Hole {
  /** Where it is in the thing's own numbers, a place straight out from it, and the way the beetle sets off. */
  at: Vector3;
  tip: Vector3;
  way: number;
  /** When its beetle comes out, in seconds of a grub's life at 20 °C. */
  after: number;
  /** What its grub ate, where the thing was cut so that this can be seen. */
  tunnel?: Tunnel;
}
interface Nest {
  grown: number;
  holes: Hole[];
  out: Hole[];
  /** Those that died, and how far they had got. */
  dead: { hole: Hole; done: number }[];
  inside?: Tunnels;
  drawn?: { holes: InstancedMesh; dust: InstancedMesh; beetles: InstancedMesh };
}

/** How fast a grub grows at that warmth, next to 20 °C. That it rests under 5 °C is a guess. */
export const growsAt = (degrees: number) => (degrees < 5 || degrees >= DIES ? 0 : 2 ** ((Math.min(degrees, 30) - 20) / 10));

/** A beetle of 7 mm that looks along z, its feet at 0. */
function beetle(): BufferGeometry {
  const ball = (x: number, y: number, z: number, wide: number, high: number, long: number) => new SphereGeometry(0.5, 12, 8).scale(wide, high, long).translate(x, y, z);
  const legs = [-1, 1].flatMap((side) => [-1, 0, 1].map((n) => new BoxGeometry(2.1, 0.22, 0.25).rotateZ(-side * 0.5).rotateY(-side * n * 0.5).translate(side * 1.7, 0.6, 0.4 + n * 1.2)));
  const feelers = [-1, 1].map((side) => new BoxGeometry(0.12, 0.12, 1.3).rotateY(side * 0.7).translate(side * 0.9, 1, 3.3));
  return mergeGeometries([ball(0, 1.3, -0.9, 2.7, 2, 4.8), ball(0, 1.35, 1.6, 2.6, 1.9, 2), ball(0, 1, 2.6, 1.3, 1.1, 1.2), ...legs, ...feelers])!.scale(0.001, 0.001, 0.001);
}

/** Places all over it, as many where there is more of it, and the same each time. */
function holesIn(mesh: Mesh, all: readonly Ground[], name: string): Hole[] {
  const { matrixWorld } = mesh;
  const geometry = plainOf(mesh.geometry);
  const draw = drawnFrom(`${name}/beetles`);
  const at = geometry.getAttribute('position');
  const corner = (i: number) => geometry.index?.getX(i) ?? i;
  const flesh = geometry.getAttribute('flesh');
  const sides: { own: Triangle; upTo: number; out: Vector3 }[] = [];
  let area = 0;
  for (let i = 0; i < (geometry.index?.count ?? at.count); i += 3) {
    const own = new Triangle().setFromAttributeAndIndices(at, corner(i), corner(i + 1), corner(i + 2));
    const world = new Triangle(...([own.a, own.b, own.c].map((one) => one.clone().applyMatrix4(matrixWorld)) as [Vector3, Vector3, Vector3]));
    const out = world.getNormal(new Vector3());
    // A cut is there to look in by, and was made when all this had been.
    if (world.getArea() > 0 && out.y > -0.5 && !((flesh?.getX(corner(i)) ?? 0) > 0.5)) sides.push({ own, out, upTo: (area += world.getArea()) });
  }
  return Array.from({ length: sides.length && Math.min(MOST, Math.round(area * HOLES)) }, () => {
    const [where, a, b, way, one, two] = [draw() * area, Math.sqrt(draw()), draw(), draw() * 2 * Math.PI, draw(), draw()];
    const { own, out } = sides.find(({ upTo }) => upTo >= where)!;
    const spread = Math.min(Math.max(Math.sqrt(-2 * Math.log(1 - one)) * Math.cos(2 * Math.PI * two), -2.3), 2.3);
    const place = own.a.clone().multiplyScalar(1 - a).addScaledVector(own.b, a * (1 - b)).addScaledVector(own.c, a * b);
    return { at: place, tip: mesh.worldToLocal(mesh.localToWorld(place.clone()).addScaledVector(out, 0.008)), way, after: EATS[0] * EATS[1] ** spread };
    // None comes out where something else lies against it.
  }).filter(({ tip }) => !all.some((one) => one.mesh !== mesh && one.turned.containsPoint(mesh.localToWorld(tip.clone()))));
}

/** Where it is in the world, and which way is out. */
function seen(mesh: Mesh, { at, tip }: Hole): [Vector3, Vector3] {
  const place = mesh.localToWorld(nowAt(mesh.geometry, at));
  return [place, mesh.localToWorld(nowAt(mesh.geometry, tip, at)).sub(place).normalize()];
}
const UP = new Vector3(0, 1, 0);
const AHEAD = new Vector3(0, 0, 1);

export class Beetles {
  private nests = new Map<Mesh, Nest>();
  private time = 0;

  /** How many have come out of it. */
  cameOut(mesh: Mesh): number | undefined {
    return this.nests.get(mesh)?.out.length;
  }

  grow(all: readonly Ground[], time: number, humidity: number, group: Group): void {
    for (const mesh of this.nests.keys()) if (!all.some((one) => one.mesh === mesh)) this.off(mesh);
    for (const one of all) {
      const { mesh, rot, now } = one;
      let nest = this.nests.get(mesh);
      if (!nest && rot?.eaten && rot.eaten >= SOFT) this.nests.set(mesh, (nest = { grown: 0, holes: holesIn(mesh, all, nameOf(mesh)), out: [], dead: [] })), this.open(mesh, nest, group);
      if (!nest) continue;
      // All that are in it die of heat. The holes stay.
      if (now >= DIES) {
        nest.dead.push(...nest.holes.map((hole) => ({ hole, done: Math.min(1, nest!.grown / hole.after) })));
        nest.holes = [];
      }
      if (one.water * (one.drinks?.most ?? 0) + heldAt(humidity) >= LIVES) nest.grown += growsAt(now) * time;
      const ready = nest.holes.filter(({ after, at }) => after <= nest.grown && (!rot?.reached || this.apart(mesh, at, rot.reached.from) <= rot.reached.far));
      if (ready.length) {
        nest.holes = nest.holes.filter((hole) => !ready.includes(hole));
        // One that the fungus came to late comes out when that is there.
        nest.out.push(...ready.map((hole) => ({ ...hole, after: Math.max(hole.after, nest.grown - growsAt(now) * time) })));
      }
      if (nest.out.length) this.draw(mesh, nest, all, group);
      if (!nest.inside) continue;
      const eaten = [...nest.out.map((hole) => ({ hole, done: 1, lives: false })), ...nest.dead.map((one) => ({ ...one, lives: false })), ...nest.holes.map((hole) => ({ hole, done: Math.min(1, nest!.grown / hole.after), lives: true }))];
      // Only as far as the fungus has come.
      const wide = mesh.getWorldScale(new Vector3());
      const there = rot?.reached && ((place: Vector3) => this.apart(mesh, place.clone().divide(wide), rot.reached!.from) <= rot.reached!.far);
      nest.inside.draw(mesh, eaten.map(({ hole, ...one }) => ({ ...one, tunnel: hole.tunnel! })), there || undefined);
    }
  }

  /** Where it was cut, each grub gets the tunnel that it will eat. */
  private open(mesh: Mesh, nest: Nest, group: Group): void {
    const wide = mesh.getWorldScale(new Vector3());
    const cuts = sidesOf(mesh, wide, true);
    if (!cuts.length || !nest.holes.length) return;
    const walls = wallsOf(sidesOf(mesh, wide, false));
    nest.holes.forEach((hole, i) => {
      const at = hole.at.clone().multiply(wide);
      hole.tunnel = tunnelTo(at, hole.tip.clone().multiply(wide).sub(at).normalize(), walls, cuts, wide, drawnFrom(`${nameOf(mesh)}/tunnel ${i}`));
    });
    nest.inside = new Tunnels(mesh, cuts, wide, nest.holes.length, group);
  }

  /** They go round slowly on the side they came out of, by the time of who looks on. */
  walk(seconds: number): void {
    this.time += seconds;
    for (const [mesh, { out, grown, drawn }] of this.nests) {
      if (!drawn) continue;
      const box = mesh.geometry.boundingBox!;
      out.forEach((hole, i) => {
        const age = (grown - hole.after) / WALKS;
        const [turn, big] = [hole.way + this.time * 0.4, age < 1 ? Math.min(1, age * 20) : 0];
        const [from, away] = seen(mesh, hole);
        const lie = new Quaternion().setFromUnitVectors(UP, away);
        const off = new Vector3(Math.sin(turn) - Math.sin(hole.way), 0, Math.cos(turn) - Math.cos(hole.way)).multiplyScalar(0.01).applyQuaternion(lie);
        const place = mesh.worldToLocal(from.add(off)).clamp(box.min, box.max).applyMatrix4(mesh.matrixWorld);
        const ahead = new Quaternion().setFromUnitVectors(AHEAD, new Vector3(Math.cos(turn), 0, -Math.sin(turn)));
        drawn.beetles.setMatrixAt(i, new Matrix4().compose(place, lie.multiply(ahead), new Vector3().setScalar(big)));
      });
      drawn.beetles.instanceMatrix.needsUpdate = true;
    }
  }

  stop(): void {
    for (const mesh of this.nests.keys()) this.off(mesh);
  }

  private apart = (mesh: Mesh, a: Vector3, b: Vector3) => mesh.localToWorld(a.clone()).distanceTo(mesh.localToWorld(b.clone()));

  private draw(mesh: Mesh, nest: Nest, all: readonly Ground[], group: Group): void {
    if (!nest.drawn) {
      const many = (shape: BufferGeometry, color: string, roughness: number) =>
        Object.assign(new InstancedMesh(shape, new MeshStandardMaterial({ color, roughness }), MOST), { raycast: () => undefined, frustumCulled: false, count: 0 });
      nest.drawn = { holes: many(new CircleGeometry(0.0016, 14), '#0d0603', 1), dust: many(new ConeGeometry(0.0038, 0.002, 11).translate(0, 0.001, 0), '#a87d4c', 1), beetles: many(beetle(), '#4a3322', 0.55) };
      group.add(...Object.values(nest.drawn));
    }
    const { holes, dust, beetles } = nest.drawn;
    nest.out.forEach((hole, i) => {
      const { way, after } = hole;
      const [place, out] = seen(mesh, hole);
      holes.setMatrixAt(i, new Matrix4().compose(place.clone().addScaledVector(out, 0.0004), new Quaternion().setFromUnitVectors(AHEAD, out), new Vector3(1, 1, 1)));
      // It falls beside the hole, or down onto what is there.
      const flat = out.y > 0.7;
      const beside = place.clone().add(flat ? new Vector3(Math.cos(way), 0, Math.sin(way)).multiplyScalar(0.0065) : out.clone().setY(0).setLength(0.004));
      const under = all.filter(({ turned }) => turned.containsPoint(beside.clone().setY(turned.center.y))).map(({ mesh: { geometry, matrixWorld } }) => geometry.boundingBox!.clone().applyMatrix4(matrixWorld).max.y).filter((high) => high <= beside.y);
      const lies = flat || under.length;
      const big = lies ? Math.cbrt(Math.min(1, (nest.grown - after) / WALKS)) * (0.7 + 0.1 * way) : 0;
      dust.setMatrixAt(i, new Matrix4().compose(flat ? beside : beside.setY(Math.max(...under)), new Quaternion(), new Vector3().setScalar(big)));
    });
    for (const one of [holes, dust, beetles]) (one.count = nest.out.length), (one.instanceMatrix.needsUpdate = true);
    this.walk(0);
  }

  private off(mesh: Mesh): void {
    this.nests.get(mesh)!.inside?.off();
    for (const one of Object.values(this.nests.get(mesh)!.drawn ?? {})) {
      one.removeFromParent();
      one.geometry.dispose();
      (one.material as MeshStandardMaterial).dispose();
      one.dispose();
    }
    this.nests.delete(mesh);
  }
}
