/** A cut through old wood shows what grubs ate there, as much of it as the wood has lost to them. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial, Scene, Triangle, Vector3, type Vector4 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { HoloCutGeometry } from '../utils/cutShape';
import { airOf, Heat, warmthOf } from '../utils/heat';
import { getGeometry } from '../utils/materialUtils';
import { bodyOf } from '../utils/sceneBodies';
import { drawnFrom, showsRot } from '../utils/rot';
import { threadLook } from '../utils/threads';
import { grubAt, piecesOf, tunnelTo, wallsOf, type Eaten, type Tunnel } from '../utils/tunnels';

interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const DAY = 86_400;
const text = readFileSync(new URL('../../../../examples/damp/inside.holo', import.meta.url), 'utf8');

function beam(...words: [string, string][]) {
  const nodes = all(new SceneIRCompiler().compileComposition(parseHolo(words.reduce((now, [from, to]) => (expect(now).toContain(from), now.replace(from, to)), text)).ast!) as unknown as Node);
  const { props } = nodes.find(({ id }) => id === 'Beam')!;
  const mesh = new Mesh(props.cut ? new HoloCutGeometry(...((getGeometry(props.hsType, props.size, props) as any).props.args as [string])) : new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial());
  mesh.scale.fromArray(props.scale);
  mesh.position.fromArray(props.position);
  mesh.userData = { nodeId: 'Beam', body: bodyOf(props), warmth: warmthOf(props) };
  const [root, heat] = [new Scene().add(mesh), new Heat()];
  const on = (days: number, air = {}) => { for (let day = 0; day < days; day += 2) heat.update(root, 0.1, { ...airOf({ temperature: 22, humidity: 90 }), clock: DAY / 0.05, ...air }); };
  const face = () => heat.group.children.find((one) => (one as any).material?.customProgramCacheKey?.() === 'tunnels') as Mesh | undefined;
  const grubs = () => heat.group.children.find((one) => (one as InstancedMesh).isInstancedMesh && (one as any).material.vertexColors) as InstancedMesh | undefined;
  return { mesh, heat, on, face, grubs };
}

/** A block of 20 by 10 by 10 cm with a flat cut through all of it, `high` over its middle and looking along x or y. */
const WIDE = new Vector3(0.2, 0.1, 0.1);
const square = (way: 0 | 1 | 2, at: number, turned = 1): Triangle[] => {
  const [u, v] = [0, 1, 2].filter((i) => i !== way);
  const corner = (a: number, b: number) => new Vector3().setComponent(way, at).setComponent(u, (a * WIDE.getComponent(u)) / 2).setComponent(v, (b * WIDE.getComponent(v)) / 2);
  const four = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  const made = [new Triangle(four[0], four[1], four[2]), new Triangle(four[0], four[2], four[3])];
  return Math.sign(made[0].getNormal(new Vector3()).getComponent(way)) === turned ? made : made.map(({ a, b, c }) => new Triangle(a, c, b));
};
const WALLS = wallsOf(([0, 1, 2] as const).flatMap((way) => [-1, 1].flatMap((side) => square(way, (side * WIDE.getComponent(way)) / 2, side))));
function grubsIn(name: string, many: number, cuts: Triangle[]): Tunnel[] {
  return Array.from({ length: many }, (_, i) => {
    const draw = drawnFrom(`${name} ${i}`);
    const side = i % 2 ? 1 : -1;
    return tunnelTo(new Vector3((draw() - 0.5) * 0.2, side * 0.05, (draw() - 0.5) * 0.1), new Vector3(0, side, 0), WALLS, cuts, WIDE, draw);
  });
}
const whole = (tunnel: Tunnel): Eaten => ({ tunnel, done: 1, lives: false });
/** As the surface works it out. */
const open = (pieces: [Vector4, Vector4][], x: number, y: number, z: number) =>
  pieces.some(([a, b]) => {
    const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
    const k = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / Math.max(dx * dx + dy * dy + dz * dz, 1e-12)));
    return Math.hypot(x - a.x - dx * k, y - a.y - dy * k, z - a.z - dz * k) < a.w + (Math.abs(b.w) - a.w) * k;
  });

