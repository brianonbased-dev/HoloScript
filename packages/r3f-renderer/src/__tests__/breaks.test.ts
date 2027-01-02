/** Wood that rot has eaten breaks where it bears more than is left of its strength, and its parts come down. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, Scene, Vector3, type BufferGeometry } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bearsAt, bentMost, breaks, leftOf, snap } from '../utils/breaks';
import { Falling } from '../utils/falling';
import { airOf, Heat, warmthOf } from '../utils/heat';
import { bodyOf, volumeOf } from '../utils/sceneBodies';
import { nowAt, plainOf, wears, wornOf } from '../utils/worn';

interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const text = readFileSync(new URL('../../../../examples/damp/rotten-beam.holo', import.meta.url), 'utf8');

/** The example, or that with some words changed. */
function yard(...words: [string, string][]) {
  const nodes = all(new SceneIRCompiler().compileComposition(parseHolo(words.reduce((now, [from, to]) => (expect(now).toContain(from), now.replace(from, to)), text)).ast!) as unknown as Node);
  const root = new Scene();
  const meshes = new Map<string, Mesh<BufferGeometry, MeshPhysicalMaterial>>();
  for (const { id, props } of nodes) {
    if (!props.size && !props.scale || !props.hsType) continue;
    const mesh = new Mesh<BufferGeometry, MeshPhysicalMaterial>(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial());
    mesh.scale.fromArray(props.scale ?? props.size);
    mesh.position.fromArray(props.position);
    mesh.userData = { nodeId: id, body: bodyOf(props), warmth: warmthOf(props) };
    root.add(new Group().add(mesh));
    meshes.set(id!, mesh);
  }
  const [heat, falling] = [new Heat(), new Falling()];
  const of = (name: string) => meshes.get(name)!;
  const broke = (name = 'Wet beam') => wornOf(of(name).geometry).broke;
  const on = (seconds: number, clock = 260_000) => { for (let t = 0; t < seconds; t += 0.05) { root.updateMatrixWorld(true); falling.update(root, 0.05); heat.update(root, 0.05, { ...airOf({ temperature: 22, humidity: 90 }), clock }); } };
  /** Until it breaks. It gives back how much had been eaten. */
  const until = (name = 'Wet beam', most = 120) => { for (let t = 0; t < most && !broke(name); t += 0.25) on(0.25); return broke(name) ? heat.eaten(of(name))! : undefined; };
  const high = (name: string) => of(name).getWorldPosition(new Vector3()).y;
  return { root, names: [...meshes.keys()], of, heat, falling, on, until, broke, high };
}

