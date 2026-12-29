---
'@holoscript/core': patch
---

Add the 15 NIR trait names (`NEUROMORPHIC_NIR_TRAITS`) to `buildKnownTraitSet()`, wire NIR edges from `connect` statements when present (keeping declaration-order auto-connect when absent), add `HS1037` and `HS1038` diagnostics to `NIRCompiler`, and rewrite `examples/neuromorphic/*` and `docs/compilers/neuromorphic.md` to use the 15 SNN traits and `connect`. (Tests staged; not yet executed on this host.)
