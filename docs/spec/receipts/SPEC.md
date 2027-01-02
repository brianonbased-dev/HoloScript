# HoloScript Receipt Specification

**Version 0.1.0-draft.3. Introduced in PR #711 (public draft; Joseph's recorded approval covers `0.1.0-draft.2`; `0.1.0-draft.3` (the hybrid signature fields, per a Chief of Staff ruling) is a draft awaiting review and is not approved); no npm publish; merges only through the Release gate.**
Drafted 2026-12-01 for the Chief Linguist (language team). Status: proposal under review.
draft.3 (2026-12-29) defines the signature as an Ed25519 and an ML-DSA-65 signature carried with both public keys (Section 8).

draft.2 (2026-12-01) applies the CoS rulings from the record (see [`proposals/holoscript-receipt-spec.md`](../../../proposals/holoscript-receipt-spec.md), "Rulings").

> **A receipt says what was proven, under which assumptions, and what wasn't.**
> (HoloScript North Star line, ratified by Joseph 2026-10-23.)

Claims rise only as the evidence rises. "Unknown" is a legitimate answer. Until a layer is proven, a
receipt names the gap.

---

## 1. What a receipt is

A receipt is a small JSON file that travels with a piece of work: a commit, a patch, a build output,
a simulation run. It answers three questions in plain words:

1. **What was proven?** Each claim names the evidence behind it, such as a test run, a simulation
   contract, a second-seat review at an exact commit, or a byte-for-byte reproduction.
2. **Under which assumptions?** The environment, the inputs, the versions, the keys trusted, and
   anything simply taken on faith.
3. **What wasn't proven?** An explicit list. An empty list has to come with a sentence that states
   it. "unknown" is allowed.

A receipt also says **what** it is about (by content hash), **who** issued it, and **when**. It
carries a fingerprint of itself (a hash) so any change shows. It says whether it may leave the
machine it was made on; if it may, it MUST carry a signature.

Anyone can check a receipt offline with `tools/receipt-verify/verify.mjs`. The verifier never trusts a level the
evidence does not support.

## 2. Words used here

- **MUST / MUST NOT / SHOULD / MAY**: requirement words, as in BCP 14 (RFC 2119, RFC 8174), only
  when written in capitals.
- **Issuer**: the agent or person who wrote the receipt.
- **Subject**: the artifact the receipt is about.
- **Evidence**: the record that backs one claim.
- **Level**: how strong a claim is, on the ladder in Section 5.
- **Verifier**: a program that checks a receipt. It re-runs nothing.

## 3. The parts of a receipt

