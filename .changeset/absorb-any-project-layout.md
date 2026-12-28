---
'@holoscript/absorb-service': minor
'@holoscript/holoembed': minor
---

HoloAbsorb no longer assumes HoloScript's folder names. The code map stops treating any `packages/core` as a compiler and any `studio` folder as rendering. A project can state what its packages are for in its root package.json: `"holoabsorb": { "packageDomains": { "packages/core": "compiler" } }`.

`StructuralEmbeddingProvider.embedSymbol`, `HoloEmbedEncoder.encode` and text containing `file: <path>` now mark any project's package, not six HoloScript ones, so those vectors change. The vectors of Absorb's saved search index do not change.
