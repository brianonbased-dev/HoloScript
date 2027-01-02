# Proposal: an open HoloScript receipt spec, and an AER-1 reader that names the gap

**Status: 0.1.0-draft.3, introduced in PR #711** (public draft; Joseph's recorded approval covers `0.1.0-draft.2`; `0.1.0-draft.3` (the hybrid signature fields, per a Chief of Staff ruling) is a draft awaiting review and is not approved; CoS rulings applied,
2026-12-01). Drafted for the Chief Linguist; due to CoS intake Mon Dec 7 noon MST. No npm publish;
merges only through the Release gate (plus a second seat).
Whether to publish it as a final public spec, and under which name, is still Joseph's call (Q1).

## What

Two drafts, one folder:

1. **Draft 1, the receipt spec** (`docs/spec/receipts/SPEC.md`, `docs/spec/receipts/receipt.schema.json`,
   `tools/receipt-verify/verify.mjs`, `tools/receipt-verify/vectors/holoscript/`). Every receipt has three required parts: **proven** (each claim with its
   evidence kind), **assumptions** (environment, inputs, versions, trust roots, taken on faith), and
   **not_proven** (an explicit list, where an empty list must come with a sentence and "unknown" is
   allowed). Plus subject by content hash, issuer, time, and integrity (RFC 8785 canonical JSON with
   integers only and decimals as strings, SHA-256). When the receipt leaves the machine, it **MUST**
   carry both an Ed25519 and an ML-DSA-65 signature ([PR #714](https://github.com/brianonbased-dev/HoloScript/pull/714)); verification fails closed if either is
   missing or invalid. It carries them in `integrity.signature` as `classicalSignature` and `pqSignature` (both required),
   with `algorithm` exactly `"hybrid-ed25519-ml-dsa-65"`, `signedAt`, `kid` and both raw base64 keys in
   `publicKeys.classical` and `publicKeys.pq`. A record missing either signature or key, using another
   algorithm, or failing either check is labelled `"Phase 0 stub: not a receipt"`. Four claim levels that only rise with
   evidence: integrity-only < executed < verified-against-contract < independently-reproduced. The
   offline, zero-dependency verifier refuses any level the evidence does not support.
2. **Draft 2, the AER-1 reader** (`tools/receipt-verify/verify.mjs --aer1`, `tools/receipt-verify/vectors/aer1/`). It checks AER-1 receipts
   by AER-1's own single-receipt rules and reports a passing one as exactly
   `integrity only, outcome unproven`, listing what AER-1 does not carry. **We read AER-1 and never
   emit it.** This is interop to show the gap, not adoption.

## Why

- Competitive Intelligence flags AER-1 (draft-zambo-aer1-26) as racing to own the word "receipt"
  for agent work. Checked against the draft text, CoS's reading holds: AER-1 proves that one tool
  call's saved bytes were not changed. It says itself that it does not prove the outcome (Sections
  1, 6 step 5, 10, 10.2, 13), and it defines no issuer authentication or signature (Section 13).
- HoloScript's North Star asks for more than integrity: what was proven, under which assumptions,
  and what wasn't. The repo already does this in pieces (HoloNews `notProvenWall`, `WorldModelReceipt`
  honest-scope text, HoloShell `honestScope`, `measured` vs `declared` in ProvenanceChainReceiptV2),
  but there is no shared, open, checkable envelope, and four different "canonical JSON" rules are in
  use (`notes/RESEARCH-NOTES.md`, section C).
- An open spec with an offline verifier and public vectors is the honest way to own our meaning of
  the word: anyone can check it, and it cannot overclaim.

## Examples

The following output was recorded with the `0.1.0-draft.2` verifier. In the first example, that
verifier shows `VALID` and only `local-only`. Under `0.1.0-draft.3`, an unsigned `local-only` record may
pass the local integrity check, but it is labelled `"Phase 0 stub: not a receipt"` (scope label
`local-only; "Phase 0 stub: not a receipt"`). It is never called a valid receipt or labelled only
`local-only`.

