/**
 * `cut` from the text of a scene to what is drawn and what is bumped into, with the real reader,
 * the real shapes and the real house physics. Only the drawing itself is left out.
 */
import { describe, expect, it } from 'vitest';
import { DoubleSide, Group, Mesh, MeshBasicMaterial, Raycaster, Scene, Vector3 } from 'three';
import * as THREE from 'three';
import type { R3FNode } from '@holoscript/core';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import { getGeometry } from '../utils/materialUtils';
import { HoloCutGeometry } from '../utils/cutShape';
import { sceneForWindow } from '../utils/sceneForWindow';
import { bodyOf } from '../utils/sceneBodies';
import { Falling } from '../utils/falling';

const MAKERS = { ...THREE, HoloCutGeometry } as Record<string, any>;
type Said = Record<string, any>;

/** The scene as MeshNode nests it: a holder for each thing, with its mesh and, placed from it, its parts. */
function open(body: string) {
  const parsed = parseHolo(`composition "S" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  const things = new Map<string, Mesh>();
  const nodes = new Map<string, R3FNode & { cutLeftOut?: number }>();
  const make = (node: R3FNode): Group => {
    const p = node.props as Said;
    const holder = new Group();
    const inside = new Group();
    inside.position.set(...((p.position ?? [0, 0, 0]) as [number, number, number]));
    if (node.type === 'mesh') {
      const element = getGeometry(p.hsType, p.size || 1, p) as any;
      const mesh = new Mesh(new MAKERS[element.type[0].toUpperCase() + element.type.slice(1)](...element.props.args), new MeshBasicMaterial({ side: DoubleSide }));
      mesh.position.copy(inside.position);
      if (Array.isArray(p.scale)) mesh.scale.set(...(p.scale as [number, number, number]));
      mesh.userData = { nodeId: node.id, body: bodyOf(p) };
      holder.add(mesh);
      things.set(node.id!, mesh);
    }
    nodes.set(node.id!, node);
    for (const child of node.children ?? []) inside.add(make(child));
    return holder.add(inside);
  };
  const scene = new Scene().add(make(sceneForWindow(toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode)));
  scene.updateMatrixWorld(true);
  const at = (id: string) => things.get(id)!.getWorldPosition(new Vector3());
  return {
    at,
    node: (id: string) => nodes.get(id)!,
    /** How many surfaces a straight line down at x, z meets. */
    down: (id: string, x: number, z: number) => new Raycaster(new Vector3(x, 9, z), new Vector3(0, -1, 0)).intersectObject(things.get(id)!, false),
    /** Where it is after this long. */
    after(seconds: number, id: string) {
      const falling = new Falling();
      for (let i = 0; i < seconds * 60; i++) falling.update(scene, 1 / 60);
      scene.updateMatrixWorld(true);
      return at(id);
    },
  };
}
const FLOOR = 'object "Floor" { geometry: "box" position: [0, -0.5, 0] scale: [20, 1, 20] }';
const CUP = 'geometry: "cylinder" radius: 0.05 height: 0.1';
const HOLE = 'geometry: "cylinder" radius: 0.045 height: 0.09';

describe('a cut', () => {
  it('that ends at the surface opens it, down to the floor it leaves', () => {
    const s = open(`object "Cup" { ${CUP} position: [0, 0.05, 0] cut { ${HOLE} position: [0, 0.005, 0] } }`);
    expect(s.down('Cup', 0.01, 0.003).map(({ point }) => +point.y.toFixed(4) + 0)).toEqual([0.01, 0]);
    expect(s.down('Cup', 0.0474, 0.003).map(({ point }) => +point.y.toFixed(4) + 0)).toEqual([0.1, 0]);
  });

  it('through and through leaves nothing in the way, in metres whatever the thing is stretched to', () => {
    const s = open('object "Wall" { geometry: "box" scale: [4, 1, 2] cut "hatch" { geometry: "box" scale: [1, 1, 1] position: [1, 0, 0] } cut { geometry: "box" scale: [1, 1, 1] position: [-1, 0, 0] } }');
    expect([-1.45, -1, 1, 1.45].map((x) => s.down('Wall', x, 0.1).length)).toEqual([0, 0, 0, 0]);
    expect([-1.6, 0, 1.6].map((x) => s.down('Wall', x, 0.1).length)).toEqual([2, 2, 2]);
  });

  it('in a template is made in everything that uses it, beside its own', () => {
    const s = open(`template "Block" { geometry: "box" scale: [4, 1, 2] cut { geometry: "box" position: [1, 0, 0] } }
      object "Plain" using "Block" {} object "More" using "Block" { cut { geometry: "box" position: [-1, 0, 0] } }`);
    expect([-1, 0, 1].map((x) => s.down('Plain', x, 0.13).length)).toEqual([2, 2, 0]);
    expect([-1, 0, 1].map((x) => s.down('More', x, 0.13).length)).toEqual([0, 2, 0]);
  });

  it('is made in every thing of a repeat', () => {
    const s = open('repeat 3 { move: [6, 0, 0] object "Wall" { geometry: "box" scale: [4, 1, 2] cut { geometry: "box" } } }');
    expect([1, 2, 3].map((n) => [s.down(`Wall ${n}`, 6 * (n - 1), 0.1).length, s.down(`Wall ${n}`, 6 * n - 5, 0.1).length])).toEqual([[0, 2], [0, 2], [0, 2]]);
  });

  it.each([
    ['of a shape with a dent', 'object "A" { geometry: "box" cut { geometry: "star" } }'],
    ['in a ring', 'object "A" { geometry: "torus" cut { geometry: "box" scale: 0.1 } }'],
    ['that leaves nothing', 'object "A" { geometry: "box" cut { geometry: "box" scale: 2 } }'],
    ['of no size', 'object "A" { geometry: "box" cut { geometry: "box" scale: 0 } }'],
  ])('%s is counted as left out, and the thing drawn whole', (_, text) => {
    const { cutLeftOut, props } = open(text).node('A');
    expect([cutLeftOut, (props as Said).cut]).toEqual([1, undefined]);
  });
});

describe('falling with a cut', () => {
  it('a marble goes into a cup and rests on its floor', () => {
    const s = open(`${FLOOR} object "Cup" { ${CUP} position: [0, 0.05, 0] cut { ${HOLE} position: [0, 0.005, 0] } }
      object "Marble" { @physics geometry: "sphere" radius: 0.01 position: [0.01, 0.3, 0] }`);
    const { x, y } = s.after(2, 'Marble');
    expect(y).toBeGreaterThan(0.019);
    expect(y).toBeLessThan(0.021);
    expect(Math.abs(x)).toBeLessThan(0.04);
  });

  it('an upturned cup comes down over a post', () => {
    const s = open(`${FLOOR} object "Post" { geometry: "cylinder" radius: 0.02 height: 0.06 position: [0, 0.03, 0] }
      object "Cup" { @physics ${CUP} position: [0, 0.25, 0] cut { ${HOLE} position: [0, -0.005, 0] } }`);
    expect(s.after(2, 'Cup').y).toBeCloseTo(0.05, 2);
  });

  it('a lid rests on its rim with the part that goes in going in, and stands on that part where there is no jar', () => {
    const lid = (y: number) => `object "Lid" { @physics geometry: "cylinder" radius: 0.05 height: 0.01 position: [0, ${y}, 0] object "Plug" { geometry: "cylinder" radius: 0.04 height: 0.02 position: [0, -0.015, 0] } }`;
    const on = open(`${FLOOR} object "Cup" { ${CUP} position: [0, 0.05, 0] cut { ${HOLE} position: [0, 0.005, 0] } } ${lid(0.2)}`).after(2, 'Lid');
    expect(Math.abs(on.y - 0.105)).toBeLessThan(0.002);
    expect(Math.abs(open(`${FLOOR} ${lid(0.2)}`).after(2, 'Lid').y - 0.025)).toBeLessThan(0.002);
    // With nothing to stand on, the unseen ground is level with the foot of the plug, not of the lid.
    expect(Math.abs(open(lid(0.01)).after(1, 'Lid').y - 0.01)).toBeLessThan(0.002);
  });
});
