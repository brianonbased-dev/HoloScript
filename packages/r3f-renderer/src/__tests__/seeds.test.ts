/** The seeds on a strawberry: what is made of it has them, whatever its shape (docs/proposals/fruit.md). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshPhysicalMaterial, Scene, ShaderLib, SphereGeometry, type WebGLProgramParametersWithUniforms } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { DrawnTogether } from '../utils/drawnTogether';
import { Heat, warmthOf } from '../utils/heat';
import { getMaterialProps } from '../utils/materialUtils';

const DAY = 86_400;
const AIR = { temperature: 20, humidity: 60, flow: () => [0, 0, 0], hidden: () => 0, clock: 1 } as never;
interface Node { id: string; type: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const read = (text: string) => {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
};
const propsOf = (material: string) => getMaterialProps(read(`composition "S" { object "It" { geometry: "sphere" material: "${material}" color: "#b3141c" } }`).find(({ id }) => id === 'It') as never);

/** The program its surface is drawn by, from what three.js has for every surface. */
function programOf(surface: { onBeforeCompile: MeshPhysicalMaterial['onBeforeCompile'] }) {
  const { vertexShader, fragmentShader } = ShaderLib.physical;
  const shader = { vertexShader, fragmentShader, uniforms: {} } as WebGLProgramParametersWithUniforms;
  surface.onBeforeCompile(shader, undefined as never);
  return shader;
}
const berry = (x = 0) => {
  const mesh = new Mesh(new SphereGeometry(0.015), Object.assign(new MeshPhysicalMaterial(), propsOf('strawberry'), { color: new MeshPhysicalMaterial().color }));
  mesh.position.x = x;
  mesh.userData.body = { solid: true };
  return mesh;
};
const key = (mesh: Mesh) => (mesh.material as MeshPhysicalMaterial).customProgramCacheKey();

describe('seeds', () => {
  it('are on a strawberry, and on nothing else', () => {
    expect(propsOf('strawberry').customProgramCacheKey()).toBe('seeds');
    expect(propsOf('dragon_scale').onBeforeCompile).toBeUndefined();
    for (const other of ['apple', 'wood']) expect(propsOf(other).customProgramCacheKey(), other).not.toBe('seeds');
  });
  it('each berry has notes of its own, and what it is made of stays as it was', () => {
    const [one, other] = [propsOf('strawberry'), propsOf('strawberry')];
    one.userData.glows = true;
    expect(other.userData).toEqual({});
    expect(propsOf('strawberry').userData).toEqual({});
  });
  it('find their places in the program, their colour before anything that goes over it', () => {
    const { vertexShader, fragmentShader } = programOf(propsOf('strawberry') as never);
    expect(vertexShader).toContain('vSeedAt = position');
    expect(vertexShader).toContain('(1.0 - flesh)'); // none where it was cut
    const order = ['vec2 seedHere()', 'vec2 seed = ', '#include <color_fragment>', '#include <normal_fragment_maps>', 'dFdx(high)'].map((part) => fragmentShader.indexOf(part));
    expect(order.every((at, i) => at > (order[i - 1] ?? 0))).toBe(true);
  });
  it('are still there when it rots, and what was cut is asked for once', () => {
    const one = berry();
    const warmth = warmthOf(read('composition "S" { object "It" { geometry: "sphere" material: "strawberry" temperature: 20 } }').find(({ id }) => id === 'It')!.props);
    one.userData.warmth = warmth;
    const [root, heat] = [new Scene().add(one), new Heat()];
    root.updateMatrixWorld(true);
    for (let i = 0; i < 20; i++) heat.update(root, 0.1, { ...(AIR as object), clock: 10 * DAY } as never);
    expect(key(one)).toBe('rot seeds');
    const { vertexShader, fragmentShader } = programOf(one.material as MeshPhysicalMaterial);
    expect(fragmentShader).toContain('vec2 seed = ');
    expect(fragmentShader).toContain('rotFolds');
    expect(vertexShader.split('#ifndef FLESH')).toHaveLength(3); // both ask, and each only if the other has not
    expect(vertexShader.replaceAll(/#ifndef FLESH\n#define FLESH\nattribute float flesh;\n#endif/g, '')).not.toContain('attribute float flesh');
  });
  it('are there on many drawn in one go', () => {
    const root = new Group().add(berry(-1), berry(1));
    const together = new DrawnTogether(() => root);
    together.gather();
    const [drawn] = together.group.children as InstancedMesh[];
    expect(drawn.count).toBe(2);
    expect(key(drawn)).toBe('seeds');
    expect(programOf(drawn.material as MeshPhysicalMaterial).fragmentShader).toContain('vec2 seed = ');
  });
  it('a berry is not joined with what is fixed to it, where its seeds would lose their places', () => {
    const joined = (make: () => Mesh) => {
      const parts = [make(), make()].map((part) => Object.assign(part, { userData: { ...part.userData, onePiece: 1 } }));
      const holder = new Group().add(...parts);
      holder.userData = { works: {} };
      const together = new DrawnTogether(() => new Group().add(holder));
      together.gather();
      return together.group.children.filter((one) => !(one instanceof InstancedMesh)).length;
    };
    const plain = () => Object.assign(new Mesh(new BoxGeometry(), new MeshPhysicalMaterial()), { userData: { body: { solid: true } } });
    expect([joined(plain), joined(berry)]).toEqual([1, 0]);
  });
});

it('the strawberry to take and change has a fruit, nine leaves and a stem, each time it is used', () => {
  const nodes = read(readFileSync(new URL('../../../../examples/fruit/strawberry.holo', import.meta.url), 'utf8'));
  for (const name of ['Lying', 'Other']) {
    const parts = all(nodes.find(({ id }) => id === name)!);
    expect(parts.filter(({ props }) => props.madeOf?.name === 'strawberry' || props.materialProps?.userData?.seeds)).toHaveLength(1);
    expect(parts.filter(({ id }) => id.startsWith('Leaf'))).toHaveLength(9);
    expect(parts.filter(({ id }) => id.startsWith('Stem'))).toHaveLength(1);
  }
});
