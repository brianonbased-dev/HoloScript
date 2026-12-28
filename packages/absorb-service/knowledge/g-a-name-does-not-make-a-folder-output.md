---
id: HABS.G.14
class: EXPIRE
provenance:
  type: observation
  ref: 'the blind run on SQLAlchemy 2.0.36 at 4841af97, then the same opened questions after the repair, by Claude, 2026-12-26; tests in src/mcp/codebase-tools.own-folders.test.ts'
  date: 2026-12-26
trigger:
  kind: event
  detail: 'src/engine/project-files.ts changes, or a project is found whose tracked output gets in the way of answers'
confidence:
  score: 0.7
  importance: 7
  level: experimental
status: active
---

**HABS.G.14**: A folder's name does not say whether it holds output. Ask git, and where there is no git, say what was not read.

- **Problem found by a blind run:** none of 12 answers in SQLAlchemy's documentation could be found, by any version. The project keeps it in `doc/build`, and every folder called `build` was skipped without a word.
- **Rule now:** files that git tracks are read in folders called `build`, `out`, `target`, `env` and `coverage`. Untracked files there are still skipped, and so are `dist` and `vendor`, tracked or not. A caller's own `exclude` always wins.
- **Result, not blind:** 21 of the 34 opened questions are answered instead of 14, seven of them from documents. "Not here" stays at 25 of 26.
- **Without git,** such as a downloaded archive, search used to be refused with a message about a file limit. The folder is now walked, and every question first checks that no file in it has changed. Skipped folders are named in the reply, since nothing there can tell source from output. Files sent by a caller are still not taken for a project.
- **Prevention:** a reply shows a file's lines as they are now. A test that an old answer is gone must check that nothing came back, not that the old words are missing.
