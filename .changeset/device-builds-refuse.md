---
'@holoscript/core': minor
'@holoscript/cli': minor
---

`holoscript node materialize` and `holoscript node build` stop when the file holds something the built program would not do: an unknown trait, a button, an action, a schedule, a timeline, an endpoint with no steps, or an `@auth` that would check nothing. They also stop on an endpoint that would be lost or never answer: two objects that get the same file, a second `@handler`, two endpoints at one place, a path without its slash, a method that is none. They name every such part with its line, and nothing is written. Before, the part was left out without a word and the program answered "ok". Plain properties still build, and the receipt lists those without effect under `notCarried`. With `onlyHealth` it says that the file has no endpoint, so the program only answers `/health`.

`NodeServiceCompiler` has a `refuseUnsupported` option for the same check, off by default, and reads the method and path written in `@http { method: "POST", path: "/go" }`. It used to make those a GET at the object's name.