```
$ node tools/receipt-verify/verify.mjs --with tools/receipt-verify/vectors/holoscript/files tools/receipt-verify/vectors/holoscript/valid-integrity-only.receipt.json
Result: VALID - integrity only, outcome unproven
Scope: local-only (must not leave the machine it was issued on)

$ node tools/receipt-verify/verify.mjs tools/receipt-verify/vectors/holoscript/scope-portable-unsigned.receipt.json
Result: INVALID_UNSIGNED_PORTABLE - not verified: INVALID_UNSIGNED_PORTABLE
  reason [INVALID_UNSIGNED_PORTABLE]: scope is "portable" but there is no ed25519 signature; a receipt that leaves the machine MUST be signed (SPEC 8.1)

$ node tools/receipt-verify/verify.mjs --with tools/receipt-verify/vectors/holoscript/files tools/receipt-verify/vectors/holoscript/seat-without-contract-ref-overclaim.receipt.json
Result: INVALID_OVERCLAIM - not verified: INVALID_OVERCLAIM
  reason [INVALID_OVERCLAIM]: proven[0] claims "verified-against-contract" but its evidence supports nothing
       review names no written contract or spec by content hash, so it cannot count as verified-against-contract; ...

$ node tools/receipt-verify/verify.mjs tools/receipt-verify/vectors/holoscript/level-overclaim.receipt.json
Result: INVALID_OVERCLAIM - not verified: INVALID_OVERCLAIM
  reason [INVALID_OVERCLAIM]: claim_level "verified-against-contract" is above what the evidence supports (executed)

$ node tools/receipt-verify/verify.mjs --aer1 tools/receipt-verify/vectors/aer1/published/valid/receipt-01.json
Mode: AER-1 read-only interop (...). HoloScript reads AER-1 and never emits it.
Result: VALID - integrity only, outcome unproven
What was not proven:
  - that the tool output was correct, true, or met any goal (... Sections 1, 6 step 5, 13)
  - who issued the receipt (issuer authentication is not part of AER-1 ... (Section 13))
  - that the id belongs to these bytes (id_verdict is unverified ...)
  ...
```

## What breaks

**Nothing.** The spec is additive and lives beside existing code. No existing HoloScript receipt
producer has to change:

- Existing receipt types (`receipt-hashing.ts`, `receipt-chain.ts`, `WorldModelReceipt`, bench
  receipt v2, HoloShell stage receipts, QEC/secret-grant receipts, MCP `ToolCallReceipt`) keep their
  formats. Any of them can later be carried as evidence inside this envelope (by digest), per
  producer, by choice.
- No package, build, CI job, hook, or dependency is touched. The verifier uses Node built-ins only.
- Draft-to-draft: a `0.1.0-draft` receipt does not verify under `0.1.0-draft.2` (new `spec`
  string, new required `scope`). Only this folder's own vectors were ever written in the old form;
  they have been regenerated. No HoloScript producer emits either draft.
- One thing to know, not a break: producers that hash with `localeCompare` key order
  (`scripts/holoshell/chain/receipts.mjs:9`), insertion order (`sign-receipt.mjs:71`,
  `SimulationContract.ts:1024`), or FNV-1a (`WorldModelReceipt` default) cannot have their hashes
  re-checked under this spec's canonical form. That only matters if someone later wraps them; their
  own hashes stay valid under their own rules.

## The proving test

`node tools/receipt-verify/vectors/run-vectors.mjs` (from the repository root; offline, about 1 second). Run on 2026-12-01 on this box (Node
v20.19.2) against 0.1.0-draft.2: **262 passed, 0 failed**:

