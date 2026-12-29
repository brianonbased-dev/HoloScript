#!/usr/bin/env node
// HoloScript receipt verifier, 0.1.0-draft.2. Introduced in PR #711 (public draft; Joseph's recorded approval covers `0.1.0-draft.2`; `0.1.0-draft.3` (the hybrid signature fields, per a Chief of Staff ruling) is a draft awaiting review and is not approved); no npm publish; merges only through the Release gate.
//
// Offline, no install, no network: Node built-ins only (node:crypto, node:fs,
// node:path, node:url), plus ML-DSA-65 from @noble/post-quantum 0.6.1 vendored
// unmodified (apart from relative import paths) under ./vendor/noble/.
//
// Signature rules: docs/spec/receipts/SPEC.md 0.1.0-draft.3, Section 8 and
// Section 11 steps 5 and 6. Both the Ed25519 and the ML-DSA-65 signature are
// required and checked; there is no fallback to one signature.
//
//   node verify.mjs <receipt.json>                   HoloScript receipt (default mode)
//   node verify.mjs --aer1 <receipt.json>            read an AER-1 receipt (read-only interop)
//   options:
//     --json                 print the machine-readable result instead of plain English
//     --with <dir>           files the verifier may hash: logs, reports, referenced receipts
//     --trust <keys.json>    trusted signing keys: [{"agent": "...", "public_key": "<base64>"}]
//                            (trust roots and key holders are TBD; see SPEC "Trust roots (TBD)")
//     --expect-id <uuid>     (--aer1) an expected receipt id from an independent source
//     --aer1-resolved <file> (--aer1) a record {id, output_hash} supplied to the verifier
//
// Exit code: 0 = VALID, 1 = not valid, 2 = usage or file error.
//
// This verifier checks what is written in a receipt and whether it was changed.
// It never re-runs a test, a simulation, or a review. A VALID result means the
// receipt is well formed, unchanged, honest about its level, and complete about
// its gaps. It does not mean the work was right beyond what the evidence records.
//
// AER-1: this verifier READS AER-1 receipts (--aer1). HoloScript never emits AER-1.

import { createHash, createPublicKey, verify as edVerify } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ml_dsa65 } from './vendor/noble/post-quantum/ml-dsa.js';

export const VERIFIER = 'holoscript-receipt-verify/0.1.0-draft.3';
export const SPEC_ID = 'holoscript-receipt/0.1.0-draft.3';
export const CANONICALIZATION = 'jcs-rfc8785-int';

export const LEVELS = ['integrity-only', 'executed', 'verified-against-contract', 'independently-reproduced'];
export const LEVEL_LABELS = {
  'integrity-only': 'integrity only, outcome unproven',
  executed: 'executed, outcome recorded but not checked against a contract',
  'verified-against-contract': 'verified against contract, not independently reproduced',
  'independently-reproduced': 'independently reproduced (by declared key; reproducer signature not checked)',
};
export const AER1_LABEL = 'integrity only, outcome unproven';

// Every value out.integrity.signature can be. Keep in sync with SPEC section 11.
export const SIGNATURE_STATUSES = [
  'absent',
  'invalid',
  'valid, key not in trust roots',
  'valid, trusted key',
  'valid, trusted for a different agent',
];


// Scope (SPEC section 8.1): does the receipt leave the machine it was issued on?
export const SCOPES = ['local-only', 'portable'];
// 'portable, signed' is printed ONLY when the signer is in the trust roots handed to the verifier.
// SPEC 8: a record that fails the signature checks, an unsigned portable record, and an unsigned
// local-only record are labelled with this exact text and are never VALID.
export const STUB_LABEL = 'Phase 0 stub: not a receipt';
export const SCOPE_LABELS = {
  local: 'local-only',
  local_unsigned_stub: 'local-only; "Phase 0 stub: not a receipt"',
  portable_trusted: 'portable, signed',
  portable_untrusted: 'portable, signature valid, signer not in trust roots (trust unproven)',
  portable_wrong_agent: 'portable, signature valid, signer trusted for a different agent (issuer unproven)',
};
// Labels a claim can carry when its evidence proves less than its words (SPEC 4).
export const LABEL_NAMES_ONLY = 'independence unproven (names only)';
export const REVIEW_VERDICTS = ['clear', 'clear-with-notes', 'block', 'hold'];
const B64_KEY_RE = /^[A-Za-z0-9+/]{43}=$/;
const HYBRID_ALGORITHM = 'hybrid-ed25519-ml-dsa-65';
const SIG_FIELDS = ['classicalSignature', 'pqSignature', 'algorithm', 'signedAt', 'kid', 'publicKeys'];

// Standard padded base64 (RFC 4648 Section 4) of exactly `len` bytes, or null.
function decodeB64(v, len) {
  if (typeof v !== 'string' || v.length === 0 || v.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(v)) return null;
  const b = Buffer.from(v, 'base64');
  if (b.length !== len || b.toString('base64') !== v) return null;
  return b;
}

// Verdict codes, in precedence order (the first one found is the verdict).
export const CODES = [
  'INVALID_MALFORMED',
  'INVALID_SCHEMA',
  'INVALID_MISSING_ASSUMPTIONS',
  'INVALID_MISSING_NOT_PROVEN',
  'INVALID_HASH',
  'INVALID_SIGNATURE',
  'INVALID_UNSIGNED_PORTABLE',
  'INVALID_OVERCLAIM',
  // An unsigned local-only record is not VALID (SPEC 8.1, Section 11 step 6). Placed last, as SPEC 11
  // defines, so that any other problem in the same record is still the verdict.
  'INVALID_UNSIGNED_LOCAL_ONLY',
];

const TOP_LEVEL = new Set(['spec', 'id', 'scope', 'subject', 'issuer', 'issued_at', 'claim_level', 'proven',
  'assumptions', 'not_proven', 'links', 'integrity']);
const ASSUMPTION_KEYS = ['environment', 'inputs', 'versions', 'trust_roots', 'taken_on_faith'];
const LINK_RELS = new Set(['previous', 'supersedes', 'depends-on', 'reviews']);
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const GIT_SHA_RE = /^([0-9a-f]{40}|[0-9a-f]{64})$/;
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const MAX_CHAIN_DEPTH = 8;

// ---------------------------------------------------------------- helpers

export function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
function isStr(v) {
  return typeof v === 'string' && v.length > 0;
}

class CanonError extends Error {}

// JSON Canonicalization Scheme (RFC 8785), restricted profile "jcs-rfc8785-int":
// numbers MUST be integers in the IEEE-754 safe range, so every language can
// reproduce the bytes without a float printer. Member names sort by UTF-16
// code units (JavaScript's default sort, which is what RFC 8785 specifies);
// strings use ECMAScript JSON.stringify escaping (also what RFC 8785 specifies).
export function canonicalize(v) {
  if (v === null) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || !Number.isInteger(v)) {
      throw new CanonError(`number ${v} is not an integer; decimals MUST be written as strings in hashed content, e.g. "${v}" (SPEC 8, decimals as strings)`);
    }
    if (!Number.isSafeInteger(v)) {
      throw new CanonError(`integer ${v} is outside the safe range +/-(2^53 - 1); write it as a decimal string (SPEC 8, decimals as strings)`);
    }
    return String(v === 0 ? 0 : v);
  }
  if (typeof v === 'string') {
    if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v)) {
      throw new CanonError('string contains a lone surrogate');
    }
    return JSON.stringify(v);
  }
  if (Array.isArray(v)) return '[' + v.map(canonicalize).join(',') + ']';
  if (isObj(v)) {
    return '{' + Object.keys(v).sort().map((k) => canonicalize(k) + ':' + canonicalize(v[k])).join(',') + '}';
  }
  throw new CanonError(`value of type ${typeof v} cannot be canonicalized`);
}

