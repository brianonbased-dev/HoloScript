/**
 * A place, turn or size may be written `{ x: 1, y: 2, z: 3 }` (docs/language/reference-hs-basic.md)
 * as well as `[1, 2, 3]`. The scene data used to carry the first form as it stood, and the 3D
 * window threw on it, taking the whole page with it.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';
import { withPlacesAsLists } from '../ScenePlaceSpelling';
import { toPlainSceneIR } from '../SceneIRTsxEmitter';

const compile = (body: string) => {
  const parsed = parseHolo(`composition "S" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  return { ast: parsed.ast!, root: toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode };
};
function find(root: R3FNode, id: string): R3FNode {
  const all: R3FNode[] = [];
  const walk = (n: R3FNode) => (all.push(n), (n.children ?? []).forEach(walk));
  walk(root);
  return all.find((n) => n.id === id)!;
}

const AS_LIST = (at: string) => at.replace(/\{ x: (\S+), y: (\S+), z: (\S+) \}/g, '[$1, $2, $3]');
const EVERYWHERE = `
  camera "perspective" { position: { x: 1, y: 2, z: 9 } look_at: { x: 0, y: 1, z: 0 } }
  template "Post" { geometry: "cylinder" position: { x: 5, y: 1, z: 0 } }
  object "A" { geometry: "sphere" position: { x: -1.5, y: 2, z: 3 } rotation: { x: 0, y: 45, z: 0 } scale: { x: 1, y: 2, z: 1 }
    object "Inside" { geometry: "cube" position: { x: 0, y: 1, z: 0 } } }
  object "P" using "Post" { }
  object "Lamp" { type: "point_light" position: { x: 0, y: 4, z: 0 } }
  light "Sun" { type: "directional" position: { x: 3, y: 9, z: 2 } }
  spatial_group "G" { position: { x: 1, y: 2, z: 3 } rotation: { x: 0, y: 90, z: 0 } scale: { x: 2, y: 2, z: 2 }
    object "B" { geometry: "cube" position: { x: 0, y: 0.5, z: 0 } } }
  group "H" { position: { x: 7, y: 0, z: 0 } object "C" { geometry: "cube" position: { x: 0, y: 0.5, z: 0 } } }
  portal "Door" { position: { x: 2, y: 1.2, z: 0 } destination: "S" }
`;

describe('a place written { x, y, z }', () => {
  it('gives the same scene as the same numbers in a list, wherever it is said', () => {
    expect(AS_LIST(EVERYWHERE)).not.toContain('{ x');
    expect(compile(EVERYWHERE).root).toEqual(compile(AS_LIST(EVERYWHERE)).root);
  });
  it('leaves what was read as it was', () => {
    const { ast } = compile('object "A" { geometry: "sphere" position: { x: 1, y: 2, z: 3 } }');
    expect(ast.objects![0].properties[1].value).toEqual({ x: 1, y: 2, z: 3 });
  });
  it('takes a side left out as no move, no turn, and the size it is', () => {
    const a = find(compile('object "A" { geometry: "cube" position: { y: 2 } rotation: { y: 45 } scale: { y: 3 } }').root, 'A');
    expect(a.props).toMatchObject({ position: [0, 2, 0], rotation: [0, 45, 0], scale: [1, 3, 1] });
  });
  it('is the place that "on top of" builds on', () => {
    const lamp = find(compile('object "Table" { geometry: "box" position: { x: 2, y: 0.5, z: 0 } } object "Lamp" { geometry: "sphere" on_top_of: "Table" }').root, 'Lamp');
    expect(lamp.props.position).toEqual([2, 1.5, 0]);
  });
  it('does not guess at anything that is not numbers', () => {
    for (const odd of ['{ x: 1, y: "up", z: 0 }', '{ x: 1, y: 2, z: 3, w: 4 }', '{ }', '"top-left"']) {
      const { position } = find(compile(`object "A" { geometry: "cube" position: ${odd} }`).root, 'A').props;
      expect(Array.isArray(position), odd).toBe(false);
    }
  });
  it('leaves the same words alone in state, which is the author\'s own data', () => {
    const said = { properties: [{ key: 'position', value: { x: 1, y: 2, z: 3 } }] };
    const tree = withPlacesAsLists({ objects: [{ ...said, state: said, logic: said }] });
    expect(tree.objects[0]).toEqual({ properties: [{ key: 'position', value: [1, 2, 3] }], state: said, logic: said });
  });
});

describe('the .hsplus reader', () => {
  it('has its places read the same way', () => {
    const node = { type: 'cube', id: 'A', properties: { position: { x: 1, y: 2, z: 3 }, scale: { x: 1, y: 2, z: 1 } }, children: [] };
    const { props } = find(new SceneIRCompiler({}).compile({ type: 'Program', root: node } as never), 'A');
    expect(props).toMatchObject({ position: [1, 2, 3], scale: [1, 2, 1] });
  });
});

describe('a bare place after a trait', () => {
  // `@networked position` says the place is shared. The reader keeps it as `position: true`.
  it.each(['position: [2, 1.5, 0] @networked position', '@networked position\n position: [2, 1.5, 0]'])('does not take the real one away: %s', (said) => {
    expect(find(compile(`object "A" { geometry: "sphere" ${said} }`).root, 'A').props.position).toEqual([2, 1.5, 0]);
  });
  it('is no place of its own', () => {
    const { props } = find(compile('object "A" { geometry: "sphere" @networked position\n @networked rotation }').root, 'A');
    expect([props.position, props.rotation]).toEqual([undefined, undefined]);
  });
});
