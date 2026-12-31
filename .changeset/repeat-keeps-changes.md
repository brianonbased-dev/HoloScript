---
'@holoscript/core': patch
---

A part of a template that is changed inside `repeat` is changed in every copy. Before, it was given a number like the copy, so the change was lost, or was drawn as one more part.
