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

const V = []; // {name, receipt|raw, args, expect, note}
const add = (name, note, receipt, expect, args = []) => V.push({ name, note, receipt, expect, args });
const W = ['--with', 'files'];
const VALID = (label, level, sig = 'absent', scope = 'local-only') => ({ verdict: 'VALID', label, supported_level: level, 'integrity.signature': sig, scope_label: scope });
const PORTABLE = 'portable, signed';
const L0 = 'integrity only, outcome unproven';
const L1 = 'executed, outcome recorded but not checked against a contract';
const L2 = 'verified against contract, not independently reproduced';
const L3 = 'independently reproduced';

add('valid-integrity-only', 'Smallest valid receipt: subject digest only.', seal(base()), VALID(L0, 'integrity-only'), W);

const exec = seal(base({ id: 'hsr-example-0002', scope: 'portable', claim_level: 'executed', proven: [testRun],
  not_proven: { items: [{ what: 'that the tests cover the behaviour that matters', status: 'unknown' }, { what: 'any simulation contract', status: 'unproven' }] } }), KEY_A);
add('valid-executed-signed-trusted', 'Test-run evidence, signed, key in the trust file.', exec, VALID(L1, 'executed', 'valid, trusted key', PORTABLE), [...W, '--trust', 'trust.json']);
add('signed-untrusted-key', 'Same receipt, no trust file: signature verifies but the signer is not established.', exec, VALID(L1, 'executed', 'valid, key not in trust roots', PORTABLE), W);

add('valid-contract-and-review', 'Simulation contract plus a second seat at the exact sha, checked against a named written contract.',
  seal(base({ id: 'hsr-example-0003', claim_level: 'verified-against-contract', proven: [testRun, simRun, review],
    not_proven: { items: [{ what: 'independent reproduction of the simulation', status: 'unproven' }] } })),
  VALID(L2, 'verified-against-contract'), W);

add('valid-reproduced', 'An independent reproducer got the same output digest.',
  seal(base({ id: 'hsr-example-0004', claim_level: 'independently-reproduced', proven: [testRun, simRun,
    { claim: 'a second machine reproduced the build output byte for byte', level: 'independently-reproduced',
      evidence: { kind: 'reproduction', reproducer: 'hardware-agent', original_digest: D['artifact.bin'], reproduced_digest: D['artifact.bin'] } }],
    not_proven: { items: [], empty_statement: 'Within this subject, every claim above is backed by the listed evidence; nothing else is claimed.' } })),
  VALID(L3, 'independently-reproduced'), W);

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
  seal(base({ id: 'hsr-example-0019', claim_level: 'verified-against-contract', proven: [review],
    not_proven: { items: [{ what: 'anything the written contract does not cover', status: 'unproven' }, { what: 'independent reproduction', status: 'unproven' }] } })),
  VALID(L2, 'verified-against-contract'), W);
add('seat-without-contract-ref-overclaim', 'Second seat at the exact sha, no contract reference, claims verified-against-contract.',
  seal(base({ id: 'hsr-example-0020', claim_level: 'verified-against-contract', proven: [{ ...review, evidence: reviewNoContractEv }] })),
  { verdict: 'INVALID_OVERCLAIM', supported_level: 'integrity-only', reason_codes: ['INVALID_OVERCLAIM'] }, W);
add('seat-claims-reproduced-overclaim', 'Second seat with a contract reference claims independently-reproduced.',
  seal(base({ id: 'hsr-example-0021', claim_level: 'independently-reproduced', proven: [{ ...review, level: 'independently-reproduced' }] })),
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
const manifest = { suite: 'holoscript-receipt 0.1.0-draft.2 conformance vectors', origin: 'hand-built by HoloScript (ours)',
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
