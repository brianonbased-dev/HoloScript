---
'@holoscript/absorb-service': minor
---

`holo_semantic_search` replies about your own project are about a third as long.

- They hold the lines that fit the question best instead of whole passages, at most about 800 characters. `whole: true` gives the passages back.
- Such a result is now `file`, `line`, `text` and, where they apply, `moreLines` and `alsoIn`. `name`, `type` and the reply's `indexSource` are gone; `score` comes with `includeScores: true`.
- `moreLines` is now a map from line number to text.
