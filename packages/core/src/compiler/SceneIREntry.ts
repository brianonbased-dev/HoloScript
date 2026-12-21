/**
 * @holoscript/core/compiler/scene-ir — the scene compiler alone, for a server that turns
 * HoloScript scene text into Scene IR (and sends it to a page as plain data).
 *
 * @holoscript/core/compiler loads every compiler in core, which reaches @holoscript/framework's
 * agents and references Python scripts by relative path, so a web server's bundler refuses it.
 * This entry carries only what compiling a scene needs. The scene-ir-entry-bundle test pins
 * what it may pull in: core source, zod, and the Node built-ins crypto, path and util.
 */
export { SceneIRCompiler } from './SceneIRCompiler';
export { toPlainSceneIR } from './SceneIRTsxEmitter';
export type { R3FNode } from './scene-ir-types';