it('where a beam is bent most, by the sums in any textbook', () => {
  const g = 9.81;
  // Under its own weight, on its two ends: weight times length by 8. With all of a load in the middle: by 4.
  const own = bentMost([{ from: -1, to: 1, kilos: 10 }], [[-1.1, -1], [1, 1.1]]);
  expect(own.bent).toBeCloseTo((10 * g * 2) / 8, 1);
  expect(own.at).toBeCloseTo(0, 6);
  expect(bentMost([{ from: -0.001, to: 0.001, kilos: 40 }], [[-1, -1], [1, 1]]).bent).toBeCloseTo((40 * g * 2) / 4, 0);
  // Held at one end, over the edge: weight times half of how long it stands out.
  const out = bentMost([{ from: -1, to: 1, kilos: 10 }], [[-1, 0]]);
  expect(out.bent).toBeCloseTo(5 * g * 0.5, 2);
  expect(out.at).toBe(0);
  // Standing out past both its stands it is bent less between them.
  const both = bentMost([{ from: -1, to: 1, kilos: 10 }], [[-0.5, -0.5], [0.5, 0.5]]);
  expect(both.bent).toBeCloseTo(2.5 * g * 0.25, 2);
  // All along on the ground it is not bent, and neither is what stands on nothing.
  expect(bentMost([{ from: -1, to: 1, kilos: 10 }], [[-1, 1]]).bent).toBe(0);
  expect(bentMost([{ from: -1, to: 1, kilos: 10 }], []).bent).toBe(0);
  // A third stand in the middle takes most of it.
  expect(bentMost([{ from: -1, to: 1, kilos: 10 }], [[-1, -1], [0, 0], [1, 1]]).bent).toBeCloseTo((5 * g * 1) / 8, 1);
});
it('how much weaker it is stays by what was measured', () => {
  // 1 to 18 % of the weight took 5 to 70 % of the strength, and 5 % took 30.
  expect(1 - leftOf(0.01)).toBeCloseTo(0.065, 2);
  expect(1 - leftOf(0.18)).toBeCloseTo(0.7, 1);
  expect(1 - leftOf(0.05)).toBeCloseTo(0.3, 1);
  expect([bearsAt(0, 0.05), bearsAt(0, 0.12), bearsAt(0, 0.23), bearsAt(0, 0.68)]).toEqual([107e6, 107e6, 49e6, 49e6]);
  expect(bearsAt(0, 0.18)).toBeCloseTo(76e6, -7);
});
it('the wet beam breaks when it is as weak as the sum on paper says, and the dry one holds', () => {
  const { until, broke, on, of, heat, falling } = yard();
  const eaten = until()!;
  // 1.8 m between the posts. The stone lies 1 m from one and 0.8 m from the other, 25 cm wide.
  const [stone, beam, long] = [39 * 9.81, 12 * (1 - eaten) * 9.81, 1.8];
  const a = long / 2 + 0.1;
  const holds = (stone * (long - a)) / long;
  const under = (stone * 0.25) / 8;
  // About where the stone lies: what the post holds up there, less what of the stone lies on that side of it.
  const bent = holds * a - under + ((beam / 2) * a * (long - a)) / 2;
  const bears = bent / ((0.1 * 0.08 ** 2) / 6);
  // Wood in air of 90 % holds 20.5 % of water by any handbook, and what it was soaked with comes on top.
  const water = 0.205 + heat.wet(of('Wet beam'))! * 0.68;
  const sound = water >= 0.23 ? 49e6 : 107e6 - ((water - 0.12) / 0.11) * 58e6;
  const paper = Math.log(sound / bears) / 6.7;
  expect(paper).toBeGreaterThan(0.45);
  expect(Math.abs(eaten - paper)).toBeLessThan(0.02);
  on(20);
  expect(broke('Dry beam')).toBeUndefined();
  expect(falling.falling).toHaveLength(4);
  expect(of('Dry beam').geometry.getAttribute('broke')).toBeUndefined();
});
it('its broken ends come down to the floor, its outer ends stay on the posts, and the stone falls', () => {
  const { until, on, of, high } = yard();
  until();
  const before = high('Stone');
  on(3);
  const beam = of('Wet beam');
  const at = beam.geometry.getAttribute('position');
  const places = Array.from({ length: at.count }, (_, i) => beam.localToWorld(new Vector3().fromBufferAttribute(at, i)));
  const low = Math.min(...places.map(({ y }) => y));
  expect(low).toBeGreaterThan(-0.003);
  expect(low).toBeLessThan(0.02);
  // Neither part lies lower than the edge of its post, there.
  for (const out of [-1, 1]) {
    const over = places.filter(({ x }) => Math.abs(x * out - 0.9) < 0.03).map(({ y }) => y);
    expect(Math.min(...over)).toBeGreaterThan(0.37);
    expect(Math.min(...over)).toBeLessThan(0.43);
  }
  expect(high('Stone')).toBeLessThan(before - 0.15);
  expect(high('Stone')).toBeGreaterThan(0.09);
  expect(high('Other stone')).toBeCloseTo(0.58, 2);
  // Then all lies still.
  const [still, times] = [high('Stone'), wornOf(beam.geometry).broke!.times];
  on(1);
  expect(wornOf(beam.geometry).broke!.times).toBe(times);
  expect(high('Stone')).toBeCloseTo(still, 2);
});
it('where it has broken no light gets in, it is as big as before, and its two ends fit', () => {
  for (const where of [0, -0.317, 0.0634])
   for (const crumbled of [false, true])
    for (const [shape, wide] of [[new BoxGeometry(1, 1, 1), new Vector3(2, 0.08, 0.1)], [new CylinderGeometry(0.05, 0.05, 1, 32).rotateZ(Math.PI / 2), new Vector3(2, 1, 1)]] as [BufferGeometry, Vector3][]) {
      if (crumbled) { wears(shape, wide); wornOf(shape).wornBy.value = 1; }
      const size = volumeOf(new Mesh(shape));
      const turn = { far: 0.9, deep: 0.3 };
      snap(shape, wide, { long: 0, up: 1, down: -1, at: where, turns: [{ edge: -0.9, out: -1, ...turn, far: 1 }, { edge: 0.9, out: 1, ...turn, far: 0.8 }] });
      const [at, index] = [shape.getAttribute('position'), shape.index!];
      expect(volumeOf(new Mesh(shape)) / size).toBeCloseTo(1, 4);
      const flesh = shape.getAttribute('flesh');
      const ends = Array.from({ length: at.count }, (_, i) => i).filter((i) => flesh.getX(i) > 1).map((i) => at.getX(i) * wide.x - where);
      const worn = shape.getAttribute('worn');
      // No bit of a broken end is turned over by what has crumbled there: it would not be seen.
      let over = 0;
      for (let i = 0; i < index.count; i += 3) {
        const three = [0, 1, 2].map((k) => index.getX(i + k));
        if (three.some((n) => flesh.getX(n) < 1)) continue;
        const [a, b, c] = three.map((n) => new Vector3().fromBufferAttribute(at, n).add(new Vector3().fromBufferAttribute(worn, n)).multiply(wide));
        over += +(b.sub(a).cross(c.sub(a)).x * Math.sign(shape.getAttribute('normal').getX(three[0])) < -1e-9);
      }
      expect(over, `${where} ${crumbled} ${shape.type}`).toBe(0);
      // Ragged, by centimetres.
      expect(Math.max(...ends) - Math.min(...ends)).toBeGreaterThan(0.01);
      expect(Math.max(...ends.map(Math.abs))).toBeLessThan(0.02);
      // Each part is closed by itself: each edge lies between two sides that go round it opposite ways. Which part a side is of, one sees by how it turns.
      const places = (gone: BufferGeometry) => Array.from({ length: at.count }, (_, n) => new Vector3().fromBufferAttribute(gone.getAttribute('position'), n).add(new Vector3().fromBufferAttribute(worn, n)).multiply(wide));
      const before = places(shape);
      for (let n = 0; n < 100; n++) wornOf(shape).broke!.move(0.02);
      const after = places(shape);
      const edges = new Map<string, number>();
      for (let i = 0; i < index.count; i += 3) {
        const three = [0, 1, 2].map((k) => index.getX(i + k));
        const turned = three.map((n, k) => { const [p, q] = [before, after].map((all) => all[three[(k + 1) % 3]].clone().sub(all[n])); return p.x * q.y - p.y * q.x; }).reduce((most, one) => (Math.abs(one) > Math.abs(most) ? one : most));
        const name = (n: number) => `${Math.sign(turned)}:${before[n].toArray().map((l) => Math.round(l * 1e5)).join()}`;
        three.forEach((n, k) => { const [a, b] = [name(n), name(three[(k + 1) % 3])]; if (a !== b) { edges.set(`${a}/${b}`, (edges.get(`${a}/${b}`) ?? 0) + 1); edges.set(`${b}/${a}`, (edges.get(`${b}/${a}`) ?? 0) - 1); } });
      }
      expect([...edges.values()].filter((many) => many).length, `${where} ${crumbled} ${shape.type}`).toBe(0);
    }
});
it('what was in or on the wood goes along with it', () => {
  const shape = new BoxGeometry(1, 1, 1);
  const wide = new Vector3(2, 0.1, 0.1);
  snap(shape, wide, { long: 0, up: 1, down: -1, at: 0, turns: [{ edge: -0.9, out: -1, far: 0.9, deep: 0.3 }, { edge: 0.9, out: 1, far: 0.9, deep: 0.3 }] });
  for (let i = 0; i < 100; i++) wornOf(shape).broke!.move(0.02);
  expect(nowAt(shape, new Vector3(-0.02, -0.5, 0)).multiply(wide).y).toBeCloseTo(-0.05 - 0.3 * (0.86 / 0.9), 1);
  // As long as it was: each part only turned.
  const [a, b] = [new Vector3(-0.4, 0.5, 0), new Vector3(-0.1, 0.5, 0.3)].map((p) => nowAt(shape, p).multiply(wide));
  expect(a.distanceTo(b)).toBeCloseTo(Math.hypot(0.6, 0.03), 6);
  // And every dot of it knows where on the whole beam it was.
  const [at, broke] = [shape.getAttribute('position'), shape.getAttribute('broke')];
  const first = new Vector3().fromBufferAttribute(at, 0).add(new Vector3().fromBufferAttribute(broke, 0));
  expect(first.toArray().every((n) => Math.abs(Math.abs(n) - 0.5) < 1e-5)).toBe(true);
  expect(Math.abs(at.getY(0) - first.y)).toBeGreaterThan(0);
});
it('the two parts are never in each other', () => {
  const shape = new BoxGeometry(1, 1, 1);
  const wide = new Vector3(1, 0.1, 0.1);
  snap(shape, wide, { long: 0, up: 1, down: -1, at: 0, turns: [{ edge: -0.4, out: -1, far: 0.4, deep: 0.25 }, { edge: 0.4, out: 1, far: 0.4, deep: 0.25 }] });
  for (let i = 0; i < 100; i++) {
    wornOf(shape).broke!.move(0.01);
    const ends = (plainOf(shape).userData.parts as number[][]).map((part) => part.filter((_, k) => k % 3 === 0));
    expect(Math.max(...ends[0])).toBeLessThan(Math.min(...ends[1]) + 1e-6);
  }
});
it('one that stands out past its post breaks off there, and its far end goes down', () => {
  const { root, of } = yard();
  const beam = of('Wet beam');
  const post = new Mesh(new BoxGeometry(1, 1, 1));
  post.scale.set(1, 0.4, 0.2);
  post.position.set(-0.5, 0.2, 0.35);
  root.add(post);
  root.updateMatrixWorld(true);
  beam.userData.bears = 1e5;
  breaks([{ mesh: beam, falls: true, mass: 12 }, { mesh: post, falls: false, mass: 1 }, { mesh: of('Floor'), falls: false, mass: 1 }], null);
  const { broke } = wornOf(beam.geometry);
  expect(broke).toBeDefined();
  for (let i = 0; i < 100; i++) broke!.move(0.02);
  const low = (x: number) => beam.localToWorld(nowAt(beam.geometry, new Vector3(x, -0.5, 0))).y;
  expect(low(0.499)).toBeCloseTo(0, 2);
  expect(low(-0.5)).toBeCloseTo(0.4, 6);
  expect(low(-0.02)).toBeCloseTo(0.4, 6);
});
it('nothing else breaks: on the ground, held in place by the scene, sound where it is bent, or standing up', () => {
  const ask = (change: (one: ReturnType<typeof yard>) => void, falls = true) => {
    const one = yard();
    one.of('Wet beam').userData.bears = 1e5;
    change(one);
    one.root.updateMatrixWorld(true);
    breaks(['Wet beam', 'Stone', 'Wet post 1', 'Wet post 2', 'Floor'].map((name) => (expect(one.of(name), name).toBeDefined(), name)).map((name) => ({ mesh: one.of(name), falls: name === 'Stone' || (name === 'Wet beam' && falls), mass: name === 'Stone' ? 39 : 12 })), null);
    return !!one.broke();
  };
  expect(ask(() => undefined)).toBe(true);
  expect(ask(() => undefined, false)).toBe(false);
  expect(ask(({ of }) => void (of('Wet beam').userData.bears = undefined))).toBe(false);
  expect(ask(({ of }) => of('Wet beam').position.setY(0.04))).toBe(false);
  expect(ask(({ of }) => of('Wet beam').rotation.set(0, 0, 0.3))).toBe(false);
  // Nor one that lies on its edge: the sum is for one that lies flat.
  expect(ask(({ of }) => { of('Wet beam').rotation.x = 0.3; of('Wet beam').position.y += 0.013; })).toBe(false);
  expect(ask(({ of }) => void (of('Wet beam').userData.reached = { from: new Vector3(-0.5, 0, 0), far: 0.3 }))).toBe(false);
  expect(ask(({ of }) => void (of('Wet beam').userData.reached = { from: new Vector3(-0.5, 0, 0), far: 1.9 }))).toBe(true);
});
it('what lies on two beams weighs on each by half, and a pile weighs as one', () => {
  const box = (y: number, x = 0, wide = 0.2) => { const mesh = new Mesh(new BoxGeometry(1, 1, 1)); mesh.scale.set(wide, 0.1, 0.3); mesh.position.set(x, y, 0); mesh.updateMatrixWorld(); return mesh; };
  const beam = (z: number) => { const mesh = new Mesh(new BoxGeometry(1, 1, 1)); mesh.scale.set(2, 0.1, 0.1); mesh.position.set(0, 0.5, z); mesh.updateMatrixWorld(); return mesh; };
  const posts = [-1, 1].map((x) => box(0.4, x, 0.1));
  /** The least that it must bear not to break. */
  const needs = (beams: Mesh[], piled: number) => {
    let [low, high] = [0, 1e9];
    for (let i = 0; i < 40; i++) {
      const bears = (low + high) / 2;
      const all = beams.map((mesh) => { mesh.geometry = new BoxGeometry(1, 1, 1); mesh.userData.bears = bears; return { mesh, falls: true, mass: 1e-9 }; });
      breaks([...all, ...posts.map((mesh) => ({ mesh, falls: false, mass: 1 })), ...Array.from({ length: piled }, (_, k) => ({ mesh: box(0.6 + 0.1 * k), falls: true, mass: 10 }))], null);
      if (wornOf(beams[0].geometry).broke) low = bears;
      else high = bears;
    }
    return high;
  };
  const one = needs([beam(0)], 1);
  expect(needs([beam(0)], 3) / one).toBeCloseTo(3, 4);
  expect(needs([beam(-0.1), beam(0.1)], 1) / one).toBeCloseTo(0.5, 4);
  // 10 kg over 20 cm in the middle of 1.9 m.
  expect(one).toBeCloseTo((98.1 * (1.9 / 4 - 0.2 / 8)) / (0.1 ** 3 / 6), -3);
});
it('when all is put back it is whole', () => {
  const { heat, of, until, falling } = yard();
  const beam = of('Wet beam');
  until();
  expect(beam.geometry.getAttribute('position').count).toBeGreaterThan(1000);
  heat.stop();
  falling.stop();
  expect(wornOf(beam.geometry).broke).toBeUndefined();
  expect(beam.userData.bears).toBeUndefined();
  const box = beam.geometry.boundingBox!;
  expect([...box.min.toArray(), ...box.max.toArray()].map((n) => Math.round(n * 1e6) / 1e6)).toEqual([-0.5, -0.5, -0.5, 0.5, 0.5, 0.5]);
  expect(volumeOf(new Mesh(beam.geometry))).toBeCloseTo(1, 6);
});
