---
'@holoscript/core': minor
'@holoscript/r3f-renderer': minor
'@holoscript/runtime': minor
---

What a `plane` and a `rotation` mean is written down (docs/guides/objects.md) and is the same in the browser runtime, Studio's scene window, and the WebGPU and Godot exports.

A plane is as wide and high as its `width` and `height` say; only the window read those. A plane written `[2, 0.5, 1]` is a sign and stands; one written `[20, 1, 20]` is a floor and lies, also when it is turned over into a ceiling. The window laid most signs flat, the exports laid all of them, and the browser stood every floor up.

A rotation is in degrees, about z, then y, then x. The browser did not turn what a scene writes with a `rotation`; it does now, and steps read and write degrees. A whole `position`, `rotation` or `scale` can be set in a step. The exports turned about z, then x, then y. In the browser a plane that stands no longer collides like an endless one.

A `spatial_group` moves, turns and sizes what is in it: the browser left the group out, and the exports followed only its position.