it.each([['across', 0], ['along', 1]] as const)('a cut %s shows as great a share of it eaten as of the whole block is', (_, way) => {
  // Delesse's rule of 1847, by which the metal in a stone is measured. 30 cuts, evenly through the block.
  const [high, CUTS] = [WIDE.getComponent(way), 30];
  const [u, v] = [0, 1, 2].filter((i) => i !== way);
  let [dots, hits, eaten] = [0, 0, 0];
  for (let n = 0; n < CUTS; n++) {
    const at = ((n + 0.5) / CUTS - 0.5) * high;
    const all = grubsIn('Block', 20, square(way, at));
    // Cones, one after the other. Where they bend they cover each other a little.
    if (!n) for (const { path } of all) path.slice(1).forEach((to, i) => { const [a, b] = [i, i + 1].map((k) => 0.25 + (1.25 * k) / (path.length - 1)); eaten += (Math.PI / 3) * (a * a + a * b + b * b) * 1e-6 * to.distanceTo(path[i]); });
    const pieces = piecesOf(all.map(whole));
    const place = [0, 0, 0];
    place[way] = at;
    for (place[u] = -WIDE.getComponent(u) / 2; place[u] < WIDE.getComponent(u) / 2; place[u] += 0.0005)
      for (place[v] = -WIDE.getComponent(v) / 2; place[v] < WIDE.getComponent(v) / 2; place[v] += 0.0005) (dots++, (hits += +open(pieces, place[0], place[1], place[2])));
  }
  const share = eaten / (WIDE.x * WIDE.y * WIDE.z);
  expect(share).toBeGreaterThan(0.003);
  expect(Math.abs(hits / dots / share - 1)).toBeLessThan(0.08);
});

it('a tunnel goes along the grain, unbroken, stays in the wood and ends at the hole', () => {
  let [along, all] = [0, 0];
  for (const { path } of grubsIn('Beam', 60, [])) {
    expect(path.length).toBeGreaterThan(20);
    expect(Math.abs(path[path.length - 1].y)).toBeCloseTo(0.05, 9);
    path.slice(1).forEach((to, i) => {
      expect(to.distanceTo(path[i])).toBeCloseTo(0.008, 6);
      for (const [k, side] of ['x', 'y', 'z'].entries()) expect(Math.abs(path[i][side as 'x'])).toBeLessThan(WIDE.getComponent(k) / 2 - 0.0029);
      along += Math.abs(to.x - path[i].x);
      all += 0.008;
    });
  }
  expect(along / all).toBeGreaterThan(0.7);
});
it('it is half a millimetre wide where the grub began and three where it came out, and packed but for the last of it', () => {
  const tunnel: Tunnel = { path: Array.from({ length: 11 }, (_, i) => new Vector3(i * 0.008, 0, 0)), near: Array(10).fill(true) };
  const pieces = piecesOf([whole(tunnel)]).sort(([a], [b]) => a.x - b.x);
  expect([pieces[0][0].w, pieces[9][1].w]).toEqual([0.00025, 0.0015]);
  expect(pieces.map(([, b]) => b.w < 0)).toEqual([...Array(8).fill(true), false, false]);
  const half = piecesOf([{ tunnel, done: 0.45, lives: true }]).sort(([a], [b]) => a.x - b.x);
  expect(half).toHaveLength(5);
  expect(half[4][1].x).toBeCloseTo(0.036, 9);
  expect(Math.abs(half[4][1].w)).toBeCloseTo(0.0008125, 9);
});
it('of more than can be drawn it leaves the narrowest', () => {
  const tunnel: Tunnel = { path: Array.from({ length: 201 }, (_, i) => new Vector3(i * 0.008, 0, 0)), near: Array(200).fill(true) };
  const pieces = piecesOf([whole(tunnel)]);
  expect(pieces).toHaveLength(96);
  expect(Math.min(...pieces.map(([a]) => a.x))).toBeCloseTo(104 * 0.008, 6);
});

it('a grub is at the end of its tunnel, no more than a little out of the cut, and never in the air', () => {
  let seen = 0;
  for (let i = 0; i < 400; i++) {
    const cuts = square(i % 2 ? 0 : 1, ((i % 20) / 20 - 0.5) * 0.08);
    const out = cuts[0].getNormal(new Vector3());
    const [tunnel] = grubsIn(`Grub ${i}`, 1, cuts);
    const one = grubAt({ tunnel, done: 0.1 + (0.85 * (i % 37)) / 37, lives: true }, cuts);
    if (!one) continue;
    seen++;
    const reach = (Math.abs(out.dot(one.way)) * 0.011 * one.big) / 2 + 0.0015 * one.big * Math.sqrt(1 - out.dot(one.way) ** 2);
    const high = out.dot(one.at) - out.dot(cuts[0].a);
    expect(high + reach).toBeLessThan(0.0012 + 1e-9);
    expect(high + reach).toBeGreaterThan(0);
  }
  expect(seen).toBeGreaterThan(8);
});
it('none is there once the beetle is out, or it is dead, or has hardly begun', () => {
  const tunnel: Tunnel = { path: Array.from({ length: 26 }, (_, i) => new Vector3(i * 0.008 - 0.1, 0, 0)), near: Array(25).fill(true) };
  const cuts = square(1, 0);
  expect(grubAt({ tunnel, done: 0.5, lives: true }, cuts)!.at.x).toBeCloseTo(-0.1 + 0.1 - (0.011 * (0.875 / 1.5)) / 2, 4);
  for (const one of [{ done: 1, lives: true }, { done: 0.5, lives: false }, { done: 0.001, lives: true }]) expect(grubAt({ tunnel, ...one }, cuts)).toBeUndefined();
});

