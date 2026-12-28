---
id: HABS.G.13
class: EXPIRE
provenance:
  type: observation
  ref: 'the opened questions of four blind runs and nine practice sets on 13 projects, plus made-up questions about absent things, by Claude, 2026-12-26; then a blind run on SQLAlchemy 2.0.36 at 4841af97; tests in src/engine/__tests__/is-it-here.test.ts'
  date: 2026-12-26
trigger:
  kind: event
  detail: 'a second blind run of questions about absent things is scored, or src/engine/is-it-here.ts changes'
confidence:
  score: 0.6
  importance: 8
  level: experimental
status: active
---

**HABS.G.13**: Finding the words of a question does not show that a project answers it; how they stand together says more.

- **Problem seen blind:** on Salt, 6,400 files, only 2 of 5 questions about absent things came back empty. A large project holds nearly every everyday word somewhere.
- **Works:** one score from six signs. Most of the subject in one passage; the missing words beside the found ones elsewhere; most of it in one file; the same file staying best when a word is left out; the search landing in the file picked first; neighbours in the question standing together. Words are weighed by how many files of the whole project hold them, not by the 40 opened. The score asked for grows with the project.
- **Practice, not blind:** 345 of 400 questions about absent things were refused, up from 280. Of 184 right answers, 6 were lost and 1 new one was found. The numbers in the rule were set on these same questions, so expect less elsewhere.
- **Blind on SQLAlchemy:** 25 of 26 questions about absent things came back empty, up from 19, and one of 15 right answers was lost. Only 6 of the 26 were near misses, too few to judge those by.
- **Still weak:** near misses, such as a feature the project could well have but does not. In practice about half are refused.
- **With a language model:** the house decides first, because a model finds something close to every question. In a project with little text the model still decides, since the answer may stand there in other words.
- **Prevention:** when a new check covers an old one, plant the old faults again. The former check on one file had become untested, and was taken out.
