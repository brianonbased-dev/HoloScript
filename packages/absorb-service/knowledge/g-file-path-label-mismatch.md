---
id: HABS.G.03
class: EXPIRE
provenance:
  type: document
  ref: "HoloScript PR #745 description, 'Known follow-up'; both sides re-read at f042b947"
  date: 2026-12-24
trigger:
  kind: event
  detail: 'the change that makes EmbeddingIndex and HoloEmbedEncoder agree on the file label, after the sealed rerun'
confidence:
  score: 0.7
  importance: 5
  level: experimental
status: active
---

**HABS.G.03**: Vectors ignore file paths until one label is fixed.

- **Symptom:** searching by folder or file name helps less than it should.
- **Cause:** the index writes `in <path>` and the encoder looks for `file: <path>`.
- **Fix:** none yet. It changes search results, so it waits for the sealed rerun to measure it.
- **Prevention:** do not read weak path search as a ranking fault meanwhile.
