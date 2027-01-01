/**
 * What a cut through wood shows of the grubs in it (docs/proposals/wet.md). Each beetle that comes out (beetles.ts) was a
 * grub, and ate one tunnel: along the grain, wider as it grew, and up to the hole at its end. Behind it the tunnel is
 * packed with its pellets. A cut side is drawn with whatever goes through it there, and with a grub if one is just there.
 */
import { BufferGeometry, DataTexture, Float32BufferAttribute, FloatType, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RGBAFormat, SphereGeometry, Triangle, Vector3, Vector4, type Group } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** How long a whole tunnel is, and each straight piece of it. Both are guesses: no figure was found. */
const LONG = 0.2;
const PIECE = 0.008;
/** Half as wide as it is where a grub began, and where the beetle came out. */
const WIDE = [0.00025, 0.0015] as const;
/** It wanders to places so far under the outside, and comes no nearer than half of that until it comes out. */
const UNDER = 0.006;
/** A grown grub is so long. As much behind it is not packed yet. */
const GRUB = 0.011;
/** As many pieces as one thing shows at once. Each dot of a cut looks at all of them. */
const MOST = 96;
/** So much of a grub stands out of the cut. */
const OUT = 0.0012;

/** The ways out of it: where its outside is, by what was not cut. All in metres, along its own sides. */
interface Wall {
  out: Vector3;
  at: number;
}
export interface Tunnel {
  /** From where the grub began to where the beetle came out. */
  path: Vector3[];
  /** Whether a piece comes near a cut. */
  near: boolean[];
}
/** One grub: its tunnel, and how much of it is eaten, 0 to 1. */
export interface Eaten {
  tunnel: Tunnel;
  done: number;
  lives: boolean;
}

/** All its triangles, `cut` or not, in metres along its own sides. */
export function sidesOf({ geometry }: Mesh, wide: Vector3, cut: boolean): Triangle[] {
  const [at, flesh, index] = [geometry.getAttribute('position'), geometry.getAttribute('flesh'), geometry.index];
  const all: Triangle[] = [];
  for (let i = 0; i < (index ?? at).count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index?.getX(i + k) ?? i + k);
    if ((flesh?.getX(a) ?? 0) > 0.5 !== cut) continue;
    const one = new Triangle().setFromAttributeAndIndices(at, a, b, c);
    for (const corner of [one.a, one.b, one.c]) corner.multiply(wide);
    if (one.getArea() > 1e-12) all.push(one);
  }
  return all;
}
export function wallsOf(sides: readonly Triangle[]): Wall[] {
  const walls = new Map<string, Wall>();
  for (const one of sides) {
    const out = one.getNormal(new Vector3());
    const at = out.dot(one.a);
    walls.set([...out.toArray(), at * 100].map((n) => n.toFixed(2)).join(), { out, at });
  }
  return [...walls.values()];
}
const isIn = (walls: readonly Wall[], place: Vector3, under: number) => walls.every(({ out, at }) => out.dot(place) <= at - under);

/** The way that a grub ate to come out there, worked out backwards. */
export function tunnelTo(end: Vector3, out: Vector3, walls: readonly Wall[], cuts: readonly Triangle[], wide: Vector3, draw: () => number): Tunnel {
  const sides = wide.toArray();
  const along = sides.indexOf(Math.max(...sides));
  const grain = new Vector3().setComponent(along, draw() < 0.5 ? 1 : -1);
  const path = [end.clone()];
  const reach = walls.reduce((most, { at }) => Math.max(most, at), 0);
  /** Somewhere in the wood, for it to wander to. */
  const somewhere = () => {
    for (let tries = 0; tries < 40; tries++) {
      const place = new Vector3(draw() - 0.5, draw() - 0.5, draw() - 0.5).multiplyScalar(2 * reach);
      if (isIn(walls, place, UNDER)) return place;
    }
    return end.clone().addScaledVector(out, -UNDER * 2);
  };
  let to = somewhere();
  // Straight in, or near an edge slanting, the more the nearer.
  const inward = to.clone().sub(end).normalize();
  const first = [0, 0.5, 1, 2, 8].map((much) => inward.clone().multiplyScalar(much).sub(out).normalize()).map((way) => end.clone().addScaledVector(way, PIECE)).find((place) => isIn(walls, place, UNDER / 2));
  if (first) path.push(first);
  while (path.length > 1 && path.length <= LONG / PIECE) {
    const from = path[path.length - 1];
    if (draw() < 0.2) to = somewhere();
    const aside = to.clone().sub(from).setComponent(along, 0);
    let next: Vector3 | undefined;
    for (let tries = 0; tries < 12 && !next; tries++) {
      const way = new Vector3(draw() - 0.5, draw() - 0.5, draw() - 0.5).multiplyScalar(0.3 + 0.25 * tries).add(grain).addScaledVector(aside, 0.6 / Math.max(aside.length(), 0.01)).normalize();
      const place = from.clone().addScaledVector(way, PIECE);
      if (isIn(walls, place, UNDER / 2)) next = place;
      else if (tries === 5) grain.negate(); // at the end of the wood it turns back
    }
    if (!next) break;
    path.push(next);
  }
  path.reverse();
  const near = path.slice(1).map((to, i) => cuts.some((cut) => [0, 0.25, 0.5, 0.75, 1].some((k) => distance(cut, path[i].clone().lerp(to, k)) < WIDE[1] + PIECE / 8)));
  return { path, near };
}
const nearest = new Vector3();
const distance = (side: Triangle, to: Vector3) => side.closestPointToPoint(to, nearest).distanceTo(to);

