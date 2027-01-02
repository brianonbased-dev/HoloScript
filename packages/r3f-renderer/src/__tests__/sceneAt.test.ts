/**
 * Where things are after so many seconds, as `holoscript ask` says it. Held to sums done by hand, and to
 * the window Studio shows at four speeds of screen: what is said and what is seen must be one thing.
 */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { act, createRoot, extend } from '@react-three/fiber';
import { Box3, Vector3, type Mesh, type Object3D } from 'three';
import * as three from 'three';
import { describe, expect, it } from 'vitest';
import { SceneIRCompiler, type R3FNode } from '@holoscript/core';
import { toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import { parseHolo } from '@holoscript/core/parser';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';
import { sceneAt, type ThingAt } from '../sceneAt';

extend(three as never);

function read(code: string): R3FNode {
  const parsed = parseHolo(code);
  expect(parsed.errors ?? []).toEqual([]);
  return toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode;
}
const FLOOR = 'object "Floor" { geometry: "box" position: [0, -0.05, 0] scale: [20, 0.1, 20] }';
async function ask(body: string, seconds: number): Promise<Record<string, ThingAt>> {
  const { things } = await sceneAt(read(`composition "S" {\n${body}\n}`), seconds);
  return Object.fromEntries(things.map((thing) => [thing.name, thing]));
}
const ball = (name: string, at: string, size = 0.2, physics = '@physics') => `object "${name}" { ${physics} geometry: "sphere" position: ${at} scale: [${size}, ${size}, ${size}] }`;

describe('a fall is as far as a real one', () => {
  it.each([0.25, 0.5, 1])('after %f seconds, whatever its size and weight', async (seconds) => {
    const { Small, Big } = await ask(`${FLOOR}\n${ball('Small', '[0, 10, 0]')}\n${ball('Big', '[3, 10, 0]', 1.5, '@physics(mass: 40)')}`, seconds);
    for (const [thing, half] of [[Small, 0.1], [Big, 0.75]] as const) {
      expect(Math.abs(thing.middle[1] - (10 - (9.81 * seconds ** 2) / 2))).toBeLessThan(0.01);
      expect(thing.middle[1] - thing.lowest).toBeCloseTo(half, 4);
      expect(thing).toMatchObject({ standsOn: [], moving: true, falls: true, atSpeedLimit: false });
    }
  });

  it('is counted in whole steps, the nearest', async () => {
    const at = await sceneAt(read(`composition "S" { ${FLOOR} ${ball('B', '[0, 10, 0]')} }`), 0.1234);
    expect(at.steps).toBe(22);
    expect(at.seconds).toBeCloseTo(22 / 180, 12);
    expect(at.things[1].middle[1]).toBeCloseTo(10 - (9.81 * (22 / 180) ** 2) / 2, 3);
  });

  it('says so when a fall was held to the most anything here does', async () => {
    const { B } = await ask(`${FLOOR}\n${ball('B', '[0, 40, 0]')}`, 2);
    expect(B.atSpeedLimit).toBe(true);
  });
});

describe('what holds a thing up', () => {
  const TABLE = 'object "Table" { geometry: "box" position: [0, 0.375, 0] scale: [1.6, 0.75, 0.9] }';
  const mug = (up: number, more = '') => `object "Mug" { ${more} geometry: "cylinder" position: [0, ${up}, 0] scale: [0.08, 0.12, 0.08] }`;

  it('names the table under a mug, and the floor under the table', async () => {
    const { Mug, Table, Floor } = await ask(`${FLOOR}\n${TABLE}\n${mug(0.81)}`, 0);
    expect(Mug).toMatchObject({ standsOn: ['Table'], pushedInto: [], moving: false, falls: false });
    expect(Table.standsOn).toEqual(['Floor']);
    expect(Floor.lowest).toBeCloseTo(-0.1, 4);
  });

  it('does not call a mug 2 cm above the table standing, nor one 2 mm above it', async () => {
    expect((await ask(`${FLOOR}\n${TABLE}\n${mug(0.83)}`, 0)).Mug).toMatchObject({ standsOn: [], pushedInto: [] });
    expect((await ask(`${FLOOR}\n${TABLE}\n${mug(0.812)}`, 0)).Mug.standsOn).toEqual([]);
  });

  it('says how far a thing is sunk into what is under it', async () => {
    const { Mug } = await ask(`${FLOOR}\n${TABLE}\n${mug(0.78)}`, 0);
    expect(Mug).toMatchObject({ standsOn: [], pushedInto: [{ name: 'Table', by: 0.03 }] });
  });

  it('does not count a thing beside it, or one it only touches along an edge', async () => {
    const { Box } = await ask(`${FLOOR}\nobject "Low" { geometry: "box" position: [0, 0.5, 0] scale: [1, 1, 1] }\nobject "Box" { geometry: "box" position: [1, 1.5, 0] scale: [1, 1, 1] }`, 0);
    expect(Box.standsOn).toEqual([]);
  });

  it('a box that fell on a box', async () => {
    const { Top, Low } = await ask(`${FLOOR}\nobject "Low" { @physics geometry: "box" position: [0, 0.5, 0] scale: [1, 1, 1] }\nobject "Top" { @physics geometry: "box" position: [0.2, 1.4, 0] scale: [0.5, 0.5, 0.5] }`, 2);
    expect(Top).toMatchObject({ standsOn: ['Low'], moving: false });
    expect(Low).toMatchObject({ standsOn: ['Floor'], moving: false });
    // The physics lets the pile settle a little, and that is said too.
    expect(Low.pushedInto[0].by).toBeLessThan(0.002);
  });

  it('a box on a tilted board, and a ball on one', async () => {
    const board = 'object "Board" { geometry: "box" position: [0, 1, 0] rotation: [0, 0, 20] scale: [4, 0.1, 2] @physics(type: "static", friction: 1.5) }';
    const { Box } = await ask(`${FLOOR}\n${board}\nobject "Box" { @physics(friction: 1.5) geometry: "box" position: [0, 1.6, 0] scale: [0.4, 0.4, 0.4] }`, 1);
    expect(Box.standsOn).toEqual(['Board']);
    const { B } = await ask(`${FLOOR}\n${board}\n${ball('B', '[1, 1.75, 0]')}`, 0.5);
    expect(B).toMatchObject({ standsOn: ['Board'], moving: true });
  });

  it('a ball the wind pushed off a table', async () => {
    const scene = `${FLOOR}\n${TABLE}\n${ball('B', '[0.6, 0.85, 0]', 0.2, '@physics(mass: 0.005)')}\nobject "Fan" { geometry: "box" position: [-1.5, 0.85, 0] scale: [0.1, 0.1, 0.1] @wind(direction: [1, 0, 0], strength: 12) }`;
    expect((await ask(scene, 0)).B.standsOn).toEqual(['Table']);
    const { B } = await ask(scene, 1);
    expect(B.middle[0]).toBeGreaterThan(0.8);
    expect(B.standsOn).toEqual(['Floor']);
  });

  it('the unseen ground, where a scene has no floor', async () => {
    expect((await ask(ball('B', '[0, 1, 0]'), 2)).B).toMatchObject({ standsOn: ['unseen ground'], moving: false });
  });

  it('puts a part where it is in the world, and names the whole it belongs to', async () => {
    const { Shelf, Cup, Hat } = await ask(
      `${FLOOR}\nobject "Shelf" { geometry: "box" position: [2, 1, 3] scale: [1, 0.1, 1] object "Cup" { geometry: "box" position: [0.2, 0.15, 0] scale: [0.2, 0.2, 0.2] } }
      object "Hat" { geometry: "box" position: [2.2, 1.3, 3] scale: [0.1, 0.1, 0.1] }`, 0);
    expect(Cup).toMatchObject({ middle: [2.2, 1.15, 3], lowest: 1.05, standsOn: ['Shelf'], partOf: 'Shelf' });
    expect(Shelf).toMatchObject({ middle: [2, 1, 3], standsOn: [] });
    expect(Hat.standsOn).toEqual(['Shelf']);
  });
});

describe('what is said is what Studio shows', () => {
  const SCENES = [
    'examples/quickstart/3-ball-ramp-with-bouncy-spheres.holo',
    'examples/sample-projects/physics-playground.holo',
    'examples/physics/advanced-physics-showcase.holo',
    'examples/specialized/unity-quest/quest-obstacle-course.holo',
    'examples/gold-game/gold-vault-game.holo',
    'examples/showcase/physics-playground.holo',
    'examples/export-pipelines/export-to-unity.holo',
    'examples/platforms/unreal-scene.holo',
    'examples/hello-world.holo',
    'examples/quickstart/4-networked-spheres.holo',
  ];
  /** Studio's window, at that many pictures a second: the middle of everything drawn. */
  async function window(node: R3FNode, pictures: number, seconds: number): Promise<Vector3[]> {
    const canvas = Object.assign(new EventTarget(), { style: {}, width: 100, height: 100 });
    const gl = { domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {}, xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }) };
    const root = createRoot(canvas as never);
    await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } });
    let state!: { scene: Object3D; advance(at: number): void };
    await act(async () => void (state = root.render(createElement(HoloSceneIRRenderer, { node, falls: true })).getState()));
    for (let i = 0; i <= pictures * seconds; i++) await act(async () => state.advance(i / pictures));
    const places: Vector3[] = [];
    state.scene.updateMatrixWorld(true);
    state.scene.traverseVisible((one) => void ((one as Mesh).isMesh && one.userData.body && one.userData.nodeId && places.push(new Box3().setFromObject(one, true).getCenter(new Vector3()))));
    await act(async () => root.unmount());
    return places;
  }

  it('on ten scenes, with things in the air, at 30, 60, 120 and 144 pictures a second', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    let withMoving = 0;
    for (const file of SCENES) {
      const node = read(readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8'));
      const { things } = await sceneAt(node, 0.5);
      if (things.some(({ moving }) => moving)) withMoving++;
      const said = things.map(({ middle }) => new Vector3(...middle));
      for (const pictures of [30, 60, 120, 144])
        for (const place of await window(node, pictures, 0.5))
          expect(Math.min(...said.map((one) => one.distanceTo(place))), `${file} at ${pictures}, ${place.toArray()}`).toBeLessThan(0.001);
    }
    expect(withMoving).toBeGreaterThanOrEqual(5);
  }, 60_000);
});

it('gives no answer for a scene that cannot be drawn', async () => {
  const broken = { type: 'group', props: {}, children: [{ type: 'mesh', id: 'X', props: { hsType: 'box', get size() { throw new Error('broken'); } } }] };
  await expect(sceneAt(broken as never, 0.1)).rejects.toThrow('broken');
});
