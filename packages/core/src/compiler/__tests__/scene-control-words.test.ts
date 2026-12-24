/** A `controls` block: what visitors may do besides walk, and how that is shown to them. */
import { describe, expect, it } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler, type R3FNode } from '../SceneIRCompiler';
import { toPlainSceneIR } from '../SceneIRTsxEmitter';

function scene(inside: string): R3FNode {
  const parsed = parseHolo(`composition "S" {\n object "Ball" { geometry: "sphere" }\n ${inside}\n}`);
  expect(parsed.errors ?? []).toEqual([]);
  return toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)) as R3FNode;
}

describe('controls', () => {
  it('a scene without the block says nothing about them', () => {
    expect(scene('')).not.toHaveProperty('controls');
    expect(scene('')).not.toHaveProperty('controlsLeftOut');
  });
  it('says which moves, how they are shown and for how long', () => {
    const read = scene('controls { moves: ["fly", "jump"] show: "shapes" until: "used" }');
    expect(read.controls).toEqual({ moves: ['jump', 'fly'], show: 'shapes', until: 'used' });
    expect(read.controlsLeftOut).toBeUndefined();
    expect(read.children!.some((child) => child.id === 'Ball')).toBe(true);
    expect(scene('controls { until: 6 }').controls!.until).toBe(6);
  });
  it('what it leaves out is as without the block', () => {
    expect(scene('controls { }').controls).toEqual({ moves: [], show: 'words', until: 'always' });
    expect(scene('controls { moves: "jump" }').controls!.moves).toEqual(['jump']);
  });
  it('each can have another shape, colour, turn or size', () => {
    const { controls } = scene('controls {\n  show: "shapes"\n  jump: { geometry: "star" color: "#ffd166" rotation: [0, 0, 90] scale: 0.8 }\n  walk: { geometry: "torus" }\n}');
    expect(controls!.shapes).toEqual({ jump: { geometry: 'star', color: '#ffd166', rotation: [0, 0, 90], scale: [0.8, 0.8, 0.8] }, walk: { geometry: 'torus' } });
  });
  it('what cannot be followed is named, and the rest still counts', () => {
    const read = scene('controls { moves: ["walk", "swim", "jump"] show: "smoke" until: -2 noise: 3 jump: { geometry: "dragon" scale: 40 color: "https://x.example/a" } }');
    expect(read.controls).toEqual({ moves: ['jump'], show: 'words', until: 'always' });
    expect(read.controlsLeftOut).toEqual(['swim', 'show', 'until', 'noise', 'jump geometry', 'jump scale', 'jump color']);
  });
  it('`controls:` as a setting stays what it was', () => {
    expect(scene('controls: { type: "orbit" }')).not.toHaveProperty('controls');
  });
});
