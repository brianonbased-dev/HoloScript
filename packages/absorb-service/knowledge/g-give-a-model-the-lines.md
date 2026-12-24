---
id: HABS.G.10
class: EXPIRE
provenance:
  type: observation
  ref: '123 practice questions over eight code collections and 380 scene descriptions, 2026-12-24; tests in src/mcp/codebase-tools.language-model.test.ts'
  date: 2026-12-24
trigger:
  kind: event
  detail: 'a blind run on a project never used for tuning is scored, or the model is trained on code'
confidence:
  score: 0.6
  importance: 7
  level: experimental
status: active
---

**HABS.G.10**: Give a language model the lines themselves; signatures, trust weights and parsed traits did not help it.

- **Works:** words pick the 30 best passages of 16 lines and a small model orders them. Code answers went from 34 to 44 of 77, and 15 of 16 questions without an answer were refused, up from 11. The same questions were used for tuning.
- **No gain:** weighting by passing checks (76 of 123 with and without, with made-up weights), signatures instead of lines (67 against 76), parsed `.holo` traits instead of text (86% each).
- **Harm:** leaving out `.holo` files that do not parse lost 48 of 309 answers. Label them instead.
- **Prevention:** before adding a signal to the ranking, measure it against the plain passage on the same questions.
- **Careful:** a model file can carry fixed padding, which gives near-zero scores for everything.
