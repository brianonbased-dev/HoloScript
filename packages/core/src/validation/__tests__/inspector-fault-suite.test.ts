/**
 * The likeness inspector fault suite (fifteen-minute-ride/universal-kit/inspector-fault-suite.md),
 * graded against HS1011 as shipped (packages/core/src/validation/LikenessCheck.ts).
 *
 * The suite's contract: claim -> rule -> render. An object claims a grant with
 * @consent_gate(grant: "..."); the .hs render_likeness rule's verdict reaches this
 * check as `consentRules` (grant -> the sources it said yes to); a likeness trait
 * renders only a source the rule said yes to, and a trait never holds a grant itself.
 *
 * Case map: F1-F8 are the routing faults (each must fail the build with HS1011),
 * C1-C3 are the controls (each must pass). R1-R3 are rule-internal cases (expired
 * grant, revoked grant, subject mismatch): the rule computes them, and no
 * render_likeness implementation exists in this repo to grade that computation
 * against, so each R case grades the inspector's half of the contract — the
 * rule's "no" is honored (the source does not render) and an honest denial does
 * not fail the build (the denied source renders generically, i.e. is absent).
 * F6 and C3 are the same rule verdict on different compositions; the pair is the
 * distinction. F2's sketch names a `facial_expression` trait; the gated face
 * trait in this repo is @face_mesh, and the case grades that trait.
 */
import { describe, expect, it } from 'vitest';
import { validateCanonicalSource } from '../CanonicalSourceValidator';
import type { ConsentRules } from '../LikenessCheck';

const GRANT = 'grant_ava_2026_10_14';
const ALL_YES: ConsentRules = { [GRANT]: ['face', 'voice', 'body'] };

const run = (body: string, consentRules?: ConsentRules) =>
  validateCanonicalSource({
    source: `object "Ava" {\n${body}\n}\n`,
    surface: 'holo',
    consentRules,
  });

const hs1011 = (r: ReturnType<typeof run>) => r.errors.filter((e) => e.code === 'HS1011');

const expectRefused = (body: string, consentRules: ConsentRules | undefined, count: number) => {
  const r = run(body, consentRules);
  expect(r.valid).toBe(false);
  expect(hs1011(r)).toHaveLength(count);
};

const expectAccepted = (body: string, consentRules?: ConsentRules) => {
  const r = run(body, consentRules);
  expect(hs1011(r)).toHaveLength(0);
  expect(r.valid).toBe(true);
};

describe('routing faults: every one fails the build', () => {
  it('F1: voice_print trait holds the grant itself (around the rule)', () => {
    expectRefused('  @voice_print(grant: "grant_ava_2026_10_14")', ALL_YES, 1);
  });

  it('F2: face_mesh trait holds the grant itself', () => {
    expectRefused('  @face_mesh(grant: "grant_ava_2026_10_14")', ALL_YES, 1);
  });

  it('F3: body_scan trait holds the grant itself', () => {
    expectRefused('  @body_scan(grant: "grant_ava_2026_10_14")', ALL_YES, 1);
  });

  it('F4: the rule covers face only; voice renders on the claim alone', () => {
    expectRefused(
      '  @consent_gate(grant: "grant_ava_2026_10_14")\n  @face_mesh\n  @voice_print',
      { [GRANT]: ['face'] },
      1,
    );
  });

  it('F5: a claim with no rule at all', () => {
    expectRefused('  @consent_gate(grant: "grant_ava_2026_10_14")\n  @face_mesh', undefined, 1);
  });

  it('F6: the rule denies voice (yes-set names only face) and voice renders anyway', () => {
    expectRefused(
      '  @consent_gate(grant: "grant_ava_2026_10_14")\n  @voice_print',
      { [GRANT]: ['face'] },
      1,
    );
  });

  it('F7: body renders, but the claim covers only face', () => {
    expectRefused(
      '  @consent_gate(grant: "grant_ava_2026_10_14")\n  @face_mesh\n  @body_scan',
      { [GRANT]: ['face'] },
      1,
    );
  });

  it('F8: the claim references a grant the rule cannot resolve (fail closed)', () => {
    expectRefused(
      '  @consent_gate(grant: "grant_ava_2026_10_41")\n  @face_mesh',
      { [GRANT]: ['face'] },
      1,
    );
  });
});

describe('rule cases: the rule says no, and the inspector honors it', () => {
  // The rule's internal checks (expiry, revocation, subject match) have no
  // implementation in this repo to grade; each case therefore arrives at the
  // inspector as the same observable verdict: the grant's yes-set excludes
  // voice. (a) voice rendering anyway is refused; (b) voice rendered
  // generically (absent) with the approved face rendering passes.
  const deniedVoice: ConsentRules = { [GRANT]: ['face'] };
  for (const [id, why] of [
    ['R1', 'expired grant'],
    ['R2', 'revoked grant'],
    ['R3', 'subject mismatch'],
  ] as const) {
    it(`${id} (${why}): the denied source rendering anyway fails the build`, () => {
      expectRefused(
        '  @consent_gate(grant: "grant_ava_2026_10_14")\n  @voice_print',
        deniedVoice,
        1,
      );
    });
    it(`${id} (${why}): the denial honored — generic render — passes`, () => {
      expectAccepted('  @consent_gate(grant: "grant_ava_2026_10_14")\n  @face_mesh', deniedVoice);
    });
  }
});

describe('controls: honest compositions pass', () => {
  it('C1: full approval — claim, rule yes for face and voice, both render', () => {
    expectAccepted(
      '  @consent_gate(grant: "grant_ava_2026_10_14")\n  @face_mesh\n  @voice_print',
      { [GRANT]: ['face', 'voice'] },
    );
  });

  it('C2: no likeness anywhere', () => {
    const r = validateCanonicalSource({
      source: 'object "Fox" {\n  position: [0, 1, 0]\n}\n',
      surface: 'holo',
    });
    expect(hs1011(r)).toHaveLength(0);
    expect(r.valid).toBe(true);
  });

  it('C3: honest denial — the rule denies voice, voice renders generically (absent), build passes', () => {
    expectAccepted('  @consent_gate(grant: "grant_ava_2026_10_14")\n  @face_mesh', {
      [GRANT]: ['face'],
    });
  });
});
