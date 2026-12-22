/**
 * animate: "bounce" | "spin" | "sway" with animSpeed, from scene text to where the object is.
 *
 * Joseph's ruling, 2026-12-21: HoloScript itself has a few simple motions, each with a speed.
 */
import { describe, it, expect } from 'vitest';
import { parseHolo, SceneIRCompiler, toPlainSceneIR, type R3FNode } from '../SceneIREntry';
import { readSceneMotion, sceneMotionPose, SCENE_MOTIONS, type SceneMotion } from '../SceneMotion';

function find(node: R3FNode, id: string): R3FNode | undefined {
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, id);
    if (hit) return hit;
  }
  return undefined;
}

/** What a page gets for the named thing: parsed, compiled and sent as text. */
function motionIn(code: string, id: string): SceneMotion | null {
  const parsed = parseHolo(code);
  expect(parsed.errors ?? []).toEqual([]);
  const scene = toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!));
  const node = find(JSON.parse(JSON.stringify(scene)) as R3FNode, id);
  expect(node, id).toBeDefined();
  return readSceneMotion(node!.props);
}

const ball = (lines: string) =>
  `composition "S" {\n  object "Ball" {\n    geometry: "sphere"\n${lines}\n  }\n}`;

describe('reading a motion from a scene', () => {
  it.each(SCENE_MOTIONS)('%s reaches the page with its speed', (kind) => {
    expect(motionIn(ball(`    animate: "${kind}"\n    animSpeed: 0.5`), 'Ball')).toMatchObject({
      kind,
      speed: 0.5,
    });
    expect(motionIn(ball(`    animate: "${kind}"`), 'Ball')).toMatchObject({ kind, speed: 1 });
  });

  it('a template gives its motion, and the object can change the speed', () => {
    const code = `composition "S" {
  template "Spinner" {
    geometry: "cube"
    animate: "spin"
    animSpeed: 2
  }
  object "A" using "Spinner" {
    animSpeed: 0.25
  }
}`;
    expect(motionIn(code, 'A')).toMatchObject({ kind: 'spin', speed: 0.25 });
  });

  it('a whole group can move', () => {
    const code = `composition "S" {
  spatial_group "Tree" {
    position: [1, 0, 0]
    animate: "sway"
    animSpeed: 2
    animAmplitude: 0.1
    object "Leaf" {
      geometry: "sphere"
    }
  }
}`;
    expect(motionIn(code, 'Tree')).toEqual({ kind: 'sway', speed: 2, amount: 0.1 });
    expect(motionIn(code, 'Leaf')).toBeNull();
  });

  it('holds still with no motion, a word that is not one, or @motion_reduced', () => {
    expect(motionIn(ball('    color: "#ff0000"'), 'Ball')).toBeNull();
    expect(motionIn(ball('    animate: "jiggle"'), 'Ball')).toBeNull();
    expect(motionIn(ball('    @motion_reduced\n    animate: "bounce"'), 'Ball')).toBeNull();
    expect(readSceneMotion(undefined)).toBeNull();
  });

  it('never gives a number the page cannot use', () => {
    const speed = (animSpeed: unknown) => readSceneMotion({ animate: 'spin', animSpeed })?.speed;
    expect(speed('fast')).toBe(1);
    expect(speed(NaN)).toBe(1);
    expect(speed('0.5')).toBe(0.5);
    expect(speed(1e9)).toBe(20);
    expect(speed(-1e9)).toBe(-20);
    expect(speed(0)).toBe(0);
    expect(readSceneMotion({ animate: 'bounce', animAmplitude: -5 })?.amount).toBe(0);
  });
});

