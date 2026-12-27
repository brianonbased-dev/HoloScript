/** A `portal` block is a doorway: a solid frame, a light to walk through, and where it leads. */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';
import { toPlainSceneIR } from '../SceneIRTsxEmitter';

function door(body: string): R3FNode {
  const parsed = parseHolo(`composition "S" {\n portal "Way" { ${body} }\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  const root = toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode;
  return root.children!.find((n) => n.id === 'Way')!;
}
const shapes = (n: R3FNode) => n.children!.filter((c) => c.type === 'mesh');
const signs = (n: R3FNode) => n.children!.filter((c) => c.type === 'Text');

describe('portal', () => {
  it('stands where it is put, turned as it is turned', () => {
    expect(door('position: [1, 1.2, 3] rotation: [0, 90, 0] scale: 2 destination: "B"').props).toMatchObject({
      position: [1, 1.2, 3], rotation: [0, 90, 0], scale: [2, 2, 2],
    });
  });

  it('has a solid frame around an opening, and a light in it that nobody bumps into', () => {
    const way = door('destination: "B"');
    const [left, right, top, light] = shapes(way);
    const { width, bottom, top: high } = (way.props.userData as { door: Record<string, number> }).door;
    const edge = (n: R3FNode, axis: number, side: number) => (n.props.position as number[])[axis] + (side * (n.props.scale as number[])[axis]) / 2;
    for (const part of [left, right, top]) expect(part.props.physics).toBeUndefined();
    expect(light.props.physics).toBe(false);
    expect(edge(left, 0, 1)).toBeCloseTo(-width / 2);
    expect(edge(right, 0, -1)).toBeCloseTo(width / 2);
    expect(edge(top, 1, -1)).toBeCloseTo(high);
    expect(edge(left, 1, -1)).toBeCloseTo(bottom);
    expect(bottom).toBe(-1.2);
  });

  it('says where it leads, and a label is read from both sides', () => {
    const way = door('destination: "Forest" label: "To the trees" color: "#ff0000"');
    expect(way.props.userData).toMatchObject({ door: { to: 'Forest' } });
    expect(signs(way).map((s) => [s.props.text, s.props.oneSided, (s.props.rotation as number[])[1]])).toEqual([['To the trees', true, 0], ['To the trees', true, 180]]);
    expect(shapes(way)[3].props.color).toBe('#ff0000');
    expect(signs(door('destination: "Forest"'))[0].props.text).toBe('Forest');
  });

  it('that says nothing of where it leads is a doorway to nowhere, with no writing', () => {
    const way = door('position: [0, 1.2, 0]');
    expect(shapes(way)).toHaveLength(4);
    expect(signs(way)).toHaveLength(0);
    expect(way.props.userData).toBeUndefined();
  });
});
