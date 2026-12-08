# Source of the published AER-1 vectors in this folder

- Corpus: AER-1 conformance corpus, kit v1.6.1, draft-zambo-aer1-26
- Fetched 2026-12-01 from https://zambo.dev/aer1/corpus/v1.6.1/ (index: https://zambo.dev/aer1/corpus.json, copied here as `corpus-index-v1.6.1.json`)
- License: MIT, Copyright (c) 2026 Brennan Zambo (`LICENSE`, sha256 843e7e11c4711ae1e66c8eff554ba0834973e178032b2260f3c590df2a9bcea3, matches the index)
- `valid/`, `invalid/`, `id-binding-vectors.json`, `unicode-vectors.json`: byte-for-byte copies; every file's sha256 matches the published index (checked by `vectors/tools/make-aer1-vectors.py`).
- `id-binding/`: receipts extracted from `id-binding-vectors.json` (re-serialized JSON objects, same content) so the CLI can read them.
- Not copied: chain, Merkle, commitment, anchor, and invalid-profile suites (this reader does not implement Sections 7, 8, 10.1 or the reference-producer profile).
- These are AER-1's vectors, not ours. Our hand-built AER-1 vectors are in `../ours/`.
