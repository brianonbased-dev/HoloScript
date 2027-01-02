# TEST-ONLY KEYS. Never trust these.

The two Ed25519 keys used in these vectors are **test-only**. They are generated
deterministically by `tools/receipt-verify/vectors/tools/make-vectors.mjs` from public strings:

    seed = sha256(utf8("holoscript-receipt-spec TEST KEY <label> - never trust"))   label = A | B

Anyone can rebuild the private halves, so a signature from either key proves nothing
about who signed. They exist only to exercise the signature code. No private key is
written to disk.

`trust.json` lists TEST KEY A so the "valid, trusted key" path can be tested. It is not a
trust root. Real trust roots and key holders are **TBD pending a keys decision by Joseph**
(docs/spec/receipts/SPEC.md §8.2, "Trust roots (TBD)"). No real key has been minted for this draft.

## ML-DSA-65 test keys (draft.3)

The draft.3 hybrid signatures also use two **test-only** ML-DSA-65 key pairs, generated
deterministically by `tools/receipt-verify/vectors/tools/make-vectors.mjs`:

    keygen seed = sha256(utf8("holoscript-receipt-spec TEST ML-DSA-65 KEY <label> - never trust"))   label = A | B

ML-DSA-65 signing is deterministic (`extraEntropy: false`), so regenerating the vectors gives
byte-identical files. The library is `@noble/post-quantum` 0.6.1, vendored under
`tools/receipt-verify/vendor/noble/`. TEST ML-DSA-65 KEY A pairs with TEST KEY A (Ed25519), and B
with B. Anyone can rebuild them; never trust them.
