/**
 * @holoscript/core/compiler/scene-ir — the scene compiler alone, for a server that turns
 * HoloScript scene text into Scene IR (and sends it to a page as plain data).
 *
 * @holoscript/core/compiler loads every compiler in core, which reaches @holoscript/framework's
 * agents and references Python scripts by relative path, so a web server's bundler refuses it.
 * This entry carries only what compiling a scene needs. The scene-ir-entry-bundle test pins
 * what it may pull in: core source, zod, and the Node built-ins crypto, path and util.
 *
 * It hands out parseHolo as well, re-exported straight from the parser's own module (not the
 * parser index), so that the built file of this entry carries the call that sets the parser up
 * (core's built files set classes up lazily). A bundler keeps that call because the entry's
 * names are used. @holoscript/core/parser leaves the call in a shared chunk that bundlers drop,
 * and its parser then throws "HoloCompositionParser is not a constructor"
 * (src/__tests__/package-exports-bundled.test.ts).
 */
export { parseHolo } from '../parser/HoloCompositionParser';
export { SceneIRCompiler } from './SceneIRCompiler';
export { joinScene, type HsReader, type JoinedScene } from './SceneFiles';
export { toPlainSceneIR } from './SceneIRTsxEmitter';
export type { R3FNode } from './scene-ir-types';
