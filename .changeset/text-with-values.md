---
'@holoscript/core': patch
'@holoscript/core-types': patch
---

A `.holo` action reads a text in backticks, over several lines too, and fills in each `${...}`. Before, the reader passed over the backticks and took the words in the text for code. One that is never closed, or a value in the name of an event, is refused in plain words. The Node and UAAL exporters write one as texts joined with `+`.
