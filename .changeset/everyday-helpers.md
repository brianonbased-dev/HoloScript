---
'@holoscript/core': minor
'@holoscript/runtime': minor
---

Steps can use `Math`, `Date.now()`, `JSON`, `Object.keys`, `values` and `entries`, `Array.isArray`, `Number`, `String`, `parseInt` and `parseFloat`, in the browser and in the main runner. In the main runner they stopped the action, and in the browser they gave nothing. `round`, `floor`, `ceil`, `abs`, `min`, `max` and `random` work in the browser too. One list in `@holoscript/core` (`everyday`) says which there are.
