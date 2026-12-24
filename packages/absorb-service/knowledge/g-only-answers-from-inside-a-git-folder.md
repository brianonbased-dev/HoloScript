---
id: HABS.G.05
class: EXPIRE
provenance:
  type: observation
  ref: 'three-file made-up project at f042b947, holo_absorb_repo then holo_semantic_search, with and without git, from inside and outside the folder'
  date: 2026-12-24
trigger:
  kind: event
  detail: 'the change that lets a non-git folder be searched, or lets a question come from another working directory'
confidence:
  score: 0.8
  importance: 8
  level: experimental
status: active
---

**HABS.G.05**: HoloAbsorb answers only from inside a git folder.

- **Symptom:** absorb succeeds, then search says nothing was absorbed.
- **Cause:** a folder without git never counts as fully covered, so its index stays off. From another working directory, the first question also clears the index.
- **Fix:** none yet. Run from inside a git folder. `outputFormat: stats` never builds the search index either.
- **Prevention:** read `graphRagReady` in the absorb reply before asking anything.
