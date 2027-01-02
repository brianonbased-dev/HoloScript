#!/usr/bin/env python3
"""Builds vectors/aer1/manifest.json and the HAND-BUILT (ours) AER-1 vectors.

Published vectors: copied byte-for-byte from the AER-1 conformance corpus kit
v1.6.1 (https://zambo.dev/aer1/corpus/v1.6.1/), MIT License, Copyright (c) 2026
Brennan Zambo (see aer1/published/LICENSE). Their expected verdicts come from
the corpus itself: files under valid/ MUST pass, files under invalid/ MUST NOT.

Ours: built here in Python (stdlib only) so their digests come from an
implementation independent of tools/receipt-verify/verify.mjs. Clearly labelled "ours".
"""
import base64, hashlib, json, os, glob

HERE = os.path.dirname(os.path.abspath(__file__))
A = os.path.join(HERE, '..', 'aer1')
PUB = os.path.join(A, 'published')
OURS = os.path.join(A, 'ours')
os.makedirs(OURS, exist_ok=True)
LABEL = 'integrity only, outcome unproven'

def sha(b): return 'sha256:' + hashlib.sha256(b).hexdigest()
def canon(v): return json.dumps(v, sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode()
def meta_hash(r):
    block = {k: r[k] for k in ['created_at', 'id', 'output_hash', 'provenance_class', 'receipt_schema_version']}
    block['tool'] = {k: r['tool'][k] for k in ['name', 'scope', 'version']}
    return sha(canon(block))

vectors = []
idx = json.load(open(os.path.join(PUB, 'corpus-index-v1.6.1.json')))
want = {f['path']: f['sha256'] for f in idx['files']}

for kind in ['valid', 'invalid']:
    for p in sorted(glob.glob(os.path.join(PUB, kind, '*.json'))):
        rel = os.path.relpath(p, A)
        corpus_path = 'base/test-vectors/' + kind + '/' + os.path.basename(p)
        got = hashlib.sha256(open(p, 'rb').read()).hexdigest()
        assert got == want[corpus_path], f'{corpus_path} differs from the published corpus'
        r = json.loads(open(p, encoding='utf-8').read())
        name = 'aer1-pub-' + kind + '-' + os.path.basename(p)[:-5]
        if kind == 'valid':
            legacy = str(r.get('receipt_schema_version')) in ('0.2', '0.3')
            exp = {'verdict': 'VALID', 'label': LABEL, 'claimed_level': 'integrity-only',
                   'aer1.structural': 'pass (legacy notice)' if legacy else 'pass',
                   'aer1.id_verdict': 'unverified'}
        else:
            exp = {'verdict_in': ['INVALID_AER1', 'REJECTED_AER1'], 'supported_level': 'nothing'}
            if os.path.basename(p) == 'hash-mismatch.json':
                exp['verdict'] = 'INVALID_AER1'          # Section 6 step 5: hash mismatch = "verification failed"
            if os.path.basename(p) == 'duplicate-member-name.json':
                exp['verdict'] = 'REJECTED_AER1'         # Section 6: "rejected: duplicate member name"
        vectors.append({'name': name, 'origin': 'published', 'corpus_path': corpus_path,
                        'corpus_sha256': want[corpus_path], 'file': rel, 'args': ['--aer1'], 'expect': exp})

# Our mapping expectations on two published receipts.
for v in vectors:
    if v['name'] == 'aer1-pub-valid-optional-members-18':
        v['expect']['not_proven_includes'] = ['anything stated in negative_record', 'anything stated in execution_context',
                                              'the readback outcome (mismatch flag)', 'that the recorded inputs were the ones executed']
    if v['name'] == 'aer1-pub-valid-receipt-02':
        v['expect']['aer1.anchors.outcome'] = 'not checked'
    if v['name'] == 'aer1-pub-valid-legacy-03':
        v['expect']['not_proven_includes'] = ['that id, tool name/version/scope, created_at and provenance_class belong to the output']

# id-binding suite (published).
ib = json.load(open(os.path.join(PUB, 'id-binding-vectors.json')))
for v in ib['vectors']:
    f = os.path.join(OURS, '..', 'published', 'id-binding', v['name'] + '.json')
    os.makedirs(os.path.dirname(f), exist_ok=True)
    open(f, 'w').write(json.dumps(v['receipt'], indent=2) + '\n')
    args = ['--aer1']
    if 'expected_id' in v: args += ['--expect-id', v['expected_id']]
    if 'resolved_record' in v:
        rf = f[:-5] + '.resolved.json'
        open(rf, 'w').write(json.dumps(v['resolved_record']) + '\n')
        args += ['--aer1-resolved', os.path.relpath(rf, A)]
    exp = {'aer1.id_verdict': v['expected_id_verdict']}
    if v['expected_verdict'] == 'pass': exp['verdict'] = 'VALID'
    else: exp['verdict_in'] = ['INVALID_AER1', 'REJECTED_AER1']
    vectors.append({'name': 'aer1-pub-id-' + v['name'], 'origin': 'published (extracted from id-binding-vectors.json)',
                    'file': os.path.relpath(f, A), 'args': args, 'expect': exp})

# ---- ours
def write(name, obj, exp, note, raw=None):
    f = os.path.join(OURS, name + '.json')
    open(f, 'w').write(raw if raw is not None else json.dumps(obj, indent=2) + '\n')
    vectors.append({'name': 'aer1-ours-' + name, 'origin': 'ours (hand-built, HoloScript)', 'note': note,
                    'file': os.path.relpath(f, A), 'args': ['--aer1'], 'expect': exp})

payload = {'inputs': {'entry': 'deploy finished'}, 'issuer_claims': {'provenance_class': 'LOGGED BY AGENT'},
           'outputs': 'report received', 'receipt_schema_version': '0.4', 'tool': 'journal_append'}
pb = canon(payload)
r = {'id': '5d1f6a3e-2b7c-4c1e-9a0b-3e8f7d6c5b4a', 'receipt_schema_version': '0.4', 'created_at': '2026-12-01T16:00:00.000Z',
     'tool': {'name': 'journal_append', 'version': '1.0.0', 'scope': 'public'}, 'provenance_class': 'LOGGED BY AGENT',
     'canonical_bytes': base64.b64encode(pb).decode(), 'output_hash': sha(pb), 'verification_status': 'verified'}
r['metadata_hash'] = meta_hash(r)
write('logged-by-agent-valid', r, {'verdict': 'VALID', 'label': LABEL, 'aer1.structural': 'pass',
      'not_proven_includes': ['that the action happened at all', 'who issued the receipt']},
      'Valid 0.4 LOGGED BY AGENT receipt: integrity passes, and the reading says the action itself is unproven.')

t = dict(r); t['created_at'] = '2026-12-01T17:00:00.000Z'
write('metadata-tampered-created-at', t, {'verdict': 'INVALID_AER1', 'aer1.structural': 'verification failed'},
      'created_at edited after issuance; metadata_hash (Section 3.1) catches it.')

t2 = dict(r); t2['tool'] = dict(r['tool'], version='9.9.9')
write('metadata-tampered-tool-version', t2, {'verdict': 'INVALID_AER1'}, 'tool.version edited after issuance.')

write('workflow-not-implemented', {'type': 'verifiable-workflow-receipt', 'version': '1', 'workflow_id': '7a1f6a3e-2b7c-4c1e-9a0b-3e8f7d6c5b4a',
      'receipt_id': '8b1f6a3e-2b7c-4c1e-9a0b-3e8f7d6c5b4a', 'steps': [], 'merkle_root': '0' * 64},
      {'verdict': 'REJECTED_AER1', 'aer1.structural': 'rejected: workflow receipts (Section 8) are not implemented by this verifier'},
      'Workflow receipts are out of scope for this reader: reported as rejected/not implemented, never as a pass.')

write('timeline-not-implemented', None, {'verdict': 'REJECTED_AER1'}, 'Job timelines (Section 7) are out of scope.', raw='[]\n')

manifest = {'suite': 'AER-1 read-mode vectors for verify.mjs --aer1',
            'published_source': {'corpus': 'AER-1 conformance corpus', 'kit_version': idx['kit_version'], 'draft': idx['draft'],
                                 'base_url': idx['base_url'], 'index_digest_algorithm': idx['digest_algorithm'],
                                 'license': 'MIT, Copyright (c) 2026 Brennan Zambo (published/LICENSE)',
                                 'subset': 'receipt-level files only: test-vectors/valid, test-vectors/invalid, id-binding-vectors.json, unicode-vectors.json'},
            'vectors': vectors}
open(os.path.join(A, 'manifest.json'), 'w').write(json.dumps(manifest, indent=2) + '\n')
print(len(vectors), 'aer1 vectors')
