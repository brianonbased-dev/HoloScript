/**
 * The clicks in the scenes we ship do something that can be seen, in Studio and in the scripts for
 * Unity and Godot.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { SceneIRCompiler } from '../SceneIRCompiler';
import {
  applySceneReaction,
  sceneWithChanges,
  type SceneChanges,
  type SceneMoment,
} from '../SceneReactions';
import type { SceneIRNode } from '../scene-ir-types';
import { engines } from './helpers/engineScenes';

vi.mock('../identity/AgentRBAC', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }),
}));

const ROOT = resolve(import.meta.dirname, '../../../../..');
const SAMPLES = 'examples/sample-projects';
type Doing = [who: string, moment: SceneMoment];
/** What to do, and what is then seen of which thing, one after the other. */
const SCENES: Array<[file: string, who: string[], steps: Array<[Doing, string, object]>]> = [
  [
    'packages/studio/public/templates/interactive-playground.holo',
    ['Red Button', 'Physics Spheres Spawner'],
    [
      [['Red Button', 'click'], 'SparkGold', { visible: true, plays: 1 }],
      [['Red Button', 'click'], 'SparkBlue', { visible: true, plays: 2 }],
      [['Physics Spheres Spawner', 'click'], 'DropBall', { visible: true, plays: 1 }],
    ],
  ],
  [
    `${SAMPLES}/art-gallery.holo`,
    ['Painting_NeonHorizon', 'Painting_SolarFlare', 'WelcomePlacard'],
    [
      [['Painting_NeonHorizon', 'hover_enter'], 'Painting_NeonHorizon', { glow: 0.5 }],
      [['Painting_NeonHorizon', 'click'], 'Painting_NeonHorizon', { glow: 0.9 }],
      [['Painting_NeonHorizon', 'hover_exit'], 'Painting_NeonHorizon', { glow: 0.9 }],
      [['Painting_SolarFlare', 'hover_exit'], 'Painting_SolarFlare', { glow: 0 }],
      [['Painting_NeonHorizon', 'click'], 'Painting_NeonHorizon', { glow: 0.5 }],
      [['Painting_NeonHorizon', 'hover_exit'], 'Painting_NeonHorizon', { glow: 0 }],
      [['WelcomePlacard', 'click'], 'GuideLine', { visible: true }],
      [['WelcomePlacard', 'click'], 'GuideLine', { visible: false }],
    ],
  ],
  [
    `${SAMPLES}/multiplayer-room.holo`,
    ['Whiteboard', 'Marker_Black', 'Marker_Red', 'Marker_Blue', 'Marker_Green'],
    [
      [['Marker_Red', 'click'], 'WhiteboardStroke', { visible: false, color: '#e74c3c' }],
      [['Whiteboard', 'click'], 'WhiteboardStroke', { visible: true, color: '#e74c3c' }],
      [['Marker_Green', 'click'], 'WhiteboardStroke', { visible: true, color: '#2ecc71' }],
      [['Whiteboard', 'click'], 'WhiteboardStroke', { visible: false }],
    ],
  ],
  [
    `${SAMPLES}/physics-playground.holo`,
    ['BallDispenser'],
    [[['BallDispenser', 'click'], 'DispensedBall', { visible: true, plays: 1 }]],
  ],
  [
    'examples/traits/interaction-grabbable-clickable-hoverable.holo',
    ['btn_lights', 'btn_music'],
    [
      [['btn_lights', 'click'], 'btn_lights', { color: '#ffd166' }],
      [['btn_music', 'click'], 'btn_music', { color: '#ffd166' }],
      [['btn_lights', 'click'], 'btn_lights', { color: '#f4f1de' }],
    ],
  ],
  [
    'examples/traits/visual-fx-glowing-emissive-animated.holo',
    ['orb_1', 'orb_2', 'orb_3'],
    [
      [['orb_2', 'click'], 'orb_2', { visible: false }],
      [['orb_2', 'click'], 'orb_1', { visible: true }],
    ],
  ],
  [
    'examples/brittney-workspace.holo',
    ['RunButton', 'SaveButton', 'UndoButton', 'NewFileButton'],
    [
      [['RunButton', 'hover_enter'], 'RunButton', { glow: 0.6 }],
      [['RunButton', 'hover_exit'], 'RunButton', { glow: 0.3 }],
    ],
  ],
];

const read = (file: string) => {
  const { ast, errors } = parseHolo(readFileSync(resolve(ROOT, file), 'utf8'));
  expect(errors ?? []).toEqual([]);
  return ast!;
};
const keyOf = (node: SceneIRNode, id: string, at = ''): string | undefined =>
  node.id === id
    ? at
    : (node.children ?? [])
        .map((child, i) => keyOf(child, id, at ? `${at}.${i}` : `${i}`))
        .find((key) => key !== undefined);
const nodeAt = (root: SceneIRNode, key: string) =>
  key.split('.').reduce((node, i) => node.children![Number(i)], root);

describe.each(SCENES)('%s', (file, who, steps) => {
  it('each click is seen in Studio', () => {
    const root = new SceneIRCompiler({}).compileComposition(read(file)) as SceneIRNode;
    let changes: SceneChanges = {};
    for (const [[whose, moment], of, wanted] of steps) {
      changes = applySceneReaction(root, changes, keyOf(root, whose)!, moment);
      const { props, plays } = nodeAt(sceneWithChanges(root, changes), keyOf(root, of)!);
      const { visible, color, materialProps } = props as Record<string, any>;
      const seen = {
        visible: visible !== false,
        color,
        glow: materialProps?.emissiveIntensity,
        plays: plays?.length,
      };
      expect(seen, `${whose} ${moment}`).toMatchObject(wanted);
    }
    for (const name of who)
      expect(nodeAt(root, keyOf(root, name)!).whenThenLeftOut).toBeUndefined();
  });

  it.each(Object.keys(engines))('%s leaves none of them out', (engine) => {
    const code = engines[engine as keyof typeof engines].compiler().compile(read(file), 'test');
    const warnings = code.split('\n').filter((line) => line.includes('WARNING'));
    for (const name of who) {
      expect(warnings.filter((line) => line.includes(`"${name}"`))).toEqual([]);
      expect(code).toContain(name);
    }
  });
});
