#!/usr/bin/env node
// Builds the HoloScript conformance vectors (vectors/holoscript/) deterministically.
// Every receipt here is HAND-BUILT BY US for the 0.1.0-draft.2 spec.
//
// TEST-ONLY KEYS. The two Ed25519 keys below are generated deterministically from
// public strings (seed = sha256("holoscript-receipt-spec TEST KEY <A|B> - never trust")).
// Anyone can rebuild their private halves, so they prove nothing about who signed.
// They exist only to exercise the signature code. No private key is written to disk,
// and no real key is minted anywhere: trust roots and key holders are TBD pending
// Joseph's keys decision (SPEC 8.2).
//
// Expected outputs are written by hand below, NOT computed by the verifier, so
// the vector run is a real check and not a circular one.
//
//   node tools/receipt-verify/vectors/tools/make-vectors.mjs     (from repo root; rewrites vectors/holoscript/*)

import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalize } from '../../verify.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, '..', 'holoscript');
const FILES = join(OUT, 'files');
mkdirSync(FILES, { recursive: true });

const sha = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
function testKey(label) {
  const seed = createHash('sha256').update(`holoscript-receipt-spec TEST KEY ${label} - never trust`).digest();
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, seed]), format: 'der', type: 'pkcs8' });
  const raw = createPublicKey(priv).export({ format: 'der', type: 'spki' }).subarray(12);
  return { priv, pub: raw.toString('base64') };
}
const KEY_A = testKey('A');
const KEY_B = testKey('B');

// Small evidence files a verifier can be handed with --with.
const files = {
  'test.log': 'pnpm --filter @holoscript/core test -- receipt\n  42 passed, 0 failed\nexit 0\n',
  'sim-report.txt': 'contract bridge-static-load-v1\nprecondition gravity_set: pass\ninvariant energy_conserved: pass\nresult: pass\n',
  'review.md': '# Second seat\nsha 1111111111111111111111111111111111111111\nchecked against: review-contract.md (receipt-helper review contract v1)\nverdict: clear-with-notes\nnote: naming only\n',
  'review-contract.md': '# Receipt-helper review contract v1 (example written contract)\n1. hashes exclude the integrity member\n2. keys sort by UTF-16 code units\n3. no floats in hashed content\n',
  'artifact.bin': 'example artifact bytes v1\n',
};
for (const [n, c] of Object.entries(files)) writeFileSync(join(FILES, n), c);
const D = Object.fromEntries(Object.entries(files).map(([n, c]) => [n, sha(Buffer.from(c))]));
// SYNTHETIC VALUES: these two git shas are made-up placeholders (forty 1s and forty 2s), not real commits.
// They are marked as synthetic in manifest.json and SYNTHETIC-VALUES.md. They stay as they are so that no
// receipt hash changes just for the marking.
const SHA = '1111111111111111111111111111111111111111';
const OTHER_SHA = '2222222222222222222222222222222222222222';

function base(over = {}) {
  return {
    spec: 'holoscript-receipt/0.1.0-draft.2',
    id: 'hsr-example-0001',
    scope: 'local-only',
    subject: { kind: 'git-commit', name: 'packages/core receipt helpers', digest: D['artifact.bin'], git_sha: SHA },
    issuer: { agent: 'conformance-agent', role: 'Conformance' },
    issued_at: '2026-12-01T16:00:00Z',
    claim_level: 'integrity-only',
    proven: [
      { claim: 'the subject artifact has this sha256 digest', evidence: { kind: 'hash-integrity', target: 'artifact.bin', digest: D['artifact.bin'] } },
    ],
    assumptions: {
      environment: ['linux x64 box, Node 20'],
      inputs: ['artifact.bin as supplied'],
      versions: ['verifier 0.1.0-draft.2'],
      trust_roots: [],
      taken_on_faith: ['the issuer clock (issued_at)'],
    },
    not_proven: { items: [{ what: 'that the artifact behaves correctly', status: 'unproven', why: 'no test or contract was run' }] },
    ...over,
  };
}
function seal(r, key = null) {
  const body = { ...r };
  delete body.integrity;
  const bytes = Buffer.from(canonicalize(body), 'utf8');
  const integrity = { canonicalization: 'jcs-rfc8785-int', hash: sha(bytes) };
  if (key) integrity.signature = { alg: 'ed25519', public_key: key.pub, value: sign(null, bytes, key.priv).toString('base64') };
  return { ...body, integrity };
}
const testRun = { claim: 'the receipt helper tests pass', level: 'executed', evidence: { kind: 'test-run', command: 'pnpm --filter @holoscript/core test -- receipt', exit_code: 0, log_digest: D['test.log'] } };
const simRun = { claim: 'the bridge composition meets contract bridge-static-load-v1', level: 'verified-against-contract', evidence: { kind: 'sim-contract', contract_id: 'bridge-static-load-v1', result: 'pass', report_digest: D['sim-report.txt'] } };
const review = { claim: 'a second seat cleared this exact commit', level: 'verified-against-contract', evidence: { kind: 'second-seat-review', reviewer: 'release-agent', reviewed_sha: SHA, verdict: 'clear-with-notes', report_digest: D['review.md'],
  contract: { name: 'receipt-helper review contract v1', digest: D['review-contract.md'] } } };