/** Half as wide as it is there, `part` being how far along it that is. */
export const wideAt = (part: number) => WIDE[0] + (WIDE[1] - WIDE[0]) * part;

/** The pieces that a cut shows: both ends, each with half its width, and that of the second under 0 where it is packed. */
export function piecesOf(all: readonly Eaten[], seen: (place: Vector3) => boolean = () => true): [Vector4, Vector4][] {
  const found: [Vector4, Vector4][] = [];
  for (const { tunnel: { path, near }, done } of all) {
    const last = path.length - 1;
    const to = done * last;
    for (let i = 0; i < Math.min(last, to); i++) {
      if (!near[i] || !seen(path[i])) continue;
      const end = Math.min(1, to - i);
      const b = path[i].clone().lerp(path[i + 1], end);
      const packed = to - i - end >= GRUB / PIECE;
      found.push([new Vector4(...path[i].toArray(), wideAt(i / last)), new Vector4(...b.toArray(), wideAt((i + end) / last) * (packed ? -1 : 1))]);
    }
  }
  // The widest, where there are more than can be drawn.
  return found.sort(([, a], [, b]) => Math.abs(b.w) - Math.abs(a.w)).slice(0, MOST);
}

const PLACE = /* glsl */ `varying vec3 vTunnel; uniform vec3 tunnelWide;`;
const HEAD = /* glsl */ `
varying vec3 vTunnel; uniform highp sampler2D tunnelAll; uniform int tunnelMany;
float tunnelDeep = 0.0;
float tunnelDice(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
/** How dark between its pellets, 0 to 1, and which pellet that is. They are half a millimetre wide. */
vec2 tunnelPellet(vec3 p) {
  vec3 q = p / 0.0005, cell = floor(q); vec2 best = vec2(9.0, 0.0);
  for (int i = 0; i < 27; i++) {
    vec3 at = cell + vec3(float(i % 3), float((i / 3) % 3), float(i / 9)) - 1.0;
    float far = distance(q, at + 0.5 + 0.7 * (vec3(tunnelDice(at), tunnelDice(at + 31.0), tunnelDice(at + 57.0)) - 0.5));
    if (far < best.x) best = vec2(far, tunnelDice(at + 91.0));
  }
  return vec2(smoothstep(0.35, 0.75, best.x), best.y);
}`;
const COLOUR = /* glsl */ `
#include <color_fragment>
{
  float best = 1.0, wide = 1.0; bool packed = false;
  for (int i = 0; i < ${MOST}; i++) {
    if (i >= tunnelMany) break;
    vec4 one = texelFetch(tunnelAll, ivec2(0, i), 0), two = texelFetch(tunnelAll, ivec2(1, i), 0);
    vec3 a = one.xyz, along = two.xyz - a;
    float k = clamp(dot(vTunnel - a, along) / max(dot(along, along), 1e-12), 0.0, 1.0);
    float half1 = mix(one.w, abs(two.w), k), far = distance(vTunnel, a + along * k) / half1;
    if (far < best) { best = far; wide = half1; packed = two.w < 0.0; }
  }
  if (best >= 1.0) discard;
  tunnelDeep = wide * sqrt(1.0 - best * best) * (packed ? 0.25 : 1.0);
  // From so far off that a pellet is smaller than a dot on the screen, all are one colour.
  float seen = 1.0 - smoothstep(0.0002, 0.0005, length(fwidth(vTunnel)));
  vec2 pellet = packed ? mix(vec2(0.3, 0.5), tunnelPellet(vTunnel), seen) : vec2(0.0);
  diffuseColor.rgb = packed ? vec3(0.41, 0.26, 0.125) * (0.75 + 0.5 * pellet.y) * (1.0 - 0.75 * pellet.x) : vec3(0.07, 0.035, 0.018) * (0.5 + 0.9 * best);
  diffuseColor.rgb *= 1.0 - 0.55 * smoothstep(0.8, 1.0, best);
}`;
const BUMPS = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx);
  float det = dot(dx, r1);
  normal = normalize(abs(det) * normal - 0.5 * sign(det) * (dFdx(tunnelDeep) * r1 + dFdy(tunnelDeep) * r2));
}`;

function look(told: Record<string, { value: unknown }>): MeshStandardMaterial {
  const made = new MeshStandardMaterial({ roughness: 1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  made.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, told);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PLACE}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvTunnel = position * tunnelWide;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}`).replace('#include <color_fragment>', COLOUR).replace('#include <normal_fragment_maps>', BUMPS);
  };
  made.customProgramCacheKey = () => 'tunnels';
  return made;
}

