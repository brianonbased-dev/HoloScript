/** What is wet moulds where it lies, and wet wood is eaten through. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BoxGeometry, Mesh, MeshPhysicalMaterial, Scene, ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { heldAt } from '../utils/damp';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { eatsAt, MOST_EATEN, ownOf, rotOn, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
const propsOf = (material: string, more = '') => read(`composition "S" { object "It" { geometry: "box" material: "${material}" ${more} } }`).find(({ id }) => id === 'It')!.props;
const rotsOf = (material: string) => (propsOf(material).madeOf as { rots: Rots }).rots;
function thing(material: string, more = 'wet: true', size = [0.14, 0.14, 0.14], name = 'It'): Mesh {
  const props = propsOf(material, more);
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial({ color: '#b58a57' }));
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.fromArray(size);
  return mesh;
}
/** In steps of six hours on the clock. It gives back the day that mould shows, and how much is eaten at the end. */
function run(mesh: Mesh, days: number, air: Partial<Air> = {}) {
  const [root, heat] = [new Scene().add(mesh), new Heat()];
  let mouldy = Infinity;
  for (let day = 0; day < days; day += 0.25) {
    heat.update(root, 0.1, { temperature: 20, humidity: 95, clock: DAY / 0.4, asked: true, ...air });
    if (heat.sound(mesh)! < 1) mouldy = Math.min(mouldy, day + 0.25);
  }
  return { mouldy, eaten: heat.eaten(mesh) ?? 0, heat };
}
/** A middle one, kept as wet as that, in kilograms for each of its own. */
function kept(material: string, water: number, days: number, degrees = 20, humidity = 95): Rotting {
  const rots = rotsOf(material);
  const one: Rotting = { ...ownOf('It', rots), waits: rots.waits[0], spreads: rots.spreads[0], ...(rots.eats && { eats: rots.eats[0] }), waited: 0, spot: 0, dried: 0, glue: 1 };
  for (let day = 0; day < days; day += 0.25) rotOn(one, rots, DAY / 4, degrees, { temperature: degrees, humidity }, 0.1, 0.1, { damp: water ? 1 : 0, water });
  return one;
}

it('wet paper has mould after two or three days, and not after one', () => {
  expect(kept('paper', 1, 1).spot).toBe(0);
  expect(kept('paper', 1, 3).spot).toBeGreaterThan(0);
  // The same in damp air that does not lie in water takes longer.
  expect(kept('paper', 0, 3).spot).toBe(0);
});
it('a wet sheet in a dry room is dry before mould comes, and a wet pile is not', () => {
  const sheet = run(thing('paper', 'wet: true', [0.2, 0.0005, 0.3]), 20, { humidity: 45 });
  const pile = run(thing('paper', 'wet: true', [0.2, 0.08, 0.3]), 20, { humidity: 45 });
  expect(sheet.mouldy).toBe(Infinity);
  expect(pile.mouldy).toBeLessThan(6);
});
it('warm wet wood loses less in eight weeks than blocks in the laboratory, and not by ten times', () => {
  // Those lose 20 to 60 % on warm soil, where the fungus is put on. Ours was set by another test, of pine at 20 °C.
  const lost = kept('wood', 0.5, 56, 27).eaten!;
  expect(lost).toBeGreaterThan(0.06);
  expect(lost).toBeLessThan(0.2);
});
it('at 20 °C it eats some 5 % in a month, stops at two thirds, and waits before it begins', () => {
  const [four, five] = [kept('wood', 0.5, 120).eaten!, kept('wood', 0.5, 150).eaten!];
  expect(five - four).toBeCloseTo(0.049, 3);
  expect(kept('wood', 0.5, 5).eaten).toBe(0);
  expect(kept('wood', 0.5, 3000).eaten).toBe(0.65);
});
it('it eats faster when warm, and not in frost or in heat', () => {
  expect(eatsAt(20)).toBeCloseTo(1, 6);
  expect(eatsAt(28)).toBeGreaterThan(1.1);
  expect(eatsAt(5)).toBeLessThan(0.65);
  for (const degrees of [-5, 0, 40, 60]) expect(eatsAt(degrees)).toBe(0);
});
it('damp air alone gives wood mould, and does not rot it through', () => {
  const beam = run(thing('wood', ''), 200, { humidity: 99 });
  expect(beam.mouldy).toBeLessThan(60);
  expect(beam.eaten).toBe(0);
  // Full air leaves no wood with more than its walls hold, and a room leaves it with what a handbook says.
  expect(heldAt(100)).toBeLessThan(0.3);
  expect(heldAt(50)).toBeCloseTo(0.092, 2);
  expect(heldAt(90)).toBeCloseTo(0.205, 2);
});
it('once it is dry it is eaten no further, and it does not heal', () => {
  const plank = thing('wood', 'wet: true', [0.5, 0.03, 0.5]);
  const [root, heat] = [new Scene().add(plank), new Heat()];
  const on = (days: number, humidity: number) => {
    for (let i = 0; i < days * 4; i++) heat.update(root, 0.1, { temperature: 20, humidity, clock: DAY / 0.4, asked: true });
    return heat.eaten(plank)!;
  };
  const wet = on(60, 97);
  expect(wet).toBeGreaterThan(0.03);
  const dry = on(200, 40);
  expect(dry).toBeGreaterThanOrEqual(wet);
  expect(on(200, 40)).toBe(dry);
});
it('it eats wood and nothing else, and no two beams as fast', () => {
  for (const material of ['paper', 'cloth', 'bread']) expect(run(thing(material), 60).eaten).toBe(0);
  const speeds = ['A', 'B', 'C'].map((name) => run(thing('wood', 'wet: true', undefined, name), 90).eaten);
  expect(new Set(['A', 'B', 'C'].map((name) => ownOf(name, rotsOf('wood')).eats)).size).toBe(3);
  expect(Math.min(...speeds)).toBeGreaterThan(0.03);
});
it('its surface is told how much is eaten, and can be drawn', () => {
  const beam = thing('wood');
  const { eaten } = run(beam, 120);
  const shader = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  (beam.material as MeshPhysicalMaterial).onBeforeCompile(shader, undefined as never);
  expect(shader.uniforms.rotEaten.value).toBeCloseTo(eaten / MOST_EATEN, 9);
  for (const part of ['rotCracks()', 'uniform float rotEaten']) expect(shader.fragmentShader).toContain(part);
});
it('the example shows it: the wet beam goes and the dry one stays', () => {
  const nodes = read(readFileSync(new URL('../../../../examples/damp/forgotten.holo', import.meta.url), 'utf8'));
  const wet = ['Wet beam', 'Dry beam', 'Papers'].map((id) => warmthOf(nodes.find((node) => node.id === id)!.props).soaked ?? 0);
  expect(wet).toEqual([1, 0, 1]);
});
