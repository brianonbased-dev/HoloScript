/**
 * Built-package declaration canary for @holoscript/core/compiler/scene-ir (2026-12-21): a web
 * server compiles scene text with the scene compiler alone and sends plain data to the page.
 * The entry hands out parseHolo as well: a bundled server gets a working parser only from here
 * (see src/__tests__/package-exports-bundled.test.ts).
 */

import { parseHolo, SceneIRCompiler, toPlainSceneIR, type R3FNode } from '@holoscript/core/compiler/scene-ir';

const parsed = parseHolo('composition "S" { object "Cube" { geometry: "cube" } }');
const root: R3FNode = new SceneIRCompiler({}).compileComposition(parsed.ast);
const plain: unknown = toPlainSceneIR(root);

export const sceneIREntryCanary = { plain };
