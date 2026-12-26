---
id: HABS.G.16
class: EXPIRE
provenance:
  type: observation
  ref: 'four made-up projects absorbed twice with an edit in between, built package at a932b78d plus the local door, by Claude, 2026-12-26'
  date: 2026-12-26
trigger:
  kind: event
  detail: 'a second absorb sees an edit in a git project that has no commit'
confidence:
  score: 0.9
  importance: 6
  level: experimental
status: active
---

**HABS.G.16**: In a git project with no commit yet, a second absorb does not see edits.

- **Seen:** after an edit, `holo_absorb_repo` answers `cached: true` with 0 changed files. It does see the edit with one commit, with an untracked file, and without git.
- **Until it is repaired:** pass `force: true`, or make a first commit.
- **For tests:** give a made-up git project a commit, unless this is what the test is about.
