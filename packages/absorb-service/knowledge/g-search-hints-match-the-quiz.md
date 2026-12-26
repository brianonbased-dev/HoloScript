---
id: HABS.G.04
class: EXPIRE
provenance:
  type: observation
  ref: 'same code at f042b947, hints switched off at run time; scripts/embed-scoreboard.mjs and benchmarks/paper-5-retrieval-v1.json'
  date: 2026-12-24
trigger:
  kind: event
  detail: 'the change that removes SOURCE_INTENT_ALIAS_RULES from EmbeddingIndex.ts, measured before and after'
confidence:
  score: 0.8
  importance: 9
  level: experimental
status: active
---

**HABS.G.04**: Search carries hints that match the scoreboard's own questions.

- **Symptom:** the 12-question scoreboard scores MRR 0.700. Without the file hints it scores 0.411, and without any hints 0.294.
- **Cause:** `SOURCE_INTENT_ALIAS_RULES` names five of our own files and gives each the scoreboard's wording.
- **Fix:** none yet. On the 54 held-out questions the hints add nothing (0.179 with, 0.178 without file hints, 0.187 without any).
- **Prevention:** do not quote the scoreboard as accuracy, and write sealed questions without reading these rules.
