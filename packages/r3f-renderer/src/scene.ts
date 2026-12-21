/**
 * @holoscript/r3f-renderer/scene — the Scene IR renderer for web pages.
 *
 * The package root also exports components that reach @holoscript/engine and other Node-only
 * code, so a web page that only draws compiled scenes should import from here. Pinned by
 * src/__tests__/browserBundle.test.ts.
 */
export {
  HoloSceneIRRenderer,
  renderSceneIRNode,
  sceneIRRenderableKind,
  type HoloSceneIRRendererProps,
  type SceneIRRenderableKind,
} from './components/HoloSceneIRRenderer';
export { traitMapOf, type TraitConfig } from './utils/traitMap';
