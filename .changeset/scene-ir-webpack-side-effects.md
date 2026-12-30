---
'@holoscript/core': patch
---

`@holoscript/core/compiler/scene-ir` now works after webpack (and so Next) bundles it. The entry's built file is listed under `sideEffects`, so webpack runs it and its parser setup call instead of taking the names straight from a shared chunk. Without the listing a bundled server threw "HoloCompositionParser is not a constructor" on the first parse.
