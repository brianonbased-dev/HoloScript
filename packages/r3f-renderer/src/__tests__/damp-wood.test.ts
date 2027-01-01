/** Wood and paper are dry, and mould comes on them only where the air is damp. The same rules as bread, with no water inside. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BoxGeometry, Mesh, MeshPhysicalMaterial, Scene, ShaderLib, type WebGLProgramParametersWithUniforms } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { gets, hurriedBy, ownOf, rotOn, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
const nodeOf = (material: string, more = '') => read(`composition "S" { object "It" { geometry: "box" scale: [0.1, 0.1, 0.1] material: "${material}" ${more} } }`).find(({ id }) => id === 'It')!;
const rotsOf = (material: string) => (nodeOf(material).props.madeOf as { rots: Rots }).rots;
const [WOOD, PAPER] = [rotsOf('wood'), rotsOf('paper')];
/** The day that mould shows on a middle one, or Infinity. */
function showsOn(rots: Rots, temperature: number, humidity?: number, days = 400): number {
  const one: Rotting = { ...ownOf('It', rots), waits: rots.waits[0], spreads: rots.spreads[0], waited: 0, spot: 0, dried: 0, glue: 1 };
  for (let day = 0.25; day < days; day += 0.25) {
    rotOn(one, rots, DAY / 4, temperature, { temperature, humidity }, 0.1, 0.1);
    if (one.spot) return day;
  }
  return Infinity;
}
function block(material: string, more = '', name = 'It'): Mesh {
  const { props } = nodeOf(material, more);
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial({ color: '#b58a57' }));
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.setScalar(0.1);
  return mesh;
}
function run(mesh: Mesh, days: number, air: Partial<Air>): Heat {
  const [root, heat] = [new Scene().add(mesh), new Heat()];
  for (let i = 0; i < days * 10; i++) heat.update(root, 0.1, { temperature: 20, humidity: 96, clock: DAY, asked: true, ...air });
  return heat;
}

it('on wood it shows when the formula of pine in the laboratory says', () => {
  // Weeks until mould is seen (Hukka and Viitanen 1999, after Viitanen 1997). At 20 °C and all damp it set the number.
  const weeks = (degrees: number, humidity: number) => Math.exp(-0.74 * Math.log(degrees) - 12.72 * Math.log(humidity) + 61.5);
  for (const [degrees, humidity] of [[20, 97], [20, 90], [10, 97], [5, 97], [25, 95], [30, 90]])
    expect(Math.abs(showsOn(WOOD, degrees, humidity) / 7 / weeks(degrees, humidity) - 1)).toBeLessThan(0.36);
  // Another laboratory saw the first of it between day 19 and day 52, at 22 °C and up to 95 %.
  expect(showsOn(WOOD, 22, 95)).toBeGreaterThan(19);
  expect(showsOn(WOOD, 22, 95)).toBeLessThan(52);
});
it('under 80 % nothing comes, nor where nothing says how damp it is, nor in frost', () => {
  for (const rots of [WOOD, PAPER]) {
    expect(showsOn(rots, 20, 79)).toBe(Infinity);
    expect(showsOn(rots, 20, 81)).toBeLessThan(400);
    expect(showsOn(rots, 20)).toBe(Infinity);
    expect(showsOn(rots, -2, 97)).toBe(Infinity);
  }
});
it('paper gets it sooner than wood', () => {
  expect(showsOn(PAPER, 20, 95)).toBeLessThan(0.5 * showsOn(WOOD, 20, 95));
});
it('mould goes between wood and paper, and not to food or back', () => {
  expect(gets(6, WOOD) && gets(6, PAPER)).toBe(true);
  for (const food of ['apple', 'strawberry', 'orange', 'bread']) expect(gets(6, rotsOf(food))).toBe(false);
  for (const kind of [0, 1, 2, 3, 4, 5]) expect(gets(kind, WOOD)).toBe(false);
  expect(hurriedBy(1, WOOD)).toBe(1);
});
it('in a scene it gets no smaller or softer, and all that its surface is told can be drawn', () => {
  const crate = block('wood');
  const heat = run(crate, 60, {});
  expect(heat.left(crate)).toBe(1);
  expect(crate.scale.x).toBe(0.1);
  const shader = { ...ShaderLib.physical, uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
  (crate.material as MeshPhysicalMaterial).onBeforeCompile(shader, null as never);
  expect(shader.uniforms.rotSpot.value).toBeGreaterThan(0);
  expect(shader.uniforms.rotMould.value).toBe(6);
  for (const name of ['rotDry', 'rotSoft', 'rotFolds']) expect(shader.uniforms[name].value).toBe(0);
});
it('dry, its surface is left as it was', () => {
  const crate = block('wood');
  const before = crate.material;
  run(crate, 60, { humidity: 50 });
  expect(crate.material).toBe(before);
  expect((crate.material as MeshPhysicalMaterial).customProgramCacheKey().startsWith('rot ')).toBe(false);
});
it('a cut in wood is not a wound', () => {
  const [whole, cut] = [block('wood'), block('wood', 'cut { geometry: "box" scale: [0.05, 0.05, 0.2] position: [0.04, 0.04, 0] }')];
  for (const one of [whole, cut]) expect(run(one, 5, {}).sound(one)).toBe(1);
});
it('wood still burns away', () => {
  const log = block('wood', 'temperature: 600');
  log.scale.setScalar(0.03);
  const [root, heat] = [new Scene().add(log), new Heat()];
  for (let i = 0; i < 60; i++) heat.update(root, 0.1, { temperature: 20, humidity: 96, clock: 20, asked: true });
  expect(heat.left(log)).toBeLessThan(0.9);
});
it('cardboard is paper, and the cellar to take and change has both, and wood', () => {
  const made = read(readFileSync(new URL('../../../../examples/damp/cellar.holo', import.meta.url), 'utf8')).map(({ props }) => props.madeOf?.name).filter(Boolean);
  expect(made.sort()).toEqual(['paper', 'paper', 'steel', 'stone', 'wood', 'wood']);
});
