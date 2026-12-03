#!/usr/bin/env node
// Runs every conformance vector and prints pass/fail. Offline, zero-dependency.
//   From the repository root:
//   node tools/receipt-verify/vectors/run-vectors.mjs          exit 0 only if every vector passes
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCli } from '../verify.mjs';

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
  { args: [join(HERE, 'holoscript', 'scope-local-only-unsigned.receipt.json')], code: 0, text: 'Scope: local-only (must not leave' },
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


// B1: every .json in the tree (including the schema) must parse. This is how the unescaped-quote
// schema bug is kept from coming back. notes/ is skipped (research copies, not this draft).
function detectTree() {
  const prSchema = join(HERE, '..', '..', '..', 'docs', 'spec', 'receipts', 'receipt.schema.json');
  const origSchema = join(HERE, '..', 'schema', 'receipt.schema.json');
  if (existsSync(prSchema)) return { root: join(HERE, '..', '..', '..'), schema: prSchema };
  if (existsSync(origSchema)) return { root: join(HERE, '..'), schema: origSchema };
  throw new Error('cannot find receipt.schema.json from ' + HERE);
}
function listJson(dir, acc) {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'notes' || name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) listJson(p, acc);
    else if (name.endsWith('.json')) acc.push(p);
  }
}
{
  const tree = detectTree();
  const files = [];
  listJson(tree.root, files);
  files.sort((a, b) => (a === tree.schema ? -1 : 0) || (b === tree.schema ? 1 : 0) || (a < b ? -1 : a > b ? 1 : 0));
  console.log(`\n== JSON parse check (schema + every .json in the tree) (${files.length} files)`);
  for (const f of files) {
    const rel = relative(tree.root, f);
    try {
      JSON.parse(readFileSync(f, 'utf8'));
      pass++;
      console.log(`pass json ${rel}`);
    } catch (e) {
      fail++;
      failures.push(`json ${rel}: ${e.message}`);
      console.log(`FAIL json ${rel}  ${e.message}`);
    }
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (failures.length) console.log('Failures:\n  ' + failures.join('\n  '));
process.exit(fail ? 1 : 0);
