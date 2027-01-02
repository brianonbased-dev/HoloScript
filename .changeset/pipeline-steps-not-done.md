---
'@holoscript/core': minor
'@holoscript/cli': patch
---

A pipeline no longer says "completed" when it passed over a step. A step nobody knows (`lock Files { … }`), a misspelled one, an AI tool sink, an AI tool or LLM transform, and a `merge` with `dedup` were left out of the made program, which then ran to its end as if all was well. Now the pipeline does not compile or run, and the error names each such step and its line. `validate` calls a named step that nobody knows an error, where it was a warning.

If a pipeline stops with this error, the named step never ran before either.
