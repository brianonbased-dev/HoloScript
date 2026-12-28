---
id: HABS.G.11
class: EXPIRE
provenance:
  type: observation
  ref: 'blind runs on ws 8.18.0 (40 questions) and Django 5.1.4 (48), questions and sealed answers by Gemini, 2026-12-25; ten practice sets of 204 questions; tests in src/engine/__tests__/house-search.test.ts'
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
- **As built in:** 22 of 33 and 6 of 7 on the same ws questions. They were open by then, so this only checks the port.
- **No blind gain:** matching the shape of a question to the shape of a line (a number for "how many") gave 7 more code answers in practice and none on the blind questions once built in. Left out.
- **Blind run on a large project:** Django 5.1.4, 6,800 files, 48 questions, blind, with the version that had no file picker yet (commit ad566ecd). Answered: 22 of 39, against 25 with the model and 4 by plain search. Correctly empty: 8 of 9, against 5 and 0. For 10 of the 39 the right file was never opened. See HABS.G.12.
- **Blind run on a second large project:** Salt 3006.9, 50 questions. Answered: 33 of 45 with the file picker (commit 7b0b3a97), 27 without it, 38 with the model and 3 by plain search. Correctly empty: 2 of 5, 3 without the picker, 0 for the other two. Refusing was the weak spot. See HABS.G.13.
- **Prevention:** judge a refusal gently on small projects, where a missing word says little.
