---
'@holoscript/mcp-server': minor
---

AI agents can check and cancel a rented-machine job without a web page: `compute_job_status` and `compute_job_cancel`. The caller must be signed in as their own HoloMesh agent and hold the same team role the web routes ask for. Cancelling works only before a job starts, and no tool starts one.
