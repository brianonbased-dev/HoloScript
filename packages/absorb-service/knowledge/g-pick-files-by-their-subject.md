---
id: HABS.G.12
class: EXPIRE
provenance:
  type: observation
  ref: 'the 48 Django 5.1.4 questions of the fourth blind run, after they were opened, and eleven practice sets, 2026-12-25; tests in src/engine/__tests__/file-picker.test.ts'
  date: 2026-12-25
trigger:
  kind: event
  detail: 'a blind run is scored with this file picker, or the picker changes'
confidence:
  score: 0.5
  importance: 8
  level: experimental
status: active
---

**HABS.G.12**: On a large project, picking the files is the hard part; pick them by how much of the subject each one holds.

- **Problem seen blind:** the fused name, path and vector ranking left the right file out of its first 40 for 10 of 39 questions. Names shared with the question and near-copies, such as translations, took the places.
- **Works:** one BM25 score per file over the distinct words already in the index, half weight for words in the path, question filler left out. The prototype had the right file in the first 40 for 38 of 39.
- **As built in (commit 7b0b3a97), on the opened Django questions:** 28 of 39 answered, up from the 22 of the blind run (commit ad566ecd), and 0.27 s a question, down from 0.5 s. Not blind. Blind on Salt it answered 33 of 45, up from 27. On eleven small sets it changed nothing: 125 of 210 before and after.
- **Side effect:** better picking also finds stray words, so refusals fell from 8 to 5 of 9. Asking that one single file holds 40% of the subject brought them to 7.
- **With a language model:** 33 of 39 with this picker, up from 25, but only 1 of 9 refused, down from 5. Words now decide on refusal there too (HABS.G.13).
- **Prevention:** when fewer than 40 files share a word with the question, fill up from the other ranking, or a match by meaning alone is lost.
