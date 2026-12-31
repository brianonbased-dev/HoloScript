---
'@holoscript/core': patch
---

A `channel` written inside an object, a template or a spatial group is kept there, in `channels`. Before, an object read it as settings of its own, a template lost what it said, and a group gave errors that did not say why. In a channel, `true`, `false` and other values no longer turn the next setting into something else, a name in quotes is read, and a setting without ":" is an error.
