# Vendored ML-DSA-65 code (test/tooling only)

`tools/receipt-verify` stays offline with no install step, so the ML-DSA-65 verifier is vendored here
instead of being resolved from `node_modules`. The files are unmodified copies of the published
packages, except that bare `@noble/...` import specifiers were rewritten to relative paths.

| Package | Version | npm dist.integrity | Files copied |
|---|---|---|---|
| `@noble/post-quantum` | 0.6.1 | `sha512-+pormrDZwjRw05U8ADK4JpHejo87+gBd+muRBB/ozztH5yhDLMDF4jHQWN3NQQAsu1zBNPWTG0ZwVI0CR29H0A==` | `ml-dsa.js`, `_crystals.js`, `utils.js` (imports rewritten) |
| `@noble/hashes` | 2.2.0 | `sha512-IYqDGiTXab6FniAgnSdZwgWbomxpy9FtYvLKs7wCUs2a8RkITG+DFGO1DM9cr+E3/RgADRpFjrKVaJ1z6sjtEg==` | `sha3.js`, `utils.js`, `_u64.js` (unmodified) |
| `@noble/curves` | 2.2.0 | `sha512-T/BoHgFXirb0ENSPBquzX0rcjXeM6Lo892a2jlYJkqk83LqZx0l1Of7DzlKJ6jkpvMrkHSnAcgb5JegL8SeIkQ==` | `utils.js` (imports rewritten), `abstract/fft.js` (unmodified) |

`@noble/post-quantum` 0.6.1 is the version pinned in the repository lockfile (`pnpm-lock.yaml`).
All three packages are MIT-licensed; the license texts are in `licenses/`.

Only `ml_dsa65` is used, for verification (`verify.mjs`) and for generating test vectors
(`vectors/tools/make-vectors.mjs`).
