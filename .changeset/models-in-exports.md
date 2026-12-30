---
'@holoscript/core': minor
'@holoscript/cli': minor
'@holoscript/runtime': minor
'@holoscript/mcp-server': patch
---

A 3D model that a scene names is in the file that is exported (docs/guides/objects.md, "3D models").

- `holoscript compile scene.holo --target glb` and `--target gltf` work. They were in the docs, and the command refused them.
- `GLTFPipeline` and `USDZPipeline` take `modelData`, the bytes of the models by the name the scene gives them. `modelFiles(scene)` lists the names. A model that is not given is left out, and `warnings` says so. A glTF file had a white box, or nothing, and USDZ had a comment.
- `--assets <folder>` says where the models are.
- Unity and Godot look for `temple.glb` under its right name. Godot looked for `temple.glb.glb`, and Unity for a name with an ending, which it never finds. A missing model no longer stops the rest of the scene there or on Vision Pro.
- Browser runtime, Unity and Godot: `geometry: "chair.glb"` is a model, as `model: "chair.glb"` is. It was a box.
