/**
 * HS1014, impossible values, and the opt-in refusal of unknown traits on parseHolo.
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
import {
  checkImpossibleValues,
  IMPOSSIBLE_VALUE_CODE,
  PHYSICAL_BOUNDS,
} from '../ImpossibleValueCheck';
import { ConfabulationValidator } from '../../compiler/identity/ConfabulationValidator';

const codes = (list: { code?: string }[]) => list.map((d) => d.code);
const hs1014 = (list: { code?: string }[]) => list.filter((d) => d.code === 'HS1014');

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
  it('parseHolo refuses @physics(mass: -5) with HS1014 at "mass"', () => {
    const r = parseHolo(NEG_MASS_TRAIT);
    expect(r.success).toBe(false);
    const e = hs1014(r.errors);
    expect(e).toHaveLength(1);
    expect(e[0].message).toMatch(/mass.*-5.*minimum is 0/);
    expect(e[0].loc).toEqual({ line: 4, column: 14 });
  });

  it('the canonical validator (CLI validate, MCP validate_holoscript, LSP) refuses it too', () => {
    const v = validateCanonicalSource({ source: NEG_MASS_TRAIT, surface: 'holo' });
    expect(v.valid).toBe(false);
    expect(hs1014(v.errors).map((d) => [d.line, d.column])).toEqual([[4, 14]]);
  });
});

describe('fault (c): both inside a scene block', () => {
  it('reports the typo and refuses the mass', () => {
    const r = parseHolo(BOTH_IN_SCENE);
    expect(r.success).toBe(false);
    expect(codes(r.warnings)).toContain('HS1006');
    expect(hs1014(r.errors).map((d) => d.loc)).toEqual([{ line: 5, column: 16 }]);
    const v = validateCanonicalSource({ source: BOTH_IN_SCENE, surface: 'holo' });
    expect(v.valid).toBe(false);
    expect(codes(v.warnings)).toContain('HS1006');
    expect(hs1014(v.errors)).toHaveLength(1);
  });
});

describe('fault (d): a plain "mass: -5 kg" property', () => {
  it('parseHolo refuses it with HS1014 at "mass"', () => {
    const r = parseHolo(PLAIN_MASS);
    expect(r.success).toBe(false);
    expect(hs1014(r.errors).map((d) => d.loc)).toEqual([{ line: 3, column: 5 }]);
  });

  it('the canonical validator refuses it too', () => {
    const v = validateCanonicalSource({ source: PLAIN_MASS, surface: 'holo' });
    expect(v.valid).toBe(false);
    expect(hs1014(v.errors)).toHaveLength(1);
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
    expect(hs1014(r.errors).map((d) => d.loc)).toEqual([{ line: 8, column: 5 }]);
  });
});

describe('.hsplus through the canonical validator', () => {
  it('refuses @physics(mass: -5) and keeps mass: 1', () => {
    const bad = 'object Cube {\n  @physics(mass: -5)\n}\n';
    const v = validateCanonicalSource({ source: bad, surface: 'hsplus' });
    expect(v.valid).toBe(false);
    expect(hs1014(v.errors).map((d) => [d.line, d.column])).toEqual([[2, 12]]);
    const good = validateCanonicalSource({ source: bad.replace('-5', '1'), surface: 'hsplus' });
    expect(hs1014(good.errors)).toEqual([]);
  });
});

it('a mass with its unit is refused for the unit, at its own line', () => {
  const v = validateCanonicalSource({ source: PLAIN_MASS.replace('-5', '5'), surface: 'holo' });
  expect(v.valid).toBe(false);
  expect(v.errors.map(({ message, line }) => [message, line])).toEqual([
    ['"5 kg" is not a number: "kg" would be lost', 3],
  ]);
});

describe('clean controls stay clean', () => {
  const ok = [
    ['the clean cube', CLEAN],
    ['mass 0 (a static body)', CLEAN.replace('mass: 1', 'mass: 0')],
    ['a fractional mass', CLEAN.replace('mass: 1', 'mass: 2.5')],
    ['a plain positive mass', PLAIN_MASS.replace('-5 kg', '5')],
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
      expect(hs1014(r.errors)).toEqual([]);
      expect(r.success).toBe(true);
      expect(checkImpossibleValues(r.ast)).toEqual([]);
    });
  }

  it('the code is stable', () => {
    expect(IMPOSSIBLE_VALUE_CODE).toBe('HS1014');
  });

  it('other out-of-range trait values use the same check (opacity > 1)', () => {
    const r = parseHolo(CLEAN.replace('@grabbable', '@transparent(opacity: 1.5)'));
    expect(r.success).toBe(false);
    expect(hs1014(r.errors)[0].message).toMatch(/opacity.*1\.5.*maximum is 1/);
  });
});

/** Ranges that only say what is usual: speeds, scales, thresholds and game values. */
const USUAL_ONLY = [
  'animated.speed',
  'breakable.break_velocity',
  'character.speed',
  'day_night.start_time',
  'destructible.health',
  'grabbable.haptic_on_grab',
  'hoverable.scale_on_hover',
  'particle_system.speed',
  'rotatable.speed',
  'scalable.max_scale',
  'scalable.min_scale',
  'scale.x',
  'scale.y',
  'scale.z',
  'throwable.max_velocity',
  'throwable.velocity_multiplier',
  'voice_activated.threshold',
  'weather.intensity',
];

