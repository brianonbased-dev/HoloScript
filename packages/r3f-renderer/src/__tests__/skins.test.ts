/** What a thing is made of decides its skin. */
import { describe, expect, it } from 'vitest';
import { MeshPhysicalMaterial } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { getMaterialProps } from '../utils/materialUtils';

function look(words: string, id = 'It') {
  const all = (node: any): any[] => [node, ...(node.children ?? []).flatMap(all)];
  const { ast } = parseHolo(`composition "S" { object "${id}" { ${words} } }`);
  const props = getMaterialProps(all(new SceneIRCompiler().compileComposition(ast!)).find((node) => node.id === id));
  const shader: any = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' };
  props.onBeforeCompile?.(shader, null);
  return { props, key: props.customProgramCacheKey?.(), own: shader.uniforms.skinOwn?.value, shader };
}
const ball = (more: string) => look(`geometry: "sphere" ${more}`);

describe('a skin', () => {
  it('an apple has one, wood has its grain, and a log that of a log', () => {
    expect(ball('material: "apple"').key).toBe('apple skin');
    expect(look('geometry: "box" material: "wood"').key).toBe('board');
    expect(look('geometry: "cylinder" material: "wood"').key).toBe('log');
    expect(look('geometry: "box" material: "wood"').shader.fragmentShader).not.toContain('#define SKIN_LOG');
    expect(look('geometry: "cylinder" material: "wood"').shader.fragmentShader).toContain('#define SKIN_LOG');
  });
  it('what has another skin keeps it, and steel and nothing said have none', () => {
    expect(['orange', 'strawberry', 'bread'].map((one) => ball(`material: "${one}"`).key)).toEqual(['peel', 'seeds', ball('material: "bread"').key]);
    expect(ball('material: "bread"').key).not.toMatch(/skin|board|log/);
    expect(ball('material: "steel"').key).toBeUndefined();
    expect(ball('color: "#a81c1c"').key).toBeUndefined();
  });
  it('a picture that the scene gives goes first, and one for its bumps does not', () => {
    const key = (materialProps: Record<string, unknown>) =>
      getMaterialProps({ type: 'mesh', id: 'It', props: { hsType: 'box', madeOf: { name: 'wood' }, materialProps }, children: [] } as never).customProgramCacheKey?.();
    for (const colour of [{ map: 'a.png' }, { albedo_map: 'a.png' }, { textureMaps: { albedo_map: 'a.png' } }, { textures: [{ type: 'baseColor', path: 'a.png' }] }]) expect(key(colour), JSON.stringify(colour)).toBeUndefined();
    for (const other of [{}, { textureMaps: { normal_map: 'a.png' } }, { textures: [{ type: 'normal_map', path: 'a.png' }] }]) expect(key(other), JSON.stringify(other)).toBe('board');
  });
  it('the colour stays what the scene says, and the skin goes on before rot does', () => {
    const { props, shader } = ball('material: "apple" color: "#8fae3a"');
    expect(props.color).toBe('#8fae3a');
    const at = (words: string) => shader.fragmentShader.indexOf(words);
    expect(at('skinColour(diffuseColor.rgb)')).toBeGreaterThan(0);
    expect(at('skinColour(diffuseColor.rgb)')).toBeLessThan(at('#include <color_fragment>'));
  });
  it('no two things have quite the same, and each keeps its own', () => {
    const [one, again, other] = ['Apple 1', 'Apple 1', 'Apple 2'].map((id) => look('geometry: "sphere" material: "apple"', id));
    expect(one.own).not.toBe(other.own);
    // The very same, or what rot wrote on the surface would be lost when it is drawn again.
    expect(one.props.onBeforeCompile).toBe(again.props.onBeforeCompile);
    expect(one.props.onBeforeCompile).not.toBe(other.props.onBeforeCompile);
  });
  it('a surface can be made with it', () => {
    const { props } = ball('material: "apple"');
    expect(new MeshPhysicalMaterial(props).customProgramCacheKey()).toBe('apple skin');
  });
  it('has 1000 to 1200 specks on a whole apple, three and a half times as close at its foot', () => {
    const { fragmentShader } = ball('material: "apple"').shader;
    const [first, less] = ['FIRST', 'LESS'].map((name) => Number(new RegExp(`${name} = ([\\d.]+)`).exec(fragmentShader)![1]));
    const from = (row: number) => (first - first * Math.exp(-less * row)) / less;
    let all = 0;
    for (let row = 0; from(row) < Math.PI; row++) {
      const high = first * Math.exp(-less * (row + 0.5));
      if (from(row) + high / 2 < Math.PI) all += Math.max(1, Math.round((2 * Math.PI * Math.sin(from(row) + high / 2)) / high));
    }
    expect(all).toBeGreaterThan(1000);
    expect(all).toBeLessThan(1200);
    expect((first / (first - less * Math.PI)) ** 2).toBeCloseTo(3.5, 1);
  });
});
