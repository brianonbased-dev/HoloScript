---
'@holoscript/absorb-service': patch
---

`holo_semantic_search` shows code that stands in several identical files once, with the other files in `alsoIn`.

When a project changed since it was read, the tools say so and name the files that differ. They used to say that no graph or index was loaded. `holo_resolve_symbol` no longer answers "No local match" for a project it did not search.
