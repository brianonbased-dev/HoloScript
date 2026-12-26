---
id: HABS.G.02
class: LOCK
provenance:
  type: observation
  ref: 'read at HoloScript f042b947: absorb-refresh-checkpoint.ts compared plan, files and scan policy but not the extractor version; test src/mcp/codebase-tools.secret-guard.test.ts'
  date: 2026-12-24
trigger:
  kind: supersede
  detail: 'a change to how saved graphs or half-finished scans are matched for reuse'
confidence:
  score: 0.7
  importance: 7
  level: experimental
dependencies: [GRAPH_EXTRACTOR_VERSION, checkpointScanPolicyHash]
status: active
---

**HABS.G.02**: Fixing the scanner does not fix what it already saved.

- **Symptom:** a corrected scanner still serves the old result.
- **Cause:** there are two kinds of save. Finished graphs carry an extractor version. Half-finished
  scans did not, so a resumed scan could mix old batches into a new graph.
- **Fix:** bump `GRAPH_EXTRACTOR_VERSION`; it now retires both.
- **Prevention:** bump it whenever what the scanner extracts or masks changes.
- **Limit:** retired files stop being used, but they stay on disk until normal cleanup. If one may hold
  a real key, delete the cache folder and replace the key.
