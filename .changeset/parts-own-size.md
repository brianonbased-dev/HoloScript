---
'@holoscript/core': minor
'@holoscript/runtime': minor
'@holoscript/r3f-renderer': minor
---

A part keeps its own size when the thing it is in has a `scale`, as in Studio. The browser runtime and the WebGPU, glTF, USDZ, USD, Unity, Godot and Vision Pro exports stretched it. `scale_parts: true` on the thing gives its parts its size (docs/guides/objects.md, "Parts").

Unity: what is in a thing that is turned or moved is turned and moved with it. It was put where it stood in the world.