/** How many pieces its surface is told of. */
const many = (face?: Mesh) => {
  const shader = { uniforms: {} as Record<string, { value: number }>, vertexShader: '', fragmentShader: '' };
  (face?.material as any)?.onBeforeCompile(shader);
  return shader.uniforms.tunnelMany?.value ?? 0;
};
it('the beam shows more of them year by year, and none of its beetles comes out of a cut side', () => {
  const { mesh, heat, on, face, grubs } = beam();
  on(120);
  const first = many(face());
  let most = 0;
  for (let i = 0; i < 20; i++) (on(60), (most = Math.max(most, grubs()!.count)));
  expect(first).toBeLessThan(25);
  expect(many(face())).toBeGreaterThan(50);
  expect(most).toBeGreaterThan(0);
  on(3000);
  expect(grubs()!.count).toBe(0);
  const holes = heat.group.children.filter((one) => (one as InstancedMesh).isInstancedMesh && !(one as any).material.vertexColors)[0] as InstancedMesh;
  expect(holes.count).toBe(heat.cameOut(mesh));
  const [at, place] = [new Matrix4(), new Vector3()];
  for (let i = 0; i < holes.count; i++) {
    holes.getMatrixAt(i, at);
    place.setFromMatrixPosition(at).sub(mesh.position);
    // On one of its four outer sides, top or ends, and there where the piece was not taken out. Where a corner has crumbled they are as much further in.
    expect(Math.max(Math.abs(place.x) - 0.1, Math.abs(place.y) - 0.045, Math.abs(place.z) - 0.05)).toBeGreaterThan(-0.008);
    expect(place.x > -0.01 && place.y > 0 && place.z > 0).toBe(false);
  }
});
it('without a cut nothing is shown, and as many come out', () => {
  const { heat, mesh, on, face } = beam(['    cut { geometry: "box" scale: [0.12, 0.06, 0.06] position: [0.05, 0.03, 0.03] }\n', '']);
  on(1500);
  expect(face()).toBeUndefined();
  expect(heat.cameOut(mesh)).toBeGreaterThan(15);
});
it('dry wood that was cut shows none', () => {
  const { on, face } = beam([' wet: true', '']);
  on(1500, { humidity: 50 });
  expect(face()).toBeUndefined();
});
it('heat kills them, and what they had eaten stays as it was', () => {
  const { on, face, grubs } = beam();
  on(600);
  const before = many(face());
  on(4, { temperature: 300 });
  const after = many(face());
  expect(Math.abs(after - before)).toBeLessThan(3);
  on(1200);
  expect(many(face())).toBe(after);
  expect(grubs()!.count).toBe(0);
});
it('they are only as far in as the fungus has come, and go when the beam does', () => {
  const { mesh, heat, on, face } = beam();
  on(900);
  const all = many(face());
  // As if it had come over from something else, and had got 9.5 cm in from one end: the cut begins at 9.
  (heat as any).things.get(mesh).rot.reached = { from: new Vector3(-0.5, 0, 0), far: 0.095 };
  on(2);
  expect(many(face())).toBeGreaterThan(0);
  expect(many(face())).toBeLessThan(all / 2);
  const group = heat.group.children.length;
  mesh.removeFromParent();
  on(2);
  expect(face()).toBeUndefined();
  expect(heat.group.children.length).toBeLessThan(group - 1);
});
it('what was inside has no mould and no threads on it', () => {
  const told = (look: any) => {
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' };
    look.onBeforeCompile(shader);
    return shader.vertexShader + shader.fragmentShader;
  };
  const wood = new MeshPhysicalMaterial();
  showsRot(wood, { from: new Vector3(), wide: new Vector3(1, 1, 1), mould: 6, pattern: 1 }, 0.1);
  expect(told(wood)).toContain('return vFlesh > 0.5 ? 0.0 : 0.85');
  expect(told(threadLook({}))).toContain('vThreadCut > 0.5) discard');
  expect(told(threadLook({}))).toContain('vThreadCut = flesh');
});
