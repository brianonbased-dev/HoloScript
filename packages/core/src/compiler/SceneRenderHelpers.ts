/**
 * @holoscript/core/compiler/scene-render-helpers — the small, browser-safe helpers the Scene IR
 * renderer (@holoscript/r3f-renderer) needs at run time.
 *
 * Importing these from @holoscript/core's front door drags in Node-only modules (playwright,
 * puppeteer, onnxruntime-node and Node builtins), so a web page cannot bundle the renderer.
 * Everything here must stay browser-safe; r3f-renderer's browserBundle test pins the list.
 */
export { WALK_AROUND, beyond, startWayOf, type SceneMove, type SceneWay } from './SceneWays';
export type { ViewKind, WayLock } from '../traits/ways/ViewsAndMoves';
export {
  generateSplineGeometry,
  generateHullGeometry,
  generateMembraneGeometry,
  type GeometryData,
  type BlobDef,
} from './ProceduralGeometry';
export { generateScaleTexture, generateScaleNormalMap } from './ScaleTexture';
export { MATERIAL_PRESETS } from '../traits/MaterialTrait';
export { SHADER_PRESETS, createShaderTrait } from '../traits/ShaderTrait';
export {
  SCENE_MOTIONS,
  readSceneMotion,
  sceneMotionPose,
  type SceneMotion,
  type SceneMotionKind,
  type SceneMotionPose,
} from './SceneMotion';
export {
  animatedWord,
  checkSceneAnimations,
  movesPlace,
  readSceneAnimation,
  readSceneAnimations,
  sceneAnimationValues,
  type AnimationTrack,
  type AnimationValue,
  type SceneAnimation,
} from './SceneAnimation';
export {
  anyReaction,
  applySceneReaction,
  reactingKey,
  sceneWithChanges,
  startedAnimation,
  type SceneChanges,
  type SceneMoment,
  type ScenePlay,
} from './SceneReactions';
export { firstState, nearerStates, sceneWithStates, stateKeeper, type SceneBehavior, type SceneStates, type SceneStateValues } from './SceneState';
export { cutThing } from './CutShape';
export type { SceneWork, ToothList } from './SceneWorks';
export { planeLiesFlat } from './ScenePlaces';
export { planetOf, sunAt, type PlanetFacts, type ScenePlanet, type Sun } from './ScenePlanet';
export { sizesItsParts, takenBack } from './SceneParts';
export { drawsNothing, modelFile, shapeName } from './SceneShapes';
