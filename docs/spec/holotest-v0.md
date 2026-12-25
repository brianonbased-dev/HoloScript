# HoloTest v0: Native Source Test Runner

Status: implemented by `packages/compiler-native` (`holotest`, native) and by `holoscript test` in
`packages/cli` (portable).

`.hs` policy must run identically natively and on the VM ([FORMATS.md](../FORMATS.md)), so one check
has one meaning on two engines. `holoscript test` runs on the portable engine and needs only the npm
package. `holotest` compiles each check to machine code and needs a C linker. Where both are
present, `holoscript test --second-engine <holotest>` runs both and accepts no check that they judge
differently. A check that only one engine can run is counted, never assumed.

HoloTest is the native test contract for the compiler-machine subset of HoloScript. It is deliberately source-authored and compiler-backed: every test is compiled by `holoscriptc`'s native backend, then the resulting owned executable is run. It is not a TypeScript assertion wrapper around HoloScript-shaped data.

## Contract

- A HoloTest case is a file ending in `.test.hs`.
- A case passes when its typed HoloScript `main(): i32` returns `0`.
- A nonzero exit is a failed assertion; a compiler diagnostic is a compile error.
- A file may instead export zero-argument `test_*(): i32` functions or predicate-style `test_*(): bool` functions. HoloTest compiles each function behind a generated `main` that exits `0` only when the check passed, so a returned `256` fails even where the system keeps one byte of an exit code. `true` passes; `false` fails.
- Checks are read from the parsed file. One inside a comment is not a check.
- Records held in a `let`, `record.field` without `load`, named choices (`enum`), and imports are lowered once, before either engine, by `packages/compiler-wasm/src/hs_project.rs`.
- Scenes and state machines are accepted but never run. `holoscript test` lists each one as skipped.
- Test files are discovered recursively in lexical path order and compiled into an isolated temporary artifact directory.
- `holotest` deletes that directory by default. `--keep-artifacts` retains it for native-debug investigation.
- Each native executable has a 30-second timeout by default. `--timeout-ms` changes that bound; timed-out processes are killed and reported as `timed_out`, never as passes.
- JSON reports use the stable `holoscript.holotest.v1` schema. `--junit <path>` writes the same native result as JUnit XML for CI consumers.

```hs
// arithmetic.test.hs
export function add(left: i32, right: i32): i32 {
  return left + right
}

export function test_adds(): bool {
  return add(2, 3) == 5
}
```

```powershell
cargo run -p holoscript-native --bin holotest -- examples/native-tests
cargo run -p holoscript-native --bin holotest -- examples/native-tests --json
```

`--json` emits a portable receipt with every source path, status, exit code, and diagnostic. This is the handoff boundary for HoloCI and future HoloMesh proof storage.

## Why this shape

The inherited convention—Rust tests compiling a handful of fixture strings—proves backend behavior but does not let an HoloScript author specify a test suite in HoloScript. HoloTest moves the execution subject into `.hs`, keeps the compiler as the authority, and gives CI one truthful result contract.

v0 intentionally does not add a `test {}` keyword, snapshots, mocks, parallel execution, or cross-target parity claims. A future language syntax should lower to this receipt shape so there remains one result contract.
