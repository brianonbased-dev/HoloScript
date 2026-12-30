---
'@holoscript/core': minor
---

glTF and USDZ files hold what moves: `animation`, `animate` and `@animated`, on objects, parts, groups and what a template gives. They play in any program that opens such a file (docs/guides/animations.md).

What moves by itself is one clip, and its end joins its start. An animation that waits for a click is a clip of its own in glTF. Colour, glow and opacity are written as `KHR_animation_pointer`, which not every program shows.

Every export: an animation of a template was dropped.

USDZ: `emissive`, `emissiveIntensity`, `opacity`, `roughness` and `metalness` written on a thing are read. `new USDZPipeline({ includeAnimations: false })` leaves movement out.

glTF: a glow stronger than 1 was counted twice.
