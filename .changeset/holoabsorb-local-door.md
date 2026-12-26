---
'@holoscript/absorb-service': minor
---

New entry point `@holoscript/absorb-service/local`: absorb a project and search it with no code that opens a network connection.

- It leaves out `holo_ask_codebase`, the shared server, cloud and downloaded encoders, and opening a web page by address. Asking for one of these says that it is not part of local search.
- Every other entry point behaves as before.
