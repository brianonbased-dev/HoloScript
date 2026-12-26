---
id: HABS.G.07
class: EXPIRE
provenance:
  type: observation
  ref: 'practice runs 2026-12-24: 54 long code questions, 11 short ones, 18 without an answer; constants MIN_RELEVANCE and MAX_JUDGED_WORDS'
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

**HABS.G.07**: Shared words can show that a short question has no answer here, but not a long one.

- **Symptom:** one cutoff for all results threw away a quarter or more of the right code files.
- **Cause:** a long question's right file shares only a word or two with it. Vector scores do not help: nonsense scores as high as sense.
- **Fix:** judge only questions of up to 8 meaningful words, first as a whole, then result by result, with a lower bar for code.
- **Careful:** a higher cutoff catches more nonsense and hides more right answers. Say what was held back.
