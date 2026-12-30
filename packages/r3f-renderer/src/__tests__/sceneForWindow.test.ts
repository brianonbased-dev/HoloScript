/** Step 2 of the language plan: what a scene's own words mean once the window reads them. */
import { describe, it, expect } from 'vitest';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import type { R3FNode } from '@holoscript/core';
import { findNode, sceneForWindow } from '../utils/sceneForWindow';
import { SKY_WORDS, skyNamed, skyPixels } from '../utils/skies';
import { Euler, Group, Material, Mesh, Vector3 } from 'three';
import { remakeSurfaces } from '../components/SceneSurroundings';
import { signLines, MAX_SIGN_CHARS } from '../components/TextSign';

function read(body: string): (id: string) => Record<string, any> {
  const parsed = parseHolo(`composition "S" {\n${body}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  const plain = toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as unknown as R3FNode;
  const before = JSON.stringify(plain);
  const scene = sceneForWindow(plain);
  expect(JSON.stringify(plain), 'the scene it was given is left alone').toBe(before);
  const find = (node: R3FNode, id: string): R3FNode | undefined =>
    node.id === id ? node : (node.children ?? []).map((c) => find(c, id)).find(Boolean);
  return (id) => {
    const node = find(scene, id);
    expect(node, id).toBeDefined();
    return node!.props;
  };
}
const thing = (id: string, shape: string, more = '') => `object "${id}" {\n  geometry: "${shape}"\n  ${more}\n}`;

describe('angles', () => {
  it('are degrees, for a thing and for a group, and only turned once', () => {
    const get = read(`spatial_group "G" {\n  rotation: [0, 180, 0]\n  ${thing('A', 'cube', 'rotation: [90, 0, -45]')}\n}`);
    expect(get('A').rotation[0]).toBeCloseTo(Math.PI / 2, 10);
    expect(get('A').rotation[2]).toBeCloseTo(-Math.PI / 4, 10);
    expect(get('G').rotation[1]).toBeCloseTo(Math.PI, 10);
  });
});

describe('parts', () => {
  it('stand once from their owner, also in a scene of real sizes', () => {
    const lamp = 'object "Lamp" { position: [2, 0, 0] rotation: [0, 90, 0] object "Bulb" { geometry: "sphere" position: [0, 3, 0] } }';
    for (const mode of ['', 'environment { render_mode: "world" }']) {
      const { ast } = parseHolo(`composition "T" { ${mode} ${lamp} }`);
      const way = (node: R3FNode): R3FNode[] => {
        if (node.id === 'Bulb') return [node];
        const on = (node.children ?? []).map(way).find((found) => found.length) ?? [];
        return on.length ? [node, ...on] : [];
      };
      const path = way(sceneForWindow(toPlainSceneIR(new SceneIRCompiler({}).compileComposition(ast!)) as R3FNode));
      expect(path.map(({ props }) => props.position).filter(Boolean), mode).toEqual([[2, 0, 0], [0, 3, 0]]);
      expect(path.filter(({ props }) => props.rotation), mode).toHaveLength(1);
    }
  });
});

describe('planes', () => {
  it('lies flat when nothing says otherwise, as wide and deep as written', () => {
    const get = read(`${thing('A', 'plane')}\n${thing('B', 'plane', 'scale: [20, 1, 10]')}\n${thing('C', 'plane', 'scale: 6')}`);
    for (const id of ['A', 'B', 'C']) expect(get(id).rotation[0], id).toBeCloseTo(-Math.PI / 2, 10);
    expect(get('B').scale).toEqual([20, 10, 1]);
  });
  it('stands up when its numbers make it a sign, or it is turned by hand', () => {
    const get = read(`${thing('Sign', 'plane', 'scale: [4, 2, 0.1]')}\n${thing('Wall', 'plane', 'rotation: [0, 0, 0]')}\n${thing('Floor', 'plane', 'rotation: [-90, 0, 0]\n  scale: [20, 10, 1]')}`);
    expect(get('Sign').rotation ?? [0, 0, 0]).toEqual([0, 0, 0]);
    expect(get('Wall').rotation).toEqual([0, 0, 0]);
    expect(get('Floor').rotation[0]).toBeCloseTo(-Math.PI / 2, 10);
    expect(get('Floor').scale).toEqual([20, 10, 1]);
  });
  it('is a sign when it is wide, low and has no thickness, however it is turned', () => {
    const get = read(`${thing('A', 'plane', 'scale: [2, 0.5, 1]')}\n${thing('B', 'plane', 'scale: [1, 0.5, 1]\n  rotation: [0, 90, 0]')}`);
    expect(get('A').rotation ?? [0, 0, 0]).toEqual([0, 0, 0]);
    expect(get('A').scale).toEqual([2, 0.5, 1]);
    expect(get('B').rotation).toEqual([0, Math.PI / 2, 0]);
    expect(get('B').scale).toEqual([1, 0.5, 1]);
  });
  it('is a floor that is then turned, when it is written as a floor', () => {
    const get = read(`${thing('Ceiling', 'plane', 'scale: [20, 1, 10]\n  rotation: [180, 0, 0]')}\n${thing('Tilted', 'plane', 'scale: [20, 1, 10]\n  rotation: [10, 45, 20]')}`);
    const faces = (id: string) => new Vector3(0, 0, 1).applyEuler(new Euler(...(get(id).rotation as [number, number, number])));
    const up = (...degrees: number[]) =>
      new Vector3(0, 1, 0).applyEuler(new Euler(...(degrees.map((n) => (n * Math.PI) / 180) as [number, number, number])));
    expect(get('Ceiling').scale).toEqual([20, 10, 1]);
    expect(faces('Ceiling').distanceTo(new Vector3(0, -1, 0))).toBeLessThan(1e-9);
    expect(faces('Tilted').distanceTo(up(10, 45, 20))).toBeLessThan(1e-9);
  });
});

describe('cones', () => {
  it('are round unless the scene counts the sides', () => {
    const get = read(`${thing('A', 'cone')}\n${thing('B', 'cone', 'radialSegments: 5')}`);
    expect(get('A').radialSegments).toBe(32);
    expect(get('B').radialSegments).toBe(5);
  });
});

describe('shadows', () => {
  it('are off until something asks, and then everything catches them', () => {
    expect(read(thing('A', 'cube'))('A').sceneShadow).toBeUndefined();
    expect(read(thing('A', 'cube', 'cast_shadows: false'))('A').sceneShadow).toBeUndefined();
    const get = read(`${thing('A', 'cube', 'cast_shadows: true')}\n${thing('B', 'cube')}\n${thing('C', 'cube', '@shadow\n  receive_shadows: false')}`);
    expect(get('A').sceneShadow).toEqual({ cast: true, receive: true });
    expect(get('B').sceneShadow).toEqual({ cast: false, receive: true });
    expect(get('C').sceneShadow).toEqual({ cast: true, receive: false });
  });

  it('asked for by the scene, everything casts one but what says no', () => {
    const things = `${thing('A', 'cube')}\n${thing('B', 'cube', 'cast_shadows: false')}\nspatial_group "G" {\n${thing('C', 'cube')}\n}`;
    const get = read(`environment { shadows: true }\n${things}`);
    expect(get('A').sceneShadow).toEqual({ cast: true, receive: true });
    expect(get('B').sceneShadow).toEqual({ cast: false, receive: true });
    expect(get('C').sceneShadow).toEqual({ cast: true, receive: true });
    expect(read(things)('A').sceneShadow).toBeUndefined();
  });

  it('switched on later, every surface already drawn is made again, or it could not catch one', () => {
    const [one, two, three] = [new Material(), new Material(), new Material()];
    const scene = new Group().add(new Mesh(undefined, one), new Group().add(new Mesh(undefined, [two, three])));
    remakeSurfaces(scene);
    expect([one, two, three].map((m) => m.version)).toEqual([1, 1, 1]);
  });

  it('refused by the scene, nothing casts one', () => {
    expect(read(`environment { shadows: false }\n${thing('A', 'cube', 'cast_shadows: true')}`)('A').sceneShadow).toBeUndefined();
  });
});

describe('skies', () => {
  it('are named by a word, not by part of one or by a file', () => {
    expect(skyNamed('Forest_Sunset')).toBe('sunset');
    expect(skyNamed('concert_hall_night')).toBe('night');
    for (const no of ['knight', 'night.hdr', 'https://x/night', '', undefined, 3]) expect(skyNamed(no), String(no)).toBeNull();
  });
  it('each has its own picture, wide enough to reflect, and the night has stars', () => {
    const seen = new Set<string>();
    for (const sky of new Set(SKY_WORDS.map(([, s]) => s))) {
      const { data, width, height } = skyPixels(sky);
      expect(data).toHaveLength(width * height * 4);
      // three.js sizes reflections from the width; a narrow sky made metal black (seen 2026-12-22).
      expect(width).toBe(height * 2);
      expect(height).toBeGreaterThanOrEqual(256);
      const top = ((height - 1) * width) * 4;
      seen.add([...data.slice(top, top + 3)].join());
      let stars = 0;
      if (sky === 'night') for (let i = 0; i < data.length; i += 4) if (data[i] >= 130 && data[i] === data[i + 2]) stars++;
      if (sky === 'night') expect(stars).toBeGreaterThan(1000);
      expect(Buffer.compare(skyPixels(sky).data, data), 'the same every time').toBe(0);
    }
    expect(seen.size).toBe(6);
  });
  it('reaches the renderer from a scene', () => {
    const parsed = parseHolo('composition "S" { environment { skybox: "night" fog: { color: "#ffffff", near: 2, far: 9 } } }');
    const scene = new SceneIRCompiler({}).compileComposition(parsed.ast!);
    expect(findNode(scene, 'Environment')?.props.preset).toBe('night');
    expect(findNode(scene, 'fog')?.props).toMatchObject({ near: 2, far: 9 });
  });
});

describe('signs', () => {
  it('have the lines written, and a very long one is cut with a mark', () => {
    expect(signLines('A\\nB')).toEqual(['A', 'B']);
    expect(signLines(7)).toEqual(['7']);
    for (const none of ['', '  ', undefined, {}]) expect(signLines(none)).toEqual([]);
    const [long] = signLines('x'.repeat(5000));
    expect(long).toHaveLength(MAX_SIGN_CHARS);
    expect(long.endsWith('…')).toBe(true);
  });
});
