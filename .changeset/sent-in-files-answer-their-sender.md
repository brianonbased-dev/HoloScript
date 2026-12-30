---
'@holoscript/absorb-service': patch
'@holoscript/mcp-server': patch
---

Files sent to `holo_absorb_repo` as `sourceFiles` can be searched and asked about again. Since 0c0aa13f the
upload reported ready and every search then said there was no index.

- An upload answers only the caller who sent it: search, ask, picture, structure questions, impact and
  `holo_graph_status`. A host names the caller with the new `runAsCaller`. A caller the host cannot name owns
  nothing.
- Only a caller who may name folders on the server can tie an upload to one (`upload_root_not_allowed`).
- Re-reading an unchanged project no longer reuses, or saves as that project's index, whatever upload or other
  project was in memory.
- An upload sent with `async: true` stays searchable; it used to be read in a worker and lost.
