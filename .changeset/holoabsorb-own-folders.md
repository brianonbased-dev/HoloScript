---
'@holoscript/absorb-service': minor
---

`holo_absorb_repo` reads a project's own files whatever their folder is called, and works without git.

- Files that git tracks are read in folders called `build`, `out`, `target`, `env` or `coverage`. Untracked files there are still skipped. To leave such a folder out, name it in `exclude`.
- A folder outside git can now be searched. Folders left out for their name are listed in `graphCoverage.skippedFolders`.
- When git is there but does not work, the reply says so instead of blaming a file limit.
