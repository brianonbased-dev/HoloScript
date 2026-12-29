---
'@holoscript/runtime': patch
---

Actions in the browser runtime run the steps they are written with. A return ends its action, also from inside an `if` or a loop. `let`, `while`, both kinds of `for`, a call of another action, `? :`, `??`, `++` and `--` did nothing before, and `+=` on a local name replaced it.

A change now goes to the one place it names: an item of a local list, a field of a local thing, or a thing in the scene. `door.position.x += 1` moves the door by one, where it put it at 1 before, and `door.position.x` can be read. A change that has no place to go is said in the console.
