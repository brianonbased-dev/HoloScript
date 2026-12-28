---
'@holoscript/absorb-service': minor
---

Keys and passwords found in scanned files are masked before anything is indexed, saved or embedded, and absorb replies list where (`secretRedactions`: file, line and rule, never the value). Saved graphs from older versions are rebuilt once; the old files stay on disk until cache cleanup, so replace any key they may hold.

BREAKING: there is no default orchestrator address. Mesh sync, symbol resolution, oracle calls and the self-improve runner contact a remote server only when `MCP_ORCHESTRATOR_URL` is set. Set it if you relied on the built-in address.
