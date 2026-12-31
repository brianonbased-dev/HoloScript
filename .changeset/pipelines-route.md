---
'@holoscript/core': minor
---

fix(core): a pipeline sends each record to the sink its `branch` says

The program that `holoscript run` runs, and Python's, read `branch` and sent every record to every sink.
The parser's program too. Now a sink that a route names gets only the records that are sent to it, and
is not asked at all when there are none.

- A condition (`where:` of a filter, `when` of a route) is read as data and no longer run as code. One
  could read an environment variable that the person had not allowed. A condition that is not read is
  an error now; before, it dropped every record, or kept every record, and said nothing.
- A name that a record does not have counts as nothing. Before, one such name dropped the record,
  whatever the rest of the condition said.
- Conditions with `&&` and `||` work in Python.
- A list written in the file (`source { type: "list" items: [ … ] }`) reaches the program. It was
  always empty.
- A list in `args: { … }` is sent as a list, not as a text.
