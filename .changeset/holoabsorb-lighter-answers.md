---
'@holoscript/absorb-service': minor
---

HoloAbsorb answers `holo_semantic_search` faster and says "not here" more often when it should.

- Files read for one question are kept for the next until they change, masked, at most 8 MB of them.
- If a question names an option, a snake_case name or a file path that no indexed file uses, the reply is empty and its hint says which name. `includeWeak: true` still shows what comes closest.
- No line of a file is shown twice in one reply, and the reply no longer repeats the question: the `query` field is gone.
