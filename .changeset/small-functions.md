---
'@holoscript/core': patch
'@holoscript/core-types': patch
---

A `.holo` action reads small functions, `x => x + 1` and `(a, b) => a + b`, and a list can `map`, `filter`, `find`, `findIndex`, `some`, `every`, `reduce` and `forEach` with one. What a small function gives is one expression; steps in one are refused. The Node exporter writes them, and the UAAL exporter refuses them by name.