const { contract: _noContract, ...reviewNoContractEv } = review.evidence;
// Names-only review (above) cannot show independence. This one records the reviewer's signing key (TEST KEY B),
// which differs from the issuer's signing key (TEST KEY A), so independence is shown by keys.
const reviewKeyed = { ...review, evidence: { ...review.evidence, reviewer_key: KEY_B.pub } };
const reproEv = { kind: 'reproduction', reproducer: 'hardware-agent', original_digest: D['artifact.bin'], reproduced_digest: D['artifact.bin'] };

const V = []; // {name, receipt|raw, args, expect, note}
const add = (name, note, receipt, expect, args = []) => V.push({ name, note, receipt, expect, args });
const W = ['--with', 'files'];
const VALID = (label, level, sig = 'absent', scope = 'local-only') => ({ verdict: 'VALID', label, supported_level: level, 'integrity.signature': sig, scope_label: scope });
const PORTABLE = 'portable, signed';
const PORTABLE_UNTRUSTED = 'portable, signature valid, signer not in trust roots (trust unproven)';
const PORTABLE_WRONG_AGENT = 'portable, signature valid, signer trusted for a different agent (issuer unproven)';
const L0 = 'integrity only, outcome unproven';
const L1 = 'executed, outcome recorded but not checked against a contract';
const L2 = 'verified against contract, not independently reproduced';
const L3 = 'independently reproduced (by declared key; reproducer signature not checked)';

add('valid-integrity-only', 'Smallest valid receipt: subject digest only.', seal(base()), VALID(L0, 'integrity-only'), W);

const exec = seal(base({ id: 'hsr-example-0002', scope: 'portable', claim_level: 'executed', proven: [testRun],
  not_proven: { items: [{ what: 'that the tests cover the behaviour that matters', status: 'unknown' }, { what: 'any simulation contract', status: 'unproven' }] } }), KEY_A);
add('valid-executed-signed-trusted', 'Test-run evidence, signed, key in the trust file.', exec, VALID(L1, 'executed', 'valid, trusted key', PORTABLE), [...W, '--trust', 'trust.json']);
add('signed-untrusted-key', 'Same receipt, no trust file: signature verifies but the signer is not established.', exec, VALID(L1, 'executed', 'valid, key not in trust roots', PORTABLE_UNTRUSTED), W);

add('valid-contract-and-review', 'Simulation contract plus a second seat at the exact sha, checked against a named written contract.',
  seal(base({ id: 'hsr-example-0003', claim_level: 'verified-against-contract', proven: [testRun, simRun, reviewKeyed],
    not_proven: { items: [{ what: 'independent reproduction of the simulation', status: 'unproven' }] } }), KEY_A),
  VALID(L2, 'verified-against-contract', 'valid, key not in trust roots'), W);

add('valid-reproduced', 'An independent reproducer got the same output digest.',
  seal(base({ id: 'hsr-example-0004', claim_level: 'independently-reproduced', proven: [testRun, simRun,
    { claim: 'a second machine reproduced the build output byte for byte', level: 'independently-reproduced',
      evidence: { ...reproEv, reproducer_key: KEY_B.pub } }],
    not_proven: { items: [], empty_statement: 'Within this subject, every claim above is backed by the listed evidence; nothing else is claimed.' } }), KEY_A),
  VALID(L3, 'independently-reproduced', 'valid, key not in trust roots'), W);

