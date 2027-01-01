/** The threads of a fungus: where they go, when they stop, and that they bring rot with them. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { BoxGeometry, Mesh, MeshPhysicalMaterial, Scene, ShaderLib, type MeshStandardMaterial, type WebGLProgramParametersWithUniforms } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { heldAt } from '../utils/damp';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { creepsAt } from '../utils/threads';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
function thing(name: string, material: string, size: number[], at: number[], more = ''): Mesh {
  const { props } = read(`composition "S" { object "It" { geometry: "box" material: "${material}" ${more} } }`).find(({ id }) => id === 'It')!;
  const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshPhysicalMaterial({ color: '#b58a57' }));
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.fromArray(size);
  mesh.position.fromArray(at);
  return mesh;
}
/** A wet log and a dry one 7 cm from it, on a floor of that, and a dry one that hangs in the air. */
function cellar(ground = 'stone', wet = 'wet: true') {
  const [size, root, heat] = [[0.1, 0.07, 0.1], new Scene(), new Heat()];
  const floor = thing('Floor', ground, [1, 0.04, 1], [0, -0.02, 0]);
  const log = thing('Log', 'wood', size, [-0.17, 0.035, 0], wet);
  const near = thing('Near', 'wood', size, [0, 0.035, 0]);
  const apart = thing('Apart', 'wood', size, [0, 0.3, 0]);
  root.add(floor, log, near, apart);
  const on = (days: number, air: Partial<Air> = {}) => {
    for (let day = 0; day < days; day += 0.5) heat.update(root, 0.1, { temperature: 22, humidity: 98, clock: DAY / 0.2, asked: true, ...air });
  };
  return { floor, log, near, apart, heat, on, root };
}

it('it goes over stone into a log that was never wet, and eats that', () => {
  const { floor, log, near, apart, heat, on } = cellar();
  on(2);
  expect(heat.threadsOn(log)).toBeUndefined();
  on(20);
  expect(heat.threadsOn(log)).toBeGreaterThan(0.02);
  expect([heat.threadsOn(near), heat.eaten(near) ?? 0]).toEqual([undefined, 0]);
  on(150);
  for (const mesh of [floor, near]) expect(heat.threadsOn(mesh)).toBeGreaterThan(0.05);
  expect(heat.eaten(near)).toBeGreaterThan(0.05);
  expect(heat.eaten(near)).toBeLessThan(heat.eaten(log)!);
  // What touches none of it gets mould and no rot.
  expect([heat.threadsOn(apart), heat.eaten(apart) ?? 0]).toEqual([undefined, 0]);
  expect(heat.sound(apart)).toBeLessThan(1);
});
it('it comes no sooner than it can creep that far', () => {
  const { near, heat, on } = cellar();
  // The 7 cm between them, and nothing for the days that it waits.
  on(0.07 / (creepsAt(22) * DAY));
  expect(heat.threadsOn(near)).toBeUndefined();
});
it('with no wet wood there is none of it, however damp the air', () => {
  const { floor, log, near, heat, on } = cellar('stone', '');
  on(200);
  for (const mesh of [floor, log, near]) expect(heat.threadsOn(mesh)).toBeUndefined();
});
it('dry air stops it on the floor, and it goes on when that is damp again', () => {
  const { floor, heat, on } = cellar();
  on(60);
  const far = heat.threadsOn(floor)!;
  on(40, { humidity: 90 });
  expect(heat.threadsOn(floor)).toBe(far);
  on(20);
  expect(heat.threadsOn(floor)).toBeGreaterThan(far + 0.05);
});
it('wood has to hold a quarter of its weight in water for it to live on there', () => {
  expect(heldAt(98)).toBeGreaterThan(0.25);
  expect(heldAt(95)).toBeLessThan(0.25);
  const { near, heat, on } = cellar();
  on(120);
  const eaten = heat.eaten(near)!;
  expect(eaten).toBeGreaterThan(0);
  on(60, { humidity: 94 });
  expect(heat.eaten(near)).toBe(eaten);
});
it('it grows 2 to 11 mm in a day, best at 23 °C, and not in the cold or in heat', () => {
  expect(creepsAt(20) * DAY).toBeCloseTo(0.004, 9);
  expect(creepsAt(23) * DAY).toBeLessThan(0.0113);
  for (const degrees of [10, 20, 26, 30]) expect(creepsAt(degrees)).toBeLessThan(creepsAt(23));
  for (const degrees of [-5, 3, 32, 50]) expect(creepsAt(degrees)).toBe(0);
});
it('heat kills it', () => {
  const { floor, log, heat, on } = cellar();
  on(60);
  log.userData.warmth = floor.userData.warmth = { ...floor.userData.warmth, temperature: 80, stays: true };
  on(1);
  expect(heat.threadsOn(floor)).toBeUndefined();
});
it('it does not go over water', () => {
  const { floor, heat, on } = cellar('water');
  on(100);
  expect(heat.threadsOn(floor)).toBeUndefined();
});
it('it is drawn over each thing, where that is, and is gone when all rests', () => {
  const { log, floor, near, heat, on, root } = cellar();
  on(100);
  const drawn = () => heat.group.children.filter((one) => (one as Mesh<BoxGeometry, MeshStandardMaterial>).material?.customProgramCacheKey?.() === 'threads') as Mesh<BoxGeometry, MeshStandardMaterial>[];
  expect(drawn().length).toBe(3);
  expect(drawn()[0].matrix.elements).toEqual(log.matrixWorld.elements);
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  const skin = drawn().find(({ matrix }) => matrix.elements[13] === floor.position.y)!;
  skin.material.onBeforeCompile(shader, undefined as never);
  expect(shader.uniforms.threadFar.value).toBe(heat.threadsOn(floor));
  for (const part of ['vThread = (position + broke) * threadWide', 'float threadLine']) expect(shader.vertexShader + shader.fragmentShader).toContain(part);
  // The log it came into is brown only as far as it has got.
  const own = { uniforms: {}, vertexShader: ShaderLib.physical.vertexShader, fragmentShader: ShaderLib.physical.fragmentShader } as unknown as WebGLProgramParametersWithUniforms;
  (near.material as MeshPhysicalMaterial).onBeforeCompile(own, undefined as never);
  expect(own.uniforms.rotReach.value.w).toBe(heat.threadsOn(near));
  root.remove(near);
  on(1);
  expect(drawn().length).toBe(2);
  heat.stop();
  expect(drawn().length).toBe(0);
});
it('the example has one wet log and two dry ones', () => {
  const nodes = read(readFileSync(new URL('../../../../examples/damp/creeping.holo', import.meta.url), 'utf8'));
  const wet = ['Wet log', 'Near log', 'Far log'].map((id) => all(nodes.find((node) => node.id === id)!).some(({ props }) => !!warmthOf(props).soaked || props.wet === true));
  expect(wet).toEqual([true, false, false]);
});
