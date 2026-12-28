---
'@holoscript/absorb-service': minor
---

`holo_semantic_search` more often says that a project does not speak of something.

- A question of three words or more gets an empty `results` when the project only shares words with it. Before, a large project nearly always found something. `includeWeak: true` still shows the rest.
- With `ABSORB_LANGUAGE_MODEL` set, the same check now comes before the model, except in projects with little text.
