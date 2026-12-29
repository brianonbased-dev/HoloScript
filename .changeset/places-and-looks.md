---
'@holoscript/core': minor
---

The WebGPU export follows `rotation` (degrees, about Z first, then X, then Y, as in the Godot and Unity exports), puts a thing inside another thing or a group where that one is, and draws a group inside a group. Until now it drew each thing unturned and as if it stood alone. The Godot export reads the shape from `geometry` and a colour written outside `material`; it showed a white box for both. `geometry: "text"` is shown as text there.

A plane lies flat in both exports. One written with `rotation: [-90, 0, 0]`, for a renderer whose planes stand up, now stands in WebGPU, as it already did in Godot.
