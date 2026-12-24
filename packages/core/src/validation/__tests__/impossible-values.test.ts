/**
 * HS1012, impossible values, and the opt-in refusal of unknown traits on parseHolo.
 *
 * Planted from the Gemini research handoff (Handoff Brief Task 1, Verification Specs Step 1, and
 * the Engine doc's drop-ball-v1 test scene): a misspelled trait and a mass of -5 used to read as a
 * clean scene. The unknown trait was already reported (HS1006, a warning by the 2026-10-07 ruling
 * in strict/ERROR_CONTRACT.md, which this keeps); nothing anywhere refused the negative mass.
 * Each case below was run against main before the check existed and failed there.
 */
import { describe, it, expect } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { validateCanonicalSource } from '../CanonicalSourceValidator';
import { checkImpossibleValues, IMPOSSIBLE_VALUE_CODE } from '../ImpossibleValueCheck';

const codes = (list: { code?: string }[]) => list.map((d) => d.code);
const hs1012 = (list: { code?: string }[]) => list.filter((d) => d.code === 'HS1012');

const CLEAN = `composition "T" {
  object "cube" {
    @grabbable
    @physics(mass: 1)
    geometry: "box"
  }
}`;

const TYPO = `composition "T" {
  object "cube" {
    @grabbbable
    @physics(mass: 1)
    geometry: "box"
  }
}`;

const NEG_MASS_TRAIT = `composition "T" {
  object "cube" {
    @grabbable
    @physics(mass: -5)
    geometry: "box"
  }
}`;

const BOTH_IN_SCENE = `composition "T" {
  scene "s" {
    object "cube" {
      @grabbbable
      @physics(mass: -5)
    }
  }
}`;

const PLAIN_MASS = `composition "T" {
  object "ball" {
    mass: -5 kg
  }
}`;

// Gemini's drop-ball-v1 seed, verbatim in shape: a top-level scene, @static, a typo, a plain mass.
const GEMINI_SEED = `scene "drop-ball-v1" {
  object "table" {
    @static
    position: [0, 0, 0]
  }
  object "ball" {
    @grabbbable
    mass: -5 kg
  }
}`;

describe('fault (a): a misspelled trait', () => {
  it('is reported as HS1006 at its @ and the scene still opens (warning by default)', () => {
    const r = parseHolo(TYPO);
    expect(r.success).toBe(true);
    const w = r.warnings.filter((x) => x.code === 'HS1006');
    expect(w.map((x) => [x.message.includes('@grabbbable'), x.loc?.line, x.loc?.column])).toEqual([
      [true, 3, 5],
    ]);
  });

  it('is refused when the caller asks: parseHolo(src, { unknownTraits: "error" })', () => {
    const r = parseHolo(TYPO, { unknownTraits: 'error' });
    expect(r.success).toBe(false);
    expect(codes(r.errors)).toEqual(['HS1006']);
    expect(r.errors[0].loc).toEqual({ line: 3, column: 5 });
    expect(r.warnings.filter((x) => x.code === 'HS1006')).toEqual([]);
  });

  it('a known trait is not refused under unknownTraits: "error"', () => {
    const r = parseHolo(CLEAN, { unknownTraits: 'error' });
    expect(r.success).toBe(true);
    expect(r.errors).toEqual([]);
  });
});

describe('fault (b): a negative mass in a trait', () => {
  it('parseHolo refuses @physics(mass: -5) with HS1012 at "mass"', () => {
    const r = parseHolo(NEG_MASS_TRAIT);
    expect(r.success).toBe(false);
    const e = hs1012(r.errors);
    expect(e).toHaveLength(1);
    expect(e[0].message).toMatch(/mass.*-5.*minimum is 0/);
    expect(e[0].loc).toEqual({ line: 4, column: 14 });
  });

  it('the canonical validator (CLI validate, MCP validate_holoscript, LSP) refuses it too', () => {
    const v = validateCanonicalSource({ source: NEG_MASS_TRAIT, surface: 'holo' });
    expect(v.valid).toBe(false);
    expect(hs1012(v.errors).map((d) => [d.line, d.column])).toEqual([[4, 14]]);
  });
});

