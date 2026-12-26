---
id: HABS.G.10
class: EXPIRE
provenance:
  type: observation
  ref: '123 practice questions over eight code collections and 380 scene descriptions, 2026-12-24; blind runs on requests 2.32.3 and marshmallow 3.21.3 with questions and sealed answers by Gemini, 2026-12-25; tests in src/mcp/codebase-tools.language-model.test.ts'
  date: 2026-12-24
trigger:
  kind: event
  detail: 'another blind run is scored, the ranking changes, or the model is trained on code'
confidence:
  score: 0.6
  importance: 7
  level: experimental
status: active
---

**HABS.G.10**: Give a language model the lines themselves; signatures, trust weights and parsed traits did not help it.

- **Works:** words pick the 30 best passages of 16 lines and a small model orders them. Code answers went from 34 to 44 of 77, and 15 of 16 questions without an answer were refused, up from 11. The same questions were used for tuning.
- **Blind run:** 30 questions by another AI, answers opened after the replies were saved. Answered: 10 of 25 with the model, 6 without, 6 for plain search. Correctly empty: 4 of 5, against 0. Code answers stay rare: 3 of 17.
- **Cost seen there:** the right file was listed for 18 of 25 questions with the model and 22 without, and one answer found by words was lost.
- **Second blind run:** 35 questions by another AI on marshmallow 3.21.3. Answered: 16 of 29 with the model, 7 without, 6 for plain search. Correctly empty: 5 of 6, against 0.
- **Third blind run:** 40 questions on ws 8.18.0. Answered: 21 of 33 with the model, 13 without, 11 for plain search. Correctly empty: only 2 of 7. See HABS.G.11 for a search without a model that did as well.
- **Setting lines alone:** a line such as `POOL_SIZE = 10` drowns in a passage of 16. Compared one by one, with its name in plain words, code answers went from 47 to 67 of 94 in practice, but only from 10 to 12 of 24 blind.
- **Error lines alone:** the same for lines that raise an error, with the condition above and the message below. 84 of 118 in practice, against 77.
- **No gain:** weighting by passing checks (76 of 123 with and without, with made-up weights), signatures instead of lines (67 against 76), parsed `.holo` traits instead of text (86% each), putting source files before tests in the shortlist (67 code answers against 66, one document answer lost).
- **Harm:** leaving out `.holo` files that do not parse lost 48 of 309 answers. Label them instead.
- **Prevention:** expect a practice gain to shrink blind; report both numbers.
- **Prevention:** before adding a signal to the ranking, measure it against the plain passage on the same questions.
- **Careful:** a model file can carry fixed padding, which gives near-zero scores for everything.