describe('unusual is not impossible: these exist in reality, so the scene opens with a warning', () => {
  const unusual = [
    ['an animation played backwards', '@animated(animation: "rotate", speed: -0.4)', 'speed'],
    ['a thing turning the other way', '@rotatable(speed: -2)', 'speed'],
    ['particles drawn inwards', '@particle_system(speed: -1)', 'speed'],
    ['rubber on dry concrete', '@physics(mass: 1, friction: 1.15)', 'friction'],
    ['a body moving through treacle', '@physics(mass: 1, linear_damping: 4)', 'linear_damping'],
    ['a mirrored object', '@scale(x: -1)', 'x'],
    ['an update every two seconds', '@networked(syncRate: 0.5)', 'syncRate'],
    ['a microphone threshold in decibels', '@voice_activated(threshold: -40)', 'threshold'],
    ['a sound turned up past its recording', '@spatial_audio(volume: 1.5)', 'volume'],
  ] as const;
  for (const [name, trait, property] of unusual) {
    it(name, () => {
      const src = CLEAN.replace('@grabbable\n    @physics(mass: 1)', trait);
      expect(src).toContain(trait);
      const r = parseHolo(src);
      expect(hs1014(r.errors)).toEqual([]);
      expect(r.success).toBe(true);
      const w = hs1014(r.warnings);
      expect(w).toHaveLength(1);
      expect(w[0].message).toContain(`"${property}"`);
      expect(w[0].loc?.line).toBe(3);
      const v = validateCanonicalSource({ source: src, surface: 'holo' });
      expect(v.valid).toBe(true);
      expect(hs1014(v.errors)).toEqual([]);
      expect(hs1014(v.warnings)).toHaveLength(1);
    });
  }

  it('.hsplus: a backwards animation is a warning there too', () => {
    const source = 'object Cube {\n  @animated(speed: -0.4)\n}\n';
    const v = validateCanonicalSource({ source, surface: 'hsplus' });
    expect(hs1014(v.errors)).toEqual([]);
    expect(hs1014(v.warnings)).toHaveLength(1);
  });
});

describe('impossible stays refused, one case for each kind of bound', () => {
  const impossible = [
    ['a weight below zero', '@rigid(mass: -1)'],
    ['friction below zero', '@physics(friction: -0.1)'],
    ['a bounce that adds energy', '@physics(restitution: 1.2)'],
    ['less than no opacity', '@transparent(opacity: -0.1)'],
    ['more than fully rough', '@material(roughness: 2)'],
    ['a length below zero', '@portal(size: -1)'],
    ['a time below zero', '@haptic(duration: -1)'],
    ['a count below zero', '@particle_system(count: -5)'],
    ['a volume below zero', '@sound(volume: -0.2)'],
    ['light below zero', '@glowing(intensity: -1)'],
  ] as const;
  for (const [name, trait] of impossible) {
    it(name, () => {
      const src = CLEAN.replace('@grabbable\n    @physics(mass: 1)', trait);
      const r = parseHolo(src);
      expect(r.success).toBe(false);
      expect(hs1014(r.errors)).toHaveLength(1);
      expect(hs1014(r.warnings)).toEqual([]);
    });
  }

  // Both lists are written out, so dropping a bound or adding a schema range needs a decision here.
  it('every range in the schemas is judged: a bound, or usual-only', () => {
    const registry = (
      new ConfabulationValidator() as unknown as {
        schemaRegistry: Map<string, { properties: { name: string; min?: number; max?: number }[] }>;
      }
    ).schemaRegistry;
    const ranged = [...registry].flatMap(([trait, schema]) =>
      schema.properties
        .filter((p) => p.min !== undefined || p.max !== undefined)
        .map((p) => `${trait}.${p.name}`)
    );
    const bounds = Object.entries(PHYSICAL_BOUNDS).flatMap(([trait, props]) =>
      Object.keys(props).map((p) => `${trait}.${p}`)
    );
    expect(bounds.filter((b) => !ranged.includes(b))).toEqual([]);
    expect(ranged.filter((r) => !bounds.includes(r)).sort()).toEqual(USUAL_ONLY);
  });
});