// Find the first duplicate member name in raw JSON text (JSON.parse silently
// keeps the last one, which would let one byte string carry two meanings).
export function findDuplicateMember(text) {
  const stack = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      const top = stack[stack.length - 1];
      if (top && top.obj && top.expectKey) {
        let name;
        try {
          name = JSON.parse(text.slice(i, j + 1));
        } catch {
          return null;
        }
        if (top.keys.has(name)) return name;
        top.keys.add(name);
        top.expectKey = false;
      }
      i = j + 1;
      continue;
    }
    if (c === '{') stack.push({ obj: true, keys: new Set(), expectKey: true });
    else if (c === '[') stack.push({ obj: false });
    else if (c === '}' || c === ']') stack.pop();
    else if (c === ',') {
      const top = stack[stack.length - 1];
      if (top && top.obj) top.expectKey = true;
    }
    i += 1;
  }
  return null;
}

function validTimestamp(s, { requireUpper = true } = {}) {
  const re = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
  const m = typeof s === 'string' && (requireUpper ? re.exec(s) : re.exec(s.toUpperCase()));
  if (!m) return 'not an RFC 3339 timestamp';
  const [y, mo, d, h, mi, se] = m.slice(1, 7).map(Number);
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > dim) return 'not a real calendar date';
  if (se === 60) return 'leap-second timestamp';
  if (h > 23 || mi > 59 || se > 59) return 'not a valid time of day';
  if (m[8] !== 'Z') {
    const oh = Number(m[8].slice(1, 3));
    const om = Number(m[8].slice(4, 6));
    if (oh > 23 || om > 59) return 'offset out of range';
  }
  return null;
}

// Index the files a verifier was handed (--with): digest -> {path, bytes}.
export function indexDir(dir) {
  const byDigest = new Map();
  if (!dir) return byDigest;
  const walk = (d, depth) => {
    if (depth > 3) return;
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p, depth + 1);
      else if (st.isFile() && st.size <= 8 * 1024 * 1024) {
        const bytes = readFileSync(p);
        byDigest.set('sha256:' + sha256Hex(bytes), { path: p, bytes });
      }
    }
  };
  walk(dir, 0);
  return byDigest;
}

// Receipts handed to the verifier, keyed by their stated integrity.hash.
function indexReceipts(files) {
  const byHash = new Map();
  for (const { path, bytes } of files.values()) {
    try {
      const obj = JSON.parse(bytes.toString('utf8'));
      if (isObj(obj) && isObj(obj.integrity) && DIGEST_RE.test(obj.integrity.hash || '')) {
        byHash.set(obj.integrity.hash, { path, text: bytes.toString('utf8') });
      }
    } catch {
      /* not a receipt */
    }
  }
  return byHash;
}

function lvl(name) {
  return LEVELS.indexOf(name);
}

// ---------------------------------------------------------------- HoloScript mode

/**
 * Verify a HoloScript receipt given its raw JSON text.
 * ctx: { files: Map digest->file, trust: [{agent, public_key}], depth, seen:Set }
 */
