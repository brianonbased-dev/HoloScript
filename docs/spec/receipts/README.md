# HoloScript Receipt Spec (0.1.0-draft.3, introduced in PR #711)

> A receipt says what was proven, under which assumptions, and what wasn't.

This folder holds the open receipt specification. Introduced in PR #711 (public draft; Joseph's recorded approval covers `0.1.0-draft.2`; `0.1.0-draft.3` (the hybrid signature fields, per a Chief of Staff ruling) is a draft awaiting review and is not approved); no npm publish; merges only through the Release gate.

| File | What it is |
|---|---|
| [`SPEC.md`](SPEC.md) | The receipt spec, in plain words. |
| [`receipt.schema.json`](receipt.schema.json) | JSON Schema (2020-12) for the receipt's shape. |
| [`../../../tools/receipt-verify/`](../../../tools/receipt-verify/) | Offline, zero-dependency Node verifier, conformance vectors, and the AER-1 reader. |
| [`../../../proposals/holoscript-receipt-spec.md`](../../../proposals/holoscript-receipt-spec.md) | The proposal: what, why, examples, CoS rulings, the open question. |

## Run the verifier

From the repository root, with Node 18 or newer (tested on v20.19.2). No install, no network.

```
node tools/receipt-verify/vectors/run-vectors.mjs
python3 tools/receipt-verify/vectors/tools/check-hashes.py
node tools/receipt-verify/verify.mjs [--aer1] [--json] <receipt.json>
```

See [`tools/receipt-verify/README.md`](../../../tools/receipt-verify/README.md) for the short run notes.

## In one paragraph

Every receipt has a subject (by hash), an issuer, a time, a `scope`, and three required parts:
**proven** (each claim with its evidence kind), **assumptions**, and **not_proven** (an empty
list must be stated in words; "unknown" is allowed). Claims sit on a ladder: integrity-only <
executed < verified-against-contract < independently-reproduced. A `portable` receipt **MUST** carry
both an Ed25519 and an ML-DSA-65 signature ([PR #714](https://github.com/brianonbased-dev/HoloScript/pull/714)); verification fails closed if either is missing
or invalid. It carries them in `integrity.signature` as `classicalSignature` and `pqSignature` (both required),
with `algorithm` exactly `"hybrid-ed25519-ml-dsa-65"`, `signedAt`, `kid` and both raw base64 keys in
`publicKeys.classical` and `publicKeys.pq`. A record missing either signature or key, using another
algorithm, or failing either check is labelled `"Phase 0 stub: not a receipt"`. An unsigned `local-only` record
may pass the local integrity check, but it is labelled `"Phase 0 stub: not a receipt"` (scope label
`local-only; "Phase 0 stub: not a receipt"`). It is never called a valid receipt or labelled only `local-only`. Trust roots and key
holders are TBD; the keys in the vectors are test-only. Decimals are written as strings. The
verifier works out the highest level the recorded evidence supports and rejects any receipt that
claims more. It re-runs nothing.

**AER-1: read only, never emit.** HoloScript reads AER-1 receipts with `--aer1` and never emits
them. A passing AER-1 receipt is labelled exactly `integrity only, outcome unproven`.
