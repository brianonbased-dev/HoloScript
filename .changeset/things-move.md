---
'@holoscript/core': minor
'@holoscript/runtime': minor
---

`animation` blocks, `animation: { … }` and `@animated(property: …)` move things in the browser: place, turn, size, colour, glow and opacity, with loops, easings and steps in percent. They were read and dropped. The step `animate "Door" { … }` does too, and `animate "Door" { animation: "open" }` starts one the thing has. A bare name (`animation spin { … }`), steps in percent and animations in a template are now read instead of lost. `docs/guides/animations.md` has the words.
