---
'@holoscript/absorb-service': minor
'@holoscript/cli': minor
---

Search by meaning can be turned on with one command: `holoscript holoabsorb meaning on`. It downloads a small language model once (135 MB, one fixed version, each file checked), tries it, and only then turns it on; if anything fails, nothing changes. `on <folder>` takes the model from a folder instead, `off` turns it off, and neither needs a restart. `holo_graph_status` says whether it is on, so that an AI can offer it. It stays off until someone asks for it, documents and questions never leave the machine, and a search never downloads anything. `ABSORB_LANGUAGE_MODEL` still wins; the value `off` keeps it off.
