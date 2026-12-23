/**
 * What a scene for a phone's plain 3D view says about size and place, read the same way for a
 * window: `render_mode: "world"`, a camera at a distance from a named thing, materials the scene
 * names itself, and hollow boxes. Scenes without `render_mode: "world"` keep the reading they had.
 */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler } from '../SceneIRCompiler';

type Node = { type: string; id?: string; props: Record<string, any>; children?: Node[] };
function read(body: string, world = true): Node {
  const parsed = parseHolo(`composition "T" {\n${world ? 'environment { render_mode: "world" }' : ''}\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  return new SceneIRCompiler({}).compileComposition(parsed.ast!) as unknown as Node;
}
function find(node: Node, id: string): Node {
  const look = (n: Node): Node | undefined => (n.id === id ? n : (n.children ?? []).map(look).find(Boolean));
  const found = look(node);
  if (!found) throw new Error(`no ${id}`);
  return found;
}
/** The nodes above `id`, outermost first. */
function above(node: Node, id: string, path: Node[] = []): Node[] {
  if (node.id === id) return path;
  for (const child of node.children ?? []) {
    const got = above(child, id, [...path, node]);
    if (got.length) return got;
  }
  return [];
}

describe('world mode: the parts of a thing are attached to it', () => {
  const CLOCK = `object "Face" { geometry: "cylinder" position: [1, 2, 3] rotation: [90, 0, 0] scale: [0.5, 0.1, 0.5]
    object "Hand" { geometry: "cube" position: [0, 0.06, -0.2] scale: [0.1, 0.02, 0.1]
      object "Tip" { geometry: "sphere" position: [0, 0, 0.3] } } }`;
  it('moved and turned with it, in metres, not stretched by its size', () => {
    const scene = read(CLOCK);
    const holder = above(scene, 'Hand').at(-1)!;
    expect(holder.type).toBe('group');
    expect(holder.props).toEqual({ position: [1, 2, 3], rotation: [90, 0, 0] });
    expect(find(scene, 'Hand').props.position).toEqual([0, 0.06, -0.2]);
    expect(above(scene, 'Tip').filter((n) => n.type === 'group').slice(1).map((n) => n.props.position)).toEqual([
      [1, 2, 3], [0, 0.06, -0.2],
    ]);
  });
  it('hidden with it', () => {
    const scene = read(CLOCK.replace('geometry: "cylinder"', 'geometry: "cylinder" visible: false'));
    expect([find(scene, 'Hand').props.visible, find(scene, 'Tip').props.visible]).toEqual([false, false]);
  });
  it('a round thing is as wide as its size says each way from its middle', () => {
    expect(find(read(CLOCK), 'Face').props).toMatchObject({ radius: 1, height: 1 });
    expect(find(read('object "C" { geometry: "cylinder" radius: 0.2 }'), 'C').props.radius).toBeUndefined();
  });
  it('standing on something with parts of its own still works', () => {
    const scene = read(`object "Table" { geometry: "cube" position: [0, 0.5, 0] }
      object "Cup" { geometry: "cube" scale: 0.2 on_top_of: "Table" object "Ear" { geometry: "cube" position: [0.2, 0, 0] scale: 0.1 } }`);
    expect(find(scene, 'Cup').props.position, 'cup and ear together sit in the middle').toEqual([-0.075, 1.1, 0]);
    expect(above(scene, 'Ear').at(-1)!.props.position).toEqual([-0.075, 1.1, 0]);
  });
  it('without world mode, nothing changes', () => {
    for (const scene of [read(CLOCK, false), read(`environment { render_mode: "stereo" } ${CLOCK}`, false)]) {
      expect(above(scene, 'Hand').at(-1)!.id).toBe('Face');
      expect(find(scene, 'Face').props.radius).toBeUndefined();
    }
  });
});

describe('a camera at a distance from a named thing', () => {
  const at = (camera: string, more = '') =>
    find(read(`camera perspective { ${camera} }\nobject "Box" { geometry: "cube" position: [1, 0.5, 0] }\n${more}`, false), '__camera').props;
  it('looks at it from that far, that high', () => {
    const { position, lookAt } = at('target: "Box" distance_m: 2 pitch_deg: 30');
    expect(lookAt).toEqual([1, 0.5, 0]);
    expect(position).toEqual([1, 1.5, 1.732051]);
  });
  it('turned round it, and level when nothing is said', () => {
    expect(at('target: "Box" distance_m: 2 yaw_deg: 90').position).toEqual([3, 0.5, 0]);
    expect(at('target: [0, 1, 0] distance_m: 3').position).toEqual([0, 1, 3]);
  });
  it('does not guess: unknown or doubled names, no real distance, or a position already given', () => {
    for (const wrong of ['target: "Nobody" distance_m: 2', 'target: "Box" distance_m: 0', 'target: "Box" distance_m: "far"', 'target: "Box"', 'distance_m: 2'])
      expect(at(wrong).position, wrong).toBeUndefined();
    expect(at('target: "Box" distance_m: 2', 'object "Box" { geometry: "cube" }').position).toBeUndefined();
    expect(at('target: "Box" distance_m: 2 position: [9, 9, 9]')).toMatchObject({ position: [9, 9, 9] });
  });
});

describe('a material the scene names itself', () => {
  const PINE = 'material "pine" @advanced_pbr { base_color: "#d9c4a0" roughness: 0.6 metallic: 0.25 }';
  it('gives its look, and the thing\'s own colour and settings win', () => {
    const scene = read(`${PINE} object "A" { geometry: "cube" material: "pine" } object "B" { geometry: "cube" material: "pine" color: "#ff0000" roughness: 0.1 }
      object "C" { geometry: "cube" roughness: 0.1 material: "pine" }`, false);
    expect(find(scene, 'C').props.materialProps.roughness, 'said before the material').toBe(0.1);
    expect(find(scene, 'A').props.materialProps).toEqual({ color: '#d9c4a0', roughness: 0.6, metalness: 0.25 });
    expect(find(scene, 'B').props.materialProps).toEqual({ roughness: 0.1, metalness: 0.25 });
    expect(find(scene, 'B').props.color).toBe('#ff0000');
  });
  it('is used before a built-in one of the same name, in templates and in parts too', () => {
    const scene = read(`material "gold" { base_color: "#112233" } template "T1" { geometry: "cube" material: "gold" }
      object "A" using "T1" { object "In" using "T1" { position: [0, 1, 0] } }`);
    for (const id of ['A', 'In']) expect(find(scene, id).props.materialProps).toEqual({ color: '#112233' });
  });
  it('never brings a picture along', () => {
    const scene = read('material "m" { base_color: "wood.png" roughness: 0.5 albedo_map: "https://example.com/a.png" } object "A" { geometry: "cube" material: "m" }', false);
    expect(find(scene, 'A').props.materialProps).toEqual({ roughness: 0.5 });
  });
});

describe('hollow', () => {
  it('a box with real walls is not see-through; without them the old look stays', () => {
    const look = (config: string, shape = 'cube') => find(read(`object "B" { @hollow ${config} geometry: "${shape}" }`, false), 'B').props.materialProps ?? {};
    expect(look('{ wall_thickness: 0.1 }')).toEqual({});
    expect(look('')).toMatchObject({ transparent: true, opacity: 0.9 });
    expect(look('{ wall_thickness: 0.1 }', 'sphere')).toMatchObject({ opacity: 0.9 });
    expect(find(read('object "B" { @hollow { wall_thickness: 0.1 } geometry: "cube" opacity: 0.5 }', false), 'B').props.materialProps.opacity).toBe(0.5);
  });
});
