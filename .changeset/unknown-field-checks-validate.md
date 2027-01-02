---
'@holoscript/wasm': patch
---

`holoscript validate` accepts `isKnown(record.field)` and `unknownReason(record.field)` on an `@unknown` struct field, as the native compiler does. Reading the value still needs `load(record.field) ?? fallback`. Compiling either check to Kotlin or uAAL is still refused.
