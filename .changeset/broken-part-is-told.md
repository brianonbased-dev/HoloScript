---
'@holoscript/core': patch
---

A part of a `composition { }` that the reader cannot finish is told as an error. It used to be dropped, with what came after it, while the parse said it had worked. A transition whose `from` is not a state's name, like `from: 1`, is an error on its own line, and the rest of the scene is kept.
