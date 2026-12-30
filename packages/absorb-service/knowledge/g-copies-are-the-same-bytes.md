---
id: HABS.G.17
class: EXPIRE
provenance:
  type: observation
  ref: 'the 35 open Marshmallow 3.21.3 questions on a clean copy and on one holding three more copies of its src and tests; src/mcp/codebase-tools.changed-or-copied.test.ts'
  date: 2026-12-27
trigger:
  kind: event
  detail: 'the file picker changes, or saved graphs stop holding a hash per file'
confidence:
  score: 0.7
  importance: 6
  level: experimental
status: active
---

**HABS.G.17**: Show copied code once, and tell a copy by its bytes, not its words.

- **Problem measured:** with three extra copies of the code in the project, 80 of 129 result places went to repeats, and 44 of the 92 files that a clean project finds were still found.
- **Works:** two code files with the same hash take one place, which names the others. No place repeats, and 85 of the 92 files are found. On three projects without planted copies all 135 replies are unchanged. The questions were open, so this is not a blind result.
- **Trap:** the index keeps the distinct words of a code file. Two files with the same words can be different programs, so equal words must not fold them.
- **Not covered:** `holo_ask_codebase` and exact name lookups still list every copy; a file changed by one character is no copy.
- **Refusing for a change:** say which files differ. Name them only for a graph with `rootAuthorityPins`, which a scan of the folder sets. Files a caller sent in are saved without them, and their names would reach the next caller. `worktreeFingerprint` does not tell the two apart: it is set on both.
