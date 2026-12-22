/**
 * Every movement but flicker looks the same in both previews as in every other HoloScript surface.
 *
 * Neither preview can import core (this package stands alone, and the VS Code preview is a page
 * written as text), so each repeats the formulas. This runs both previews' own code next to
 * core's SceneMotion and compares where the object ends up.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';
import {
  readSceneMotion,
  sceneMotionPose,
  SCENE_MOTIONS,
} from '../../core/src/compiler/SceneMotion';
import { parseHoloScript } from '../src/engine/parser';
import { PreviewRenderer } from '../src/engine/renderer';

afterEach(() => vi.unstubAllGlobals());

type Place = { x: number; y: number; turnY: number; leanZ: number; grow: number };
const HOME = [2, 1, 3] as const;

function placeOf(mesh: THREE.Object3D): Place {
  return {
    x: mesh.position.x - HOME[0],
    y: mesh.position.y - HOME[1],
    turnY: mesh.rotation.y,
    leanZ: mesh.rotation.z,
    grow: mesh.scale.x - 1,
  };
}

/** Run the preview component's own object builder and animation loop, without a screen. */
function inPreview(lines: string, seconds: number): Place {
  const { objects } = parseHoloScript(`orb a { geometry: "sphere" position: [2, 1, 3] ${lines} }`);
  const preview = Object.create(PreviewRenderer.prototype);
  let elapsed = 0;
  let next: (() => void) | undefined;
  vi.stubGlobal('requestAnimationFrame', (frame: () => void) => {
    next = frame;
    return 1;
  });
  const mesh = new THREE.Mesh();
  mesh.position.set(...HOME);
  Object.assign(preview, {
    THREE,
    disposed: false,
    scene: new THREE.Scene(),
    state: { objects: [], animatedObjects: [], particleSystems: [] },
    clock: { getDelta: () => 0.01, getElapsedTime: () => elapsed },
    renderer: { render() {} },
  });
  preview.addObject(objects[0]);
  preview.startAnimationLoop();
  const frames = Math.round(seconds * 100);
  for (let i = 1; i < frames; i++) {
    elapsed = (i + 1) * 0.01;
    next!();
  }
  return placeOf(preview.state.objects[0]);
}

/** Run the VS Code preview's own lines, cut out of the page it writes. */
function inVsCode(lines: string, seconds: number): Place {
  const source = readFileSync(
    path.resolve(__dirname, '../../vscode-extension/src/previewPanel.ts'),
    'utf8'
  );
  const cut = (from: string, to: string) => {
    const start = source.indexOf(from);
    const end = source.indexOf(to, start);
    expect(start, from).toBeGreaterThan(0);
    expect(end, to).toBeGreaterThan(start);
    return source.slice(start, end).replace(/\\\\/g, '\\');
  };
  const read = cut('// Parse animation properties', 'count++;');
  const move = cut('animatedObjects.forEach(item => {', '// Update particle systems');
  const mesh = new THREE.Mesh();
  mesh.position.set(...HOME);
  new Function(
    'props',
    'mesh',
    'elapsed',
    `const position = [2, 1, 3], rotation = [0, 0, 0], scale = [1, 1, 1], animatedObjects = [];
     ${read}
     ${move}`
  )(lines, mesh, seconds);
  return placeOf(mesh);
}

describe.each([
  ['the preview component', inPreview],
  ['the VS Code preview', inVsCode],
])('%s', (_name, run) => {
  // Both previews have a flicker of their own: core's changes how faint a thing is, not where.
  it.each(
    SCENE_MOTIONS.filter((kind) => kind !== 'flicker').flatMap((kind) =>
      [undefined, 0.5, 2].flatMap((speed) => [0.4, 1.3].map((s) => [kind, speed, s] as const))
    )
  )('%s at speed %s after %s s is where core says', (animate, animSpeed, seconds) => {
    const motion = readSceneMotion({ animate, animSpeed })!;
    const expected = sceneMotionPose(motion, seconds * motion.speed);
    const lines = `animate: "${animate}" ${animSpeed === undefined ? '' : `animSpeed: ${animSpeed}`}`;
    const actual = run(lines, seconds);
    for (const key of ['x', 'y', 'turnY', 'leanZ'] as const) {
      expect(actual[key], key).toBeCloseTo(expected[key], 6);
    }
    expect(actual.grow, 'grow').toBeCloseTo(expected.grow ?? 0, 6);
    expect(Object.values(expected).some((v) => Math.abs(v) > 0.05)).toBe(true);
  });
});
