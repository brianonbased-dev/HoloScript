---
'@holoscript/core': minor
'@holoscript/r3f-renderer': minor
'@holoscript/runtime': minor
'@holoscript/preview-component': minor
'@holoscript/llm-provider': patch
'holoscript-vscode': patch
---

Things move: `animate: "bounce"`, `"spin"` or `"sway"`, with `animSpeed` (1 is normal, 0.5 is half as fast) and an optional `animAmplitude`. The words were already in the language guide, but the scene renderer and browser runtime played none of them and nothing played `bounce`. The meaning now lives in one place, core's `compiler/SceneMotion.ts` (`readSceneMotion`, `sceneMotionPose`, from `@holoscript/core/compiler/scene-render-helpers`), and the scene renderer, browser runtime, preview component and VS Code preview all follow it. A `spatial_group` may carry `animate` and moves as a whole in the scene renderer. The prompt that asks a model for HoloScript teaches the words.

Scenes that already say `animate: "spin"` or `animate: "sway"` stood still in the scene renderer and the browser runtime, and now move. In the VS Code preview, spin and sway run at the preview component's speed, and sway drifts sideways as it leans in both previews.
