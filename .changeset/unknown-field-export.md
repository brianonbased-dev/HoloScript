---
'@holoscript/wasm': patch
---

`holoscript validate` refuses a bare read of an `@unknown` field when the struct, function or trait is marked `export`, as it already did without `export`. Add `?? fallback`, or ask with `isKnown(record.field)`.
