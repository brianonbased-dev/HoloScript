# HoloScript receipt verifier

Offline, zero-dependency. Needs Node 18 or newer (tested on v20.19.2). No install, no network.

From the repository root:

```
node tools/receipt-verify/vectors/run-vectors.mjs
python3 tools/receipt-verify/vectors/tools/check-hashes.py
node tools/receipt-verify/verify.mjs [--aer1] [--json] [--with dir] [--trust keys.json] <receipt.json>
```

The first command is the proving test: it must print `the proving-test total (vectors plus the JSON parse checks)`.

`--aer1` reads an AER-1 receipt by AER-1's own single-receipt rules and reports a passing one as
exactly `integrity only, outcome unproven`. **HoloScript reads AER-1 and never emits it.**

The keys in `vectors/holoscript/` are **test-only**, generated deterministically from public
strings. See [`vectors/holoscript/TEST-KEYS.md`](vectors/holoscript/TEST-KEYS.md). No real key
has been minted; trust roots are TBD (`docs/spec/receipts/SPEC.md` §8.2).

The spec this verifier implements is [`docs/spec/receipts/SPEC.md`](../../docs/spec/receipts/SPEC.md).