export function verifyReceiptText(text, ctx = {}) {
  const files = ctx.files || new Map();
  const trust = ctx.trust || [];
  const depth = ctx.depth || 0;
  const seen = ctx.seen || new Set();
  const problems = []; // {code, reason}
  const notices = [];
  const add = (code, reason) => problems.push({ code, reason });
  const out = {
    verifier: VERIFIER,
    mode: 'holoscript',
    verdict: null,
    label: null,
    reasons: [],
    claimed_level: null,
    supported_level: null,
    scope: null,
    scope_label: null,
    integrity: { hash: 'not checked', signature: 'absent', signer: null },
    claims: [],
    assumptions: null,
    not_proven: null,
    links: [],
    unknown_members: [],
    notices,
  };

  let r;
  try {
    r = JSON.parse(text);
  } catch (e) {
    add('INVALID_MALFORMED', `not JSON: ${e.message}`);
    return finish(out, problems);
  }
  const dup = findDuplicateMember(text);
  if (dup !== null) add('INVALID_MALFORMED', `duplicate member name "${dup}"`);
  if (!isObj(r)) {
    add('INVALID_MALFORMED', 'receipt is not a JSON object');
    return finish(out, problems);
  }

  // -- shape
  if (r.spec !== SPEC_ID) add('INVALID_SCHEMA', `spec must be "${SPEC_ID}"`);
  if (!isStr(r.id)) add('INVALID_SCHEMA', 'id must be a non-empty string');
  if (r.scope === undefined) add('INVALID_SCHEMA', 'scope is missing: write "local-only" or "portable" (SPEC 8.1)');
  else if (!SCOPES.includes(r.scope)) add('INVALID_SCHEMA', `scope must be "local-only" or "portable" (SPEC 8.1)`);
  else out.scope = r.scope;
  const subj = r.subject;
  if (!isObj(subj) || !isStr(subj.kind) || !DIGEST_RE.test(subj.digest || '')) {
    add('INVALID_SCHEMA', 'subject must have kind and digest ("sha256:" + 64 lowercase hex)');
  } else if (subj.git_sha !== undefined && !GIT_SHA_RE.test(subj.git_sha)) {
    add('INVALID_SCHEMA', 'subject.git_sha must be 40 or 64 lowercase hex');
  }
  const issuer = r.issuer;
  if (!isObj(issuer) || !isStr(issuer.agent)) add('INVALID_SCHEMA', 'issuer.agent must be a non-empty string');
  const tsErr = validTimestamp(r.issued_at);
  if (tsErr) add('INVALID_SCHEMA', `issued_at: ${tsErr}`);
  if (!LEVELS.includes(r.claim_level)) add('INVALID_SCHEMA', `claim_level must be one of ${LEVELS.join(', ')}`);
  else out.claimed_level = r.claim_level;
  if (!Array.isArray(r.proven)) add('INVALID_SCHEMA', 'proven must be an array');
  for (const k of Object.keys(r)) {
    if (!TOP_LEVEL.has(k)) {
      out.unknown_members.push(k);
      notices.push(`unrecognized member "${k}": covered by the hash, not interpreted, cannot raise the level`);
    }
  }

  // -- assumptions (required)
  const a = r.assumptions;
  if (a === undefined) add('INVALID_MISSING_ASSUMPTIONS', 'assumptions is missing');
  else if (!isObj(a)) add('INVALID_MISSING_ASSUMPTIONS', 'assumptions must be an object');
  else {
    for (const k of ASSUMPTION_KEYS) {
      if (!(k in a)) add('INVALID_MISSING_ASSUMPTIONS', `assumptions.${k} is missing (write "unknown" if unknown)`);
      else if (!(Array.isArray(a[k]) || a[k] === 'unknown')) {
        add('INVALID_SCHEMA', `assumptions.${k} must be a list or "unknown"`);
      }
    }
    out.assumptions = a;
  }

  // -- not_proven (required; empty must be a positive statement)
  const np = r.not_proven;
  if (np === undefined) add('INVALID_MISSING_NOT_PROVEN', 'not_proven is missing');
  else if (!isObj(np) || !('items' in np)) add('INVALID_MISSING_NOT_PROVEN', 'not_proven must be an object with items');
  else if (np.items === 'unknown') {
    out.not_proven = { items: 'unknown' };
    notices.push('the issuer says it does not know what was left unproven ("unknown")');
  } else if (!Array.isArray(np.items)) add('INVALID_SCHEMA', 'not_proven.items must be a list or "unknown"');
  else if (np.items.length === 0) {
    if (!isStr(np.empty_statement)) {
      add('INVALID_MISSING_NOT_PROVEN', 'not_proven.items is empty without an empty_statement (an empty list must be a positive statement)');
    } else out.not_proven = { items: [], empty_statement: np.empty_statement };
  } else {
    let ok = true;
    for (const [i, it] of np.items.entries()) {
      if (!isObj(it) || !isStr(it.what)) {
        add('INVALID_SCHEMA', `not_proven.items[${i}] must have a non-empty "what"`);
        ok = false;
      } else if (it.status !== undefined && !['unproven', 'unknown'].includes(it.status)) {
        add('INVALID_SCHEMA', `not_proven.items[${i}].status must be "unproven" or "unknown"`);
        ok = false;
      }
    }
    if (ok) out.not_proven = { items: np.items };
  }

  // -- links (optional)
  if (r.links !== undefined) {
    if (!Array.isArray(r.links)) add('INVALID_SCHEMA', 'links must be a list');
    else {
      for (const [i, l] of r.links.entries()) {
        if (!isObj(l) || !LINK_RELS.has(l.rel) || !DIGEST_RE.test(l.receipt_hash || '')) {
          add('INVALID_SCHEMA', `links[${i}] needs rel (${[...LINK_RELS].join('|')}) and receipt_hash`);
        } else out.links.push({ rel: l.rel, receipt_hash: l.receipt_hash, note: 'a link never transfers a level' });
      }
    }
  }

  // -- integrity: canonical hash; hybrid Ed25519 + ML-DSA-65 signature (required when scope is "portable")
  let stub = false; // set when the record is a "Phase 0 stub: not a receipt"
  let unsignedLocalOnly = false;
  const integ = r.integrity;
  let canonicalBytes = null;
  if (!isObj(integ) || integ.canonicalization !== CANONICALIZATION || !DIGEST_RE.test(integ.hash || '')) {
    add('INVALID_SCHEMA', `integrity must have canonicalization "${CANONICALIZATION}" and hash`);
  } else {
    const body = { ...r };
    delete body.integrity;
    try {
      canonicalBytes = Buffer.from(canonicalize(body), 'utf8');
      const want = 'sha256:' + sha256Hex(canonicalBytes);
      if (want === integ.hash) out.integrity.hash = 'match';
      else {
        out.integrity.hash = 'mismatch';
        add('INVALID_HASH', `integrity.hash does not match the canonical bytes (recomputed ${want})`);
      }
    } catch (e) {
      if (!(e instanceof CanonError)) throw e;
      add('INVALID_SCHEMA', `cannot canonicalize: ${e.message}`);
    }
    if (integ.signature !== undefined) {
      // Hybrid signature (SPEC 8, draft.3). Fail closed: every field is required, both signatures
      // must verify over the signed bytes, and there is no fallback to the Ed25519-only form.
      const s = integ.signature;
      const why = [];
      let classicalKey = null;
      if (!isObj(s)) {
        why.push('integrity.signature must be an object');
      } else {
        if (s.alg !== undefined || s.public_key !== undefined || s.value !== undefined) {
          why.push('the earlier Ed25519-only {alg, public_key, value} form is not accepted');
        }
        for (const k of Object.keys(s)) {
          if (!SIG_FIELDS.includes(k)) why.push(`integrity.signature.${k} is not a field of the hybrid signature`);
        }
        for (const k of SIG_FIELDS) {
          if (s[k] === undefined) why.push(`integrity.signature.${k} is missing`);
        }
        if (s.algorithm !== undefined && s.algorithm !== HYBRID_ALGORITHM) {
          why.push(`integrity.signature.algorithm must be exactly "${HYBRID_ALGORITHM}"`);
        }
        if (s.signedAt !== undefined) {
          const e = typeof s.signedAt === 'string' && s.signedAt.length ? validTimestamp(s.signedAt) : 'not an ISO 8601 timestamp';
          if (e) why.push(`integrity.signature.signedAt: ${e} (ISO 8601 with a time zone required)`);
        }
        if (s.kid !== undefined && !isStr(s.kid)) why.push('integrity.signature.kid must be a non-empty string');
        const classicalSig = s.classicalSignature === undefined ? null : decodeB64(s.classicalSignature, 64);
        const pqSig = s.pqSignature === undefined ? null : decodeB64(s.pqSignature, 3309);
        if (s.classicalSignature !== undefined && !classicalSig) why.push('integrity.signature.classicalSignature must be standard padded base64 of 64 bytes');
        if (s.pqSignature !== undefined && !pqSig) why.push('integrity.signature.pqSignature must be standard padded base64 of 3309 bytes');
        let pqKey = null;
        const pk = s.publicKeys;
        if (s.publicKeys !== undefined) {
          if (!isObj(pk)) why.push('integrity.signature.publicKeys must be an object');
          else {
            for (const k of Object.keys(pk)) {
              if (k !== 'classical' && k !== 'pq') why.push(`integrity.signature.publicKeys.${k} is not allowed`);
            }
            if (pk.classical === undefined) why.push('integrity.signature.publicKeys.classical is missing');
            else {
              classicalKey = decodeB64(pk.classical, 32);
              if (!classicalKey) why.push('integrity.signature.publicKeys.classical must be standard padded base64 of the raw 32-byte Ed25519 key');
            }
            if (pk.pq === undefined) why.push('integrity.signature.publicKeys.pq is missing');
            else {
              pqKey = decodeB64(pk.pq, 1952);
              if (!pqKey) why.push('integrity.signature.publicKeys.pq must be standard padded base64 of the raw 1952-byte ML-DSA-65 key');
            }
          }
        }
        if (!why.length) {
          // Signed bytes: the whole receipt, including integrity, with only the two signature
          // values removed (removed, not nulled), canonicalized as jcs-rfc8785-int.
          let bytes = null;
          try {
            const copy = structuredClone(r);
            delete copy.integrity.signature.classicalSignature;
            delete copy.integrity.signature.pqSignature;
            bytes = Buffer.from(canonicalize(copy), 'utf8');
          } catch (e) {
            if (!(e instanceof CanonError)) throw e;
            why.push(`cannot canonicalize the signed bytes: ${e.message}`);
          }
          if (bytes) {
            let edOk = false;
            try {
              const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, classicalKey]), format: 'der', type: 'spki' });
              edOk = edVerify(null, bytes, key, classicalSig);
            } catch {
              edOk = false;
            }
            let pqOk = false;
            try {
              pqOk = ml_dsa65.verify(pqSig, bytes, pqKey) === true;
            } catch {
              pqOk = false;
            }
            if (!edOk) why.push('classicalSignature (Ed25519) does not verify over the signed bytes');
            if (!pqOk) why.push('pqSignature (ML-DSA-65) does not verify over the signed bytes');
          }
        }
      }
      if (why.length) {
        out.integrity.signature = 'invalid';
        add('INVALID_SIGNATURE', `hybrid signature check failed (SPEC 8, fail closed): ${why.join('; ')}`);
        stub = true;
      } else {
        const classicalPub = s.publicKeys.classical;
        if (isObj(issuer) && issuer.public_key !== undefined && issuer.public_key !== classicalPub) {
          out.integrity.signature = 'invalid';
          add('INVALID_SIGNATURE', 'issuer.public_key differs from publicKeys.classical');
          stub = true;
        } else {
          // Known gap (SPEC 8, "Known gaps"): --trust carries one key per entry, matched against
          // publicKeys.classical only. Binding publicKeys.pq to a trust root is still open.
          const t = trust.find((k) => k.public_key === classicalPub);
          if (t && isObj(issuer) && t.agent !== issuer.agent) {
            // Key is in the trust file, but not as this issuer. Treat like not-in-trust-roots (N14).
            out.integrity.signature = 'valid, trusted for a different agent';
            out.integrity.signer = t.agent;
            notices.push(`signing key is trusted for "${t.agent}", but the receipt names issuer "${issuer.agent}" (issuer unproven)`);
          } else if (t) {
            out.integrity.signature = 'valid, trusted key';
            out.integrity.signer = t.agent;
          } else {
            out.integrity.signature = 'valid, key not in trust roots';
            notices.push('signing key is not in the trust file; trust roots and key holders are TBD (SPEC 8.2), so the signer is not established');
          }
          notices.push('--trust is matched against publicKeys.classical only; publicKeys.pq is not bound to a trust root (known gap, SPEC 8)');
        }
      }
    }
  }

  // -- scope: a receipt that leaves the machine MUST be signed (SPEC 8.1)
  if (out.scope === 'portable' && isObj(integ) && integ.signature === undefined) {
    add('INVALID_UNSIGNED_PORTABLE', 'scope is "portable" but there is no signature; a receipt that leaves the machine MUST carry both the Ed25519 and the ML-DSA-65 signature (SPEC 8.1)');
    stub = true;
  }
  // Verdict code for an unsigned local-only record (SPEC 8.1 and 11: not VALID, labelled stub).
  if (out.scope === 'local-only' && isObj(integ) && integ.signature === undefined) {
    add('INVALID_UNSIGNED_LOCAL_ONLY', 'scope is "local-only" and there is no signature; an unsigned local-only record may pass the local integrity check but is "Phase 0 stub: not a receipt", never VALID (SPEC 8.1)');
    stub = true;
    unsignedLocalOnly = true;
  }

  // -- claims and evidence: what level does the recorded evidence support?
  const issuerAgent = isObj(issuer) ? issuer.agent : null;
  // The only key the verifier has actually checked: the one whose signature verified over this receipt.
  const issuerKey = out.integrity.signature.startsWith('valid') ? integ.signature.publicKeys.classical : null;
  const seenHere = isObj(integ) && DIGEST_RE.test(integ.hash || '') ? new Set([...seen, integ.hash]) : seen;
  let supported = out.integrity.hash === 'match' ? 0 : -1;
  if (Array.isArray(r.proven)) {
    for (const [i, p] of r.proven.entries()) {
      if (!isObj(p) || !isStr(p.claim) || !isObj(p.evidence) || !isStr(p.evidence.kind)) {
        add('INVALID_SCHEMA', `proven[${i}] needs claim and evidence.kind`);
        continue;
      }
      const res = judgeEvidence(p.evidence, { subj, issuerAgent, issuerKey, files, trust, depth, seen: seenHere, add, i });
      const c = {
        index: i,
        claim: p.claim,
        evidence_kind: p.evidence.kind,
        supports: res.supports === null ? 'nothing' : LEVELS[res.supports],
        labels: res.labels || [],
        checks: res.checks,
      };
      if (p.level !== undefined) {
        if (!LEVELS.includes(p.level)) add('INVALID_SCHEMA', `proven[${i}].level is not a level`);
        else {
          c.claimed_level = p.level;
          if (res.supports === null || lvl(p.level) > res.supports) {
            add('INVALID_OVERCLAIM', `proven[${i}] claims "${p.level}" but its evidence supports ${c.supports}`);
          }
        }
      }
      out.claims.push(c);
      if (res.supports !== null && out.integrity.hash === 'match') supported = Math.max(supported, res.supports);
    }
  }
  out.supported_level = supported >= 0 ? LEVELS[supported] : 'nothing';
  if (out.claimed_level && lvl(out.claimed_level) > supported) {
    add('INVALID_OVERCLAIM', `claim_level "${out.claimed_level}" is above what the evidence supports (${out.supported_level})`);
  }
  return finish(out, problems, { stub, unsignedLocalOnly });
}

