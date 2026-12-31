---
'@holoscript/core': minor
---

`retry` and `timeout` of a pipeline, and `on_error` of a sink, do what they say. They were read and checked, and then nothing acted on them: one failed request ended the run.

A request that fails is made again up to `max` times, with the waits that `backoff` says, in the program that `holoscript run` runs, in `compile --target node` and in Python. A run is ended at its `timeout`, and a try of an `http` transform at the transform's own. The program that the parser makes now also stops when a REST source or a webhook answers with an error, where it went on as if all was well.
