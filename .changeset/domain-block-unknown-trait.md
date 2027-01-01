---
'@holoscript/core': patch
'@holoscript/absorb-service': patch
---

A misspelled trait on a domain block, such as `simulation "A" { @nope_xyz }` or `data "A" @nope_xyz { ... }`, now gets the unknown-trait warning (HS1006) in `.holo` and `.hsplus`, as it already did on an object. It stays a warning. In a `pcg_graph`, a trait is no longer read as two graph nodes. `collectTraitUses` takes an optional `{ domainBlocks: true }`; without it, it returns what it did before.
