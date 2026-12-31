---
'@holoscript/core': patch
'@holoscript/cli': patch
'@holoscript/mcp-server': patch
---

The example pipelines are `.hsplus` files, the type that `docs/FORMATS.md` gives them. On the left of a mapping's arrow, a pipeline now reads a place in a list (`results[0].id`), texts joined with `+`, and a list as it is (`[790, 797]`). All three outputs run them, and find `a.b` in a record as one name or as two. A `template: |` text with braces of its own is no longer taken for a scene in the pipeline. The Python output can write a file: it said `false` where Python says `False`. The module that `PipelineCompiler` makes for a pipeline with a file in it now loads: its imports stood inside a function.
