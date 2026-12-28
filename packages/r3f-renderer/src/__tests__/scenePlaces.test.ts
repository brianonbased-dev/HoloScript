/**
 * Do things placed by "on top of" and "next to" really touch? Measured on the shapes three.js
 * makes from what the window draws (getGeometry), not on core's own idea of their size.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { R3FNode } from '@holoscript/core';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import { getGeometry } from '../utils/materialUtils';
import { HoloCrystalGeometry, HoloOutlineGeometry } from '../utils/outlineGeometry';
import { sceneForWindow } from '../utils/sceneForWindow';

/** The shapes three.js has, and the two outlineGeometry.ts makes. */
const MAKERS = { ...THREE, HoloCrystalGeometry, HoloOutlineGeometry } as Record<string, any>;
function geometryOf(props: Record<string, any>): THREE.BufferGeometry {
  const element = getGeometry(props.hsType || 'box', props.size || 1, props) as any;
  return new MAKERS[element.type[0].toUpperCase() + element.type.slice(1)](...element.props.args);
}

/** The box around everything drawn for `id`, in the scene, as MeshNode nests it. */
function boxes(body: string) {
  const parsed = parseHolo(`composition "S" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  const plain = toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode;
  const found = new Map<string, THREE.Box3>();
  const left: string[] = [];
  const walk = (node: R3FNode, frame: THREE.Matrix4, over: string[]) => {
    const p = node.props as Record<string, any>;
    const turn = p.rotation ?? [0, 0, 0];
    const size = typeof p.scale === 'number' ? [p.scale, p.scale, p.scale] : (p.scale ?? [1, 1, 1]);
    const own = frame.clone().multiply(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...(p.position ?? [0, 0, 0])),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(turn[0], turn[1], turn[2])),
        new THREE.Vector3(...size)
      )
    );
    const names = node.id ? [...over, node.id] : over;
    if ((node as any).placeLeftOut) left.push(node.id!);
    if (node.type === 'mesh') {
      const at = geometryOf(p).getAttribute('position');
      const v = new THREE.Vector3();
      for (let i = 0; i < at.count; i++) {
        v.fromBufferAttribute(at, i).applyMatrix4(own);
        for (const n of names) found.set(n, (found.get(n) ?? new THREE.Box3()).expandByPoint(v));
      }
    }
    // MeshNode places the parts of a thing from it, turned with it. The size of a thing is its own.
    const holds = frame.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(p.partsTurn ?? [0, 0, 0]))).setPosition(...((p.position ?? [0, 0, 0]) as [number, number, number])));
    for (const child of node.children ?? []) walk(child, node.type === 'mesh' ? holds : own, names);
  };
  walk(sceneForWindow(plain), new THREE.Matrix4(), []);
  return { of: (id: string) => found.get(id)!, left };
}
const thing = (id: string, shape: string, more: string) => `object "${id}" { geometry: "${shape}" ${more} }`;

const SHAPES: Array<[string, string]> = [
  ['box', ''], ['cube', 'size: 1.4'], ['sphere', ''], ['sphere', 'radius: 0.8'], ['orb', ''],
  ['cylinder', ''], ['cylinder', 'radiusTop: 0.2 radiusBottom: 0.9 height: 1.7'], ['cylinder', 'radialSegments: 6'],
  ['cone', ''], ['cone', 'radius: 0.7 height: 2 radialSegments: 5'], ['pyramid', ''], ['torus', ''], ['ring', ''],
  ['circle', 'radius: 0.6'], ['disc', ''], ['capsule', 'size: 0.7'], ['plane', ''], ['plane', 'width: 2 height: 1'],
  ['star', ''], ['heart', ''], ['gear', ''], ['lightning', ''], ['crystal', ''], ['gem', 'size: 0.5'], ['diamond', ''],
  ['hull', ''], ['spline', ''], ['membrane', ''],
];
const TURNS = ['', 'rotation: [30, 50, 20]', 'rotation: [0, 0, 90] scale: [1.5, 0.5, 2]', 'rotation: [0, 0, 45]', 'scale: [2, 0.4, 0.9]'];
const CLOSE = 0.012; // three.js draws round things with 32 flat sides

describe('placed things touch, whatever their shape, turn and size', () => {
  for (const [shape, more] of SHAPES) {
    it(`${shape} ${more}`, () => {
      for (const turn of TURNS) {
        const under = boxes(`${thing('T', shape, `${more} ${turn} position: [1, 2, 3]`)}\n${thing('A', 'box', 'on_top_of: "T" scale: 0.3')}\n${thing('B', 'box', 'next_to: ["T", "left"] scale: 0.3')}`);
        const over = boxes(`${thing('T', 'box', 'position: [1, 2, 3]')}\n${thing('A', shape, `${more} ${turn} on_top_of: "T"`)}\n${thing('B', shape, `${more} ${turn} next_to: ["T", "front"]`)}`);
        const say = `${shape} ${more} ${turn}`;
        expect([under.left, over.left], say).toEqual([[], []]);
        for (const s of [under, over]) expect(Math.abs(s.of('A').min.y - s.of('T').max.y), `${say} on top`).toBeLessThan(CLOSE);
        expect(Math.abs(under.of('T').min.x - under.of('B').max.x - 0.1), `${say} left gap`).toBeLessThan(CLOSE);
        expect(Math.abs(over.of('B').min.z - over.of('T').max.z - 0.1), `${say} front gap`).toBeLessThan(CLOSE);
        for (const s of [under, over]) expect(Math.abs(s.of('B').min.y - s.of('T').min.y), `${say} ground`).toBeLessThan(CLOSE);
        const mid = (b: THREE.Box3) => b.getCenter(new THREE.Vector3());
        for (const s of [under, over]) {
          expect(Math.abs(mid(s.of('A')).x - mid(s.of('T')).x), `${say} middle`).toBeLessThan(CLOSE);
          expect(Math.abs(mid(s.of('A')).z - mid(s.of('T')).z), `${say} middle`).toBeLessThan(CLOSE);
        }
      }
    });
  }
  for (const mode of ['', 'environment { render_mode: "world" }'])
    it(`when they have parts, or are one, of a thing that is turned ${mode}`, () => {
      const base = thing('T', 'box', 'position: [1, 2, 3]');
      const part = thing('Foot', 'box', 'position: [0.2, -1, 0] scale: 0.2');
      const with_parts = boxes(`${mode}\n${base}\nobject "A" { geometry: "sphere" rotation: [0, 40, 20] on_top_of: "T"\n ${part} }`);
      expect(with_parts.left).toEqual([]);
      expect(Math.abs(with_parts.of('A').min.y - with_parts.of('T').max.y)).toBeLessThan(CLOSE);
      expect(with_parts.of('A').max.y - with_parts.of('A').min.y, 'the foot is still where it was on it').toBeGreaterThan(1.4);
      const is_part = boxes(`${mode}\n${base}\nobject "Owner" { geometry: "box" position: [4, 1, 0] rotation: [0, 90, 0] scale: 3\n ${thing('B', 'box', 'on_top_of: "T"')} }`);
      expect(is_part.left).toEqual([]);
      const [b, t] = [is_part.of('B'), is_part.of('T')];
      expect(Math.abs(b.min.y - t.max.y)).toBeLessThan(CLOSE);
      expect(b.getCenter(new THREE.Vector3()).setY(0).distanceTo(new THREE.Vector3(1, 0, 3))).toBeLessThan(CLOSE);
    });
  for (const mode of ['', 'environment { render_mode: "world" }'])
    it(`each repeated thing has its own parts by it ${mode}`, () => {
      const s = boxes(`${mode}\nrepeat 4 { turn: 90 move: [0, 1, 0] object "A" { geometry: "box" position: [5, 0, 0]\n ${thing('Hand', 'box', 'position: [1, 0, 0] scale: 0.2')} } }`);
      const middle = (id: string) => s.of(id).getCenter(new THREE.Vector3());
      [[6, 0, 0], [0, 1, -6], [-6, 2, 0], [0, 3, 6]].forEach((at, i) => expect(middle(`Hand ${i + 1}`).distanceTo(new THREE.Vector3(...at))).toBeLessThan(CLOSE));
    });
  it('inside turned groups, and with parts', () => {
    const s = boxes(
      `spatial_group "G" { position: [1, 0, 2] rotation: [10, 40, -15] scale: [1.5, 1, 0.7]\n ${thing('T', 'heart', 'rotation: [20, 0, 0]')} }\n` +
        `spatial_group "H" { position: [-4, 1, 0] rotation: [0, 70, 30] scale: 0.5\n object "A" { geometry: "torus" on_top_of: "T"\n ${thing('Part', 'box', 'position: [0, -1, 0] scale: 0.2')} } }`
    );
    expect(s.left).toEqual([]);
    expect(Math.abs(s.of('A').min.y - s.of('T').max.y)).toBeLessThan(CLOSE);
  });
});
