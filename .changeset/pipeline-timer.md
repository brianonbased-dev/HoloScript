---
'@holoscript/core': minor
'@holoscript/cli': patch
---

A pipeline with a `schedule` now runs at its time. The Node module that `holoscript compile --target node` makes used to run once and end, whatever the schedule said. Now it stays on and keeps the time without another package. It tells of a run that was missed, failed, overlapped or was cut off, also if that was while it was off, and `--check` tells it to another program. A schedule that cannot be read is an error, and `"manual"` still runs once.

If something else already starts such a module at its times, such as systemd or Task Scheduler, start it with `--once` from now on.

The Python module takes the same days: 0 and 7 are Sunday, where it took 0 for Monday. A module started by a link to it, or from a path with a drive letter, now runs, where it ended without a word.
