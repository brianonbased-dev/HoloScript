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
