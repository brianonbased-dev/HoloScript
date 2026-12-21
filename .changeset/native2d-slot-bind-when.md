---
'@holoscript/core': minor
---

A page `@slot` can now take live values and obeys `@when`. `@slot { name: "SceneWindow", import: "../lib/SceneWindow", bind: "scene" }` writes `<SceneWindow scene={scene} />`, passing a hook return or state field that changes while the page is open; before, slot props were fixed JSON only, and a `bind` key was passed through as the literal text "scene". Names must be plain identifiers; anything else is refused at compile time. `@when` on a slot's object now gates the slot like any other node; the slot branch used to return before reading it, so the slot always showed. A slot without `@when` or `bind` compiles exactly as before.
