---
id: HABS.G.18
class: EXPIRE
provenance:
  type: observation
  ref: 'a blind run on pytest 9.2.0 at ae1d0ff5 that failed on "lighter", then practice on its opened questions and on 13 other projects, by Claude, 2026-12-28; tests in src/engine/__tests__/house-search.test.ts and src/mcp/codebase-tools.changed-or-copied.test.ts'
  date: 2026-12-28
trigger:
  kind: event
  detail: 'the next blind run is scored, or unknownName, readProjectLines or readHeadCommit changes'
confidence:
  score: 0.6
  importance: 8
  level: experimental
status: active
---

**HABS.G.18**: An exact name that no file uses is a sure "not here", and most of the time per question was work done again.

- **Names:** if a question names an option, a snake_case name or a file path that no indexed file uses, the reply is empty and says which name. On the opened pytest questions refusals went from 4 to 7 of 14, with no right answer lost.
- **How it went wrong first:** asked about 636 names taken from four projects, the first version called 18 missing that were there. The index keeps "args" as "arg" in code but not in text, splits `OPLoRA` its own way, and holds only the start of long data files. Now 4 are refused, all from one 1.4 MB file that is not indexed; the reply says such files are left out.
- **Time:** on pytest 146 ms became 27 to 33 ms, next to about 50 for plain search. Files cut into words are kept until the file changes (size, both dates to the nanosecond, inode), at most 8 MB of masked text. The commit is read from git's own file. A refusal is no longer worked out twice.
- **Where it is still slower than plain search:** projects of up to a few hundred files, by 3 to 30 ms.
- **Length:** showing no line twice cut about an eighth and lost nothing. Five shorter sizes were tried on the two largest projects, and every one lost right answers, so they stay. Replies are still 1.3 to 2.4 times as long as plain search's.
- **Still weak:** near misses that name nothing exactly.
- **Practice, not blind:** all of this was tuned on opened questions. Only a new sealed run can say it passes.
- **Prevention:** to test a rule that says "not here", ask it about things taken from the project itself.