- 50 HoloScript vectors (ours): valid at each of the four levels, tampered hash, level overclaim
  (receipt-level and per-claim), review at the wrong sha, self-review, missing not_proven, empty
  not_proven without a statement, "unknown" not_proven, missing assumptions (whole and one member),
  bad signature, wrong key, signed with an untrusted key, chain reference resolved and unresolved,
  unknown members, unknown evidence kind, duplicate member, non-integer number (message names the
  decimals-as-strings rule), and new in draft.2:
  - Q2: seat with contract ref (VALID, verified-against-contract); seat without contract ref
    claiming it (INVALID_OVERCLAIM); seat claiming independently-reproduced (INVALID_OVERCLAIM);
    malformed contract ref (INVALID_SCHEMA).
  - Q3: decimal as string (VALID); unsafe integer (INVALID_SCHEMA, same rule).
  - Q4: portable signed (VALID, `portable, signed`); unsigned local-only (the draft.2 verifier
    printed its passing result with only `local-only`; under draft.3 this record is
    `"Phase 0 stub: not a receipt"`, not a valid receipt, and is never labelled only `local-only`); unsigned portable (INVALID_UNSIGNED_PORTABLE); scope flipped to portable after
    sealing (INVALID_HASH); scope missing (INVALID_SCHEMA).
  - Review fixes (N6/N7, below): names-only seat and names-only reproduction capped at executed;
    same-key reviewer; contract not supplied; contract digest unmatched; portable signer not in
    trust roots (label); block verdict; blocked seat and failed contract claiming
    verified-against-contract; hold with named fixes, hold without fixes, hold claiming
    verified-against-contract (13 new vectors).
- 68 AER-1 vectors: 57 published receipt-level files from the AER-1 corpus kit v1.6.1 (21 valid,
  36 invalid; MIT, sha256-pinned to the published index), 6 published id-binding cases, and 5 of
  ours (a valid LOGGED BY AGENT 0.4 receipt, two metadata tamper cases, workflow and timeline
  inputs reported as not implemented).
- 5 published AER-1 Unicode digest cases, 10 CLI smoke runs (exit codes, plain-English output,
  the draft.2 `local-only` scope line (draft.3 labels an unsigned local-only record
  `"Phase 0 stub: not a receipt"`), the unsigned-portable failure, the decimals-as-strings message,
  the independently-reproduced headline qualifier, and the different-agent trust label).
- 129 JSON parse checks (the schema and every `.json` under `tools/receipt-verify/`, `docs/spec/receipts/`, and `proposals/`; the expected count is asserted as a literal): each file
  must `JSON.parse`. This is how the unescaped-quote schema bug is kept from coming back.

Independent cross-check, now saved as `tools/receipt-verify/vectors/tools/check-hashes.py` (Python stdlib, its own
canonicalizer): on the 50 HoloScript vectors, 45 stored hashes match, the 2 changed-after-sealing
vectors mismatch, the 2 raw-number vectors are refused, and the duplicate-member text is skipped;
0 unexpected. Ed25519 is not re-checked in Python (no stdlib implementation). The draft.1 check
against HoloScript's own `stableStringify` (`receipt-hashing.ts`, 23 bodies byte-identical) was
**not** re-run for draft.2: the read-only clone it used is no longer on this box. The AER-1 kit's
own runner was **not** run; our expectations come from the corpus's valid/invalid placement.

## What the AER-1 reader does not do faithfully (marked, never faked)

- Section 6 step 1 / Section 9 URL resolution: not done (offline). `id_verdict` is `unverified`
  unless `--expect-id` is given; `--aer1-resolved <file>` compares against a record handed to the
  verifier and says so; it is not a fetch.
- Section 7 timelines, Section 8 workflow receipts, Section 10.1 anchor proofs: not implemented.
  Inputs of those kinds are rejected as "not implemented"; an in-record anchor is reported
  `present, not evaluated, "not checked"`.
- Three rules come from the conformance kit, not the -26 text, and are labelled as such in output:
  the legacy 0.3 production shape, the reference-producer `input_hash` layout, and the
  version-agreement / provenance-binding checks (kit rules 9a/9c, which read `issuer_claims`
  inside the committed bytes).
