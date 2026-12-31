---
'@holoscript/mcp-server': patch
---

HoloMesh teams on PostgreSQL no longer lose a task, member or setting when two servers, or two requests on one server, change the same team at once. A save now carries only what its request changed. When both cannot stand, such as two agents claiming one task, the first save wins and the other gets `409` with code `team_changed` and a reason.
