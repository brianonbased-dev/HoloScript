---
id: HABS.G.08
class: EXPIRE
provenance:
  type: observation
  ref: 'whole-repository runs 2026-12-24, 21,037 files; Node 22.24.0'
  date: 2026-12-24
trigger:
  kind: event
  detail: 'the graph cache format changes, or HoloScript passes 25,000 scanned files'
confidence:
  score: 0.8
  importance: 9
  level: experimental
status: active
---

**HABS.G.08**: A saved index meets hard size limits long before the disk is full.

- **2 GiB:** Node refuses one read, write or hash above it. The save failed, and the finished work was thrown away. Embeddings now go in parts.
- **512 MiB:** the longest JavaScript string. The graph text is still built as one string; HoloScript's file is 442 MB. This is the next limit.
- **Heap:** HoloScript crashed at Node's default of 2 GB on a 15 GB machine, before and after the repairs. With 4 GB it finishes and restarts.
- **Careful:** test with the settings people have. Every earlier run here had an 8 GB heap, which hid the crash.
