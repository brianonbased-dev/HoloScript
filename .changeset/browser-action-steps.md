---
'@holoscript/runtime': patch
---

Actions in the browser runtime run the steps they are written with. A return ends its action, also from inside an `if` or a loop. `let`, `while`, both kinds of `for`, a call of another action, `? :`, `??`, `++` and `--` did nothing before, and `+=` on a local name replaced it.
