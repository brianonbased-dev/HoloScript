---
'@holoscript/core': minor
'@holoscript/cli': minor
---

A scene that names a shape nothing draws, such as `geometry: "spear"`, now gets a warning (`HS1020`) that says so and offers the nearest shapes. Before, it passed every check and was drawn as a ball or a box. `validate`, `parse` and `compile` all show it, `.holo` and `.hsplus` are both checked, and the scene still opens. `parse` and `compile` now also show the parser's other warnings for a `.holo` file, such as a template that is not there.
