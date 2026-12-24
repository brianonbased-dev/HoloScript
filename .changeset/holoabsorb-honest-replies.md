---
'@holoscript/absorb-service': minor
---

`holo_semantic_search` replies are shorter and can say "not found".

- When a short question shares too few words with anything in the project, `results` is empty, with `weakResultsHeldBack` and a hint. Pass `includeWeak: true` to see them.
- A passage that stands in several files is one result, with the other files in `alsoIn`.
- Each result holds only filled fields. `language`, `vectorScore`, `lexicalScore`, `exactMatch` and `matchKind` moved behind `includeScores: true`: pass it if you read them.
