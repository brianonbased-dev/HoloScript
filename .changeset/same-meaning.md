---
'@holoscript/core': minor
---

`checkSameMeaning(source)` says whether one scene of still things means the same in WebGPU and in Godot. It reads each compiler's output back into the same facts (shape, place, size, turn, colour, roughness, metalness), compares them, and changes every written value a little to see that both follow it. A scene with anything but still things in it is refused, and an output it can not read is never a pass.