| Member | Required | What it holds |
|---|---|---|
| `spec` | yes | Exactly `"holoscript-receipt/0.1.0-draft.3"`. |
| `scope` | yes | `"local-only"` or `"portable"`: whether the receipt may leave the machine it was issued on (Section 8.1). |
| `id` | yes | A name the issuer picks. It is a label, not proof. The receipt's real name is its hash. |
| `subject` | yes | What the receipt is about: `kind` (for example `git-commit`, `patch`, `file`, `build-output`, `simulation-run`), `digest` (`"sha256:"` + 64 lowercase hex of the artifact's bytes), and optionally `name`, `git_sha` (40 or 64 hex), `patch_id` (`git patch-id --stable`). |
| `issuer` | yes | `agent` (who wrote it), optional `role`, optional `public_key` (must match `integrity.signature.publicKeys.classical` if both are present). |
| `issued_at` | yes | RFC 3339 time, for example `2026-12-01T16:00:00Z`. The issuer states it; nothing here proves the clock. |
| `claim_level` | yes | The level the issuer claims for the receipt as a whole (Section 5). |
| `proven` | yes | A list of claims. Each has `claim` (one sentence), `evidence` (Section 4) and optionally its own `level`. The list may be empty. |
| `assumptions` | yes | Section 6. |
| `not_proven` | yes | Section 7. |
| `links` | no | References to other receipts (Section 9). |
| `integrity` | yes | The hash, and the signature (required when `scope` is `portable`) (Section 8). |

Any other top-level member is allowed (Section 10).

## 4. Evidence kinds

Each claim in `proven` carries one evidence record with a `kind`. The kind decides the **highest
level** that claim can support. A verifier checks that the record is complete and consistent; it
does **not** re-run the work. When it is handed the files (`--with <dir>`), it also checks that each
recorded digest matches a supplied file.

| `kind` | Required fields | Supports at most | Extra rule |
|---|---|---|---|
| `hash-integrity` | `target`, `digest` | integrity-only | none |
| `test-run` | `command`, `exit_code` (integer), `log_digest` | executed | The log is named by its hash. |
| `sim-contract` | `contract_id`, `result` (`pass` or `fail`), `report_digest` | verified-against-contract | `contract_id` is the HoloScript `sim_contract` / `ContractedSimulation` contract id. A `fail` result never counts as verified-against-contract: it is labelled `contract check failed` and supports nothing. A `pass` result counts as verified-against-contract only when the report file is supplied to the verifier with a matching `report_digest`; otherwise it is capped at executed and labelled `contract not supplied` (no files given) or `digest unmatched` (files given, none matches). |
| `second-seat-review` | `reviewer`, `reviewed_sha`, `verdict` (`clear`, `clear-with-notes`, `block`, `hold`), `report_digest`; to count: `contract` (`name`, `digest`) and `reviewer_key` | verified-against-contract, never higher | Counts toward verified-against-contract only if **all** hold: `reviewed_sha` equals `subject.git_sha` exactly; the verdict is `clear` or `clear-with-notes`; the seat checked against a **named written contract or spec**, referenced by content hash in `contract: {"name": ..., "digest": "sha256:..."}`, **and that contract file is supplied to the verifier with a matching digest**; and the seat's independence is shown by **different signing keys** (below). If the contract is named but not supplied, the review is capped at executed and labelled `contract not supplied` (no files given) or `digest unmatched` (files given, none matches). With no `contract` at all, or with the reviewer's name equal to the issuer's, it supports nothing. It never supports independently-reproduced: a reviewer reads, it does not reproduce. |
| `reproduction` | `reproducer`, `original_digest`, `reproduced_digest`; to count as independent: `reproducer_key` | independently-reproduced | Counts as independently-reproduced only if the reproducer is not the issuer, the two digests are equal, and independence is shown by different signing keys (below). Names only: capped at executed and labelled `independence unproven (names only)`. |
| `receipt` | `receipt_hash` | the level the cited receipt was verified at | Counts only if the cited receipt is supplied and verifies VALID. Otherwise it supports nothing (Section 9). |
| anything else | `kind` | nothing | Reported as "not recognised; not interpreted". |

**Independence is judged by signing keys, never by names.** Anyone can write any name in a string. A
seat or a reproducer counts as independent of the issuer only when the evidence records its signing key
(`reviewer_key` / `reproducer_key`, base64 Ed25519) **and** that key differs from the signing key that
actually verified over this receipt (`integrity.signature.publicKeys.classical`). The verifier then prints `independent by declared key (reviewer signature not checked)` (or
`reproducer` in place of `reviewer` for a reproduction). The recorded key is taken as written; this
check does not verify the seat's or reproducer's own signature. That is a known gap, to close when
reviewer co-signatures land. A VALID receipt at independently-reproduced prints the same qualifier in its headline: `independently reproduced (by declared key; reproducer signature not checked)`. If the
evidence gives names only, it prints `independence unproven (names only)`; if the receipt is unsigned
or the key equals the issuer's, `independence unproven (issuer signing key unknown)` or
`independence unproven (same signing key as the issuer)`. Unproven independence never raises a level:
the evidence is capped at executed.

**Why the contract reference.** A review is only "against a contract" if there is a written contract to
point at. Naming it by content hash means anyone can fetch the same bytes and see what the seat was asked
to check; requiring the file to be supplied means the verifier has actually matched those bytes. A review
that names no contract is an opinion on the record; it is kept, shown, and supports no level.

**Review verdicts.** `clear` and `clear-with-notes` can count. `block` is labelled `review failed` and
supports nothing. `hold` means **not yet acceptable; named fixes required**: it MUST carry
`required_fixes`, a non-empty list of the named fixes, is labelled `review on hold (not yet acceptable;
named fixes required)`, and supports nothing. A `fail` result, a `block` verdict, or a `hold` verdict is
still evidence: the claim must say what it shows (for example "the bridge composition fails contract
bridge-static-load-v1"). None of them ever counts as verified-against-contract.

## 5. Claim levels: they only rise with evidence

The ladder, lowest to highest:

1. **integrity-only**: the subject is named by its digest and the receipt has not been changed.
   Nothing about whether the work is right.
2. **executed**: something was run and its result was recorded (a command, its exit code, its log).
   Not checked against a contract.
3. **verified-against-contract**: the result was checked against a stated contract: a simulation
   contract, or a second-seat review at the exact commit that checked against a named written
   contract or spec (referenced by content hash).
4. **independently-reproduced**: someone other than the issuer reproduced the same output, shown by a
   signing key different from the issuer's (names alone do not show it).

Rules:

- **L1.** A claim's `level`, if given, MUST NOT be above what its own evidence supports.
- **L2.** `claim_level` MUST NOT be above the highest level supported by any claim's evidence.
  integrity-only is supported whenever the receipt's own hash checks out.
- **L3.** A verifier MUST NOT raise a level beyond the evidence present. Not for a signature, not for
  a link, not for an unknown evidence kind, not for an unknown member.
- **L4.** A level describes the evidence **as recorded**. A signature from a trusted key tells you who
  recorded it. Neither tells you the recorded work was right beyond what the evidence kind means.
- An overclaim is not "partly valid". The receipt is `INVALID_OVERCLAIM`. The issuer fixes it by
  lowering the level or adding evidence.

## 6. Assumptions

`assumptions` is an object with five members. Each is a list (of plain strings or small objects) or
the string `"unknown"`. All five MUST be present; an empty list means "none".

| Member | Write here |
|---|---|
| `environment` | Machine, OS, runtime, hardware tier, network state. |
| `inputs` | Data, fixtures, seeds, prompts, configuration. |
| `versions` | Tool, compiler, package and model versions, commit SHAs of tools. |
| `trust_roots` | Keys, registries, or people whose word was trusted. |
| `taken_on_faith` | Anything assumed without checking (for example "the issuer clock", "the CI runner was not tampered with"). |

## 7. What was not proven

`not_proven` is an object with `items`:

- `items` is a list of entries. Each entry has `what` (one sentence), and optionally `status`
  (`unproven` or `unknown`) and `why`.
- Or `items` is the string `"unknown"`: the issuer does not know what it left unproven. That is
  allowed and is shown as such.
- If `items` is an empty list, `empty_statement` is REQUIRED: one sentence that states nothing in
  scope is left unproven. An empty list with no statement is `INVALID_MISSING_NOT_PROVEN`.

A missing `not_proven` is `INVALID_MISSING_NOT_PROVEN`.

## 8. Integrity: the canonical form, the hash, the signature

**Canonical form.** To hash a receipt, take every member except `integrity` and write it in the JSON
Canonicalization Scheme (RFC 8785), named here `jcs-rfc8785-int` because of one restriction:
**every number MUST be an integer between -(2^53 - 1) and 2^53 - 1.**

**Decimals as strings.** Integers stay JSON numbers (`"exit_code": 0`). Any non-integer value in
hashed content MUST be written as a JSON string holding its decimal form (`"duration_seconds":
"12.75"`, `"energy_drift": "-0.0003"`), as MUST an integer outside the safe range. Producers SHOULD
write decimal strings as `-?(0|[1-9][0-9]*)(\.[0-9]+)?` (plain decimal, no exponent, no `+`) and
SHOULD keep a value's precision as measured (`"1.0"` and `"1"` are different strings and hash
differently; the verifier does not normalise them). A raw non-integer number (`0.5`) is rejected as
`INVALID_SCHEMA`, and the message names this rule. The verifier does not read a decimal string as a
number; the meaning of the value belongs to the evidence kind that carries it. This keeps the bytes the same in every language without a
float printer; HoloScript's Python receipt code already rejects floats for the same reason
(`packages/holoserve-py/tests/test_workspace_probe.py:2027`). In plain terms: member names sorted,
no spaces, strings escaped the way JavaScript's `JSON.stringify` does. Strings MUST NOT contain lone
surrogates. A receipt whose text repeats a member name MUST be rejected (`INVALID_MALFORMED`),
because a parser would silently keep one of the values.

**Hash.** `integrity.hash` is `"sha256:"` + the lowercase hex SHA-256 of the canonical bytes.
`integrity.canonicalization` is exactly `"jcs-rfc8785-int"`.

**Signature.** Whenever `integrity.signature` is present, it is an object that uses the field names of
core's `CompositeSignature` (`packages/core/src/compiler/identity/HybridCryptoProvider.ts`, lines 97–112),
plus `publicKeys` as in the MCP envelope (`packages/mcp-server/src/agent-identity-tools.ts`, lines
667–676). Every field below is **REQUIRED**, including `pqSignature`, and no other field is allowed in `integrity.signature` or `publicKeys`. Signatures and keys use standard
padded base64 (RFC 4648, Section 4), and each decoded value MUST have the stated length.

| Field of `integrity.signature` | Required | What it holds |
|---|---|---|
| `classicalSignature` | yes | Ed25519 (RFC 8032) signature: base64 of the 64-byte signature. |
| `pqSignature` | **yes (REQUIRED)** | ML-DSA-65 (FIPS 204) signature: base64 of the 3309-byte signature. Optional in core's `CompositeSignature` interface, required here. |
| `algorithm` | yes | Exactly `"hybrid-ed25519-ml-dsa-65"`. No other value is accepted. |
| `signedAt` | yes | ISO 8601 date and time, with a time zone, when the producer made the signatures. The producer states it; nothing here proves the clock. |
| `kid` | yes | Non-empty string: the key identifier of the signing key pair. A label, not proof of trust. |
| `publicKeys` | yes | Object carrying both public keys below, each as base64 of the raw key bytes. |
| `publicKeys.classical` | yes | Base64 of the raw 32-byte Ed25519 public key. |
| `publicKeys.pq` | yes | Base64 of the raw 1952-byte ML-DSA-65 public key. |

This spec keeps raw base64 keys. Core uses PEM (SPKI) for the Ed25519 public key, and the MCP envelope
copies that PEM value as it is. Implementations MUST convert between the two: extract the raw 32 bytes
from core's PEM key and encode them as base64 when writing a receipt, and convert the raw key back to
PEM when passing it to core's `verifyComposite`. Core's ML-DSA-65 public key is already base64 of the
raw bytes and needs no conversion.

**Signed bytes.** Both `classicalSignature` and `pqSignature` sign the UTF-8 bytes of the whole
receipt, including `integrity`, with only `integrity.signature.classicalSignature` and
`integrity.signature.pqSignature` removed (removed, not set to null or to an empty string), written in
the same canonical form as above: `jcs-rfc8785-int` (RFC 8785, with the restrictions in this section).
Nothing else is removed, including any member of the same name elsewhere in the receipt. The signed
bytes therefore cover `algorithm`, `signedAt`, `kid` and `publicKeys`, as well as
`integrity.hash` and `integrity.canonicalization`. The producer computes `integrity.hash` and fills
in these fields before signing. `integrity.hash` still covers every top-level member except
`integrity`.

**Fail closed.** Verification fails if either signature is missing or fails to verify,
`classicalSignature` against `publicKeys.classical` or `pqSignature` against `publicKeys.pq`; if
`algorithm` is missing or is not exactly `"hybrid-ed25519-ml-dsa-65"`; or if either key is missing.
It also fails if `signedAt` or `kid` is missing, if a signature or key is empty or is not valid
base64 of the required length, or if verification reports an error or cannot run. There is no fallback
to one signature and no acceptance of the earlier Ed25519-only `{alg, public_key, value}` form. The
verifier checks `algorithm` itself before calling core's `verifyComposite`, which checks both halves
(`HybridCryptoProvider.ts`, lines 528–571, line 552).

A record that fails any of these checks is labelled `"Phase 0 stub: not a receipt"`, and the verifier
MUST NOT report it as `VALID`. No document may describe a HoloScript signature as hybrid unless both
halves, Ed25519 and ML-DSA-65, were checked and both verified.

**Known gaps.** The reference verifier and test vectors in this PR still accept Ed25519-only receipts
until they are updated: `tools/receipt-verify/verify.mjs:376-422`,
`tools/receipt-verify/vectors/holoscript/manifest.json`, `tools/receipt-verify/vectors/run-vectors.mjs:96`
and `tools/receipt-verify/vectors/tools/make-vectors.mjs:83`. They implement `0.1.0-draft.2` and still report an unsigned `local-only` record as passing, with only the scope label `local-only`. Also,
core's `signComposite` (`HybridCryptoProvider.ts`, lines 493–500, at main `c2e4c75a`) can return a
result whose `algorithm` is `"hybrid-ed25519-ml-dsa-65"` without `pqSignature`; producers MUST check
that both signatures are present before writing a receipt. The existing `--trust` file (Section 8.2) carries one key per entry; that key is matched against `publicKeys.classical`, and binding the ML-DSA-65 key to a trust root is still open.

A signature proves which **key** signed. It proves which **agent** signed only if the verifier is
given that key as a trust root (`--trust`). A receipt cannot vouch for its own key. Without a
signature, the origin is self-asserted, and the verifier says so.

### 8.1 Scope: receipts that leave the machine are signed

A receipt **leaves the machine** when any copy of it, or of a file that contains it, goes anywhere
other than the machine it was issued on: pushed to a git remote, attached to or quoted in a pull
request, issue, or comment, posted or published, uploaded, sent to another agent or person, or
written to storage another machine reads. Keeping it on the issuing machine (its disk, its local
git objects) is not leaving.

The issuer says which it is in the top-level `scope` member, which is covered by the hash:

- `"scope": "portable"`: the receipt may leave the machine. It **MUST** carry an `integrity.signature` object with every field in
  Section 8: `classicalSignature` (Ed25519), `pqSignature` (ML-DSA-65, **REQUIRED**), `algorithm`
  exactly `"hybrid-ed25519-ml-dsa-65"`, `signedAt`, `kid`, and `publicKeys.classical` and
  `publicKeys.pq`. Both signatures are over the signed bytes of Section 8
  ([PR #714](https://github.com/brianonbased-dev/HoloScript/pull/714)).
  An unsigned portable receipt is `INVALID_UNSIGNED_PORTABLE`. Verification fails closed: if either
  signature is missing or fails, if `algorithm` is not `"hybrid-ed25519-ml-dsa-65"`, or if either key
  is missing, the verifier **MUST NOT** report the portable receipt as `VALID`, and the record is
  labelled `"Phase 0 stub: not a receipt"`.
- `"scope": "local-only"`: the record stays on the issuing machine. An unsigned `local-only` record
  may pass the local integrity check (its canonical hash matches `integrity.hash`), but it is labelled
  `"Phase 0 stub: not a receipt"`. Its verdict is `INVALID_UNSIGNED_LOCAL_ONLY`, the last in verdict
  precedence (Section 11), with exit status 1, the same as the other `INVALID_*` verdicts; it never
  exits like `VALID` (0). If the same record has another problem, that more specific failure is the
  verdict. The verifier MUST NOT report it as `VALID` or call it a valid
  receipt, and MUST NOT label it only `local-only`: its scope label is
  `local-only; "Phase 0 stub: not a receipt"`. If a local-only record carries `integrity.signature`,
  that signature MUST meet every requirement in Section 8; a valid local-only receipt has both
  signatures verified as Section 8 requires.

Because `scope` is hashed, a local-only record cannot be relabelled portable after the fact (the
hash breaks). To send a local-only record off the machine, issue a new receipt with
`"scope": "portable"`, sign it, and point back with `links: [{"rel": "supersedes", ...}]`. A tool
that moves receipts off the machine SHOULD refuse any record whose scope is `local-only`.

A signature on a portable receipt proves which key signed (Section 8). Who may hold signing keys,
and which keys a verifier should trust, is open (Section 8.2).

### 8.2 Trust roots (TBD)

**Trust roots and key holders are TBD, pending a keys decision by Joseph.** This draft does not
name any trust root, does not say which agents or people hold signing keys, and does not mint any
key. No real key appears anywhere in this draft.

Until that decision:

- The only trust input is the file a verifier is handed with `--trust` (`[{"agent", "public_key"}]`).
  `valid, trusted key` means "the key is in the file you passed", nothing more.
- A portable receipt signed by a key outside that file still verifies as signed
  (`valid, key not in trust roots`); the verifier adds a notice that the signer is not established.
- The keys in `tools/receipt-verify/vectors/holoscript/` are **test-only**: generated deterministically from public
  strings (`tools/receipt-verify/vectors/holoscript/TEST-KEYS.md`), so anyone can sign with them. They exist to test the
  signature code and MUST NOT be trusted for anything.

What the decision needs to settle: which keys are roots, who holds each, how a key is rotated or
revoked, and how a verifier gets the root list (shipped file, repo path, or something else).

## 9. Chains: how one receipt refers to another

A receipt refers to another receipt by the other's `integrity.hash`. There are two ways:

- **As evidence**: a `proven` entry with `{"kind": "receipt", "receipt_hash": "sha256:..."}`. The
  verifier counts it only if the cited receipt file is supplied, its hash matches, and it verifies
  VALID on its own. It then supports the cited receipt's `claim_level`, no more. If the cited
  receipt is missing, the reference supports nothing and is reported as "not checked".
- **As a link**: `links: [{"rel": "previous" | "supersedes" | "depends-on" | "reviews", "receipt_hash": "sha256:..."}]`.
  Links are for navigation and history. **A link never transfers a level**, in either direction.

Cycles and chains deeper than 8 are not followed. A receipt that `supersedes` another does not
delete it; both stay readable.

## 10. Unknown members

A newer producer may add members this version does not know. They are allowed, they are covered by
the hash (so they cannot be added or removed unnoticed), they are listed as "unrecognized, not
interpreted", and they never raise a level. An unknown evidence `kind` supports nothing.

## 11. The verifier

`node tools/receipt-verify/verify.mjs <receipt.json>` checks, in this order:

1. The text is JSON, is an object, and repeats no member name.
2. Every required member is present with the right shape (the JSON Schema in
   `receipt.schema.json` in this directory describes the shape).
3. `assumptions` has all five members; `not_proven` is present and not silently empty.
4. The canonical hash matches `integrity.hash` (a raw non-integer number stops here, Section 8).
5. If there is a signature, `integrity.signature.classicalSignature` (Ed25519, against
   `publicKeys.classical`) and `integrity.signature.pqSignature` (ML-DSA-65, against `publicKeys.pq`)
   both verify over the signed bytes (Section 8), and `issuer.public_key` (if given) is the same key
   as `publicKeys.classical`.
6. If `scope` is `portable`, `integrity.signature` is present with `algorithm` exactly
   `"hybrid-ed25519-ml-dsa-65"`, a valid `classicalSignature`, a valid `pqSignature` (REQUIRED),
   `signedAt`, `kid`, and both `publicKeys.classical` and `publicKeys.pq` (Section 8.1). For any
   scope, verification fails closed if a required signature is missing or fails, if `algorithm` is
   not `"hybrid-ed25519-ml-dsa-65"`, or if either key is missing. A portable record without
   `integrity.signature`, and any record whose signature fails these checks, is not `VALID` and is
   labelled `"Phase 0 stub: not a receipt"`. If `scope` is `local-only` and `integrity.signature` is
   absent, the record is not `VALID`, even if it passes the local integrity check, and is labelled
   `"Phase 0 stub: not a receipt"` (Section 8.1). The verifier records `INVALID_UNSIGNED_LOCAL_ONLY`,
   last in verdict precedence, and exits with status 1, not 0, as for the other `INVALID_*` verdicts.
7. Each claim's evidence is complete; the level each claim supports is worked out (Section 4: contract
   file matched, independence by signing keys, failed verdicts); each claim's `level` and the receipt's
   `claim_level` are not above it (Section 5).

**Verdict codes.** If several problems are found, all are listed, and the verdict is the first in
this order:

| Code | Meaning |
|---|---|
| `VALID` | All checks passed, including verification of both signatures required by Section 8. |
| `INVALID_MALFORMED` | Not JSON, not an object, or a member name repeated. |
| `INVALID_SCHEMA` | A required member (including `scope`) is missing or the wrong shape, or a number is not a safe integer (decimals belong in strings). |
| `INVALID_MISSING_ASSUMPTIONS` | `assumptions`, or one of its five members, is missing. |
| `INVALID_MISSING_NOT_PROVEN` | `not_proven` is missing, or empty without `empty_statement`. |
| `INVALID_HASH` | The receipt was changed after it was hashed. |
| `INVALID_SIGNATURE` | The signature does not verify, or the issuer key does not match. |
| `INVALID_UNSIGNED_PORTABLE` | `scope` is `portable` but the receipt carries no signature. |
| `INVALID_OVERCLAIM` | A level is above what the evidence supports. |
| `INVALID_UNSIGNED_LOCAL_ONLY` | `scope` is `local-only` and the record carries no signature. Last in verdict precedence. Label: `"Phase 0 stub: not a receipt"`. Exit status: 1. |

`INVALID_UNSIGNED_LOCAL_ONLY` reuses the `INVALID_*` family so that scripts treating any non-zero exit
status as failure stay correct, and its last precedence means that more specific failures report first.

**Labels.** For a VALID receipt the verifier prints exactly one of these labels:

| `claim_level` | Label |
|---|---|
| integrity-only | `integrity only, outcome unproven` |
| executed | `executed, outcome recorded but not checked against a contract` |
| verified-against-contract | `verified against contract, not independently reproduced` |
| independently-reproduced | `independently reproduced (by declared key; reproducer signature not checked)` |

For an unsigned `local-only` record that passes the local integrity check and has no other problem
(verdict `INVALID_UNSIGNED_LOCAL_ONLY`, exit status 1),
the label is `"Phase 0 stub: not a receipt"`. For anything else that is not `VALID`, the label is
`not verified: <CODE>`. A record that fails the signature checks in
Section 8 or verification step 6 is also labelled `"Phase 0 stub: not a receipt"`.

**Scope label.** For a VALID receipt the verifier also prints a scope label, exactly one of:

| Situation | Scope label |
|---|---|
| `scope` is `local-only`, both signatures verified (Section 8) | `local-only` |
| `scope` is `portable`, signature valid, signer **in** the trust roots as the named issuer | `portable, signed` |
| `scope` is `portable`, signature valid, signer **not** in the trust roots | `portable, signature valid, signer not in trust roots (trust unproven)` |
| `scope` is `portable`, signature valid, key in the trust roots but trusted for a **different** agent than the named issuer | `portable, signature valid, signer trusted for a different agent (issuer unproven)` |

`portable, signed` is never printed for a signer outside the trust roots, or for a key trusted for a different agent than the named issuer. An unsigned `local-only` record (always not `VALID`; verdict `INVALID_UNSIGNED_LOCAL_ONLY` unless a higher-precedence
failure applies; exit status 1) has the scope label
`local-only; "Phase 0 stub: not a receipt"`, never only `local-only`. Any other record that is not VALID
has no scope label.

**Signature status** is exactly one of: `absent`, `invalid`, `valid, key not in trust roots`,
`valid, trusted key`, `valid, trusted for a different agent`.

**Output.** Plain English by default; `--json` prints the full result (verdict, label, reasons with
codes, claimed and supported level, per-claim checks, assumptions, not_proven, links, unknown members,
notices). Exit code 0 means VALID, 1 means not valid, 2 means a usage or file error.
`INVALID_UNSIGNED_LOCAL_ONLY` exits with status 1, the same as the other `INVALID_*` verdicts, and never
exits like `VALID` (0).

**Options.** `--with <dir>` lets the verifier hash supplied files (logs, reports, cited receipts).
`--trust <keys.json>` gives trusted keys as `[{"agent": "...", "public_key": "..."}]`. `--aer1` reads
an AER-1 receipt instead (Section 14).

## 12. Example

```json
{
  "spec": "holoscript-receipt/0.1.0-draft.3",
  "id": "hsr-example-0002",
  "scope": "portable",
  "subject": { "kind": "git-commit", "name": "packages/core receipt helpers",
               "digest": "sha256:<64 hex of the artifact>", "git_sha": "<40 hex>" },
  "issuer": { "agent": "conformance-agent", "role": "Conformance" },
  "issued_at": "2026-12-01T16:00:00Z",
  "claim_level": "executed",
  "proven": [
    { "claim": "the receipt helper tests pass", "level": "executed",
      "evidence": { "kind": "test-run", "command": "pnpm --filter @holoscript/core test -- receipt",
                    "exit_code": 0, "log_digest": "sha256:<64 hex of the log>" } }
  ],
  "assumptions": {
    "environment": ["linux x64 box, Node 20"], "inputs": ["artifact.bin as supplied"],
    "versions": ["verifier 0.1.0-draft.2"], "trust_roots": [], "taken_on_faith": ["the issuer clock (issued_at)"]
  },
  "not_proven": { "items": [
    { "what": "that the tests cover the behaviour that matters", "status": "unknown" },
    { "what": "any simulation contract", "status": "unproven" } ] },
  "integrity": { "canonicalization": "jcs-rfc8785-int", "hash": "sha256:<64 hex>",
                 "signature": { "classicalSignature": "<base64>", "pqSignature": "<base64>",
                                "algorithm": "hybrid-ed25519-ml-dsa-65",
                                "signedAt": "2026-12-01T16:00:00.000Z", "kid": "<key identifier>",
                                "publicKeys": { "classical": "<base64>", "pq": "<base64>" } } }
}
```

The hash-correct versions under `0.1.0-draft.2` are in `tools/receipt-verify/vectors/holoscript/` (`valid-executed-signed-trusted.receipt.json`). They still use the earlier Ed25519-only signature (Section 8, "Known gaps").

## 13. What this spec does not do

- It does not make work right. A receipt reports evidence; it is not the evidence's judge.
- The verifier re-runs nothing: no tests, no simulations, no reviews. It checks that what is written
  is complete, consistent, unchanged, and not overclaimed.
- It does not prove time. `issued_at` is the issuer's statement.
- It does not prove two parties are different people. Independence means different signing keys, as
  recorded; a recorded key is not itself checked against the party it names.
- It does not prove identity without a trust root. A self-signed key proves only that the same key
  signed.
- It does not define a transparency log, a timestamping service, or a public URL scheme. A receipt
  hash can be anchored elsewhere (HoloScript already does OpenTimestamps anchoring in
  `scripts/webgpu-capture/sign-receipt.mjs`); anchoring proves the hash existed by a time, nothing
  more.
- It does not replace the existing receipt types in HoloScript (Section 15). It is the shared
  envelope they can be carried in.
- It does not keep secrets. Do not put secrets, keys, or private data in a receipt.
- It does not define how a contract or review is run, only how its outcome is recorded.

## 14. Relation to AER-1

AER-1 (draft-zambo-aer1-26, B. Zambo, Informational Internet-Draft, 22 October 2026; repository
https://github.com/zambodotdev/aer-1, MIT licensed) records one AI agent tool call as a portable
receipt. What it defines, in its own words:

- The receipt "answers a narrow question: what did this system record for this execution? It does
  not prove an external business outcome the system did not observe" (Section 1).
- The output commitment is SHA-256 over the exact canonical bytes the producer kept (Sections 3, 4);
  from schema 0.4, a `metadata_hash` binds id, time, tool and provenance class to it (Section 3.1).
- A passing hash "confirms the bytes match the commitment; it does not confirm anything the system
  did not observe" (Section 6, step 5).
- "Issuer authentication is not part of this specification ... this specification defines no
  signature scheme" (Section 13).
- Anchors and chains bind records "for integrity checking" and "do not transfer claims" (Sections
  7.3, 8.4, 10, 10.2).
- Optional members such as `execution_context`, `negative_record` and `readback` are
  producer-asserted and outside the hashes (Sections 3.2, 3.4).

AER-1 is careful and honest about this scope, and its conformance corpus is public. The two formats
answer different questions. AER-1: was this record of one tool call changed? This spec: what was
proven about a piece of work, under which assumptions, and what wasn't? Each AER-1 receipt maps to
the bottom rung of our ladder, **integrity-only**.

**HoloScript reads AER-1 and never emits it.** No HoloScript producer writes AER-1 receipts, and
this spec defines no AER-1 output. `tools/receipt-verify/verify.mjs --aer1` checks an AER-1 receipt by AER-1's
own single-receipt rules (Sections 3 to 6) and then reports it as `integrity only, outcome unproven`,
listing what an AER-1 receipt does not carry. That reader is interop. It shows the gap; it is not
adoption. Parts of AER-1 it does not implement (public URL resolution, job timelines, workflow
receipts, anchor proofs) are reported as not checked, never as passing. See [`proposals/holoscript-receipt-spec.md`](../../../proposals/holoscript-receipt-spec.md) for the
exact list.

## 15. Relation to existing HoloScript receipts

HoloScript already has many receipt types (simulation contracts, Paper 37 hash chains, bench
receipts, HoloShell stage receipts, secret-grant receipts). This spec builds on them instead of
replacing them:

- `sha256:<hex>` digests and "canonical JSON, keys sorted" hashing come from
  `packages/framework/src/board/receipt-hashing.ts` (lines 3-26). On every vector body in 0.1.0-draft (23
  bodies), that file's `stableStringify` output was byte-identical to this spec's canonical form
  (not re-run for draft.2).
- The chain shape (`prev`/`receipt_hash`, verify by recomputing) follows
  `packages/secrets-broker/src/receipt-chain.ts` (lines 22-62).
- The "a proven badge needs its not-proven wall" rule is HoloNews's G.910.01 invariant
  (`packages/plugins/holonews-plugin/src/traits/proof-adjacency-guard.mjs`, lines 4-96), generalised
  into `not_proven`.
- `sim-contract` evidence points at `sim_contract { ... receipt { ... } }` blocks
  (`packages/core/src/parser/HoloCompositionTypes.ts`, lines 2398-2425) and `ContractedSimulation`
  contract ids (`packages/engine/src/simulation/SimulationContract.ts`).
- Honest-scope wording follows `WorldModelReceipt` (`SimulationContract.ts`, lines 441-544), which
  already says what its hash does not prove.

Existing producers keep working unchanged. Wrapping one of them in this envelope is optional and is
proposed per producer, not imposed.

## 16. Versioning

`0.1.0-draft.3` is a draft. Any change to the canonical form, the hash input, the level ladder, or a
verdict code changes the `spec` string. A verifier MUST reject a `spec` string it does not implement.

Changes from `0.1.0-draft` to `0.1.0-draft.2` (CoS rulings from the record, Dec 1): required
`scope` member and signed portable receipts (8.1, new code `INVALID_UNSIGNED_PORTABLE`); trust roots
marked TBD (8.2); second-seat review counts only against a contract named by content hash (4, 5);
decimals as strings stated as a rule (8); AER-1 read-only, never emitted (14). A `0.1.0-draft`
receipt does not verify under `0.1.0-draft.2` (its `spec` string and missing `scope` both fail).

Further `draft.2` review fixes (applied to the same `spec` string while the draft is unmerged): labels
never claim more than the checks prove. Independence by signing keys, not names (4); verified-against-
contract needs a supplied contract file with a matching digest, else capped at executed with `contract
not supplied` or `digest unmatched` (4); `portable, signed` only for a signer in the trust roots (11);
`block`, `hold`, and a failed contract never count as verified-against-contract (4); `hold` added to the
review verdicts, meaning not yet acceptable, named fixes required (4); the status line now says this is
public draft PR #711.

Further `draft.2` review fixes (B1, N10–N12, N14, applied while the draft is unmerged): the schema JSON is
valid (inner quotes in descriptions removed); a passing sim-contract needs a supplied matching report
file, else capped at executed (4); the independently-reproduced headline carries the declared-key
qualifier (11); a key trusted for a different agent than the named issuer is treated like not-in-trust-roots
(11); status wording is merge-proof: introduced in PR #711, not “published as”.

Changes from `0.1.0-draft.2` to `0.1.0-draft.3` (Dec 29): `integrity.signature` uses the
`CompositeSignature` fields with `pqSignature` required and carries both public keys (8, 8.1, 11);
the signed bytes now include the rest of `integrity` (8); a record that fails these checks is labelled
`"Phase 0 stub: not a receipt"` (8, 11). A `0.1.0-draft.2` receipt does not verify under
`0.1.0-draft.3`.
