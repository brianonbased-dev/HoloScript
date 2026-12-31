---
'@holoscript/runtime': minor
---

A click or a tap on a thing reaches the scene in the browser runtime: `on(Door, "click") { ... }` and `on_click() { ... }` inside a thing or its template now run, with `event.target` and `event.point`. A click on a part is also told to what the part is inside. `this` is the thing whose steps are running, and steps can change `color`, `emissive`, `emissiveIntensity`, `opacity` and `visible`.

Things inside other things are now part of the world, and move, turn and grow with what holds them. They were left out without a word before. A sky written as `{ type: "gradient", ... }` or `{ type: "solid", ... }` no longer stops the scene from loading. The writing of `@ui_panel` is on the front of its thing and not inside it.
