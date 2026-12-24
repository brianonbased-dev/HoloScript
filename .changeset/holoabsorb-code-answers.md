---
'@holoscript/absorb-service': minor
---

`holo_semantic_search` answers questions about what code does.

- Code files are found by the words inside them, not only by names, signatures and comments. A result can now be a whole code file, with type `file`.
- A code result carries the best matching lines in `text`, starting at `line`, and other places in `moreLines`. They are read from the file when you ask, with keys masked.
- A text result can carry `moreLines` too, when another part of the file matches.
- Saved graphs from older versions are rebuilt once at the next absorb.
