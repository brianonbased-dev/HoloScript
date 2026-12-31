---
id: HABS.W.01
class: LOCK
provenance:
  type: observation
  ref: 'fault run at HoloScript f042b947: a key planted in one source file was found in 3 files saved by holo_absorb_repo; tests in src/engine/__tests__/SecretGuard.test.ts and src/mcp/codebase-tools.secret-guard.test.ts'
  date: 2026-12-24
trigger:
  kind: supersede
  detail: 'a new way for text to enter the graph that does not go through CodebaseScanner or ingestObservedPage'
confidence:
  score: 0.8
  importance: 9
  level: experimental
dependencies: [src/engine/secret-guard.ts, src/ingest/ingestObservedPage.ts]
status: active
---

**HABS.W.01**: Mask keys where files are read, not where results leave.

- The scanner copies signatures and comments into the graph. The graph feeds the vectors, the saved
  files, the answers and the mesh upload. Guarding each exit means remembering every exit.
- Every scan reads through one function, so one guard there covers all of them, worker threads and
  inline files included. Observed pages come in by a second door and have their own call.
- The mask keeps the text's length and line breaks, so symbol positions do not move.
- It knows common key shapes and secret-looking assignments. It cannot spot a bare password in prose.
- Amazon secret keys passed until 2026-12-28: the value has no shape of its own and the name was not
  on the list. Harbor's review of #782 found it. Any name ending in "secret" now counts.

**Impact:** new readers must use the guard. New exits need nothing.
