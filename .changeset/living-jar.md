---
'@holoscript/core': minor
'@holoscript/engine': minor
'@holoscript/r3f-renderer': minor
---

A `.holo` scene can keep state and follow rules. It imports actions from one `.hsplus` file, which keeps the state, and that file may ask rules of a `.hs` file, which decides. `joinScene` joins the three from one text, the scene compiler takes what they say as `behavior`, and a click then runs an action in the page without a parser: all of it happens or none of it. The engine's action runtime can be had without a parser from `@holoscript/engine/runtime/profiles/actions`.

Size exception: this change adds more than 300 lines of code (435 without tests, comments and blanks). The Estate desk granted that for this change only. The limit stays 300 for the next one, and this is no precedent.

Known limit: the UAAL machine does not stop at a step it does not know. It puts an empty value on the stack and goes on. A rule's answer is therefore taken only when the machine halted cleanly with exactly one value left, a true or false or a finite number. A machine that stops at such a step is to follow as its own change.
