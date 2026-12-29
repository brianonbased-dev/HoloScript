---
'@holoscript/runtime': minor
'@holoscript/core': minor
---

The browser runtime runs calls on values: `n.toFixed(1)`, `name.trim()`, `xs.join(", ")`, `xs.map(x => x * 2)`. They gave nothing before. It has small functions now, and a text's `length` and letters. A call that fails is named and gives nothing, and the scene goes on. A list in the state that is changed with `push` and the like tells the scene. Both runtimes ask one list, `ownCall`, which calls a program may run; `n.toLocaleString()` is new in it.
