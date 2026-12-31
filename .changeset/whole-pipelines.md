---
'@holoscript/core': minor
'@holoscript/cli': minor
---

Pipelines are read whole, and checked. `auth: { … }`, `retry: { … }`, `batch: { … }`, `on_error: { … }`, `pagination: { … }` and `dedup: { … }` written with a colon, a `where` over several lines, an object over several lines, a rule for a dotted name, and what comes after a `prompt: |` are documented and were dropped in silence. A pipeline that has them now does what it says: it sends its sign-in and its batches, and drops a record that lacks a required `disease.id`. `validate` refuses a `.hsplus` or `.holo` pipeline of which a part would be lost, and `timeout: 15s` is read in `.holo`.

For a `.hs` file nothing new is accepted or refused. `5kg` is now named at its own line, with what to write, and a pipeline is told to go in a `.hsplus` file. `validate` and `parse` print what to write under each error.