describe('what is only so or not so', () => {
  const hot = (words: string, wrap = (thing: string) => thing) =>
    `composition "T" {\n${wrap(`object "Stove" {\n  geometry: "box"\n  ${words}\n}`)}\n}`;
  const said = (text: string) => {
    const read = parseHolo(text);
    expect(hs1014(read.errors)).toEqual([]);
    return hs1014(read.warnings) as {
      message: string;
      suggestion?: string;
      loc?: { line: number; column: number };
    }[];
  };

  it('stays_at: 400 is named where it stands, with what to write, and the scene still opens', () => {
    const [one, ...more] = said(hot('stays_at: 400'));
    expect(more).toEqual([]);
    expect(one.message).toBe(
      'Property "stays_at" has value 400 but takes only true or false, so it does nothing (HS1014).'
    );
    expect(one.suggestion).toBe('Write temperature: 400 and stays_at: true.');
    expect(one.loc).toEqual({ line: 4, column: 3 });
    expect(parseHolo(hot('stays_at: 400')).success).toBe(true);
  });
  it.each([
    ['0.5', 'is in percent, so that is almost no damp at all', 'Write humidity: 50 if you mean 50 percent.'],
    ['120', 'is from 0 to 100', 'Write humidity: 100.'],
    ['-5', 'is from 0 to 100', 'Write humidity: 0.'],
  ])('so is humidity: %s of an environment', (value, odd, hint) => {
    const air = (words: string) =>
      said(`composition "S" {\n  environment {\n    skybox: "day"\n    ${words}\n  }\n}`);
    const [one, ...more] = air(`humidity: ${value}`);
    expect(more).toEqual([]);
    expect(one.message).toBe(`Property "humidity" has value ${value} but ${odd} (HS1014).`);
    expect(one.suggestion).toBe(hint);
    expect(one.loc).toEqual({ line: 4, column: 5 });
  });
  it.each(['0', '1', '40', '100'])('and humidity: %s is not', (value) => {
    expect(said(`composition "S" { environment { humidity: ${value} } }`)).toEqual([]);
  });
  it.each([
    ['0.3', 'is in percent, so that is almost no damp at all', 'Write wet: 30 if you mean 30 percent.'],
    ['300', 'is from 0 to 100', 'Write wet: 100.'],
    ['-5', 'is from 0 to 100', 'Write wet: 0.'],
  ])('so is wet: %s of a thing', (value, odd, hint) => {
    const [one, ...more] = said(`composition "S" { object "B" { material: "wood" wet: ${value} } }`);
    expect(more).toEqual([]);
    expect(one.message).toBe(`Property "wet" has value ${value} but ${odd} (HS1014).`);
    expect(one.suggestion).toBe(hint);
  });
  it.each(['true', 'false', '0', '30', '100'])('and wet: %s is not', (value) => {
    expect(said(`composition "S" { object "B" { material: "wood" wet: ${value} } }`)).toEqual([]);
  });
  it('nor wet: 0.5 of a sound, which is its share of echo', () => {
    expect(said('composition "S" { object "Hall" { reverb_time: 2 wet: 0.5 } }')).toEqual([]);
  });
  it('nor one of a sensor, which may count as it likes', () => {
    expect(said(hot('humidity: 0.5'))).toEqual([]);
  });
  it.each(['stays_at: "yes"', 'stays_at: 0', 'stays_at: "true"', 'stays_at: [1]'])(
    'so is %s',
    (words) => {
      expect(said(hot(words))).toHaveLength(1);
    }
  );
  it.each([
    'stays_at: true',
    'stays_at: false',
    'temperature: 400',
    'temperature: 400 stays_at: true',
  ])('and %s is not', (words) => {
    expect(said(hot(words))).toEqual([]);
  });
  it.each([
    ['a template', (thing: string) => `template "Hob" {\n${thing}\n}`],
    ['another object', (thing: string) => `object "Kitchen" {\n${thing}\n}`],
    ['a scene block', (thing: string) => `scene "s" {\n${thing}\n}`],
  ])('it is found inside %s', (_where, wrap) => {
    expect(said(hot('stays_at: 400', wrap))).toHaveLength(1);
  });
  it.each(['holo', 'hsplus'] as const)(
    'the canonical validator says the same once, as a warning, in .%s',
    (surface) => {
      const { valid, warnings } = validateCanonicalSource({
        source: hot('stays_at: 400'),
        surface,
      });
      expect(valid).toBe(true);
      expect(
        (hs1014(warnings) as { line?: number; column?: number }[]).map(({ line, column }) => [
          line,
          column,
        ])
      ).toEqual([[4, 3]]);
      expect(
        hs1014(validateCanonicalSource({ source: hot('stays_at: true'), surface }).warnings)
      ).toEqual([]);
    }
  );
  it('what is worked out later is left alone', () => {
    expect(
      hs1014(
        validateCanonicalSource({ source: hot('stays_at: props.hot'), surface: 'hsplus' }).warnings
      )
    ).toEqual([]);
    expect(said(hot('stays_at: ${isHot}'))).toEqual([]);
  });
});
