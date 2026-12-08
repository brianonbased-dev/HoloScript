#!/usr/bin/env python3
"""Independent cross-check of the HoloScript vector hashes (Python stdlib only).

Recomputes integrity.hash for every vector in tools/receipt-verify/vectors/holoscript/ with a
canonicalizer written separately from tools/receipt-verify/verify.mjs:
  - member names sorted by UTF-16 code units (RFC 8785),
  - no whitespace, ensure_ascii=False (JSON.stringify-style escaping),
  - numbers MUST be integers in +/-(2^53 - 1); floats are refused
    (decimals belong in strings, SPEC 8).
It does not check Ed25519 (no stdlib implementation); tools/receipt-verify/verify.mjs does that.

  python3 tools/receipt-verify/vectors/tools/check-hashes.py     (from repo root; exit 0 only if every outcome is as expected)
"""
import hashlib, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DIR = os.path.join(HERE, '..', 'holoscript')
SAFE = 2**53 - 1
# Vectors whose stored hash is expected NOT to match (changed after sealing),
# or that cannot be canonicalized (raw float / unsafe integer).
EXPECT = {
    'tampered-hash': 'mismatch',
    'bad-signature': 'match',
    'scope-flipped-after-sealing': 'mismatch',
    'non-integer-number': 'refused',
    'unsafe-integer': 'refused',
    'duplicate-member': 'skipped',
}

class Refuse(Exception):
    pass

def canon(v):
    if v is None: return 'null'
    if v is True: return 'true'
    if v is False: return 'false'
    if isinstance(v, float): raise Refuse(f'number {v!r} is not an integer (decimals as strings)')
    if isinstance(v, int):
        if abs(v) > SAFE: raise Refuse(f'integer {v} outside the safe range')
        return str(v)
    if isinstance(v, str): return json.dumps(v, ensure_ascii=False)
    if isinstance(v, list): return '[' + ','.join(canon(x) for x in v) + ']'
    if isinstance(v, dict):
        keys = sorted(v, key=lambda k: k.encode('utf-16-be'))
        return '{' + ','.join(json.dumps(k, ensure_ascii=False) + ':' + canon(v[k]) for k in keys) + '}'
    raise Refuse(f'unsupported {type(v)}')

def main():
    m = json.load(open(os.path.join(DIR, 'manifest.json'), encoding='utf-8'))
    bad = 0
    counts = {}
    for vec in m['vectors']:
        name = vec['name']
        text = open(os.path.join(DIR, vec['file']), encoding='utf-8').read()
        if name == 'duplicate-member':
            outcome = 'skipped'
        else:
            r = json.loads(text)
            body = {k: x for k, x in r.items() if k != 'integrity'}
            try:
                got = 'sha256:' + hashlib.sha256(canon(body).encode('utf-8')).hexdigest()
                outcome = 'match' if got == r['integrity']['hash'] else 'mismatch'
            except Refuse:
                outcome = 'refused'
        want = EXPECT.get(name, 'match')
        ok = outcome == want
        bad += not ok
        counts[outcome] = counts.get(outcome, 0) + 1
        print(f"{'ok  ' if ok else 'FAIL'} {name}: {outcome}{'' if ok else f' (want {want})'}")
    print(f"\n{len(m['vectors'])} vectors: " + ', '.join(f'{k} {v}' for k, v in sorted(counts.items())) + f'; {bad} unexpected')
    return 1 if bad else 0

sys.exit(main())
