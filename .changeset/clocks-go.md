---
'@holoscript/core': minor
'@holoscript/r3f-renderer': minor
---

Parts of a scene can make each other go: `drives`, `catches` and `strikes`, with `@pendulum`, `@latch`, `@lockable`, `beats_done`, `beats_remaining`, `on_beat` and `muted` (core's SceneWorks.ts).

A gear can say its `teeth`: a number, or a list of how long each is compared with the others. A wheel that drives, is driven or is caught needs from 5 to 1,000 of them, and a scene where one has not is refused. Any other gear's teeth stop no scene: teeth that cannot be drawn leave it the plain gear it was.