// Independence is claimed ONLY when the signing keys differ. Names alone prove nothing: anyone can
// write any name. `key` is the key the evidence says the reviewer/reproducer signs with (recorded, not
// itself verified); `issuerKey` is the key whose signature verified over this receipt (null if unsigned).
function independence(key, issuerKey, who) {
  if (key === undefined) {
    return { proven: false, label: LABEL_NAMES_ONLY, check: `${LABEL_NAMES_ONLY}: the ${who} is named by a string and no ${who}_key is recorded` };
  }
  if (!issuerKey) {
    return { proven: false, label: 'independence unproven (issuer signing key unknown)', check: `independence unproven: the receipt carries no valid signature, so there is no issuer key to compare the ${who}_key with` };
  }
  if (key === issuerKey) {
    return { proven: false, label: 'independence unproven (same signing key as the issuer)', check: `independence unproven: the ${who}_key is the issuer's own signing key` };
  }
  return { proven: true, label: `independent by declared key (${who} signature not checked)`, check: `independent by declared key: the ${who}_key differs from the issuer's verified signing key (${who} signature not checked)` };
}

function judgeEvidence(e, env) {
  const { subj, issuerAgent, issuerKey, files, trust, depth, seen, add, i } = env;
  const checks = [];
  const labels = [];
  const done = (supports) => ({ supports, checks, labels });
  const bad = (msg) => add('INVALID_SCHEMA', `proven[${i}].evidence: ${msg}`);
  const fileCheck = (field) => {
    const d = e[field];
    if (!DIGEST_RE.test(d || '')) return false;
    checks.push(files.has(d) ? `${field} matches supplied file ${files.get(d).path}` : `${field} recorded; no supplied file has it (not checked)`);
    return true;
  };
  switch (e.kind) {
    case 'hash-integrity':
      if (!isStr(e.target) || !fileCheck('digest')) return bad('hash-integrity needs target and digest'), { supports: null, checks };
      return { supports: 0, checks };
    case 'test-run':
      if (!isStr(e.command) || !Number.isSafeInteger(e.exit_code) || !fileCheck('log_digest')) {
        return bad('test-run needs command, integer exit_code, log_digest'), { supports: null, checks };
      }
      checks.push(`recorded: "${e.command}" exited ${e.exit_code}; this verifier did not re-run it`);
      return { supports: 1, checks };
    case 'sim-contract':
      if (!isStr(e.contract_id) || !['pass', 'fail'].includes(e.result) || !fileCheck('report_digest')) {
        return bad('sim-contract needs contract_id, result pass|fail, report_digest'), { supports: null, checks };
      }
      checks.push(`recorded: contract ${e.contract_id} result ${e.result}; this verifier did not re-run it`);
      if (e.result === 'fail') {
        labels.push('contract check failed');
        checks.push('a failed contract check never counts as verified-against-contract; it supports nothing');
        return done(null);
      }
      // A passing sim-contract reaches verified-against-contract only when the report file is supplied
      // and its digest matches (same rule as seats, N11).
      if (files.has(e.report_digest)) return done(2);
      const why = files.size === 0 ? 'contract not supplied' : 'digest unmatched';
      labels.push(why);
      checks.push(`${why}: the contract report (${(e.report_digest || '').slice(0, 19)}...) is not among the supplied files, so the check is capped at executed`);
      return done(1);
    case 'second-seat-review': {
      if (!isStr(e.reviewer) || !GIT_SHA_RE.test(e.reviewed_sha || '') ||
          !REVIEW_VERDICTS.includes(e.verdict) || !fileCheck('report_digest')) {
        return bad(`second-seat-review needs reviewer, reviewed_sha, verdict ${REVIEW_VERDICTS.join('|')}, report_digest`), { supports: null, checks };
      }
      if (e.reviewer_key !== undefined && !(typeof e.reviewer_key === 'string' && B64_KEY_RE.test(e.reviewer_key))) {
        return bad('second-seat-review reviewer_key must be a base64 32-byte ed25519 public key'), { supports: null, checks };
      }
      if (e.verdict === 'hold' && !(Array.isArray(e.required_fixes) && e.required_fixes.length > 0 && e.required_fixes.every(isStr))) {
        return bad('a hold verdict needs required_fixes: a non-empty list of named fixes (hold means not yet acceptable; named fixes required)'), { supports: null, checks };
      }
      checks.push(`recorded: ${e.reviewer} reviewed ${e.reviewed_sha.slice(0, 12)} verdict ${e.verdict}`);
      // A seat that said no never counts toward a level, whoever the seat was.
      if (e.verdict === 'block') {
        labels.push('review failed');
        checks.push('verdict is block: the review failed; it never counts as verified-against-contract and supports nothing');
        return done(null);
      }
      if (e.verdict === 'hold') {
        labels.push('review on hold (not yet acceptable; named fixes required)');
        for (const f of e.required_fixes) checks.push(`required fix: ${f}`);
        checks.push('verdict is hold: it never counts as verified-against-contract and supports nothing');
        return done(null);
      }
      if (!isObj(subj) || subj.git_sha !== e.reviewed_sha) {
        checks.push('review is not at the subject\'s exact git_sha, so it supports nothing for this subject');
        return done(null);
      }
      if (e.reviewer === issuerAgent) {
        checks.push('reviewer is the issuer, so this is not a second seat');
        return done(null);
      }
      if (e.contract === undefined) {
        checks.push('review names no written contract or spec by content hash, so it cannot count as verified-against-contract; it supports nothing (SPEC 4)');
        return done(null);
      }
      if (!isObj(e.contract) || !isStr(e.contract.name) || !DIGEST_RE.test(e.contract.digest || '')) {
        return bad('second-seat-review contract needs name and digest ("sha256:" + 64 lowercase hex)'), { supports: null, checks };
      }
      // Level rule: verified-against-contract needs (1) a SUPPLIED contract file whose digest matches
      // and (2) independence shown by DIFFERENT SIGNING KEYS. Otherwise the review is capped at executed.
      let cap = 2;
      if (files.has(e.contract.digest)) {
        checks.push(`checked against written contract "${e.contract.name}"; contract digest matches supplied file ${files.get(e.contract.digest).path}`);
      } else {
        cap = 1;
        const why = files.size === 0 ? 'contract not supplied' : 'digest unmatched';
        labels.push(why);
        checks.push(`${why}: "${e.contract.name}" (${e.contract.digest.slice(0, 19)}...) is not among the supplied files, so the review is capped at executed`);
      }
      const ind = independence(e.reviewer_key, issuerKey, 'reviewer');
      labels.push(ind.label);
      checks.push(ind.check);
      if (!ind.proven) cap = Math.min(cap, 1);
      checks.push('a second-seat review never supports independently-reproduced');
      return done(cap);
    }
    case 'reproduction': {
      if (!isStr(e.reproducer) || !DIGEST_RE.test(e.original_digest || '') || !DIGEST_RE.test(e.reproduced_digest || '')) {
        return bad('reproduction needs reproducer, original_digest, reproduced_digest'), { supports: null, checks };
      }
      if (e.reproducer_key !== undefined && !(typeof e.reproducer_key === 'string' && B64_KEY_RE.test(e.reproducer_key))) {
        return bad('reproduction reproducer_key must be a base64 32-byte ed25519 public key'), { supports: null, checks };
      }
      if (e.reproducer === issuerAgent) {
        checks.push('reproducer is the issuer, so this is not independent');
        return done(null);
      }
      if (e.original_digest !== e.reproduced_digest) {
        checks.push('reproduced output digest differs from the original');
        return done(null);
      }
      checks.push(`recorded: ${e.reproducer} reproduced the same output digest`);
      const ind = independence(e.reproducer_key, issuerKey, 'reproducer');
      labels.push(ind.label);
      checks.push(ind.check);
      if (!ind.proven) checks.push('independence is not shown, so this is capped at executed (a reproduction is recorded, not shown to be independent)');
      return done(ind.proven ? 3 : 1);
    }
    case 'receipt': {
      if (!DIGEST_RE.test(e.receipt_hash || '')) return bad('receipt evidence needs receipt_hash'), { supports: null, checks };
      const rec = indexReceipts(files).get(e.receipt_hash);
      if (!rec) {
        checks.push('referenced receipt was not supplied, so it was not checked and supports nothing');
        return { supports: null, checks };
      }
      if (seen.has(e.receipt_hash) || depth >= MAX_CHAIN_DEPTH) {
        checks.push('reference cycle or chain too deep; not followed');
        return { supports: null, checks };
      }
      const sub = verifyReceiptText(rec.text, { files, trust, depth: depth + 1, seen: new Set([...seen, e.receipt_hash]) });
      if (sub.verdict !== 'VALID' || sub.integrity.hash !== 'match') {
        checks.push(`referenced receipt ${rec.path} is ${sub.verdict}; supports nothing`);
        return { supports: null, checks };
      }
      checks.push(`referenced receipt ${rec.path} verified VALID at ${sub.claimed_level}`);
      return { supports: lvl(sub.claimed_level), checks };
    }
    default:
      checks.push(`evidence kind "${e.kind}" is not recognised; not interpreted, supports nothing`);
      return { supports: null, checks };
  }
}

