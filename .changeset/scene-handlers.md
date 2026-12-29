---
'@holoscript/core': minor
'@holoscript/runtime': minor
---

Handlers that stand on their own, such as `on(Door, "open") { ... }`, are read and run in the browser runtime. They were skipped without a word before. `emit(Door, "open", data)` sets them off, and `for (const x of list)` can be used in their steps. A handler that cannot be read gives a warning. After `on("open", (e) => { ... })` the reader no longer swallows the block that follows.

In the browser runtime, the things and handlers of a `scene` block are now part of the world, a file that starts with `scene` is read as `.holo`, and `log` and `console.log` print.
