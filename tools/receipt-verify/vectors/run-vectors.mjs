#!/usr/bin/env node
// Runs every conformance vector and prints pass/fail. Offline, zero-dependency.
//   From the repository root:
//   node tools/receipt-verify/vectors/run-vectors.mjs          exit 0 only if every vector passes
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli, SIGNATURE_STATUSES } from '../verify.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const VERIFY = join(HERE, '..', 'verify.mjs');
let pass = 0;
let fail = 0;
const failures = [];

const get = (o, path) => path.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
function check(res, exp) {
  const bad = [];
  for (const [k, want] of Object.entries(exp)) {
    if (k === 'verdict_in') {
      if (!want.includes(res.verdict)) bad.push(`verdict ${res.verdict} not in ${want.join('|')}`);
    } else if (k === 'reason_codes') {
      const codes = (res.reasons || []).map((r) => r.code);
      for (const c of want) if (!codes.includes(c)) bad.push(`missing reason ${c} (got ${codes.join(',') || 'none'})`);
    } else if (k === 'reason_includes') {
      const texts = (res.reasons || []).map((r) => (typeof r === 'string' ? r : r.reason));
      for (const w of want) if (!texts.some((t) => t.includes(w))) bad.push(`no reason contains "${w}" (got ${JSON.stringify(texts)})`);
    } else if (k === 'claim_labels_include') {
      const labels = (res.claims || []).flatMap((c) => c.labels || []);
      for (const w of want) if (!labels.includes(w)) bad.push(`no claim carries label "${w}" (got ${JSON.stringify(labels)})`);
    } else if (k === 'not_proven_includes') {
      const whats = (Array.isArray(res.not_proven) ? res.not_proven : []).map((n) => n.what);
      for (const w of want) if (!whats.includes(w)) bad.push(`not_proven lacks "${w}"`);
    } else {
      const got = get(res, k);
      if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${k}: want ${JSON.stringify(want)} got ${JSON.stringify(got)}`);
    }
  }
  return bad;
}

function suite(dir, title) {
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const cwd = process.cwd();
  process.chdir(dir);
  console.log(`\n== ${title} (${m.vectors.length} vectors)`);
  for (const v of m.vectors) {
    const { res, code } = runCli([...v.args, '--json', v.file]);
    const bad = res ? check(res, v.expect) : [`verifier returned code ${code}`];
    const wantCode = res && res.verdict === 'VALID' ? 0 : 1;
    if (res && code !== wantCode) bad.push(`exit code ${code}`);
    if (bad.length) {
      fail++;
      failures.push(`${v.name}: ${bad.join('; ')}`);
      console.log(`FAIL ${v.name}  ${bad.join('; ')}`);
    } else {
      pass++;
      console.log(`pass ${v.name}  -> ${res.verdict}${res.verdict === 'VALID' ? ` (${res.label}${res.scope_label ? `; ${res.scope_label}` : ''})` : ''}`);
    }
  }
  process.chdir(cwd);
}

suite(join(HERE, 'holoscript'), 'HoloScript receipt vectors (ours)');
suite(join(HERE, 'aer1'), 'AER-1 read-mode vectors (published corpus kit v1.6.1 + ours)');

// AER-1 published Unicode suite: the digest of the exact bytes, never normalized.
const uni = JSON.parse(readFileSync(join(HERE, 'aer1', 'published', 'unicode-vectors.json'), 'utf8'));
console.log(`\n== AER-1 published Unicode suite (${uni.vectors.length} vectors)`);
for (const v of uni.vectors) {
  const got = createHash('sha256').update(Buffer.from(v.payload_base64, 'base64')).digest('hex');
  const outcome = got === v.sha256 ? 'match' : 'mismatch';
  if (outcome === v.expected) {
    pass++;
    console.log(`pass ${v.name}  -> ${outcome}`);
  } else {
    fail++;
    failures.push(`${v.name}: got ${outcome}`);
    console.log(`FAIL ${v.name}  got ${outcome}, want ${v.expected}`);
  }
}

// CLI smoke: the real command line, exit codes and plain-English output.
console.log('\n== CLI smoke (spawned node processes)');
const smoke = [
  { args: [join(HERE, 'holoscript', 'valid-integrity-only.receipt.json')], code: 0, text: 'Result: VALID - integrity only, outcome unproven' },
  { args: [join(HERE, 'holoscript', 'tampered-hash.receipt.json')], code: 1, text: 'Result: INVALID_HASH' },
  { args: [join(HERE, 'holoscript', 'scope-local-only-unsigned.receipt.json')], code: 1, text: 'Result: INVALID_UNSIGNED_LOCAL_ONLY - Phase 0 stub: not a receipt' },
  { args: [join(HERE, 'holoscript', 'scope-local-only-unsigned.receipt.json')], code: 1, text: 'Scope: local-only; "Phase 0 stub: not a receipt" (must not leave' },
  { args: [join(HERE, 'holoscript', 'hybrid-tampered-pq-signature.receipt.json')], code: 1, text: 'Stub: Phase 0 stub: not a receipt' },
  { args: [join(HERE, 'holoscript', 'scope-portable-unsigned.receipt.json')], code: 1, text: 'Result: INVALID_UNSIGNED_PORTABLE' },
  { args: [join(HERE, 'holoscript', 'non-integer-number.receipt.json')], code: 1, text: 'decimals MUST be written as strings' },
  { args: ['--aer1', join(HERE, 'aer1', 'published', 'valid', 'receipt-01.json')], code: 0, text: 'Result: VALID - integrity only, outcome unproven' },
  { args: ['--aer1', '--json', join(HERE, 'aer1', 'published', 'invalid', 'hash-mismatch.json')], code: 1, text: '"verdict": "INVALID_AER1"' },
  { args: ['--with', join(HERE, 'holoscript', 'files'), join(HERE, 'holoscript', 'valid-reproduced.receipt.json')], code: 0, text: 'Result: VALID - independently reproduced (by declared key; reproducer signature not checked)' },
  { args: ['--with', join(HERE, 'holoscript', 'files'), '--trust', join(HERE, 'holoscript', 'trust-other-agent.json'), join(HERE, 'holoscript', 'portable-signer-trusted-for-different-agent.receipt.json')], code: 0, text: 'Scope: portable, signature valid, signer trusted for a different agent (issuer unproven)' },
  { args: [], code: 2, text: 'usage' },
];
for (const s of smoke) {
  const p = spawnSync(process.execPath, [VERIFY, ...s.args], { encoding: 'utf8' });
  const ok = p.status === s.code && (p.stdout + p.stderr).includes(s.text);
  const name = `cli ${s.args.map((a) => a.split('/').pop()).join(' ') || '(no args)'}`;
  if (ok) {
    pass++;
    console.log(`pass ${name}  -> exit ${p.status}`);
  } else {
    fail++;
    failures.push(`${name}: exit ${p.status}`);
    console.log(`FAIL ${name}  exit ${p.status}\n${p.stdout}${p.stderr}`);
  }
}


// B2: parse only the PR's own JSON, resolved from this file (import.meta.url), never from cwd
// and never the rest of the monorepo. Allowlisted roots:
//   PR / full repo: tools/receipt-verify/, docs/spec/receipts/, and proposals/
//   original standalone layout: vectors/ and schema/ (the same files, different paths);
//   proposals/ is included when present. The walk does not depend on the repo around us.
const EXPECTED_JSON_FILES = 140;
function receiptJsonRoots() {
  const prVerify = join(HERE, '..');
  const prDocs = join(HERE, '..', '..', '..', 'docs', 'spec', 'receipts');
  const prProposals = join(HERE, '..', '..', '..', 'proposals');
  const origSchema = join(HERE, '..', 'schema');
  const origProposals = join(HERE, '..', 'proposals');
  if (existsSync(join(prDocs, 'receipt.schema.json')) && existsSync(join(prVerify, 'verify.mjs'))) {
    if (!existsSync(prProposals)) {
      throw new Error('expected proposals/ at ' + prProposals);
    }
    return [
      { label: 'tools/receipt-verify', dir: prVerify },
      { label: 'docs/spec/receipts', dir: prDocs },
      { label: 'proposals', dir: prProposals },
    ];
  }
  if (existsSync(join(origSchema, 'receipt.schema.json'))) {
    const roots = [
      { label: 'vectors (tools/receipt-verify equivalent)', dir: HERE },
      { label: 'schema (docs/spec/receipts equivalent)', dir: origSchema },
    ];
    if (existsSync(origProposals)) roots.push({ label: 'proposals', dir: origProposals });
    else console.log('JSON parse roots: proposals/ is absent in this standalone layout (no .json expected)');
    return roots;
  }
  throw new Error('cannot locate receipt-spec JSON roots from ' + HERE);
}
function listJson(dir, acc) {
  for (const name of readdirSync(dir).sort()) {
    // Safety only, if these names ever appear *inside* an allowlisted root.
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) listJson(p, acc);
    else if (name.endsWith('.json')) acc.push(p);
  }
}
function findSpec() {
  const pr = join(HERE, '..', '..', '..', 'docs', 'spec', 'receipts', 'SPEC.md');
  const orig = join(HERE, '..', 'SPEC.md');
  if (existsSync(pr)) return pr;
  if (existsSync(orig)) return orig;
  throw new Error('cannot locate SPEC.md from ' + HERE);
}
{
  const roots = receiptJsonRoots();
  console.log('JSON parse roots (from import.meta.url, not cwd):');
  for (const r of roots) console.log(`  ${r.label}: ${r.dir}`);
  const files = [];
  const seen = new Set();
  for (const r of roots) {
    const acc = [];
    listJson(r.dir, acc);
    for (const f of acc) {
      if (seen.has(f)) continue;
      seen.add(f);
      files.push(f);
    }
  }
  files.sort();
  console.log(`\n== JSON parse check (schema + .json under receipt-spec paths) (${files.length} files)`);
  if (files.length !== EXPECTED_JSON_FILES) {
    fail++;
    const msg = `json count: expected ${EXPECTED_JSON_FILES} files under the allowlisted roots, found ${files.length}`;
    failures.push(msg);
    console.log(`FAIL ${msg}`);
  }
  for (const f of files) {
    const root = roots.find((r) => f === r.dir || f.startsWith(r.dir + '/') || f.startsWith(r.dir + '\\'));
    const rel = root ? relative(root.dir, f) : f;
    const shown = root ? `${root.label}/${rel}` : f;
    try {
      JSON.parse(readFileSync(f, 'utf8'));
      pass++;
      console.log(`pass json ${shown}`);
    } catch (e) {
      fail++;
      failures.push(`json ${shown}: ${e.message}`);
      console.log(`FAIL json ${shown}  ${e.message}`);
    }
  }

  // N16: SPEC's signature-status list must match the values verify.mjs can emit.
  const statuses = SIGNATURE_STATUSES;
  const verifySrc = readFileSync(VERIFY, 'utf8');
  const assigned = new Set([...verifySrc.matchAll(/integrity\.signature = '([^']+)'/g)].map((m) => m[1]));
  assigned.add('absent'); // default before any signature is seen
  const specText = readFileSync(findSpec(), 'utf8');
  const m = specText.match(/\*\*Signature status\*\* is exactly one of:([^\n]+\n[^\n]+)/);
  const specList = m
    ? [...m[0].matchAll(/`([^`]+)`/g)].map((x) => x[1]).filter((s) => s !== 'Signature status')
    : [];
  const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
  const n16bad = [];
  if (!same(statuses, [...assigned])) n16bad.push(`verify.mjs assignments ${[...assigned].join(' | ')} !== SIGNATURE_STATUSES ${statuses.join(' | ')}`);
  if (!same(statuses, specList)) n16bad.push(`SPEC lists ${specList.join(' | ')} !== SIGNATURE_STATUSES ${statuses.join(' | ')}`);
  if (n16bad.length) {
    fail++;
    for (const x of n16bad) {
      failures.push('signature-status: ' + x);
      console.log('FAIL signature-status: ' + x);
    }
  } else {
    console.log(`ok signature statuses (${statuses.length}): ${statuses.join('; ')} (SPEC matches verify.mjs)`);
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) console.log('Failures:\n  ' + failures.join('\n  '));
process.exit(fail ? 1 : 0);