function finish(out, problems, flags = {}) {
  out.reasons = problems;
  const stub = !!flags.stub;
  out.stub_label = stub ? STUB_LABEL : null;
  if (!problems.length) {
    out.verdict = 'VALID';
    out.label = LEVEL_LABELS[out.claimed_level];
    if (out.mode === 'holoscript') {
      out.scope_label = out.scope !== 'portable' ? SCOPE_LABELS.local
        : out.integrity.signature === 'valid, trusted key' ? SCOPE_LABELS.portable_trusted
          : out.integrity.signature === 'valid, trusted for a different agent' ? SCOPE_LABELS.portable_wrong_agent
            : SCOPE_LABELS.portable_untrusted;
    }
  } else {
    out.verdict = CODES.find((c) => problems.some((p) => p.code === c));
    if (flags.unsignedLocalOnly && out.verdict === 'INVALID_UNSIGNED_LOCAL_ONLY') {
      // SPEC 11 labels: the stub text itself, and the stub scope label, never only "local-only".
      out.label = STUB_LABEL;
    } else {
      out.label = `not verified: ${out.verdict}`;
    }
    if (flags.unsignedLocalOnly) out.scope_label = SCOPE_LABELS.local_unsigned_stub;
  }
  return out;
}

// ---------------------------------------------------------------- AER-1 read mode
//
// Implements the single-receipt rules of draft-zambo-aer1-26 Sections 3, 3.1,
// 3.3, 4, 5 and 6, plus three rules the published conformance kit (v1.6.1)
// enforces: the legacy 0.3 production shape, the reference-producer input_hash
// layout, and the version-agreement / provenance-binding checks (kit
// checkVersionAndBinding). Workflow receipts (Section 8), job timelines
// (Section 7), anchor proofs (Section 10.1) and URL resolution (Section 9)
// are NOT implemented: they are reported as not checked, never as passing.