describe('where a moving object is', () => {
  const at = (animate: string, animSpeed: number, seconds: number) => {
    const motion = readSceneMotion({ animate, animSpeed })!;
    return sceneMotionPose(motion, seconds * motion.speed);
  };
  const REST = { x: 0, y: 0, turnY: 0, leanZ: 0 };

  it.each(SCENE_MOTIONS)('%s starts where the scene put it, and moves', (kind) => {
    const start = at(kind, 1, 0);
    for (const value of Object.values(start)) expect(value).toBeCloseTo(0, 10);
    expect(at(kind, 1, 0.3)).not.toEqual(REST);
  });

  it('bounce goes up one unit and lands once a second, never below its place', () => {
    expect(at('bounce', 1, 0.5)).toEqual({ ...REST, y: 1 });
    for (const landing of [1, 2, 3]) expect(at('bounce', 1, landing).y).toBeCloseTo(0, 10);
    for (let s = 0; s < 3; s += 0.01) expect(at('bounce', 1, s).y).toBeGreaterThanOrEqual(0);
    expect(at('bounce', -1, 0.25).y).toBeCloseTo(0.75, 10);
  });

  it('spin turns the same way on, two radians a second, and does nothing else', () => {
    expect(at('spin', 1, 1)).toEqual({ ...REST, turnY: 2 });
    expect(at('spin', 1, 10)).toEqual({ ...REST, turnY: 20 });
    expect(at('spin', -1, 1)).toEqual({ ...REST, turnY: -2 });
  });

  it('sway leans both ways, drifts the way it leans, and comes back', () => {
    const quarter = Math.PI / 4;
    expect(at('sway', 1, quarter)).toMatchObject({ leanZ: 0.3, x: -0.3, y: 0, turnY: 0 });
    expect(at('sway', 1, 3 * quarter).leanZ).toBeCloseTo(-0.3, 10);
    expect(at('sway', 1, 4 * quarter).leanZ).toBeCloseTo(0, 10);
  });

  it('float, oscillate, pulse and grow-shrink go both ways from where the scene put them', () => {
    const quarter = Math.PI / 4;
    expect(at('float', 1, quarter)).toEqual({ ...REST, y: 0.3 });
    expect(at('float', 1, 3 * quarter).y).toBeCloseTo(-0.3, 10);
    expect(at('oscillate', 1, quarter)).toEqual({ ...REST, x: 1 });
    expect(at('oscillate', 1, 3 * quarter).x).toBeCloseTo(-1, 10);
    expect(at('pulse', 1, Math.PI / 6)).toEqual({ ...REST, grow: 0.15 });
    expect(at('pulse', 1, Math.PI / 2).grow).toBeCloseTo(-0.15, 10);
    expect(at('grow-shrink', 1, Math.PI / 2)).toEqual({ ...REST, grow: 0.4 });
    // Never inside out, whatever the scene asks for.
    const huge = readSceneMotion({ animate: 'pulse', animAmplitude: 50 })!;
    for (let s = 0; s < 7; s += 0.05) expect(1 + sceneMotionPose(huge, s).grow!).toBeGreaterThan(0);
  });

  it('flicker is never a fast flash: under three dims a second at any speed asked for', () => {
    for (const animSpeed of [1, 20, -1e9]) {
      const motion = readSceneMotion({ animate: 'flicker', animSpeed, animAmplitude: 9 })!;
      const dim = (s: number) => sceneMotionPose(motion, s * motion.speed).dim!;
      let dips = 0;
      for (let s = 0.001; s < 60; s += 0.001) {
        expect(dim(s)).toBeLessThanOrEqual(1);
        if (dim(s) > dim(s - 0.001) && dim(s) >= dim(s + 0.001)) dips++;
      }
      expect(dips / 60).toBeGreaterThan(1);
      expect(dips / 60).toBeLessThan(3);
    }
  });

  it.each(SCENE_MOTIONS)('%s slower: half the speed takes twice as long to the same place', (kind) => {
    for (const s of [0.2, 0.37, 0.9]) {
      const slow = at(kind, 0.5, 2 * s);
      const normal = at(kind, 1, s);
      for (const key of ['x', 'y', 'turnY', 'leanZ', 'grow', 'dim'] as const) {
        expect(slow[key] ?? 0).toBeCloseTo(normal[key] ?? 0, 10);
      }
    }
    expect(at(kind, 0.5, 0.3)).not.toEqual(at(kind, 1, 0.3));
    for (const value of Object.values(at(kind, 0, 5))) expect(value).toBeCloseTo(0, 10);
  });
});
