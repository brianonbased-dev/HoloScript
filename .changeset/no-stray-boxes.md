---
'@holoscript/core': minor
'@holoscript/runtime': minor
'@holoscript/r3f-renderer': minor
---

A box is drawn only for a box (docs/guides/objects.md, "Shapes").

- An object that is only a name for its parts draws nothing in the browser runtime and in the WebGPU, glTF, USDZ, Unity, Godot and Vision Pro exports, as in Studio. They drew a white box for it. The same goes for one whose template is missing, and for `type: "empty"`, `"group"`, `"behavior"`, cameras and `"audio_emitter"`.
- `tetrahedron`, `octahedron`, `dodecahedron`, `icosahedron`, `circle`, `disc` and `ring` are drawn as such everywhere. They were boxes, or missing from a glTF file.
- Unity has cones and tori. Vision Pro has cylinders, cones, tori and capsules. They were boxes.
- Browser runtime: `mesh: "sphere"` is read as `geometry: "sphere"` is.
- `visible: false` hides a thing in the browser runtime and in the glTF, USDZ, USD, Unity, Godot and Vision Pro exports, as in Studio. They showed it.