const AER1_CORE = ['id', 'receipt_schema_version', 'created_at', 'tool', 'provenance_class',
  'canonical_bytes', 'output_hash', 'verification_status'];
const AER1_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const AER1_HASH_RE = /^sha256:[0-9a-f]{64}$/;
const AER1_PROV_RE = /^(EXECUTED BY [A-Z0-9][A-Z0-9 ._-]*|OBSERVED VIA GATEWAY|LOGGED BY AGENT)$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

// Section 7.1 string escaping: Python json.dumps(ensure_ascii=True) form.
function aer1Ascii(s) {
  return s.replace(/[\u007F-\uFFFF]/g, (ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
}
function aer1CanonicalJson(value) {
  const sortDeep = (v) => {
    if (Array.isArray(v)) return v.map(sortDeep);
    if (isObj(v)) {
      const o = {};
      for (const k of Object.keys(v).sort((a, b) => {
        const aa = Array.from(a);
        const bb = Array.from(b);
        for (let x = 0; x < Math.min(aa.length, bb.length); x++) {
          const d = aa[x].codePointAt(0) - bb[x].codePointAt(0);
          if (d) return d;
        }
        return aa.length - bb.length;
      })) o[k] = sortDeep(v[k]);
      return o;
    }
    return v;
  };
  return aer1Ascii(JSON.stringify(sortDeep(value)));
}
function versionAtLeast(v, floor) {
  if (typeof v !== 'string') return false;
  const parts = v.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : NaN));
  if (parts.some(Number.isNaN)) return false;
  for (let i = 0; i < Math.max(parts.length, floor.length); i++) {
    const a = parts[i] ?? 0;
    const b = floor[i] ?? 0;
    if (a !== b) return a > b;
  }
  return true;
}
function isLegacyProductionShape(r) {
  if ('created_at' in r) return false;
  if (r.receipt_schema_version !== '0.2' && r.receipt_schema_version !== '0.3') return false;
  if (!isStr(r.timestamp)) return false;
  const ctx = r.tool_context;
  if (typeof r.tool !== 'string' || !isObj(ctx)) return false;
  if (!['name', 'version', 'scope'].every((k) => isStr(ctx[k]))) return false;
  return ctx.name === r.tool;
}

