---
'@holoscript/runtime': minor
'@holoscript/core': minor
'@holoscript/core-types': minor
---

Panels on the screen: `ui Name { panel "Title" { ... } }` is read, inside a composition or after it, as `panels` on the composition, and the browser runtime draws it. Buttons, sliders, tick boxes, lists and colours run their steps, and a `text` keeps up with what it shows. Before, a `ui` after the composition was dropped without a word, and one inside it was an error. What else stands after a composition is still not read, and now a warning says so. What is written on a thing in a block, `knob: { angle: 90 }`, can be read and changed by steps.
