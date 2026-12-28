---
'@holoscript/core': minor
'@holoscript/r3f-renderer': minor
---

The Scene IR renderer now loads in a web page. Its mesh helpers imported six small functions from `@holoscript/core`'s front door, which reaches playwright, puppeteer, onnxruntime-node and Node builtins, so bundling the renderer for a browser failed with about 250 errors. Core adds a browser-safe entry, `@holoscript/core/compiler/scene-render-helpers` (procedural geometry, scale textures, material and shader presets; the scale-texture code moves from `GLTFPipeline` into `ScaleTexture`, still re-exported from `GLTFPipeline`). The renderer imports only that entry and adds `@holoscript/r3f-renderer/scene`, which exports `HoloSceneIRRenderer`, `renderSceneIRNode`, `sceneIRRenderableKind` and `traitMapOf` without the package root's engine-bound components.

Real types on that path also exposed two bugs in `ProceduralGeometryComponent`: a spline tube ignored the `radii` it was given and was always 0.1 thick, and a membrane ignored its `bulge`. Both now reach the generators.