export function verifyAer1Text(text, opts = {}) {
  const fails = []; // "verification failed" class: a recomputed value does not match
  const rejects = []; // "rejected: <reason>" class: structural, cannot be fully evaluated
  const notices = [];
  const out = {
    verifier: VERIFIER,
    mode: 'aer1',
    note: 'Read-only interop: HoloScript reads AER-1 receipts and never emits them.',
    source_spec: 'draft-zambo-aer1-26 (single-receipt rules, Sections 3-6)',
    verdict: null,
    label: null,
    aer1: {
      structural: null,
      reasons: [],
      id_verdict: null,
      provenance_class: null,
      schema_version: null,
      legacy: false,
      anchors: { present: false, evaluated: false, outcome: 'absent' },
    },
    claimed_level: 'integrity-only',
    supported_level: null,
    proven: [],
    not_proven: [],
    not_implemented: [
      'Section 6 step 1 / Section 9: resolving the public receipt URL (offline verifier, no network)',
      'Section 7: hash-chained job timelines',
      'Section 8: workflow receipts and Merkle roots',
      'Section 10.1: anchor proof verification (Nostr, OTS, witness, SCITT, RFC 3161)',
    ],
    notices,
  };
  let r;
  try {
    r = JSON.parse(text);
  } catch (e) {
    rejects.push(`unreadable record: ${e.message}`);
    return finishAer1(out, fails, rejects, null);
  }
  if (Array.isArray(r)) {
    rejects.push('a job timeline (Section 7) is not implemented by this verifier');
    return finishAer1(out, fails, rejects, null);
  }
  if (!isObj(r)) {
    rejects.push('presentation is not a receipt object');
    return finishAer1(out, fails, rejects, null);
  }
  if (r.type === 'verifiable-workflow-receipt') {
    rejects.push('workflow receipts (Section 8) are not implemented by this verifier');
    return finishAer1(out, fails, rejects, r);
  }
  const dup = findDuplicateMember(text);
  if (dup !== null) rejects.push(`duplicate member name: ${dup}`);

  const legacyProd = isLegacyProductionShape(r);
  const required = legacyProd
    ? AER1_CORE.filter((f) => f !== 'created_at').concat(['timestamp', 'tool_context'])
    : AER1_CORE;
  const missing = required.filter((f) => !(f in r));
  for (const f of missing) rejects.push(`missing required member: ${f}`);
  out.aer1.provenance_class = typeof r.provenance_class === 'string' ? r.provenance_class : null;
  out.aer1.schema_version = typeof r.receipt_schema_version === 'string' ? r.receipt_schema_version : null;

  let raw = null;
  if (!missing.length) {
    if (typeof r.id !== 'string' || !AER1_UUID_RE.test(r.id)) rejects.push('id is not a lowercase UUID (Section 3)');
    else if (r.id === NIL_UUID) rejects.push('id is the nil UUID (Section 3)');
    if (!isStr(r.receipt_schema_version)) rejects.push('receipt_schema_version is not a non-empty string');
    const ts = legacyProd ? r.timestamp : r.created_at;
    const tsErr = validTimestamp(ts);
    if (tsErr) rejects.push(`created_at: ${tsErr} (Sections 3, 6)`);
    const tool = legacyProd ? r.tool_context : r.tool;
    if (!isObj(tool) || !['name', 'version', 'scope'].every((k) => isStr(tool[k]))) {
      rejects.push('tool is not an object with name/version/scope strings (Section 3)');
    }
    if (typeof r.provenance_class !== 'string' || !AER1_PROV_RE.test(r.provenance_class)) {
      rejects.push('provenance_class is not one of the three classes, or carries control characters (Section 5)');
    }
    const cb = r.canonical_bytes;
    if (typeof cb !== 'string' || !B64_RE.test(cb) || cb.length % 4 !== 0) {
      rejects.push('canonical_bytes is not valid base64 (Section 4)');
    } else {
      raw = Buffer.from(cb, 'base64');
      if (raw.toString('base64') !== cb) rejects.push('canonical_bytes is not the canonical base64 spelling (Section 4)');
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(raw);
      } catch {
        rejects.push('canonical_bytes is not valid UTF-8 (Section 4)');
        raw = null;
      }
    }
    const oh = r.output_hash;
    if (typeof oh !== 'string' || !AER1_HASH_RE.test(oh)) rejects.push('output_hash is not "sha256:" + lowercase hex');
    else if (raw !== null) {
      if (oh !== 'sha256:' + sha256Hex(raw)) fails.push('output_hash does not match sha256(canonical_bytes) (Section 6 step 3)');
      else out.proven.push('the decoded canonical_bytes hash to output_hash (Section 6 step 3)');
    }
    const mh = r.metadata_hash;
    if (mh !== undefined && mh !== null) {
      if (typeof mh !== 'string' || !AER1_HASH_RE.test(mh)) rejects.push('metadata_hash is not "sha256:" + lowercase hex');
      else {
        const t = r.tool;
        const keys = ['created_at', 'id', 'output_hash', 'provenance_class', 'receipt_schema_version'];
        if (!isObj(t) || !keys.every((k) => typeof r[k] === 'string') ||
            !['name', 'scope', 'version'].every((k) => typeof t[k] === 'string')) {
          rejects.push('metadata block cannot be rebuilt from the stored members (Section 3.1)');
        } else {
          const block = Object.fromEntries(keys.map((k) => [k, r[k]]));
          block.tool = { name: t.name, scope: t.scope, version: t.version };
          if (mh !== 'sha256:' + sha256Hex(Buffer.from(aer1CanonicalJson(block), 'utf8'))) {
            fails.push('metadata_hash does not match the recomputed metadata block (Sections 3.1, 6 step 4)');
          } else {
            out.proven.push('metadata_hash binds id, created_at, tool name/version/scope, provenance_class and schema version to output_hash (Section 3.1)');
          }
        }
      }
    }
    const ih = r.input_hash;
    if (ih !== undefined && ih !== null) {
      if (typeof ih !== 'string' || !AER1_HASH_RE.test(ih)) rejects.push('input_hash is not "sha256:" + lowercase hex');
      else if (raw !== null) {
        let payload = null;
        try {
          payload = JSON.parse(raw.toString('utf8'));
        } catch {
          payload = null;
        }
        if (isObj(payload) && 'inputs' in payload) {
          const want = 'sha256:' + sha256Hex(Buffer.from(aer1CanonicalJson(payload.inputs), 'utf8'));
          if (ih !== want) fails.push('input_hash does not match the recorded inputs under the reference-producer layout (Section 3.3; kit rule)');
          else out.proven.push('input_hash matches the recorded inputs under the reference-producer layout (Section 3.3; kit rule)');
        } else {
          notices.push('input_hash present but its byte layout cannot be reproduced from the receipt; not confirmed (Section 3.3)');
        }
      }
    }
    if (legacyProd) {
      if (!isStr(r.verification_status)) rejects.push('verification_status is not a non-empty string');
    } else if (r.verification_status !== 'verified') rejects.push('verification_status is not "verified" (Table 1)');
    if ((mh === undefined || mh === null) && versionAtLeast(r.receipt_schema_version, [0, 4])) {
      rejects.push('metadata_hash is missing: required when receipt_schema_version is "0.4" or later (Section 6 step 4)');
    }
    // Kit rule (conformance kit checkVersionAndBinding, checks 9a/9c): the
    // committed payload's receipt_schema_version and issuer_claims.provenance_class
    // must agree with the outer members. Legacy (0.2/0.3) receipts get a notice.
    let inner = null;
    try {
      inner = JSON.parse(Buffer.from(typeof cb === 'string' ? cb : '', 'base64').toString('utf8'));
    } catch {
      inner = null;
    }
    const innerVersion = isObj(inner) ? inner.receipt_schema_version : undefined;
    const legacyVersion = innerVersion ?? r.receipt_schema_version;
    if (legacyVersion !== undefined && ['0.2', '0.3'].includes(String(legacyVersion))) {
      out.aer1.legacy = true;
    } else {
      if (innerVersion === undefined || innerVersion === null || r.receipt_schema_version === undefined) {
        fails.push(`receipt_schema_version: one side missing (outer=${JSON.stringify(r.receipt_schema_version ?? null)} committed=${JSON.stringify(innerVersion ?? null)}) (kit rule 9a)`);
      } else if (String(innerVersion) !== String(r.receipt_schema_version)) {
        fails.push(`receipt_schema_version: outer ${JSON.stringify(r.receipt_schema_version)} does not match committed ${JSON.stringify(innerVersion)} (kit rule 9a)`);
      }
      if (isObj(inner)) {
        const committed = isObj(inner.issuer_claims) ? inner.issuer_claims.provenance_class : null;
        if (committed === null || committed === undefined || r.provenance_class === undefined) {
          fails.push(`provenance binding: one side missing (outer=${JSON.stringify(r.provenance_class ?? null)} committed=${JSON.stringify(committed ?? null)}) (kit rule 9c)`);
        } else if (committed !== r.provenance_class) {
          fails.push(`provenance binding: outer ${JSON.stringify(r.provenance_class)} does not match committed ${JSON.stringify(committed)} (kit rule 9c)`);
        }
      } else {
        fails.push('provenance binding: canonical payload did not decode to an object (kit rule 9c)');
      }
    }
  }

  // id verdict (Section 6): five states, exactly one.
  if (!('id' in r)) out.aer1.id_verdict = 'absent';
  else if (opts.expectId) out.aer1.id_verdict = opts.expectId === r.id ? 'matched' : 'mismatched';
  else if (opts.resolved && isObj(opts.resolved)) {
    out.aer1.id_verdict =
      opts.resolved.id === r.id && opts.resolved.output_hash === r.output_hash ? 'resolved' : 'mismatched';
    notices.push('id_verdict "resolved" here means: compared against a record supplied to this verifier, not fetched from the public URL');
  } else out.aer1.id_verdict = 'unverified';

  // Anchors: an in-record anchor object is present but never evaluated here.
  const anc = r.anchors ?? r.anchor;
  if (anc !== undefined && anc !== null) {
    out.aer1.anchors = { present: true, evaluated: false, outcome: 'not checked' };
  }
  return finishAer1(out, fails, rejects, r);
}

function finishAer1(out, fails, rejects, r) {
  const a = out.aer1;
  if (rejects.length) {
    a.structural = `rejected: ${rejects[0]}`;
  } else if (fails.length) {
    a.structural = 'verification failed';
  } else {
    a.structural = a.legacy ? 'pass (legacy notice)' : 'pass';
  }
  a.reasons = [...rejects.map((x) => `rejected: ${x}`), ...fails.map((x) => `verification failed: ${x}`)];
  if (a.id_verdict === null) a.id_verdict = 'absent';
  const structuralPass = !rejects.length && !fails.length;
  const idOk = !['mismatched', 'absent'].includes(a.id_verdict);
  if (structuralPass && idOk) {
    out.verdict = 'VALID';
    out.label = AER1_LABEL;
    out.supported_level = 'integrity-only';
  } else {
    out.verdict = rejects.length ? 'REJECTED_AER1' : 'INVALID_AER1';
    out.label = `not verified: ${rejects.length ? a.structural : !structuralPass ? 'verification failed' : 'id ' + a.id_verdict}`;
    out.supported_level = 'nothing';
    out.proven = [];
  }
  // What AER-1 does not carry, or what this reading could not establish.
  const np = out.not_proven;
  np.push({ what: 'that the tool output was correct, true, or met any goal', why: 'AER-1 records what the system observed; the commitment binds the recorded bytes, not the world (draft Sections 1, 6 step 5, 13)' });
  np.push({ what: 'that the work was checked against any contract, test, or review', why: 'AER-1 defines no contract, test-run, or review evidence field (Table 1, Sections 3.2-3.4)' });
  np.push({ what: 'that the work was independently reproduced', why: 'AER-1 defines no reproduction evidence; independent verification in AER-1 means recomputing the digest (Section 6)' });
  np.push({ what: 'who issued the receipt', why: 'issuer authentication is not part of AER-1 and it defines no signature scheme (Section 13)' });
  np.push({ what: 'that created_at is the true time', why: 'the check is form and calendar validity only (Section 6 step 4, Section 13)' });
  if (a.id_verdict === 'unverified') np.push({ what: 'that the id belongs to these bytes', why: 'id_verdict is unverified: no independent expected id and no resolution (Section 6)' });
  if (r && isObj(r)) {
    if (a.legacy && !('metadata_hash' in r)) {
      np.push({ what: 'that id, tool name/version/scope, created_at and provenance_class belong to the output', why: 'legacy (0.2/0.3) receipt without metadata_hash: those members are not bound to the commitment (Section 6 step 4)' });
    }
    if (r.provenance_class === 'LOGGED BY AGENT') {
      np.push({ what: 'that the action happened at all', why: 'LOGGED BY AGENT: the recorder received a report; it does not claim it ran or observed the action (Section 5)' });
    }
    if ('input_hash' in r) np.push({ what: 'that the recorded inputs were the ones executed', why: 'input_hash proves the input was recorded as stated only (Section 3.3)' });
    for (const k of ['execution_context', 'negative_record', 'field_provenance', 'reversal', 'method_descriptor']) {
      if (k in r) np.push({ what: `anything stated in ${k}`, why: 'producer-asserted, outside metadata_hash; surfaced as recorded, never as attested (Sections 3.2, 3.4)' });
    }
    if (isObj(r.execution_context) && isObj(r.execution_context.readback)) {
      np.push({ what: 'the readback outcome (mismatch flag)', why: 'execution_context.readback is unauthenticated producer metadata (Section 3.2)' });
    }
    if (a.anchors.present) np.push({ what: 'any anchor', why: 'anchors were not evaluated by this verifier ("not checked", Section 6)' });
  }
  np.push({ what: 'externally published anchors', why: 'anchor discovery needs the public URL; this verifier is offline (Section 10)' });
  return out;
}