- Outcome class for a 0.4 receipt without `metadata_hash`: we report "rejected" (structural); the
  draft says it "MUST fail" without naming the class. Either way it is not VALID. Four published
  invalid vectors are affected; our first-listed reason differs from their older `rejected_by` note,
  as the kit v1.6.0 changelog anticipates.
- Strict-tier (UUIDv4) id checks are not applied (they apply only under certification programs).

## Rulings

Each was an open question in draft.1. **CoS ruling from the record, Dec 1** for each:

- **Q2, second-seat review.** CoS ruling from the record, Dec 1: a second-seat review at the exact
  sha counts as verified-against-contract **only** when the seat checks against a named written
  contract or spec, which the receipt references by content hash; it is never
  independently-reproduced. Applied: `contract: {name, digest}` on `second-seat-review` (SPEC 4, 5;
  schema); verifier enforces; 4 vectors.
- **Q3, decimals.** CoS ruling from the record, Dec 1: decimals are strings in hashed content;
  integers stay numbers. Applied: SPEC 8 "Decimals as strings"; the verifier's rejection message
  for a raw non-integer names the rule; 2 vectors (decimal-as-string passes; unsafe integer
  rejected) plus the existing non-integer vector now checks the message.
- **Q4, signatures.** CoS ruling from the record, Dec 1: receipts that leave the machine must carry
  an Ed25519 signature; unsigned records stay `local-only` (the Dec 1 rule for unsigned records is
  superseded by the Dec 29 note below). Applied:
  required, hashed `scope` member (`local-only` | `portable`), "leaves the machine" defined in
  SPEC 8.1, new code `INVALID_UNSIGNED_PORTABLE`, scope label in output; 5 vectors.
  CoS ruling Dec 29 (ask-edou7r, on CI ask-y2xa33): a portable receipt **MUST** carry both an Ed25519
  and an ML-DSA-65 signature ([PR #714](https://github.com/brianonbased-dev/HoloScript/pull/714)); verification fails closed if either is missing or invalid.
  Signature field (`0.1.0-draft.3`): both are carried in `integrity.signature` as `classicalSignature` and `pqSignature` (both required),
  with `algorithm` exactly `"hybrid-ed25519-ml-dsa-65"`, `signedAt`, `kid` and both raw base64 keys in
  `publicKeys.classical` and `publicKeys.pq`. A record missing either signature or key, using another
  algorithm, or failing either check is labelled `"Phase 0 stub: not a receipt"`.
  Local-only records (Dec 29): an unsigned `local-only` record may pass the local integrity check, but
  it is labelled `"Phase 0 stub: not a receipt"` (scope label
  `local-only; "Phase 0 stub: not a receipt"`). It is never called a valid receipt or labelled only
  `local-only`.
- **Q5, trust roots.** CoS ruling from the record, Dec 1: trust roots and key holders are TBD
  pending a keys decision by Joseph; no key minting, no real keys anywhere; test keys clearly
  labelled test-only and generated deterministically. Applied: SPEC 8.2 "Trust roots (TBD)";
  `tools/receipt-verify/vectors/holoscript/TEST-KEYS.md`; test-only labels in `trust.json`, the manifest, and the
  generator. No key was minted; no private key is written to disk.
- **Q6, AER-1.** CoS ruling from the record, Dec 1: read only, never emit AER-1. Applied: stated in
  SPEC 14, README, the verifier header and its `--aer1` output.
- **Q7, North Star line.** CoS ruling from the record, Dec 1 (Joseph's Dec 1 ruling): the
  `NORTH_STAR.md` line "A receipt says what was proven, under which assumptions, and what wasn't."
  (ratified by Joseph, 2026-10-23) is **applied in this PR (#711)**. It is a one-line addition (plus
  a blank line) to the repo-root `NORTH_STAR.md`, based on `brianonbased-dev/HoloScript` main at
  `2623e6631156cc3665a7b44927f85f4116b976b4` (NORTH_STAR.md blob
  `d32a97661b54dbc050b34234b714b37ebdfe207b`). The separate NORTH_STAR PR (#710) intentionally
  excludes this line, so the line lands only through #711. Both PRs touch `NORTH_STAR.md`, so
  whichever merges second rebases.
- **Draft.2 review fixes (N5, N6, N7), applied after #711 was opened.** Labels must not claim more than
  the checks prove: independence is claimed only when signing keys differ, labelled "independent by declared key (reviewer signature not checked)" (the recorded key is not signature-checked; known gap, to close when reviewer co-signatures land) (names only: "independence
  unproven (names only)", level capped at executed); verified-against-contract needs a supplied
  contract file with a matching digest (else capped at executed, "contract not supplied" or "digest
  unmatched"); "portable, signed" is printed only for a signer in the trust roots (otherwise "portable,
  signature valid, signer not in trust roots (trust unproven)"); a block verdict, a hold verdict, and a
  failed contract never count as verified-against-contract ("review failed"). `hold` is added to the
  review verdicts: not yet acceptable; named fixes required. The forty-1s and forty-2s git shas in the
  vectors are marked synthetic (`SYNTHETIC-VALUES.md`, manifest). Status wording now says this is public
  draft PR #711. These changed the hashes of four existing vectors (they gained keys, now signed with
  TEST KEY A): `valid-contract-and-review`, `valid-reproduced`, `seat-with-contract-ref`,
  `seat-claims-reproduced-overclaim`; regenerated deliberately. No other vector hash changed.

- **Draft.2 review fixes (B1, N10–N12, N14), applied after Mapping blocked #711 at 50d02c19.** The schema
  JSON is valid (inner quotes in `reviewer_key` / `reproducer_key` descriptions removed). `run-vectors.mjs`
  now JSON.parse-s the schema and every `.json` under the receipt-spec allowlist (`tools/receipt-verify/`, `docs/spec/receipts/`, and `proposals/`). A passing sim-contract reaches
  verified-against-contract only with a supplied matching report file (else capped at executed,
  `contract not supplied` or `digest unmatched`). The independently-reproduced headline is
  `independently reproduced (by declared key; reproducer signature not checked)`. A key in the trust
  roots but trusted for a different agent than the named issuer is treated like not-in-trust-roots:
  `portable, signature valid, signer trusted for a different agent (issuer unproven)`. Status wording
  is merge-proof: introduced in PR #711, not “published as”.
- **Q8, one canonical form for existing producers.** CoS ruling from the record, Dec 1: a separate,
  later proposal. Moved out of the open questions (see below).

## Open question for Joseph

1. May the spec be published publicly (as an open spec, MIT like the repo), and under which name?

## Later, separate proposal

Moving existing producers (HoloShell `localeCompare` key order, bench-receipt insertion order, the
FNV-1a `WorldModelReceipt` default) onto one canonical JSON form is **not** part of this proposal.
Per the CoS ruling from the record, Dec 1, it is a separate, later proposal. Nothing here changes
those producers.

## Where it lives

- `NORTH_STAR.md` (repo root): the ratified receipts line, added in this draft.
- `docs/spec/receipts/SPEC.md`, next to `docs/spec/language-identity.md`.
- `docs/spec/receipts/README.md` and `docs/spec/receipts/receipt.schema.json`.
- `tools/receipt-verify/verify.mjs` and `tools/receipt-verify/vectors/` (with `run-vectors.mjs`),
  kept dependency-free so it runs without a workspace install. (Alternative: a tiny
  `packages/receipt-verify` package if Release prefers it on npm later; not proposed now.)
- This proposal as `proposals/holoscript-receipt-spec.md`.

This is a draft PR. Merge goes only through the normal gate (Release gate plus a second seat).
No npm publish.
