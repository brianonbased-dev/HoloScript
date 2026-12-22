---
'@holoscript/runtime': patch
---

`.hsplus` scenes load in the browser runtime again. Every one with an orb or object failed ("map is not a function") because the runtime read an older shape of the parser's answer. Position, size, colour, shape, traits, templates and `animate` now work as they do for `.holo`.
