---
'@holoscript/core': patch
---

The rules of a state are kept. In a `.holo` state machine `on_tap: transition("placing")`, `on: { open: "opened" }` and `on open -> "opened"` were dropped without a word; each is now a transition on its event, next to those in `transitions`. What a state does on an event and its other settings are kept too, in `handlers` and `properties`, and what can not be read is named in a warning. Such a rule with a condition, as in `on: { open: { target: "opened", guard: "ready" } }`, is refused: kept without its condition it would always fire.
