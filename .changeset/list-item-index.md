---
'@holoscript/core': patch
'@holoscript/core-types': patch
'@holoscript/engine': patch
'@holoscript/runtime': patch
---

`list[0]`, `list[i]` and `list[i + 1]` in a `.holo` action are the item they say. The parser kept no index but a bare name, so a read gave nothing and a change went to the wrong place. A member expression now has `index`, and an assignment to an item has `place`. In the browser runtime an item of the state is changed too; an item of a local list says it cannot be yet. A name that leads to what every object shares, such as `__proto__`, is refused by both runtimes in every read and change.
