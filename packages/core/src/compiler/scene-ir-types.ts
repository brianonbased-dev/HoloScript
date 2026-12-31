/**
 * Scene IR types — the intermediate representation used by the native renderer.
 *
 * These types were previously co-located with R3FCompiler. They are now stable
 * standalone types so the native runtime and Studio can reference them without
 * depending on any apex-poison compiler class.
 *
 * R3FNode is the scene tree IR that flows from parser → compiler → renderer.
 * The "R3F" name is a historical artifact; the type now represents the generic
 * HoloScript scene intermediate representation (scene-IR).
 */

import type { HSPlusDirective, VRTraitName } from '../types';
import type { AssetMaturity } from '../traits/DraftTrait';
import type { AskFirstKind } from './SceneAskFirst';
import type { SceneControlsSaid } from './SceneControlWords';
import type { SceneWay } from './SceneWays';
import type { ScenePlaceWord } from './ScenePlaces';
import type { SceneBehavior, SceneStateValues } from './SceneState';
import type { SceneAnimation } from './SceneAnimation';
import type { SceneMoment, ScenePlay, SceneReaction } from './SceneReactions';

export type { AssetMaturity } from '../traits/DraftTrait';

/**
 * Scene intermediate representation node.
 * Produced by the parser and consumed by the native renderer (r3f-renderer,
 * BrowserRuntime, ImmersiveViewer). Previously named R3FNode — that alias is
 * preserved for backward compatibility.
 */
export interface SceneIRNode {
  type: string;
  id?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Dynamic React component props bag; full `unknown` refactor tracked separately
  props: Record<string, unknown>;
  children?: SceneIRNode[];
  traits?: Map<VRTraitName, Record<string, unknown>>;
  directives?: HSPlusDirective[];
  /**
   * Asset maturity stage in the Draft→Mesh→Simulation pipeline.
   * - 'draft': Geometric primitive (shape-as-pixel), used for blockout AND collision proxy
   * - 'mesh': Imported/generated mesh with LOD, still iterating
   * - 'final': Production-ready asset with full materials and optimized LOD chain
   * Defaults to 'mesh' for backward compatibility.
   */
  assetMaturity?: AssetMaturity;
  /** What it does when clicked or pointed at (SceneReactions.ts). Absent when nothing. */
  whenThen?: SceneReaction[];
  /** Moments the scene asks it to react to in a way a window cannot follow. Absent when none. */
  whenThenLeftOut?: SceneMoment[];
  /** Settings that follow the state, and the word each follows (SceneState.ts). Absent when none. */
  bound?: Record<string, string>;
  /** What it keeps of its own of the state. Absent when it shares what is around it. */
  state?: SceneStateValues;
  /** On a whole scene: what its `.hsplus` and `.hs` files say (SceneFiles.ts). Absent without any. */
  behavior?: SceneBehavior;
  /** What its reactions remember from one to the next, as it is at first: its `state { … }`. Absent when nothing. */
  remembers?: Record<string, string | number | boolean | number[]>;
  /** The animations it has: those that play, and those that wait for a click (SceneAnimation.ts). Absent when none. */
  animations?: SceneAnimation[];
  /** The names of those that cannot play, or that nothing starts. Absent when none. */
  animationsLeftOut?: string[];
  /** In a window: the animations clicks have started, oldest first (SceneReactions.ts). */
  plays?: readonly ScenePlay[];
  /** Words for where it stands that were not followed (ScenePlaces.ts). Absent when none. */
  placeLeftOut?: ScenePlaceWord[];
  /** How many of its cuts could not be made (CutShape.ts). Absent when none. */
  cutLeftOut?: number;
  /** On a whole scene: the Ways people may be in it, and the one they arrive in (SceneWays.ts). Absent without any. */
  ways?: SceneWay[];
  startWay?: string;
  /** What is wrong with the Ways that are not among those. Absent when nothing. */
  waysLeftOut?: string[];
  /** On a whole scene: what its `controls` block says (SceneControlWords.ts). Absent without one. */
  controls?: SceneControlsSaid;
  /** What that block says that was not followed. Absent when none. */
  controlsLeftOut?: string[];
  /** Every kind of change to it that is asked about first (SceneAskFirst.ts). Absent when the scene never says so. */
  askFirst?: AskFirstKind[];
  /** What the scene, or this thing, says about that itself. Absent when it says nothing. */
  askFirstSaid?: AskFirstKind[];
}

/**
 * Backward-compatibility alias. New code should use SceneIRNode.
 */
export type R3FNode = SceneIRNode;
