import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { derivePromises, type CheckedScene } from './promises';
import { hexToRgb, hueDistance, medianHueError, toHsv } from './colour';

type Core = Record<string, unknown>;
const TEMPLATES = new URL('../../templates/', import.meta.url);
const STARTER = new URL('_starter-three/', TEMPLATES);
const { checkScene } = (await import(new URL('starter/check.js', STARTER).href)) as {
  checkScene(source: string, core: Core): { ok: boolean; scene: CheckedScene | null };
};
const { loadCore } = (await import(new URL('starter/core.js', STARTER).href)) as {
  loadCore(): Promise<Core>;
};
const core = await loadCore();

function sceneOf(template: string, edit: (s: string) => string = (s) => s): CheckedScene {
  const source = edit(readFileSync(new URL(`${template}/src/scene.holo`, TEMPLATES), 'utf8'));
  const report = checkScene(source, core);
  expect(report.ok).toBe(true);
  return report.scene!;
}

describe('sight promises read from the scene', () => {
  it('hello-world: things land, the orb glows, clicks toggle and spawn', () => {
    const { promises, unchecked } = derivePromises(sceneOf('hello-world'));
    expect(promises.map((p) => p.id)).toEqual([
      'seen:Ground',
      'lands:MyCube',
      'lands:GlowOrb',
      'glows:GlowOrb',
      'seen:Button',
      'click-toggles:GlowOrb:GlowOrb',
      'click-spawns:Button:MyCube',
    ]);
    const spawn = promises.find((p) => p.kind === 'click-spawns');
    expect(spawn).toMatchObject({ spawns: 'MyCube', at: [1, 5, -3], color: '#ff4444' });
    expect(promises.find((p) => p.id === 'lands:MyCube')).toMatchObject({ line: 42 });
    expect(promises.find((p) => p.id === 'glows:GlowOrb')).toMatchObject({ color: '#00ffff' });
    // Lights and the text label are not drawable objects; grab and hover are named as unchecked.
    expect(promises.some((p) => /Light|Sun|WelcomeText/.test(p.object))).toBe(false);
    expect(unchecked.join('\n')).toMatch(/MyCube: grabbing and throwing are not checked/);
    expect(unchecked.join('\n')).toMatch(/hover highlight is not checked/);
  });

  it('interactive-gallery: three panels toggle; decorations glow', () => {
    const { promises } = derivePromises(sceneOf('interactive-gallery'));
    const toggles = promises.filter((p) => p.kind === 'click-toggles').map((p) => p.object);
    expect(toggles).toEqual(['PanelWarm', 'PanelCool', 'PanelDream']);
    const glows = promises.filter((p) => p.kind === 'glows').map((p) => p.object);
    expect(glows).toEqual([
      'PanelWarm',
      'PanelCool',
      'PanelDream',
      'Sculpture',
      'RingLeft',
      'RingRight',
    ]);
  });

  it('physics-playground: balls and cubes land; the cone spawns a ball', () => {
    const { promises } = derivePromises(sceneOf('physics-playground'));
    const lands = promises.filter((p) => p.kind === 'lands').map((p) => p.object);
    expect(lands).toEqual([
      'HeavyBall',
      'BouncyBall',
      'StackCube1',
      'StackCube2',
      'StackCube3',
      'HeavyRing',
    ]);
    expect(promises.find((p) => p.kind === 'click-spawns')).toMatchObject({
      object: 'Target',
      spawns: 'BouncyBall',
      at: [0, 4, -7],
    });
  });

  it('names what it cannot check instead of dropping it', () => {
    const scene = sceneOf('hello-world', (s) =>
      s.replace('toggle_trait(event.target, "glowing")', 'toggle_trait(event.target, "hoverable")')
    );
    const { promises, unchecked } = derivePromises(scene);
    expect(promises.some((p) => p.kind === 'click-toggles')).toBe(false);
    expect(unchecked.join('\n')).toMatch(/on_click for GlowOrb: toggle_trait\(…\) is not checked/);
  });
});

describe('colour arithmetic', () => {
  it('reads hue, saturation and value', () => {
    expect(toHsv(hexToRgb('#00ffff'))).toEqual({ h: 180, s: 1, v: 255 });
    expect(toHsv(hexToRgb('#ff4444')).h).toBe(0);
    expect(toHsv(hexToRgb('#fff')).s).toBe(0);
    expect(hueDistance(359, 1)).toBe(2);
    expect(
      medianHueError(
        [
          [255, 0, 4],
          [255, 4, 0],
          [250, 0, 0],
        ],
        0
      )
    ).toBeCloseTo(0.94, 1);
  });
});