// ---------------------------------------------------------------- plain English

export function render(res, file) {
  const L = [];
  L.push(`Receipt: ${file}`);
  if (res.mode === 'aer1') {
    L.push(`Mode: AER-1 read-only interop (${res.source_spec}). HoloScript reads AER-1 and never emits it.`);
    L.push(`Result: ${res.verdict} - ${res.label}`);
    L.push(`AER-1 structural verdict: ${res.aer1.structural}`);
    L.push(`AER-1 id_verdict: ${res.aer1.id_verdict}`);
    L.push(`Provenance class: ${res.aer1.provenance_class ?? '(none)'}; schema ${res.aer1.schema_version ?? '(none)'}`);
    L.push(`Anchors: present=${res.aer1.anchors.present} evaluated=${res.aer1.anchors.evaluated} outcome=${res.aer1.anchors.outcome}`);
    for (const x of res.aer1.reasons) L.push(`  reason: ${x}`);
    if (res.proven.length) {
      L.push('What was proven:');
      for (const p of res.proven) L.push(`  - ${p}`);
    }
    L.push('What was not proven:');
    for (const n of res.not_proven) L.push(`  - ${n.what} (${n.why})`);
    L.push('Not implemented in this reading (reported, never passed):');
    for (const n of res.not_implemented) L.push(`  - ${n}`);
  } else {
    L.push(`Result: ${res.verdict} - ${res.label}`);
    if (res.stub_label && res.label !== res.stub_label) L.push(`Stub: ${res.stub_label}`);
    for (const x of res.reasons) L.push(`  reason [${x.code}]: ${x.reason}`);
    L.push(`Claimed level: ${res.claimed_level ?? '(none)'}; level the evidence supports: ${res.supported_level}`);
    L.push('What was proven (as recorded; this verifier re-runs nothing):');
    if (!res.claims.length) L.push('  (no claims)');
    for (const c of res.claims) {
      L.push(`  ${c.index + 1}. ${c.claim} [${c.evidence_kind} -> supports ${c.supports}]`);
      for (const l of c.labels) L.push(`       label: ${l}`);
      for (const k of c.checks) L.push(`       ${k}`);
    }
    L.push('Under these assumptions:');
    if (res.assumptions) {
      for (const k of ASSUMPTION_KEYS) {
        const v = res.assumptions[k];
        if (v === undefined) continue;
        L.push(`  ${k}: ${v === 'unknown' ? 'unknown' : v.length ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ') : '(none)'}`);
      }
    } else L.push('  (missing)');
    L.push('What was not proven:');
    if (!res.not_proven) L.push('  (missing)');
    else if (res.not_proven.items === 'unknown') L.push('  unknown (the issuer says so)');
    else if (!res.not_proven.items.length) L.push(`  nothing listed; issuer states: "${res.not_proven.empty_statement}"`);
    else for (const n of res.not_proven.items) L.push(`  - ${n.what}${n.status ? ` [${n.status}]` : ''}${n.why ? ` (${n.why})` : ''}`);
    if (res.scope_label) L.push(`Scope: ${res.scope_label}${res.scope_label === 'local-only' || res.scope_label === SCOPE_LABELS.local_unsigned_stub ? ' (must not leave the machine it was issued on)' : ''}`);
    else L.push(`Scope: ${res.scope ?? '(missing)'} (not verified)`);
    L.push(`Integrity: hash ${res.integrity.hash}; signature ${res.integrity.signature}${res.integrity.signer ? ` (${res.integrity.signer})` : ''}${res.integrity.signature === 'absent' ? ' (origin is self-asserted)' : ''}`);
    for (const l of res.links) L.push(`Link: ${l.rel} ${l.receipt_hash} (${l.note})`);
  }
  for (const n of res.notices || []) L.push(`Notice: ${n}`);
  return L.join('\n');
}

// ---------------------------------------------------------------- CLI

export function runCli(argv) {
  const args = [...argv];
  const opt = { json: false, aer1: false, with: null, trust: null, expectId: null, resolved: null };
  let file = null;
  while (args.length) {
    const a = args.shift();
    if (a === '--json') opt.json = true;
    else if (a === '--aer1') opt.aer1 = true;
    else if (a === '--with') opt.with = args.shift();
    else if (a === '--trust') opt.trust = args.shift();
    else if (a === '--expect-id') opt.expectId = args.shift();
    else if (a === '--aer1-resolved') opt.resolved = args.shift();
    else if (a === '--help' || a === '-h') return { code: 2, text: 'usage: node verify.mjs [--aer1] [--json] [--with dir] [--trust keys.json] [--expect-id id] [--aer1-resolved file] <receipt.json>' };
    else if (a.startsWith('--')) return { code: 2, text: `unknown option ${a}` };
    else file = a;
  }
  if (!file) return { code: 2, text: 'usage: node verify.mjs [--aer1] [--json] <receipt.json>' };
  let text;
  try {
    text = readFileSync(resolve(file), 'utf8');
  } catch (e) {
    return { code: 2, text: `cannot read ${file}: ${e.message}` };
  }
  let res;
  if (opt.aer1) {
    let resolved = null;
    if (opt.resolved) resolved = JSON.parse(readFileSync(resolve(opt.resolved), 'utf8'));
    res = verifyAer1Text(text, { expectId: opt.expectId, resolved });
  } else {
    const trust = opt.trust ? JSON.parse(readFileSync(resolve(opt.trust), 'utf8')) : [];
    res = verifyReceiptText(text, { files: indexDir(opt.with), trust });
  }
  res.file = file;
  // Exit 0 only for VALID. Every stub verdict is not VALID, so it exits 1 like any other failure.
  return { code: res.verdict === 'VALID' ? 0 : 1, text: opt.json ? JSON.stringify(res, null, 2) : render(res, file), res };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { code, text } = runCli(process.argv.slice(2));
  (code === 2 ? process.stderr : process.stdout).write(text + '\n');
  process.exit(code);
}
