---
'@holoscript/absorb-service': minor
---

"What breaks if I change this?" names the tests to run first. Each use is weighed by how sure it is to happen: behind a condition, after an early way out, in a function that is only handed over, or through a name several things share, it counts for less. `runFirst` holds the tests that reach the change most surely; `affectedFiles` still holds every file, so nothing is left out. In Python, a call on a child class no longer counts as a use of the parent's method that the child replaces. Two causes of a wrong "nothing breaks" in Python are gone: a function kept in a table that is used as `TABLE.copy()`, and a function written more than once, as with `@overload`.
