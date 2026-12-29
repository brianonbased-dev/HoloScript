---
'@holoscript/core': patch
---

In a `.holo` action the main runner knows minus and "not" (`-x`, `!x`), `%` and `??`, which all gave nothing before. `+` and `+=` join a text to what stands beside it instead of giving "not a number", so `"4" + 2` is now `"42"`, not `6`. `&&`, `||` and `??` work out their right side only when it is needed.
