---
'@holoscript/core': patch
'@holoscript/r3f-renderer': patch
---

Scene data that travels as text no longer crashes the 3D renderer. `emitSceneIRTsx` wrote every trait `Map` as `{}`, and the renderer then called `traits.has` on a plain object and crashed on the first mesh, so the compiler's own `.tsx` output (MCP `compile_to_r3f`, CLI) drew nothing in a browser. Core now writes trait maps as plain objects with their entries and exports `toPlainSceneIR` for sending a scene anywhere as JSON; the renderer reads traits through `traitMapOf`, which accepts a `Map` or a plain object.
