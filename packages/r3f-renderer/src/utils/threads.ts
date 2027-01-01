/**
 * The threads of the fungus that eats wood (docs/proposals/wet.md). They begin where it has taken hold and creep on
 * over whatever that touches, stone as well, as long as it is damp. They bring it into wood that is too dry for it to
 * begin there by itself.
 */
import { Mesh, MeshStandardMaterial, Vector3, type Group, type IUniform } from 'three';
import type { OBB } from 'three/examples/jsm/math/OBB.js';
import { WALLS } from './damp';
import { FLESH } from './seeds';
import { WORN, wornOf } from './worn';
import { drawnFrom, nameOf, spreadAt, type Rots, type Rotting } from './rot';

/** What they can be on. */
export interface Ground {
  mesh: Mesh;
  turned: OBB;
  now: number;
  /** How wet it is, 0 to 1, and how wet its side is next to a pool. */
  water: number;
  damp: number;
  drinks?: { most: number };
  rot?: Rotting & { from: Vector3 };
  rots?: Rots;
  boils?: unknown;
  melts?: { boils?: unknown };
}
/** Where they came onto it, in its own numbers, and how far they have got from there in metres. */
export interface Reach {
  from: Vector3;
  far: number;
}

/** Metres a second at 20 °C. On a dish they go 2.5 to 11 mm in a day, and on wood a little slower is a guess. */
const CREEPS = 0.004 / 86_400;
/** The warmth they begin to grow at, grow best at, and stop at, in °C. */
const WARMTH = [3, 23, 32] as const;
/** They dry out in air that is less damp than this. */
const DAMP = 0.96;
/** No thread of it lives in such heat: a guess. */
const DIES = 60;

export const creepsAt = (degrees: number) => (CREEPS * spreadAt(degrees, WARMTH)) / spreadAt(20, WARMTH);
const carries = ({ boils, melts, rots, now }: Ground) => !boils && !melts?.boils && !rots?.water && now < DIES;
const isDamp = ({ water, damp, drinks }: Ground, humidity: number) => water * (drinks?.most ?? 0) > WALLS || humidity + (1 - humidity) * (water && damp) >= DAMP;

const PLACE = /* glsl */ `${FLESH}
${WORN}
varying float vThreadCut; varying vec3 vThread; uniform vec3 threadWide;`;
const PATTERN = /* glsl */ `
varying vec3 vThread; varying float vThreadCut; uniform vec3 threadFrom; uniform float threadFar; uniform float threadOwn;
// The eight corners round it of its cell, worked out four at a time.
float threadNoise(vec3 p) {
  p += threadOwn;
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec3 a = fract(i * 0.3183099 + 0.1) * 17.0, b = fract((i + 1.0) * 0.3183099 + 0.1) * 17.0;
  vec4 x = vec4(a.x, b.x, a.x, b.x), y = vec4(a.y, a.y, b.y, b.y), xy = x * y, sum = x + y;
  vec4 four = mix(fract(xy * a.z * (sum + a.z)), fract(xy * b.z * (sum + b.z)), f.z);
  vec2 two = mix(four.xz, four.yw, f.x);
  return mix(two.x, two.y, f.y);
}
// Lines away from where they began, in the plane of this side. Twice as many each time it is twice as far, so that they
// fork and lie as close, and they bend as they go. Thin is half of how wide one is, in metres.
vec3 threadBend() {
  return 0.02 * (vec3(threadNoise(vThread * 26.0), threadNoise(vThread * 26.0 + 7.0), threadNoise(vThread * 26.0 + 15.0)) - 0.5)
    + 0.003 * (vec3(threadNoise(vThread * 130.0), threadNoise(vThread * 130.0 + 7.0), threadNoise(vThread * 130.0 + 15.0)) - 0.5);
}
float threadLine(vec3 off, float close, float thin) {
  float far = length(off), at = log2(max(far, 0.002) / close), ring = exp2(floor(at));
  vec3 way = off / max(far, 1e-5);
  float here = mix(threadNoise(way * ring * 1.3 + 3.0), threadNoise(way * ring * 2.6 + 3.0), smoothstep(0.2, 0.8, fract(at))) - 0.5;
  float each = length(fwidth(vThread)); // what the eye can tell apart
  return (1.0 - smoothstep(0.5, 1.0, abs(here) * each / max(fwidth(here), 1e-6) / (thin + 0.5 * each))) * min(1.0, 2.5 * thin / each);
}
`;
const COLOUR = /* glsl */ `
#include <color_fragment>
{
  vec3 off = vThread - threadFrom, side = normalize(cross(dFdx(vThread), dFdy(vThread)));
  float far = length(off);
  if (far > threadFar || vThreadCut > 0.5) discard; // most of a floor has none
  off -= side * dot(off, side);
  // The edge goes on in fans, and no fan is further than they are. Few centimetres deep, or bits of it would lie apart.
  float in_ = threadFar - min(0.3 * threadFar, 0.035) * (1.0 - smoothstep(0.25, 0.75, 0.7 * threadNoise(vThread * 22.0) + 0.3 * threadNoise(vThread * 90.0))) - far;
  if (in_ <= 0.0) discard;
  off += threadBend();
  float wool = smoothstep(0.3, 0.8, 0.5 * threadNoise(vThread * 300.0) + 0.3 * threadNoise(vThread * 110.0) + 0.2 * threadNoise(vThread * 30.0));
  float young = 1.0 - smoothstep(0.0, 0.045, in_);
  float hair = max(0.75 * threadLine(off, 0.004, 0.0006), 0.55 * threadLine(off + 0.01, 0.002, 0.0004));
  // Behind the edge the wool goes and some of the hairs join into cords.
  float here = max(max(0.95 * threadLine(off + 0.004, 0.014, 0.0014) * (1.0 - young), hair * (0.55 + 0.45 * young)), (0.12 + 0.7 * young) * wool);
  diffuseColor.a *= here * smoothstep(0.0, 0.015, in_);
  diffuseColor.rgb *= 1.0 - 0.25 * smoothstep(0.05, 0.3, in_); // old ones go grey
}
`;

