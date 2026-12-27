/** What is only a name for its parts, and what is only said about a thing, has no shape of its own. */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';

function node(inside: string, id: string): R3FNode {
  const parsed = parseHolo(`composition "T" { ${inside} }`);
  const scene = new SceneIRCompiler().compileComposition(parsed.ast as never);
  const find = (at: R3FNode): R3FNode | undefined => (at.id === id ? at : at.children?.map(find).find(Boolean));
  return find(scene)!;
}
const PART = 'object "Post" { geometry: "cylinder" position: [0, 2, 0] }';

describe('something made of parts', () => {
  it('only holds them, with weight too', () => {
    const lamp = node(`object "Lamp" @physics { position: [1, 0, 0] ${PART} }`, 'Lamp');
    expect(lamp.props.holds).toBe(true);
    expect(lamp.props.rigidBody).toEqual({ type: 'dynamic' });
    expect(node(`object "Lamp" { ${PART} }`, 'Post').props.holds).toBeUndefined();
  });
  it.each(['geometry: "cube"', 'color: "#ff0000"', 'size: 2', 'material: { roughness: 1 }'])('is there to be seen when it says %s', (said) => {
    expect(node(`object "Table" { ${said} ${PART} }`, 'Table').props.holds).toBeUndefined();
  });
  it('a thing with no parts is drawn as before', () => {
    const cube = node('object "Cube" @physics { position: [0, 0, 0] }', 'Cube');
    expect([cube.props.holds, cube.props.hsType, cube.props.visible]).toEqual([undefined, 'cube', undefined]);
  });
  it('a behaviour is not a thing, and not a part', () => {
    const sofa = 'object "Sofa" { behavior "ProductInfo" { price: 899 } }';
    expect(node(sofa, 'ProductInfo').props.visible).toBe(false);
    expect(node(sofa, 'Sofa').props.holds).toBeUndefined();
  });
});
