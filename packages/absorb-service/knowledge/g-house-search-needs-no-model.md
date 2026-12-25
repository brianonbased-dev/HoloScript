---
id: HABS.G.11
class: EXPIRE
provenance:
  type: observation
  ref: 'blind run on ws 8.18.0 with 40 questions and sealed answers by Gemini, 2026-12-25; ten practice sets of 204 questions; tests in src/engine/__tests__/house-search.test.ts'
  date: 2026-12-25
trigger:
  kind: event
  detail: 'another blind run is scored, or the house search changes'
confidence:
  score: 0.6
  importance: 8
  level: experimental
status: active
---

**HABS.G.11**: A search built from the project's own lines and words kept up with a small downloaded language model.

- **Blind run, frozen prototype:** answered 23 of 33, against 21 with the model, 13 by HoloAbsorb without it and 11 by plain search. Correctly empty: 6 of 7, against 2, 1 and 0. A lead of two answers is too small to call it better than the model.
- **What carries it:** setting and error lines compared one by one, words this project uses together, and no answer when the project does not know the question's words.
- **As built in:** 22 of 33 and 6 of 7 on the same questions. They were open by then, so this only checks the port.
- **No blind gain:** matching the shape of a question to the shape of a line (a number for "how many") gave 7 more code answers in practice and none on the blind questions once built in. Left out.
- **Size:** on 6,426 files a question took 0.5 to 0.8 seconds, because words first pick 40 files. An answer in a file outside those 40 is not found.
- **Prevention:** a refusal is judged on those 40 files, and gently on small projects, where a missing word says little.
