---
'@holoscript/core': patch
'@holoscript/core-types': patch
'@holoscript/engine': patch
'@holoscript/runtime': patch
---

`list[0]`, `list[i]` and `list[i + 1]` in a `.holo` action are the item they say. The parser kept no index but a bare name, so a read gave nothing and a change went to the wrong place. A member expression now has `index`, and an assignment to an item has `place`.