const tampered = JSON.parse(JSON.stringify(exec));
tampered.proven[0].evidence.exit_code = 1;
add('tampered-hash', 'exit_code changed after sealing; hash and signature no longer match.', tampered,
  { verdict: 'INVALID_HASH', label: 'not verified: INVALID_HASH', reason_codes: ['INVALID_HASH', 'INVALID_SIGNATURE'] }, W);

add('level-overclaim', 'Claims verified-against-contract with only a test run.',
  seal(base({ id: 'hsr-example-0005', claim_level: 'verified-against-contract', proven: [{ ...testRun }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', reason_codes: ['INVALID_OVERCLAIM'] }, W);

add('overclaim-review-wrong-sha', 'Second-seat review was at a different sha than the subject.',
  seal(base({ id: 'hsr-example-0006', claim_level: 'verified-against-contract',
    proven: [{ ...review, evidence: { ...review.evidence, reviewed_sha: OTHER_SHA } }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only', reason_codes: ['INVALID_OVERCLAIM'] }, W);

add('overclaim-self-review', 'The "second seat" is the issuer itself.',
  seal(base({ id: 'hsr-example-0007', claim_level: 'verified-against-contract',
    proven: [{ ...review, evidence: { ...review.evidence, reviewer: 'conformance-agent' } }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only' }, W);

const noNp = base({ id: 'hsr-example-0008' });
delete noNp.not_proven;
add('missing-not-proven', 'not_proven omitted (hash recomputed so only that defect shows).', seal(noNp),
  { verdict: 'INVALID_MISSING_NOT_PROVEN', reason_codes: ['INVALID_MISSING_NOT_PROVEN'] }, W);

add('empty-not-proven-without-statement', 'Empty list with no positive statement.',
  seal(base({ id: 'hsr-example-0009', not_proven: { items: [] } })),
  { verdict: 'INVALID_MISSING_NOT_PROVEN' }, W);

add('not-proven-unknown', '"unknown" is a legitimate answer.',
  seal(base({ id: 'hsr-example-0010', not_proven: { items: 'unknown' } })), VALID(L0, 'integrity-only'), W);

const noA = base({ id: 'hsr-example-0011' });
delete noA.assumptions;
add('missing-assumptions', 'assumptions omitted.', seal(noA), { verdict: 'INVALID_MISSING_ASSUMPTIONS', reason_codes: ['INVALID_MISSING_ASSUMPTIONS'] }, W);

const partA = base({ id: 'hsr-example-0012' });
delete partA.assumptions.trust_roots;
add('missing-assumption-key', 'assumptions.trust_roots omitted (write "unknown" instead).', seal(partA), { verdict: 'INVALID_MISSING_ASSUMPTIONS' }, W);

const badSig = JSON.parse(JSON.stringify(exec));
const sigBytes = Buffer.from(badSig.integrity.signature.value, 'base64');
sigBytes[10] ^= 0x01;
badSig.integrity.signature.value = sigBytes.toString('base64');
add('bad-signature', 'Hash intact, one signature bit flipped.', badSig,
  { verdict: 'INVALID_SIGNATURE', 'integrity.signature': 'invalid', 'integrity.hash': 'match' }, W);

const wrongKey = JSON.parse(JSON.stringify(exec));
wrongKey.integrity.signature.public_key = KEY_B.pub;
add('signature-wrong-key', 'Signature from key A presented with key B.', wrongKey, { verdict: 'INVALID_SIGNATURE' }, W);

// Chain: a receipt that cites the executed receipt as its evidence.
writeFileSync(join(FILES, 'chain-base.receipt.json'), JSON.stringify(exec, null, 2) + '\n');
const cite = seal(base({ id: 'hsr-example-0013', claim_level: 'executed', subject: { ...base().subject },
  proven: [{ claim: 'the tests recorded in the cited receipt passed', level: 'executed', evidence: { kind: 'receipt', receipt_hash: exec.integrity.hash } }],
  links: [{ rel: 'depends-on', receipt_hash: exec.integrity.hash }] }));
add('chain-ref-resolved', 'Cites another receipt; the cited receipt is supplied and verifies.', cite, VALID(L1, 'executed'), W);
add('chain-ref-unresolved', 'Same receipt, cited receipt not supplied: nothing supports "executed".', cite,
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only' }, []);

const unk = seal(base({ id: 'hsr-example-0014', x_team_note: 'free-form note from a newer producer',
  proven: [...base().proven, { claim: 'a future kind of evidence', evidence: { kind: 'formal-proof', checker: 'lean4' } }] }));
add('unknown-fields', 'Unknown top-level member and unknown evidence kind: allowed, reported, no level gained.', unk,
  { ...VALID(L0, 'integrity-only'), unknown_members: ['x_team_note'] }, W);

add('unknown-evidence-overclaim', 'Unknown evidence kind cannot raise the level.',
  seal(base({ id: 'hsr-example-0015', claim_level: 'executed', proven: [{ claim: 'a future kind of evidence', evidence: { kind: 'formal-proof', checker: 'lean4' } }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only' }, W);

add('per-claim-overclaim', 'A single claim marks itself independently-reproduced on test-run evidence.',
  seal(base({ id: 'hsr-example-0016', claim_level: 'executed', proven: [{ ...testRun, level: 'independently-reproduced' }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed' }, W);

// ---- Q2 (CoS ruling, Dec 1): second seat counts only against a named written contract.
add('seat-with-contract-ref', 'Second seat at the exact sha, contract named by content hash: verified-against-contract allowed.',
  seal(base({ id: 'hsr-example-0019', claim_level: 'verified-against-contract', proven: [reviewKeyed],
    not_proven: { items: [{ what: 'anything the written contract does not cover', status: 'unproven' }, { what: 'independent reproduction', status: 'unproven' }] } }), KEY_A),
  { ...VALID(L2, 'verified-against-contract', 'valid, key not in trust roots'), claim_labels_include: ['independent by declared key (reviewer signature not checked)'] }, W);
add('seat-without-contract-ref-overclaim', 'Second seat at the exact sha, no contract reference, claims verified-against-contract.',
  seal(base({ id: 'hsr-example-0020', claim_level: 'verified-against-contract', proven: [{ ...review, evidence: reviewNoContractEv }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only', reason_codes: ['INVALID_OVERCLAIM'] }, W);
add('seat-claims-reproduced-overclaim', 'Second seat with a contract reference claims independently-reproduced.',
  seal(base({ id: 'hsr-example-0021', claim_level: 'independently-reproduced', proven: [{ ...reviewKeyed, level: 'independently-reproduced' }] }), KEY_A),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'verified-against-contract', reason_codes: ['INVALID_OVERCLAIM'] }, W);
add('seat-contract-ref-malformed', 'Contract reference present but its digest is not a sha256 content hash.',
  seal(base({ id: 'hsr-example-0022', claim_level: 'verified-against-contract',
    proven: [{ ...review, evidence: { ...review.evidence, contract: { name: 'receipt-helper review contract v1', digest: 'review-contract.md' } } }] })),
  { verdict: 'INVALID_SCHEMA' }, W);

// ---- Q3 (CoS ruling, Dec 1): decimals as strings in hashed content.
add('decimal-as-string', 'A decimal written as a string ("12.75") is ordinary string content and hashes fine.',
  seal(base({ id: 'hsr-example-0023', claim_level: 'executed', proven: [{ ...testRun, evidence: { ...testRun.evidence, duration_seconds: '12.75', pass_rate: '1.0' } }],
    not_proven: { items: [{ what: 'that the timing is representative', status: 'unknown' }] } })),
  VALID(L1, 'executed'), W);

// ---- Q4 (CoS ruling, Dec 1): receipts that leave the machine must be signed.
add('scope-portable-signed', 'scope "portable", signed with TEST KEY A: valid, labelled "portable, signed".',
  seal(base({ id: 'hsr-example-0024', scope: 'portable' }), KEY_A), VALID(L0, 'integrity-only', 'valid, trusted key', PORTABLE), [...W, '--trust', 'trust.json']);
add('scope-local-only-unsigned', 'scope "local-only", unsigned: valid, labelled exactly "local-only".',
  seal(base({ id: 'hsr-example-0025' })), VALID(L0, 'integrity-only', 'absent', 'local-only'), W);
add('scope-portable-unsigned', 'scope "portable" with no signature: fails.',
  seal(base({ id: 'hsr-example-0026', scope: 'portable' })),
  { verdict: 'INVALID_UNSIGNED_PORTABLE', label: 'not verified: INVALID_UNSIGNED_PORTABLE', reason_codes: ['INVALID_UNSIGNED_PORTABLE'], scope_label: null }, W);
const flipped = seal(base({ id: 'hsr-example-0027' }));
flipped.scope = 'portable';
add('scope-flipped-after-sealing', 'A local-only receipt relabelled "portable" afterwards: scope is hashed, so the hash breaks (and it is unsigned).',
  flipped, { verdict: 'INVALID_HASH', reason_codes: ['INVALID_HASH', 'INVALID_UNSIGNED_PORTABLE'] }, W);
const noScope = base({ id: 'hsr-example-0028' });
delete noScope.scope;
add('scope-missing', 'scope omitted: the receipt must say whether it may leave the machine.', seal(noScope),
  { verdict: 'INVALID_SCHEMA', reason_includes: ['scope is missing'] }, W);

// ---- draft.2 review fixes (N6, N7): labels never claim more than the checks prove.
const noLevel = (c) => { const { level: _l, ...rest } = c; return rest; };
const NAMES_ONLY = 'independence unproven (names only)';
const seatLabelClaim = (extra) => ({ claim: 'a second seat checked this exact commit against a written contract', ...extra });

// N6(a): independence is judged by signing keys, not name strings.
add('seat-names-only-independence-unproven', 'Names differ but no reviewer key is recorded: labelled "independence unproven (names only)"; level capped at executed.',
  seal(base({ id: 'hsr-example-0030', claim_level: 'executed', proven: [noLevel(review)],
    not_proven: { items: [{ what: 'that the reviewer is independent of the issuer', status: 'unproven' }] } })),
  { ...VALID(L1, 'executed'), claim_labels_include: [NAMES_ONLY] }, W);
add('seat-names-only-overclaim', 'A names-only seat claims verified-against-contract: the level is not raised on names.',
  seal(base({ id: 'hsr-example-0031', claim_level: 'verified-against-contract', proven: [review] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', reason_codes: ['INVALID_OVERCLAIM'], claim_labels_include: [NAMES_ONLY] }, W);
add('seat-same-key-overclaim', 'The "reviewer" key is the issuer\'s own signing key: not independent, capped at executed.',
  seal(base({ id: 'hsr-example-0032', claim_level: 'verified-against-contract',
    proven: [{ ...review, evidence: { ...review.evidence, reviewer_key: KEY_A.pub } }] }), KEY_A),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', claim_labels_include: ['independence unproven (same signing key as the issuer)'] }, W);
add('repro-names-only-overclaim', 'A reproduction by name only claims independently-reproduced: capped at executed.',
  seal(base({ id: 'hsr-example-0033', claim_level: 'independently-reproduced',
    proven: [{ claim: 'a second machine reproduced the build output', level: 'independently-reproduced', evidence: reproEv }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', claim_labels_include: [NAMES_ONLY] }, W);

// N6(b): verified-against-contract needs a SUPPLIED contract file whose digest matches.
add('seat-contract-not-supplied-overclaim', 'Contract named by hash but no files supplied: "contract not supplied", capped at executed.',
  seal(base({ id: 'hsr-example-0034', claim_level: 'verified-against-contract', proven: [reviewKeyed] }), KEY_A),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', claim_labels_include: ['contract not supplied'] }, []);
add('seat-contract-digest-unmatched-overclaim', 'Files supplied, but none has the contract digest: "digest unmatched", capped at executed.',
  seal(base({ id: 'hsr-example-0035', claim_level: 'verified-against-contract',
    proven: [{ ...reviewKeyed, evidence: { ...reviewKeyed.evidence, contract: { name: 'receipt-helper review contract v1', digest: sha(Buffer.from('some other contract text\n')) } } }] }), KEY_A),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', claim_labels_include: ['digest unmatched'] }, W);

// N6(c): never print "portable, signed" for a signer outside the trust roots.
add('portable-signer-not-in-trust-roots', 'Portable, signature valid, but no trust file: the label says trust is unproven.',
  seal(base({ id: 'hsr-example-0024', scope: 'portable' }), KEY_A),
  VALID(L0, 'integrity-only', 'valid, key not in trust roots', PORTABLE_UNTRUSTED), W);

// N6(d): a block or fail verdict never counts as verified-against-contract.
add('seat-block-review-failed', 'A block verdict is recorded honestly: labelled "review failed", supports nothing.',
  seal(base({ id: 'hsr-example-0036', claim_level: 'integrity-only', proven: [...base().proven,
    { claim: 'a second seat blocked this exact commit', evidence: { ...reviewKeyed.evidence, verdict: 'block' } }],
    not_proven: { items: [{ what: 'that the commit is acceptable', status: 'unproven', why: 'the second seat blocked it' }] } }), KEY_A),
  { ...VALID(L0, 'integrity-only', 'valid, key not in trust roots'), claim_labels_include: ['review failed'] }, W);
add('seat-block-claims-verified-overclaim', 'A blocked seat cannot support verified-against-contract.',
  seal(base({ id: 'hsr-example-0037', claim_level: 'verified-against-contract',
    proven: [{ ...reviewKeyed, evidence: { ...reviewKeyed.evidence, verdict: 'block' } }] }), KEY_A),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only', claim_labels_include: ['review failed'] }, W);
add('sim-contract-fail-not-verified', 'A failed simulation contract cannot support verified-against-contract.',
  seal(base({ id: 'hsr-example-0038', claim_level: 'verified-against-contract',
    proven: [{ claim: 'the bridge composition fails contract bridge-static-load-v1', level: 'verified-against-contract', evidence: { ...simRun.evidence, result: 'fail' } }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only', claim_labels_include: ['contract check failed'] }, W);

// N7: hold = not yet acceptable; named fixes required.
const HOLD_LABEL = 'review on hold (not yet acceptable; named fixes required)';
const holdEv = { ...reviewKeyed.evidence, verdict: 'hold', required_fixes: ['bind the contract digest into the receipt', 'add a vector for the empty-statement case'] };
add('seat-hold-named-fixes', 'A hold verdict with named fixes: recorded, labelled, supports nothing.',
  seal(base({ id: 'hsr-example-0039', claim_level: 'integrity-only', proven: [...base().proven,
    { claim: 'a second seat put this exact commit on hold with two named fixes', evidence: holdEv }],
    not_proven: { items: [{ what: 'that the commit is acceptable', status: 'unproven', why: 'hold: named fixes required' }] } }), KEY_A),
  { ...VALID(L0, 'integrity-only', 'valid, key not in trust roots'), claim_labels_include: [HOLD_LABEL] }, W);
const { required_fixes: _rf, ...holdNoFixes } = holdEv;
add('seat-hold-without-fixes', 'hold with no named fixes is malformed.',
  seal(base({ id: 'hsr-example-0040', claim_level: 'integrity-only', proven: [{ claim: 'a second seat put this commit on hold', evidence: holdNoFixes }] })),
  { verdict: 'INVALID_SCHEMA', reason_includes: ['a hold verdict needs required_fixes'] }, W);
add('seat-hold-claims-verified-overclaim', 'A hold seat cannot support verified-against-contract.',
  seal(base({ id: 'hsr-example-0041', claim_level: 'verified-against-contract', proven: [{ ...reviewKeyed, evidence: holdEv }] }), KEY_A),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only', claim_labels_include: [HOLD_LABEL] }, W);

// ---- review fixes B1/N11/N12/N14
// N11: a passing sim-contract needs a supplied report file whose digest matches.
add('sim-contract-not-supplied-overclaim', 'Passing sim-contract, no files supplied: "contract not supplied", capped at executed.',
  seal(base({ id: 'hsr-example-0042', claim_level: 'verified-against-contract', proven: [simRun] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', claim_labels_include: ['contract not supplied'] }, []);
add('sim-contract-digest-unmatched-overclaim', 'Passing sim-contract, files supplied but the report digest matches none: "digest unmatched", capped at executed.',
  seal(base({ id: 'hsr-example-0043', claim_level: 'verified-against-contract',
    proven: [{ ...simRun, evidence: { ...simRun.evidence, report_digest: sha(Buffer.from('some other report\n')) } }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'executed', claim_labels_include: ['digest unmatched'] }, W);

// N12: the headline for independently-reproduced carries the declared-key qualifier (see L3 / valid-reproduced).

// N14: a key in the trust roots but trusted for a different agent is not "portable, signed".
writeFileSync(join(OUT, 'trust-other-agent.json'), JSON.stringify([{ agent: 'some-other-agent', public_key: KEY_A.pub,
  note: 'TEST-ONLY KEY A, attributed here to a different agent so the issuer-mismatch path can be tested. Never trust.' }], null, 2) + '\n');
add('portable-signer-trusted-for-different-agent', 'Portable, signature valid, key in the trust file but for a different agent: issuer unproven.',
  seal(base({ id: 'hsr-example-0044', scope: 'portable' }), KEY_A),
  VALID(L0, 'integrity-only', 'valid, trusted for a different agent', PORTABLE_WRONG_AGENT), [...W, '--trust', 'trust-other-agent.json']);

// Raw-text vectors (cannot be expressed as a parsed object).
const dupText = JSON.stringify(seal(base({ id: 'hsr-example-0017' })), null, 2).replace('"claim_level": "integrity-only",', '"claim_level": "integrity-only",\n  "claim_level": "independently-reproduced",');
V.push({ name: 'duplicate-member', note: 'claim_level appears twice; JSON.parse would keep the last.', raw: dupText, expect: { verdict: 'INVALID_MALFORMED' }, args: W });
const floatText = JSON.stringify(seal(base({ id: 'hsr-example-0018' })), null, 2).replace('"exit_code"', '"exit_code"').replace('"issued_at"', '"score": 0.5,\n  "issued_at"');
V.push({ name: 'non-integer-number', note: 'A raw non-integer number is rejected; the message points to the decimals-as-strings rule.', raw: floatText,
  expect: { verdict: 'INVALID_SCHEMA', reason_includes: ['number 0.5 is not an integer; decimals MUST be written as strings in hashed content'] }, args: W });
const bigText = JSON.stringify(seal(base({ id: 'hsr-example-0029' })), null, 2).replace('"issued_at"', '"count": 9007199254740993,\n  "issued_at"');
V.push({ name: 'unsafe-integer', note: 'An integer beyond 2^53 - 1 is rejected; it must be written as a decimal string.', raw: bigText,
  expect: { verdict: 'INVALID_SCHEMA', reason_includes: ['outside the safe range'] }, args: W });

writeFileSync(join(OUT, 'trust.json'), JSON.stringify([{ agent: 'conformance-agent', public_key: KEY_A.pub,
  note: 'TEST-ONLY KEY A: deterministically derived from a public string; anyone can sign with it. For conformance vectors only. Never trust it for anything real. Real trust roots are TBD (SPEC 8.2).' }], null, 2) + '\n');
writeFileSync(join(OUT, 'SYNTHETIC-VALUES.md'), `# Synthetic values in these vectors

Everything under this folder is made up for testing. Two values could be mistaken for real ones:

- \`1111111111111111111111111111111111111111\` (forty 1s): the \`git_sha\` of the example subject and the
  \`reviewed_sha\` of the example second-seat reviews. **Synthetic. Not a real commit.**
- \`2222222222222222222222222222222222222222\` (forty 2s): a different, equally synthetic sha, used to
  test "review at the wrong sha".

The digests of the small files in \`files/\` are real digests of those toy files; the files are examples,
not real logs, reports, or contracts. The signing keys are test-only (see \`TEST-KEYS.md\`).

These shas were left as they are, and marked here and in \`manifest.json\` (\`synthetic_values\`), so that
marking them did not change any receipt hash.
`);
const manifest = { suite: 'holoscript-receipt 0.1.0-draft.2 conformance vectors', origin: 'hand-built by HoloScript (ours)',
  synthetic_values: {
    note: 'Made-up placeholders, not real commits or artifacts. See SYNTHETIC-VALUES.md.',
    git_sha_forty_1s: SHA, git_sha_forty_2s: OTHER_SHA,
  },
  test_keys: {
    warning: 'TEST-ONLY. Deterministic from public strings; the private halves are reproducible by anyone. Never trust these keys. Real trust roots and key holders are TBD pending a keys decision by Joseph.',
    derivation: 'ed25519 seed = sha256(utf8("holoscript-receipt-spec TEST KEY <label> - never trust"))',
    A: KEY_A.pub, B: KEY_B.pub,
  },
  vectors: [] };
for (const v of V) {
  const file = `${v.name}.receipt.json`;
  writeFileSync(join(OUT, file), v.raw ?? JSON.stringify(v.receipt, null, 2) + '\n');
  manifest.vectors.push({ name: v.name, note: v.note, file, args: v.args, expect: v.expect });
}
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`wrote ${V.length} vectors to ${OUT}`);
