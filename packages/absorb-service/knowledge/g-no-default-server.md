---
id: HABS.G.01
class: LOCK
provenance:
  type: observation
  ref: 'read and fault-tested at HoloScript f042b947: syncWithMesh, holo_resolve_symbol, holo_oracle_consult and run-self-improve all fell back to one hosted address; test src/mcp/orchestrator-endpoint.test.ts'
  date: 2026-12-24
trigger:
  kind: supersede
  detail: 'a ruling that HoloAbsorb should reach a hosted server without being told to'
confidence:
  score: 0.8
  importance: 8
  level: experimental
dependencies: [src/mcp/orchestrator-endpoint.ts]
status: active
---

**HABS.G.01**: A default server address is an upload nobody agreed to.

- **Symptom:** with an MCP key set and no address, every absorb sent up to 1,000 public symbols, with
  signatures and comments, plus the login headers, to a hosted address written in the source.
- **Cause:** `process.env.X || 'https://...'`. The default outlives the server, and whoever holds the
  address later receives the traffic.
- **Fix:** `resolveOrchestratorUrl()` returns nothing unless `MCP_ORCHESTRATOR_URL` is set.
- **Prevention:** a test fails if any shipped source names a hosted Railway address again.
