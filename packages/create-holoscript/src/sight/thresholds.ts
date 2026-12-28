/**
 * How strict the sight check is, and where each number came from.
 *
 * The rule below was written before anything was measured. It was applied
 * once, to measurements of the correct hello-world starter only, and the
 * results were frozen here. The broken builds (sight.browser.test.ts) and the
 * other two starters were never used to choose a number; they are checked with
 * these values as they stand.
 */
export interface Thresholds {
  /** Largest hue difference (degrees) between what is drawn and the scene's colour. */
  hueTolDeg: number;
  /** Smallest colour strength drawn, as a share of the scene colour's strength. */
  satRatioMin: number;
  /** Smallest brightness change (0–255) a glow or a click must make where it is looked at. */
  changeMin: number;
  /** Smallest colour change (0–255 RGB distance) leaving an object out must make: below it, it is not seen. */
  presenceMin: number;
  /** Largest share of an object's surface points that may be drawn wrong or not at all. */
  missingMax: number;
  /** Fewest visible surface points needed to judge an object from its pixels. */
  minVisible: number;
  /** Colours less saturated than this (0–1) are judged by presence only, not by hue. */
  judgeMinSat: number;
  /** Colours darker than this (share of full brightness) are judged by presence only. */
  judgeMinValue: number;
  /** At rest: moved less than settleEps metres over settleWindowMs. */
  settleEps: number;
  settleWindowMs: number;
  settleMinMs: number;
  settleMaxMs: number;
  /** How long a click may take to add an object to the record, and to bring it into view. */
  spawnAppearMs: number;
  spawnSeenMs: number;
  provenance: {
    rule: string;
    calibratedOn: string;
    measured: Record<string, number>;
    frozen: string;
  };
}

export const CALIBRATION_RULE = [
  'Written before measuring; applied to the correct hello-world starter only.',
  'hueTolDeg = clamp(2 x worst hue error seen, 10, 30).',
  'satRatioMin = 0.5 x weakest colour strength seen (as a share of expected).',
  'changeMin = 0.5 x smallest good change seen (glow on vs off; each step of the orb click).',
  'presenceMin = 0.5 x smallest good change seen when an object is left out of the picture.',
  'missingMax = 0.1; minVisible = 3; judgeMinSat = 0.3; judgeMinValue = 0.3.',
  'At rest = moved < 0.002 m over 0.5 s; wait at least 8 s, at most 45 s.',
].join(' ');

export function calibrate(measured: {
  worstHueError: number;
  weakestSatRatio: number;
  smallestChange: number;
  smallestPresence: number;
}): Pick<Thresholds, 'hueTolDeg' | 'satRatioMin' | 'changeMin' | 'presenceMin'> {
  const r = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;
  return {
    hueTolDeg: r(Math.min(30, Math.max(10, 2 * measured.worstHueError)), 1),
    satRatioMin: r(0.5 * measured.weakestSatRatio, 3),
    changeMin: r(0.5 * measured.smallestChange, 1),
    presenceMin: r(0.5 * measured.smallestPresence, 1),
  };
}

const FIXED = {
  missingMax: 0.1,
  minVisible: 3,
  judgeMinSat: 0.3,
  judgeMinValue: 0.3,
  settleEps: 0.002,
  settleWindowMs: 500,
  settleMinMs: 8000,
  settleMaxMs: 45000,
  spawnAppearMs: 2000,
  spawnSeenMs: 10000,
} as const;

/** Loose values used only to take the calibration measurements. Never for a verdict. */
export const MEASURING: Thresholds = {
  ...FIXED,
  hueTolDeg: 180,
  satRatioMin: 0,
  changeMin: 0,
  presenceMin: 0,
  provenance: { rule: CALIBRATION_RULE, calibratedOn: 'none', measured: {}, frozen: 'not frozen' },
};

/**
 * Frozen 2026-12-18. Measured on the correct hello-world starter, five runs
 * (every run gave the same numbers), Chromium 158.0.8127.88, 1280x720 at 1x,
 * software rendering. Do not retune to make a check pass: a new number needs
 * a new calibration on correct material, recorded here.
 *
 * Sealed confirmation, 2026-12-18: interactive-gallery and physics-playground,
 * run once with these values and never used to choose them. hueTolDeg,
 * satRatioMin and changeMin held for every bright object, glow, click and
 * spawn. presenceMin did not: it called dark objects a person can plainly see
 * (the gallery bench and back wall, the playground floor and back wall) unseen,
 * at colour changes of 4 to 19. It is fit for hello-world only, until a rule
 * that is not calibrated on one bright scene replaces it and is confirmed on
 * scenes it has not seen.
 */
export const FROZEN: Thresholds = {
  ...FIXED,
  ...calibrate({
    worstHueError: 6.18,
    weakestSatRatio: 0.949,
    smallestChange: 88.4,
    smallestPresence: 42.3,
  }),
  provenance: {
    rule: CALIBRATION_RULE,
    calibratedOn:
      'hello-world, correct build (branch claude/sight-receipts from 1b02ea4d), 5 runs, ' +
      'Chromium 158.0.8127.88, 1280x720 at 1x',
    measured: {
      worstHueError: 6.18, // Button
      weakestSatRatio: 0.949, // GlowOrb
      smallestChange: 88.4, // GlowOrb glow on vs off, and the second click
      smallestPresence: 42.3, // Ground
    },
    frozen: '2026-12-18',
  },
};
