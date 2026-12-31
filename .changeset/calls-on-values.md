---
'@holoscript/core': patch
---

`xs.push(2)`, `name.trim()` and `n.toFixed(1)` in a `.holo` action run on the list, text or number they are written on; the call used to lose it and break. A text has its `length` and its letters by number. `sort`, `map` and the other calls that need a function are still refused by name.
