/** Beetles come out of wood that a fungus has softened, after years, and out of no other. */
import { expect, it } from 'vitest';
import { BoxGeometry, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial, Scene, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { readFileSync } from 'node:fs';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { growsAt } from '../utils/beetles';
import { bodyOf } from '../utils/sceneBodies';
import { airOf, Heat, warmthOf, type Air } from '../utils/heat';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
function thing(name: string, material: string, size: number[], at: number[], more = '', shape: BufferGeometry = new BoxGeometry(1, 1, 1)): Mesh {
  const { props } = read(`composition "S" { object "It" { geometry: "box" material: "${material}" ${more} } }`).find(({ id }) => id === 'It')!;
  const mesh = new Mesh(shape, new MeshPhysicalMaterial({ color: '#b58a57' }));
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.fromArray(size);
  mesh.position.fromArray(at);
  return mesh;
}
/** A wet beam on a floor, in steps of two days. */
function shed(more = 'wet: true', shape?: BufferGeometry) {
  const [root, heat] = [new Scene(), new Heat()];
  const floor = thing('Floor', 'stone', [1, 0.04, 1], [0, -0.02, 0]);
  const beam = thing('Beam', 'wood', [0.2, 0.1, 0.3], [0, 0.05, 0], more, shape);
  root.add(floor, beam);
  const on = (days: number, air: Partial<Air> = {}) => {
    for (let day = 0; day < days; day += 2) heat.update(root, 0.1, { temperature: 20, humidity: 90, clock: DAY / 0.05, asked: true, ...air });
    return heat.cameOut(beam);
  };
  const drawn = () => heat.group.children.filter((one) => (one as InstancedMesh).isInstancedMesh) as InstancedMesh[];
  const place = (which: InstancedMesh, i: number) => new Vector3().setFromMatrixPosition((which.getMatrixAt(i, here), here));
  const big = (which: InstancedMesh, i: number) => new Vector3().setFromMatrixScale((which.getMatrixAt(i, here), here)).x;
  return { root, floor, beam, heat, on, drawn, place, big };
}
const here = new Matrix4();

it('none comes out in the first ten months, half have by some three years, and nearly all in thirteen', () => {
  const { on } = shed();
  expect(on(300)).toBe(0);
  const three = on(900)!;
  const ever = on(13 * 365 - 1200)!;
  expect(ever).toBeGreaterThan(40);
  expect(three / ever).toBeGreaterThan(0.25);
  expect(three / ever).toBeLessThan(0.75);
});
it('sound wood has none, however long, and neither has stone', () => {
  const { heat, floor, on } = shed('');
  expect(on(4000)).toBeUndefined();
  expect(heat.cameOut(floor)).toBeUndefined();
});
it('in wood that dried out they go no further, and damp again they do', () => {
  const { on } = shed();
  on(900);
  const before = on(300, { humidity: 45 })!; // as long as the water takes to get out
  expect(before).toBeGreaterThan(0);
  expect(on(2000, { humidity: 45 })).toBe(before);
  expect(on(2000)).toBeGreaterThan(before);
});
it('heat kills what is in it, and the holes stay', () => {
  const { beam, heat, on } = shed();
  const before = on(1000)!;
  on(4, { temperature: 60 });
  expect(heat.cameOut(beam)).toBe(before);
  expect(on(3000)).toBe(before);
});
it('they grow twice as fast for ten degrees more, and not in the cold', () => {
  expect(growsAt(20)).toBe(1);
  expect(growsAt(10)).toBeCloseTo(0.5, 9);
  for (const degrees of [-5, 4, 55, 80]) expect(growsAt(degrees)).toBe(0);
});
it('each hole is on its side, and none is where it stands', () => {
  const { beam, on, drawn, place } = shed();
  const count = on(4000)!;
  const [holes] = drawn();
  expect(holes.count).toBe(count);
  for (let i = 0; i < count; i++) {
    const at = beam.worldToLocal(place(holes, i));
    expect(Math.max(...at.toArray().map(Math.abs))).toBeCloseTo(0.5, 1);
    expect(place(holes, i).y).toBeGreaterThan(0);
  }
});
it('the dust lies on the floor or on top, and under nothing in the air', () => {
  const { on, drawn, place, big } = shed();
  const count = on(4000)!;
  const dust = drawn()[1];
  const highs = Array.from({ length: count }, (_, i) => place(dust, i).y);
  // Near a corner the top has crumbled, by less than a centimetre, and it lies as low.
  for (const high of highs) expect(Math.abs(high) < 1e-3 || (high > 0.09 && high < 0.101)).toBe(true);
  expect(highs.some((high) => high < 0.01) && highs.some((high) => high > 0.09)).toBe(true);
  expect(big(dust, 0)).toBeGreaterThan(0.5);
  // Without a floor it is gone from sight.
  const loose = shed();
  loose.root.remove(loose.floor);
  const many = loose.on(4000)!;
  // Nor does any come out from below, where it would fall.
  for (let i = 0; i < many; i++) expect(loose.place(loose.drawn()[0], i).y).toBeGreaterThan(0);
  const sides = Array.from({ length: many }, (_, i) => i).filter((i) => loose.place(loose.drawn()[0], i).y < 0.089);
  expect(sides.length).toBeGreaterThan(0);
  for (const i of sides) expect(loose.big(loose.drawn()[1], i)).toBe(0);
});
it('a beetle walks for some weeks, stays on the wood, and is gone', () => {
  const { beam, heat, on, drawn, place, big } = shed();
  for (let i = 0; i < 2000 && !on(2); i++);
  on(10);
  const beetles = drawn()[2];
  expect(big(beetles, 0)).toBeCloseTo(1, 6);
  const before = place(beetles, 0);
  heat.update(beam.parent!, 0.05, { temperature: 20, humidity: 90, clock: 1 });
  const after = place(beetles, 0);
  expect(after.distanceTo(before)).toBeGreaterThan(1e-5);
  expect(after.distanceTo(before)).toBeLessThan(0.002);
  expect(Math.max(...beam.worldToLocal(after.clone()).toArray().map(Math.abs))).toBeLessThan(0.5001);
  on(60);
  expect(big(beetles, 0)).toBe(0);
});
it('what the threads came into has them only where those have been', () => {
  const { beam, heat, on, drawn, place } = shed();
  on(200);
  const rot = (heat as any).things.get(beam).rot;
  rot.reached = { from: new Vector3(0.5, 0, 0), far: 0.08 };
  on(4000);
  const from = beam.localToWorld(rot.reached.from.clone());
  expect(heat.cameOut(beam)).toBeGreaterThan(0);
  for (let i = 0; i < heat.cameOut(beam)!; i++) expect(place(drawn()[0], i).distanceTo(from)).toBeLessThan(0.0805);
});
it('the same wood has the same holes, they go with it, and nothing is left when all rests', () => {
  const [one, two] = [shed(), shed()];
  for (const { on } of [one, two]) on(2000);
  const at = (which: typeof one) => which.place(which.drawn()[0], 0);
  expect(at(one)).toEqual(at(two));
  const before = at(one);
  one.beam.position.x += 0.1;
  one.on(2);
  expect(at(one).x).toBeCloseTo(before.x + 0.1, 6);
  one.heat.stop();
  expect(one.drawn().length).toBe(0);
});
it('a round log has them too', () => {
  expect(shed('wet: true', new SphereGeometry(0.5)).on(3000)).toBeGreaterThan(5);
});
it('the clock goes as fast as the example says', () => {
  const nodes = read(readFileSync(new URL('../../../../examples/damp/deathwatch.holo', import.meta.url), 'utf8'));
  expect(nodes.filter(({ props }) => warmthOf(props).soaked).length).toBeGreaterThan(0);
  expect(airOf({ clock: 1_000_000 }).clock).toBe(1_000_000);
  expect(airOf({ clock: 9_000_000 }).clock).toBe(1_000_000);
});
