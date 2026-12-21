---
'@holoscript/core': patch
---

A trait's preset look no longer covers the scene's own material settings. `SceneIRCompiler` used to spread `TraitCompositor`'s preset over an object's `materialProps`, so `@glowing` turned every glowing object yellow (its preset emissive `#FFDD44`) and a preset colour such as `@high_contrast`'s white painted over the object's own colour. Now the preset only fills in what the scene left out. The glow comes from, in order: the object's own emissive setting, then the colour and intensity given to `@glowing` / `@emissive`, then the object's own colour (as `@glowing`'s docs say).
