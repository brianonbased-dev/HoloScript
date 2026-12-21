/**
 * Built-package declaration canary for the live 3D window path (Studio start-over, 2026-12-21).
 *
 * A web page's server compiles the AI's scene and sends it as text (toPlainSceneIR); the build
 * writes the window with emitSceneWindowTsx. Both are imported from the published subpaths, so
 * a source-only export cannot hide a gap in the hand-generated declarations.
 */

import { parseHolo } from '@holoscript/core/parser';
import {
  SceneIRCompiler,
  emitSceneWindowTsx,
  toPlainSceneIR,
  type R3FNode,
  type SceneWindowTsxOptions,
} from '@holoscript/core/compiler';

const parsed = parseHolo('composition "W" { camera { position: [0, 2, 6] } }');
const root: R3FNode = new SceneIRCompiler({}).compileComposition(parsed.ast);
const options: SceneWindowTsxOptions = {
  componentName: 'SceneWindow',
  sourcePath: 'holo/window.holo',
  background: '#f4f4f5',
};
const tsx: string = emitSceneWindowTsx(root, options);
const plain: unknown = toPlainSceneIR(root);

export const sceneWindowCanary = { tsx, plain };