describe('fault (c): both inside a scene block', () => {
  it('reports the typo and refuses the mass', () => {
    const r = parseHolo(BOTH_IN_SCENE);
    expect(r.success).toBe(false);
    expect(codes(r.warnings)).toContain('HS1006');
    expect(hs1012(r.errors).map((d) => d.loc)).toEqual([{ line: 5, column: 16 }]);
    const v = validateCanonicalSource({ source: BOTH_IN_SCENE, surface: 'holo' });
    expect(v.valid).toBe(false);
    expect(codes(v.warnings)).toContain('HS1006');
    expect(hs1012(v.errors)).toHaveLength(1);
  });
});

describe('fault (d): a plain "mass: -5 kg" property', () => {
  it('parseHolo refuses it with HS1012 at "mass"', () => {
    const r = parseHolo(PLAIN_MASS);
    expect(r.success).toBe(false);
    expect(hs1012(r.errors).map((d) => d.loc)).toEqual([{ line: 3, column: 5 }]);
  });

  it('the canonical validator refuses it too', () => {
    const v = validateCanonicalSource({ source: PLAIN_MASS, surface: 'holo' });
    expect(v.valid).toBe(false);
    expect(hs1012(v.errors)).toHaveLength(1);
  });
});

describe("fault (e): Gemini's drop-ball-v1 seed", () => {
  it('@static is a known trait; the typo is HS1006; the mass is refused', () => {
    const r = parseHolo(GEMINI_SEED);
    expect(r.warnings.filter((x) => /@static/.test(x.message))).toEqual([]);
    expect(r.warnings.filter((x) => x.code === 'HS1006').map((x) => x.loc)).toEqual([
      { line: 7, column: 5 },
    ]);
    expect(r.success).toBe(false);
    expect(hs1012(r.errors).map((d) => d.loc)).toEqual([{ line: 8, column: 5 }]);
  });
});

describe('.hsplus through the canonical validator', () => {
  it('refuses @physics(mass: -5) and keeps mass: 1', () => {
    const bad = 'object Cube {\n  @physics(mass: -5)\n}\n';
    const v = validateCanonicalSource({ source: bad, surface: 'hsplus' });
    expect(v.valid).toBe(false);
    expect(hs1012(v.errors).map((d) => [d.line, d.column])).toEqual([[2, 12]]);
    const good = validateCanonicalSource({ source: bad.replace('-5', '1'), surface: 'hsplus' });
    expect(hs1012(good.errors)).toEqual([]);
  });
});

describe('clean controls stay clean', () => {
  const ok = [
    ['the clean cube', CLEAN],
    ['mass 0 (a static body)', CLEAN.replace('mass: 1', 'mass: 0')],
    ['a fractional mass', CLEAN.replace('mass: 1', 'mass: 2.5')],
    ['a plain positive mass', PLAIN_MASS.replace('-5', '5')],
    ['a mass given as a name, not a number', CLEAN.replace('mass: 1', 'mass: "heavy"')],
    [
      'negative numbers where the schema allows them',
      CLEAN.replace('@grabbable', '@gravity(strength: -9.81)'),
    ],
    ['a negative position', CLEAN.replace('geometry: "box"', 'position: [0, -5, 0]')],
  ] as const;
  for (const [name, src] of ok) {
    it(name, () => {
      const r = parseHolo(src);
      expect(hs1012(r.errors)).toEqual([]);
      expect(r.success).toBe(true);
      expect(checkImpossibleValues(r.ast)).toEqual([]);
    });
  }

  it('the code is stable', () => {
    expect(IMPOSSIBLE_VALUE_CODE).toBe('HS1012');
  });

  it('other out-of-range trait values use the same check (opacity > 1)', () => {
    const r = parseHolo(CLEAN.replace('@grabbable', '@transparent(opacity: 1.5)'));
    expect(r.success).toBe(false);
    expect(hs1012(r.errors)[0].message).toMatch(/opacity.*1\.5.*maximum is 1/);
  });
});
