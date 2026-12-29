---
'@holoscript/absorb-service': major
---

`holo_semantic_search` replies about your own project are about a third as long.

- They hold the lines that fit the question best instead of whole passages, at most about 850 characters. `whole: true` gives the passages back.
- Such a result is now `file`, `line`, `text` and, where they apply, `moreLines` and `alsoIn`. `name`, `type` and the reply's `indexSource` are gone; `score` comes with `includeScores: true`.
- The file that defines what you ask about comes before files that mention it, a page and its translations count as one page, and the reply keeps room to name the four best files.
- A name written like code (`EventBus`) that no file uses is "not here".
- `moreLines` is now a map from line number to text.
