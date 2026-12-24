/**
 * The ready-made beach (Joseph's yes, 2026-12-24): one press and you are standing in a world.
 *
 *   1. It opens with no request and no sign-in, as the visitor's own scene.
 *   2. The window shows all of it: its data is what Studio reads from its text, nothing missing.
 *   3. In it, put together as the window does: you stand on the sand, a palm stops you, the
 *      coconuts land, and you can walk down into the water.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BoxGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, Scene, SphereGeometry, Vector3 } from 'three';

import { sceneForWindow } from '../../r3f-renderer/src/utils/sceneForWindow';
import { bodyOf } from '../../r3f-renderer/src/utils/sceneBodies';
import { Falling } from '../../r3f-renderer/src/utils/falling';
import { EYES, Walker } from '../../r3f-renderer/src/utils/walker';
import { BEACH_CODE, BEACH_SCENE } from '../lib/beach';
import { readScene } from '../lib/sceneFromCode';
import { MSG_BEACH, noteIn } from '../lib/useBuild';

type Three = [number, number, number];

describe('the ready-made beach', () => {
  it('is all shown, and its data is what Studio reads from its text', () => {
    const read = readScene(BEACH_CODE);
    expect(read).toMatchObject({ ok: true, missing: [] });
    if (read.ok && JSON.stringify(read.scene) !== JSON.stringify(BEACH_SCENE)) {
      throw new Error(`lib/beach.ts: BEACH_SCENE is out of date. Put this there:\n${JSON.stringify(read.scene)}`);
    }
  });

  it('is on the page, opened by its button, and says what it is', () => {
    const page = readFileSync(path.join(__dirname, '../pages/index.tsx'), 'utf8');
    expect(page).toMatch(/onClick=\{\(\) => openBeach\(\)\}[^>]*>\s*Open a beach to walk on|openBeach\(\)[\s\S]{0,80}Open a beach to walk on/);
    expect(MSG_BEACH).toMatch(/beach/);
    // On the next visit it says "Welcome back", not that it was just opened.
    expect(noteIn(MSG_BEACH)).toBe('');
  });

  /** The beach as the window draws it: MeshNode's holder and mesh for each thing. */
  function beach() {
    const root = new Scene();
    const named = new Map<string, Mesh>();
    const shapes: Record<string, () => Mesh> = {
      cube: () => new Mesh(new BoxGeometry(1, 1, 1)),
      sphere: () => new Mesh(new SphereGeometry(0.5, 32, 32)),
      cylinder: () => new Mesh(new CylinderGeometry(0.5, 0.5, 1, 32)),
      cone: () => new Mesh(new ConeGeometry(0.5, 1, 32)),
    };
    for (const node of sceneForWindow(BEACH_SCENE as never).children ?? []) {
      if (node.type !== 'mesh') continue;
      const props = node.props as { hsType: string; position?: Three; rotation?: Three; scale?: Three };
      const mesh = (shapes[props.hsType] ?? shapes.cube)();
      mesh.position.set(...(props.position ?? [0, 0, 0]));
      mesh.rotation.set(...(props.rotation ?? [0, 0, 0]));
      mesh.scale.set(...(props.scale ?? [1, 1, 1]));
      mesh.userData.body = bodyOf(node.props);
      root.add(new Group().add(mesh));
      named.set(String(node.id), mesh);
    }
    root.updateMatrixWorld(true);
    return { root, where: (name: string) => named.get(name)!.getWorldPosition(new Vector3()) };
  }
  function standing(root: Scene) {
    const walker = new Walker();
    walker.see(root);
    const camera = (BEACH_SCENE as { children: { type: string; props: { position: Three; lookAt: Three } }[] }).children.find((c) => c.type === 'Camera')!.props;
    walker.start(camera.position, camera.lookAt);
    return walker;
  }
  const go = (walker: Walker, x: number, z: number, metres: number) => {
    for (let gone = 0; gone < metres; gone += 0.04) {
      walker.walk(x * 0.04, z * 0.04);
      walker.settle(1 / 60);
    }
  };

  it('you stand on the sand at eye height where you look from', () => {
    const walker = standing(beach().root);
    expect(walker.feet.toArray().map((n) => Math.round(n * 100) / 100)).toEqual([0.4, 0, 7]);
    expect(walker.eyes).toBe(EYES);
  });

  it('a palm stops you', () => {
    const { root, where } = beach();
    const walker = standing(root);
    const trunk = where('Trunk1');
    walker.feet.set(trunk.x, 0, trunk.z + 3);
    let nearest = Infinity;
    for (let i = 0; i < 150; i++) {
      walker.walk(0, -0.04);
      nearest = Math.min(nearest, Math.hypot(walker.feet.x - trunk.x, walker.feet.z - trunk.z));
    }
    expect(nearest).toBeGreaterThan(0.4);
  });

  it('the coconuts and the ball land on the sand', () => {
    const { root, where } = beach();
    const falling = new Falling();
    const from = where('Coconut').y;
    for (let i = 0; i < 60 * 8; i++) falling.update(root, 1 / 60);
    expect(from).toBeGreaterThan(3);
    expect(where('Coconut').y).toBeCloseTo(0.15, 1);
    expect(where('Coconut2').y).toBeCloseTo(0.15, 1);
    expect(where('BeachBall').y).toBeCloseTo(0.27, 1);
  });

  it('you can walk down into the water, over no edge and no step', () => {
    const walker = standing(beach().root);
    const heights: number[] = [];
    for (let i = 0; i < 60; i++) {
      go(walker, 0, -1, 0.4);
      heights.push(walker.feet.y);
    }
    expect(walker.feet.z).toBeLessThan(-14);
    expect(heights.at(-1)).toBeLessThan(-0.8);
    heights.forEach((y, i) => i && expect(Math.abs(y - heights[i - 1])).toBeLessThan(0.1));
  });
});
