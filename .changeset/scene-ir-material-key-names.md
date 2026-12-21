---
'@holoscript/core': patch
---

Colours written as `baseColor` now reach the 3D material. The Scene IR compiler copied `material: { ... }` objects and `@material` trait settings onto `materialProps` unchanged, but the Scene IR contract (`R3FMaterialProps`) and `@holoscript/r3f-renderer` read `color` and `metalness`. Scenes written with `baseColor`/`metallic` (the quickstart examples and the install page's first example) therefore drew in the default colour. The compiler now maps `baseColor`/`base_color` to `color`, `metallic` to `metalness` and `emissive_intensity` to `emissiveIntensity` in both places; when both names are written the renderer's name wins, and the other is dropped.
