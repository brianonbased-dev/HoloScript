---
'@holoscript/cli': minor
'@holoscript/wasm': minor
'@holoscript/uaal': minor
'@holoscript/std': minor
'@holoscript/formatter': patch
---

Typed `.hs` files run and prove themselves from a normal install.

- `holoscript test` runs the `test_*` checks in `.test.hs` files and names each result: passed, failed, or could not run. It exits cleanly only when every check passed.
- `holoscript run` on a typed `.hs` file runs `main()`, and fails when nothing ran. It used to print `Status: SUCCESS`.
- `holoscript parse` on `.hs` now uses the Rust/WASM reader that defines the format, as `validate` does. Pipeline sources, which are not a `.hs` form, are refused; `holoscript run` still runs them.
- `holoscript fmt` keeps the indentation of typed `.hs`.
- `@holoscript/wasm` adds `compile_hs_project`, which links imported files and lowers records, named choices and lists written the short way. The uAAL compiler now lowers `!`, unary `-`, `i32` `/` and `%`, and equality between booleans or strings.
- `@holoscript/std` adds the `hs.bool.binary.v1` and `hs.string.binary.v1` host ABIs, and `i32` division and remainder that trap exactly where native code does.
- `@holoscript/uaal` run results say why a run ended with `ERROR`.