/** How they are drawn, by the numbers in `told`. */
export function threadLook(told: Record<string, IUniform>): MeshStandardMaterial {
  const look = new MeshStandardMaterial({ color: '#efece2', roughness: 0.95, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  look.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, told);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PLACE}`).replace('#include <begin_vertex>', '#include <begin_vertex>\nvThread = (position + broke) * threadWide; vThreadCut = flesh; transformed += worn * wornBy;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${PATTERN}`).replace('#include <color_fragment>', COLOUR);
  };
  look.customProgramCacheKey = () => 'threads';
  return look;
}

export class Threads {
  private on = new Map<Mesh, Reach & { drawn?: Mesh<Mesh['geometry'], MeshStandardMaterial>; told: Record<string, IUniform> }>();

  /** How far they have got on it. */
  far(mesh: Mesh): number | undefined {
    return this.on.get(mesh)?.far;
  }

  grow(all: readonly Ground[], touch: readonly { a: Ground; b: Ground }[], time: number, humidity: number, group: Group): void {
    for (const mesh of this.on.keys()) if (!all.some((one) => one.mesh === mesh && carries(one))) this.off(mesh);
    for (const one of all) {
      const reach = this.on.get(one.mesh);
      if (!reach && one.rot?.eaten && carries(one)) this.begin(one.mesh, one.rot.from);
      if (reach && isDamp(one, humidity)) reach.far += creepsAt(one.now) * time;
    }
    if (!this.on.size) return;
    for (const { a, b } of touch) (this.goOn(a, b), this.goOn(b, a));
    for (const [mesh, reach] of this.on) this.draw(mesh, reach, group);
  }

  stop(): void {
    for (const mesh of this.on.keys()) this.off(mesh);
  }

  private begin(mesh: Mesh, from: Vector3): Reach {
    const own = 50 * drawnFrom(`${nameOf(mesh)}/threads`)();
    const reach = { from: from.clone(), far: 0, told: { threadFrom: { value: new Vector3() }, threadWide: { value: new Vector3() }, threadFar: { value: 0 }, threadOwn: { value: own } } };
    this.on.set(mesh, reach);
    return reach;
  }

  /** Onto what it touches, where that is nearest to where they came from. */
  private goOn(here: Ground, there: Ground): void {
    const reach = this.on.get(here.mesh);
    if (!reach || this.on.has(there.mesh) || !carries(there)) return;
    const from = here.mesh.localToWorld(reach.from.clone());
    const place = there.turned.clampPoint(from, new Vector3());
    if (place.distanceTo(from) > reach.far) return;
    const next = this.begin(there.mesh, there.mesh.worldToLocal(place));
    if (there.rots?.eats && !there.rot!.eaten) there.rot!.reached = next;
  }

  /** As a skin of their own over it, for what is under them has its own colours and is drawn with others. */
  private draw(mesh: Mesh, reach: Reach & { drawn?: Mesh; told: Record<string, IUniform> }, group: Group): void {
    const { told } = reach;
    if (!reach.drawn) {
      reach.drawn = Object.assign(new Mesh(mesh.geometry, threadLook({ ...told, wornBy: wornOf(mesh.geometry).wornBy })), { raycast: () => undefined, matrixAutoUpdate: false });
      group.add(reach.drawn);
    }
    reach.drawn.geometry = mesh.geometry;
    reach.drawn.matrix.copy(mesh.matrixWorld);
    mesh.getWorldScale(told.threadWide.value);
    told.threadFrom.value.copy(reach.from).multiply(told.threadWide.value);
    told.threadFar.value = reach.far;
  }

  private off(mesh: Mesh): void {
    const { drawn } = this.on.get(mesh)!;
    drawn?.removeFromParent();
    drawn?.material.dispose();
    this.on.delete(mesh);
  }
}
