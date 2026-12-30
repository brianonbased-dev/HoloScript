---
'@holoscript/absorb-service': minor
---

An empty `holo_semantic_search` reply now says which kind of empty it is.

- `verdict: "not here"`: no indexed file uses a name you asked about, and `hint` says which.
- `verdict: "not found"`: it may still be here in other words. `hint` lists the words of the question that no indexed file holds.
- When results are shown but a name in the question is nowhere in the project, `hint` says so.