/** A grown grub that looks along z, its middle at 0: cream, in rings, hooked, with a brown head. */
function grub(): BufferGeometry {
  const rings = Array.from({ length: 9 }, (_, i) => {
    const [k, big] = [i / 8 - 0.5, 1 + 0.18 * Math.sin(i * 0.4)];
    const ring = new SphereGeometry(0.0011 * big, 12, 8).scale(1, 1, 0.85).translate(0, 0.0016 * (0.25 - 4 * k * k * 0.25) - 0.0003, k * 0.0084);
    return tint(ring, [0.68, 0.54, 0.33]);
  });
  return mergeGeometries([...rings, tint(new SphereGeometry(0.0007, 10, 8).translate(0, -0.0005, 0.0051), [0.3, 0.12, 0.04])])!;
}
const tint = (shape: BufferGeometry, colour: number[]) => shape.setAttribute('color', new Float32BufferAttribute(Array.from({ length: shape.getAttribute('position').count }, () => colour).flat(), 3));
const AHEAD = new Vector3(0, 0, 1);

/** Where a grub is seen, its middle and the way it looks, where the cut has it open. It is never drawn in the air. */
export function grubAt({ tunnel: { path }, done, lives }: Eaten, cuts: readonly Triangle[]): { at: Vector3; way: Vector3; big: number } | undefined {
  const last = path.length - 1;
  const big = wideAt(done) / WIDE[1];
  const middle = done * last - (GRUB * big) / 2 / PIECE;
  if (!lives || done >= 1 || middle < 0 || last < 1) return undefined;
  const i = Math.min(Math.floor(middle), last - 1);
  const at = path[i].clone().lerp(path[i + 1], middle - i);
  const way = path[i + 1].clone().sub(path[i]).normalize();
  for (const cut of cuts) {
    const out = cut.getNormal(new Vector3());
    const reach = (Math.abs(out.dot(way)) * GRUB * big) / 2 + wideAt(done) * Math.sqrt(Math.max(0, 1 - out.dot(way) ** 2));
    const high = out.dot(at) - out.dot(cut.a);
    if (Math.abs(high) >= reach || !cut.containsPoint(at.clone().addScaledVector(out, -high))) continue;
    return { at: at.addScaledVector(out, Math.min(0, OUT - high - reach)), way, big };
  }
  return undefined;
}

export class Tunnels {
  /** Two dots for each piece, as a picture: some phones have no room for so many numbers by themselves. */
  private told = { tunnelWide: { value: new Vector3() }, tunnelMany: { value: 0 }, tunnelAll: { value: new DataTexture(new Float32Array(MOST * 8), 2, MOST, RGBAFormat, FloatType) } };
  private face: Mesh<BufferGeometry, MeshStandardMaterial>;
  private grubs: InstancedMesh<BufferGeometry, MeshStandardMaterial>;

  constructor(private cuts: readonly Triangle[], wide: Vector3, many: number, group: Group) {
    const corners = cuts.flatMap(({ a, b, c }) => [a, b, c].map((one) => one.clone().divide(wide)));
    const face = new BufferGeometry().setFromPoints(corners);
    const outs = cuts.flatMap((cut) => Array(3).fill(cut.getNormal(new Vector3()).multiply(wide).normalize().toArray()).flat()); // the matrix divides by it twice
    face.setAttribute('normal', new Float32BufferAttribute(outs, 3));
    this.told.tunnelWide.value.copy(wide);
    this.face = Object.assign(new Mesh(face, look(this.told)), { raycast: () => undefined, matrixAutoUpdate: false });
    this.grubs = Object.assign(new InstancedMesh(grub(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }), many), { raycast: () => undefined, frustumCulled: false, count: 0, matrixAutoUpdate: false });
    group.add(this.face, this.grubs);
  }

  draw(mesh: Mesh, all: readonly Eaten[], seen?: (place: Vector3) => boolean): void {
    const pieces = piecesOf(all, seen);
    const picture = this.told.tunnelAll.value;
    picture.image.data!.set(pieces.flatMap(([a, b]) => [...a.toArray(), ...b.toArray()]));
    picture.needsUpdate = true;
    this.told.tunnelMany.value = pieces.length;
    this.face.visible = pieces.length > 0;
    const there = all.map((one) => grubAt(one, this.cuts)).filter((one) => one && (!seen || seen(one.at)));
    const turned = mesh.getWorldQuaternion(new Quaternion());
    there.forEach((one, i) => {
      const place = mesh.localToWorld(one!.at.divide(this.told.tunnelWide.value));
      this.grubs.setMatrixAt(i, new Matrix4().compose(place, turned.clone().multiply(new Quaternion().setFromUnitVectors(AHEAD, one!.way)), new Vector3().setScalar(one!.big)));
    });
    this.grubs.count = there.length;
    this.grubs.instanceMatrix.needsUpdate = true;
    this.face.matrix.copy(mesh.matrixWorld);
  }

  off(): void {
    for (const one of [this.face, this.grubs]) (one.removeFromParent(), one.geometry.dispose(), one.material.dispose());
    this.grubs.dispose();
    this.told.tunnelAll.value.dispose();
  }
}
