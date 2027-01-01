---
'@holoscript/core': minor
'@holoscript/cli': minor
---

`holoscript node materialize` and `holoscript node build` stop when the file holds something the built program would not do: an unknown trait, a button, an action, a schedule, a timeline, an endpoint with no steps, or an `@auth` that would check nothing. They name every such part with its line, and nothing is written. Before, the part was left out without a word and the program answered "ok". Plain properties still build, and the receipt lists those without effect under `notCarried`.

`NodeServiceCompiler` has a `refuseUnsupported` option for the same check, off by default, and reads the method and path written in `@http { method: "POST", path: "/go" }`. It used to make those a GET at the object's name.
