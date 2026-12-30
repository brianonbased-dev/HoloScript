---
id: HABS.G.20
class: EXPIRE
provenance:
  type: observation
  ref: 'third sealed run (FastAPI 0.128.0, graded by Harbor, FAIL), then practice on 320 opened questions about 14 projects, the opened FastAPI questions and 210 questions made by a script, by Claude, 2026-12-29; tests in src/engine/__tests__/house-search.test.ts and file-picker.test.ts'
  date: 2026-12-29
trigger:
  kind: event
  detail: 'the next blind run is scored, or bestLines or FilePicker.pick changes'
confidence:
  score: 0.6
  importance: 8
  level: experimental
status: active
---

**HABS.G.20**: Name the file that defines the thing, and name more than one file.

- **What failed:** the third sealed run. HoloAbsorb gave more right answers than plain search (13 to 8) but named the needed file less often (37% to 67%). In 10 of the 17 misses, translations of one page took the places.
- **Why practice did not warn:** the bar asks for the needed files, and practice counted only right answers. On practice the same build stood at 67% to plain search's 68%.
- **What works:** a file that defines what the question names, or whose definition is spelled with the question's words, counts for more. A page and its translations are one page, and a word is not common because it was translated often. The reply keeps room to name each of the best 4 files with at least 40 characters of a line.
- **Result on practice:** needed file named 78% (plain search 68%), right answers 157 of 320 (162 before, plain search 83), 0.52 times as long. FastAPI, now opened: 56% to 37%, right answers 10 to 3 of 27.
- **Questions made by a script:** "In which file is X defined?" went from 38 to 107 right of 112 (plain search 94). "Which function does this: ...?" went from 70 to 64 of 98 (plain search 15).
- **What did not work:** 100 characters kept per file cost a third of the right answers. Counting definitions in tests and examples for half changed nothing.
- **Faults found on the way:** when a file's best line did not fit, a line that says nothing took its place; so did the lines beside it, and the second of two files that hold the same line.
- **Still weak:** on small projects plain search is faster and the reply can be over 0.60 times as long. On pytest the time is 0.61 to 0.63 of plain search's, with 0.70 allowed; about a third of it is git saying whether files changed.
- **Practice, not blind:** the FastAPI questions were open while this was built. Only a new sealed run on another project can say it passes.
- **Prevention:** practice must measure every part of the bar, each on its own. Measure time on the real build: a quick bundle without the worker files indexes in the main process and looks slower than it is.
