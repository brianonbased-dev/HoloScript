---
id: HABS.G.06
class: EXPIRE
provenance:
  type: observation
  ref: '18 practice questions over 79 docs plus this package, 2026-12-24; tests in src/engine/__tests__/text-chunks.test.ts'
  date: 2026-12-24
trigger:
  kind: event
  detail: 'HoloEmbed vectors are replaced or retrained, or the sealed rerun is scored'
confidence:
  score: 0.6
  importance: 8
  level: experimental
status: active
---

**HABS.G.06**: In text files, matching words must pick the passage; vectors alone pick the wrong one.

- **Symptom:** the right file came first, but the lines shown did not hold the answer.
- **Cause:** HoloEmbed scores passages of one file almost alike.
- **Fix:** rare matching words weigh most, and each file is shown by its best-matching passage.
- **Prevention:** judge search by whether the answer is in the reply, not by whether the file is listed.
- **Careful:** a higher word weight helped notes and cost code questions. Measure both before changing it.
