---
'@holoscript/core': minor
'@holoscript/r3f-renderer': minor
---

Animations play in Studio and in compiled pages, with the meaning they have in the browser runner: `animation` blocks, `animation: { … }` and `@animated(…)` on objects, parts, signs and groups. `on_click() { animate "Door" { animation: "open" } }` starts one that waits. Studio names the ones that cannot play or that nothing starts.
