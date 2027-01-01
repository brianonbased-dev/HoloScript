---
'@holoscript/core': minor
'@holoscript/r3f-renderer': minor
---

`on_wrong(failed) { noticed(failed) }`: in a scene window, a scene is told when an `invariant` of its `sim_contract` has just stopped being true, and which one. The invariants are made from the scene's state and the rules of its `.hs` file, and are looked at while the scene runs.
