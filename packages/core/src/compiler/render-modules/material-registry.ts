// Shared material resolution — the reality of matter, as growable data.
//
// Default Material Realism (founder canon D.125): unless an object is explicitly
// designed abstract, it holds the TRUE reality of its matter. That reality is not a
// bare `restitution: 0.5` float — it is a *material* (rubber, steel, clay…) with real
// physical constants, from which mass (density x volume), bounce, friction and surface
// appearance are DERIVED. Objects react to *other objects* by combining both materials'
// constants (a material PAIR), so rubber-on-steel and clay-on-steel differ correctly.
//
// Single home for `material:` name -> physical + render constants, mirroring the
// geometry-registry pattern: growing the material vocabulary is a data edit HERE, and
// because resolution is target-agnostic, physics compilers, renderers and future
// deformation/audio consumers resolve the SAME matter and translate it their own way.

/** How a liquid turns to steam, in air as it is at the sea. */
export interface Boils {
  /** In °C. */
  readonly at: number;
  /** Joules that turn a kilo of it, once it is that warm. */
  readonly takes: number;
}

/** How it burns away, in air. */
export interface Burns {
  /** From this many °C on its surface, with a flame near. */
  readonly at: number;
  /** Metres that go from every side in a second. */
  readonly eats: number;
  /** Joules that a kilo gives. */
  readonly gives: number;
}

/**
 * How it rots and dries out (docs/proposals/decay.md). No two of a kind are alike: each pair is a middle one,
 * and how many times that or how many times less two in three stay within. rot.ts of r3f-renderer uses it.
 */
export interface Rots {
  /** Seconds that it keeps at 20 °C before its rot begins. */
  readonly waits: readonly [number, number];
  /** Metres a second that the edge of its spot goes where it goes fastest. */
  readonly spreads: readonly [number, number];
  /** In °C: it does not spread at the first, is fastest at the second, and stops at the third. */
  readonly between: readonly [number, number, number];
  /** In °C. Frozen, it keeps. */
  readonly freezes: number;
  /** Kilograms of water through a square metre of skin in a second for each pascal, at 20 °C. */
  readonly skin: readonly [number, number];
  /** How much of its weight is water. 0 for what is dry, and only as damp as the air round it. */
  readonly water: number;
  /** What share of its weight is dried out when it begins to wrinkle. */
  readonly wrinkles?: readonly [number, number];
  /** Seconds at 20 °C until half of the glue between its cells is cut, and it is half as firm. */
  readonly softens?: readonly [number, number];
  /** What makes a gas (ethylene) that ripens it. It waits, and then `softens` counts. What does not say softens from the start. */
  readonly gas?: {
    /** Seconds at 20 °C until its own gas takes hold. */
    readonly starts: readonly [number, number];
    /** How many times as fast it softens when it is 10 °C warmer. */
    readonly warmer: number;
    /** The share of the glue that its enzymes never cut. */
    readonly leaves: number;
  };
  /** Seconds at 20 °C until an open side of it is half as brown as it gets. What does not say shows no browning. */
  readonly browns?: readonly [number, number];
  /** Cubic metres of it that break for each joule of a hit, when it is fresh. */
  readonly bruises?: number;
  /** For each molecule of water in a fresh one, how many of sugar, acid and salt are dissolved in it. They stay when it dries. */
  readonly dissolved: number;
  /** Below this its water is held too fast for mould to live on. Pure water is 1. */
  readonly needs: number;
  /**
   * Which rot each gets: the share that gets the first, then the share that gets that or the next, and so on. What
   * is left gets the one after. They are: firm, blue mould, grey, and on an orange green and blue. As an apple if left out.
   */
  readonly moulds?: readonly number[];
  /** Seconds at 20 °C until mould that fell in a cut takes hold. If left out a cut one rots at once. */
  readonly catches?: number;
  /** It has no skin. So its side is nearly as damp as the air is, rot has nothing to open, and it is no fruit that gas ripens. */
  readonly bare?: boolean;
  /** How much sooner mould comes the damper its side is: with that to this power. Left out, it is as soon at all that it can live on. */
  readonly damper?: number;
  /** The share of its weight that brown rot eats in a second at 20 °C, while it is wet. Left out, nothing eats it through. */
  readonly eats?: readonly [number, number];
}

/** How it takes up water (docs/proposals/wet.md). On what does not, water is a film. */
export interface Drinks {
  /** Kilograms of water that a kilo of it holds when it is soaked. */
  readonly most: number;
  /** How fast the water held in its walls comes out through it at 20 °C, in square metres a second. */
  readonly lets: number;
}

/** How a solid turns to liquid. */
export interface Melts {
  /** In °C. */
  readonly at: number;
  /** Joules that turn a kilo of it, once it is that warm. */
  readonly takes: number;
  /** Of the liquid, kg/m^3. */
  readonly density: number;
  /** Joules that warm a kilo of the liquid by a degree. As the solid when absent. */
  readonly specificHeat?: number;
  /** Absent for what boils hotter than anything here gets. */
  readonly boils?: Boils;
}

export interface Material {
  /** Canonical material name. */
  readonly name: string;
  // ── physical (SI) ──────────────────────────────────────────────────────────
  /** Density, kg/m^3 — mass is density x volume, never hand-set. */
  readonly density: number;
  /** Coefficient of restitution 0..1 (bounciness) for a like-on-like impact. */
  readonly restitution: number;
  /** Kinetic friction coefficient (dimensionless). */
  readonly friction: number;
  /** Young's modulus, Pa — stiffness; drives future soft-body deformation. */
  readonly youngsModulus: number;
  /** Watts through a metre of it for each degree: how fast heat goes through. */
  readonly conductivity: number;
  /** Joules that warm a kilo of it by a degree. */
  readonly specificHeat: number;
  /** What melts all at once, at one temperature. Absent for what does not, or where no good number is known. */
  readonly melts?: Melts;
  /** For a liquid. */
  readonly boils?: Boils;
  /** Absent for what does not burn, or is not known to. */
  readonly burns?: Burns;
  /** Absent for what does not rot, or is not known to. */
  readonly rots?: Rots;
  /** Absent for what does not take up water, or is not known to. */
  readonly drinks?: Drinks;
  /** Relative hardness 0..1 (Mohs-ish, normalized). */
  readonly hardness: number;
  // ── render ("paint the window") ──────────────────────────────────────────────
  /** Linear-space base color RGB, 0..1. */
  readonly albedo: readonly [number, number, number];
  /** PBR roughness 0..1 (rubber high, glass low). */
  readonly roughness: number;
  /** PBR metalness 0..1 (steel 1, dielectrics 0). */
  readonly metalness: number;
  /** Subsurface translucency 0..1 (flesh/fur/wax/ice > 0). */
  readonly subsurface: number;
}

// Canonical matter. Constants are real-world order-of-magnitude values (density kg/m^3,
// restitution/friction measured against a hard surface). Adding a material is one entry.
const WATER = { density: 1000, specificHeat: 4186, boils: { at: 100, takes: 2_256_000 } };
const DAY = 86_400;
/** What wood and paper share: dry, with no skin, and mould on it where the air is damp. */
const DRY = { between: [0, 30, 50], freezes: 0, skin: [1e-9, 1.1], water: 0, dissolved: 0, needs: 0.8, moulds: [0, 0, 0, 0, 0, 0], bare: true, damper: 12.72 } as const;

const MATERIALS: Record<string, Material> = {
  water: {
    name: 'water',
    ...WATER,
    restitution: 0.0,
    friction: 0.05,
    youngsModulus: 1.0e4,
    conductivity: 0.6,
    hardness: 0.0,
    albedo: [0.0, 0.14, 0.3],
    roughness: 0.0,
    metalness: 0.0,
    subsurface: 0.1,
  },
  rubber: {
    name: 'rubber',
    density: 1100,
    restitution: 0.85,
    friction: 0.9,
    youngsModulus: 5.0e7,
    conductivity: 0.16,
    specificHeat: 1900,
    hardness: 0.3,
    albedo: [0.05, 0.05, 0.06],
    roughness: 0.8,
    metalness: 0.0,
    subsurface: 0.05,
  },
  steel: {
    name: 'steel',
    density: 7850,
    restitution: 0.6,
    friction: 0.6,
    youngsModulus: 2.0e11,
    conductivity: 50,
    specificHeat: 490,
    hardness: 0.95,
    albedo: [0.56, 0.57, 0.58],
    roughness: 0.28,
    metalness: 1.0,
    subsurface: 0.0,
  },
  plastic: {
    name: 'plastic',
    density: 1050,
    restitution: 0.7,
    friction: 0.35,
    youngsModulus: 2.3e9,
    conductivity: 0.2,
    specificHeat: 1500,
    hardness: 0.5,
    albedo: [0.2, 0.45, 0.85],
    roughness: 0.42,
    metalness: 0.0,
    subsurface: 0.04,
  },
  wood: {
    name: 'wood',
    density: 750,
    restitution: 0.5,
    friction: 0.5,
    youngsModulus: 1.1e10,
    conductivity: 0.15,
    specificHeat: 1700,
    burns: { at: 350, eats: 0.65e-3 / 60, gives: 12.5e6 },
    // Where each is from, and which are guesses, stands in docs/proposals/decay.md.
    rots: { ...DRY, waits: [14.2 * DAY, 1.5], spreads: [0.001 / DAY, 1.3], eats: [0.049 / (30 * DAY), 1.3] },
    drinks: { most: 0.68, lets: 1.5e-11 },
    hardness: 0.6,
    albedo: [0.42, 0.28, 0.14],
    roughness: 0.78,
    metalness: 0.0,
    subsurface: 0.1,
  },
  glass: {
    name: 'glass',
    density: 2500,
    restitution: 0.55,
    friction: 0.4,
    youngsModulus: 7.0e10,
    conductivity: 1.0,
    specificHeat: 840,
    hardness: 0.9,
    albedo: [0.85, 0.9, 0.92],
    roughness: 0.06,
    metalness: 0.0,
    subsurface: 0.25,
  },
  clay: {
    name: 'clay',
    density: 1900,
    restitution: 0.08,
    friction: 0.9,
    youngsModulus: 1.0e7,
    conductivity: 1.2,
    specificHeat: 1400,
    hardness: 0.12,
    albedo: [0.62, 0.44, 0.36],
    roughness: 0.92,
    metalness: 0.0,
    subsurface: 0.12,
  },
  ice: {
    name: 'ice',
    density: 917,
    restitution: 0.12,
    friction: 0.05,
    youngsModulus: 9.0e9,
    conductivity: 2.2,
    specificHeat: 2050,
    melts: { at: 0, takes: 334_000, ...WATER },
    hardness: 0.4,
    albedo: [0.78, 0.86, 0.92],
    roughness: 0.14,
    metalness: 0.0,
    subsurface: 0.45,
  },
  foam: {
    name: 'foam',
    density: 50,
    restitution: 0.25,
    friction: 0.7,
    youngsModulus: 1.0e6,
    conductivity: 0.035,
    specificHeat: 1400,
    hardness: 0.05,
    albedo: [0.9, 0.86, 0.7],
    roughness: 0.95,
    metalness: 0.0,
    subsurface: 0.3,
  },
  stone: {
    name: 'stone',
    density: 2600,
    restitution: 0.35,
    friction: 0.7,
    youngsModulus: 5.0e10,
    conductivity: 2.8,
    specificHeat: 790,
    hardness: 0.8,
    albedo: [0.45, 0.45, 0.47],
    roughness: 0.85,
    metalness: 0.0,
    subsurface: 0.0,
  },
  gold: {
    name: 'gold',
    density: 19300,
    restitution: 0.3,
    friction: 0.5,
    youngsModulus: 7.8e10,
    conductivity: 318,
    specificHeat: 129,
    melts: { at: 1064, takes: 64_000, density: 17_300 },
    hardness: 0.4,
    albedo: [1.0, 0.77, 0.34],
    roughness: 0.3,
    metalness: 1.0,
    subsurface: 0.0,
  },
  copper: {
    name: 'copper',
    density: 8960,
    restitution: 0.4,
    friction: 0.5,
    youngsModulus: 1.2e11,
    conductivity: 385,
    specificHeat: 385,
    melts: { at: 1085, takes: 206_000, density: 8020 },
    hardness: 0.5,
    albedo: [0.95, 0.64, 0.54],
    roughness: 0.4,
    metalness: 1.0,
    subsurface: 0.0,
  },
  leather: {
    name: 'leather',
    density: 860,
    restitution: 0.2,
    friction: 0.6,
    youngsModulus: 1.0e8,
    conductivity: 0.16,
    specificHeat: 1500,
    hardness: 0.15,
    albedo: [0.24, 0.17, 0.12],
    roughness: 0.7,
    metalness: 0.0,
    subsurface: 0.1,
  },
  cloth: {
    name: 'cloth',
    density: 300,
    restitution: 0.05,
    friction: 0.6,
    youngsModulus: 1.0e5,
    conductivity: 0.06,
    specificHeat: 1300,
    drinks: { most: 0.65, lets: 1e-10 },
    hardness: 0.05,
    albedo: [0.8, 0.8, 0.78],
    roughness: 0.95,
    metalness: 0.0,
    subsurface: 0.2,
  },
  apple: {
    name: 'apple',
    density: 850,
    restitution: 0.2,
    friction: 0.4,
    youngsModulus: 3.0e6,
    conductivity: 0.42,
    specificHeat: 3810,
    // Where each is from, and which are guesses, stands in docs/proposals/decay.md.
    rots: {
      waits: [143 * DAY, 2.86],
      spreads: [0.0036 / DAY, 1.3],
      between: [2, 25, 35],
      freezes: -1.7,
      skin: [2.6e-10, 1.5],
      water: 0.84,
      wrinkles: [0.09, 1.2],
      softens: [17 * DAY, 1.5],
      gas: { starts: [9 * DAY, 2], warmer: 2.5, leaves: 0.45 },
      browns: [DAY / 12, 2],
      bruises: 1.8e-6,
      dissolved: 0.0152,
      needs: 0.81,
    },
    hardness: 0.1,
    albedo: [0.45, 0.03, 0.03],
    roughness: 0.35,
    metalness: 0.0,
    subsurface: 0.3,
  },
  strawberry: {
    name: 'strawberry',
    density: 800,
    restitution: 0.1,
    friction: 0.5,
    youngsModulus: 2.0e5,
    conductivity: 0.57,
    specificHeat: 3950,
    // Where each is from, and which are guesses, stands in docs/proposals/fruit.md.
    rots: {
      waits: [3.7 * DAY, 1.6],
      spreads: [0.0022 / DAY, 1.3],
      between: [0, 22, 35],
      freezes: -0.8,
      skin: [1.7e-9, 1.35],
      water: 0.91,
      wrinkles: [0.06, 1.2],
      softens: [9 * DAY, 2.6],
      dissolved: 0.009,
      needs: 0.858,
      moulds: [0, 0],
    },
    hardness: 0.05,
    albedo: [0.55, 0.02, 0.03],
    roughness: 0.4,
    metalness: 0.0,
    subsurface: 0.4,
  },
  orange: {
    name: 'orange',
    density: 950,
    restitution: 0.3,
    friction: 0.5,
    youngsModulus: 6.9e5,
    conductivity: 0.57,
    specificHeat: 3750,
    // Where each is from, and which are guesses, stands in docs/proposals/fruit.md.
    rots: {
      waits: [45 * DAY, 1.25],
      catches: 2.05 * DAY,
      spreads: [0.0109 / DAY, 1.15],
      between: [0, 25, 35],
      freezes: -1.1,
      skin: [2.4e-10, 1.6],
      water: 0.87,
      wrinkles: [0.07, 1.2],
      softens: [26 * DAY, 1.5],
      dissolved: 0.0105,
      needs: 0.9,
      moulds: [0, 0, 0, 0.9],
    },
    hardness: 0.08,
    albedo: [0.83, 0.25, 0.01],
    roughness: 0.45,
    metalness: 0.0,
    subsurface: 0.3,
  },
  bread: {
    name: 'bread',
    density: 250,
    restitution: 0.1,
    friction: 0.6,
    youngsModulus: 1.0e4,
    conductivity: 0.25,
    specificHeat: 2800,
    // Where each is from, and which are guesses, stands in docs/proposals/decay.md.
    rots: {
      waits: [5.6 * DAY, 1.35],
      spreads: [0.004 / DAY, 1.2],
      between: [0, 25, 33],
      freezes: -5,
      skin: [1.65e-9, 1.2],
      water: 0.454,
      dissolved: 0.058,
      needs: 0.83,
      moulds: [0, 0, 0, 0, 0],
      bare: true,
    },
    drinks: { most: 1, lets: 1e-10 },
    hardness: 0.05,
    albedo: [0.45, 0.22, 0.08],
    roughness: 0.8,
    metalness: 0.0,
    subsurface: 0.1,
  },
  paper: {
    name: 'paper',
    density: 750,
    restitution: 0.2,
    friction: 0.5,
    youngsModulus: 3.0e9,
    conductivity: 0.06,
    specificHeat: 1340,
    rots: { ...DRY, waits: [5.3 * DAY, 1.8], spreads: [0.002 / DAY, 1.3] },
    drinks: { most: 2.2, lets: 1e-10 },
    hardness: 0.15,
    albedo: [0.9, 0.87, 0.78],
    roughness: 0.9,
    metalness: 0.0,
    subsurface: 0.1,
  },
  // Toward "limbs and body" (D.125) — soft, subsurface-heavy matter for later deformation.
  flesh: {
    name: 'flesh',
    density: 1010,
    restitution: 0.2,
    friction: 0.6,
    youngsModulus: 5.0e4,
    conductivity: 0.5,
    specificHeat: 3500,
    hardness: 0.08,
    albedo: [0.8, 0.52, 0.45],
    roughness: 0.6,
    metalness: 0.0,
    subsurface: 0.7,
  },
  fur: {
    name: 'fur',
    density: 300,
    restitution: 0.15,
    friction: 0.8,
    youngsModulus: 1.0e5,
    conductivity: 0.05,
    specificHeat: 1500,
    hardness: 0.06,
    albedo: [0.35, 0.24, 0.14],
    roughness: 0.98,
    metalness: 0.0,
    subsurface: 0.55,
  },
};

// Name aliases -> canonical material. Case-insensitive; grow by one line.
const ALIAS: Record<string, string> = {
  rubber: 'rubber',
  bouncy: 'rubber',
  tire: 'rubber',
  steel: 'steel',
  metal: 'steel',
  iron: 'steel',
  ballbearing: 'steel',
  chrome: 'steel',
  gold: 'gold',
  copper: 'copper',
  leather: 'leather',
  cloth: 'cloth',
  fabric: 'cloth',
  cotton: 'cloth',
  plastic: 'plastic',
  abs: 'plastic',
  pvc: 'plastic',
  acrylic: 'plastic',
  wood: 'wood',
  oak: 'wood',
  timber: 'wood',
  pine: 'wood',
  glass: 'glass',
  marble: 'glass',
  clay: 'clay',
  putty: 'clay',
  mud: 'clay',
  dough: 'clay',
  water: 'water',
  ice: 'ice',
  frost: 'ice',
  foam: 'foam',
  sponge: 'foam',
  cushion: 'foam',
  stone: 'stone',
  rock: 'stone',
  concrete: 'stone',
  granite: 'stone',
  apple: 'apple',
  strawberry: 'strawberry',
  orange: 'orange',
  bread: 'bread',
  paper: 'paper',
  cardboard: 'paper',
  flesh: 'flesh',
  skin: 'flesh',
  meat: 'flesh',
  body: 'flesh',
  fur: 'fur',
  hair: 'fur',
  wool: 'fur',
};

/**
 * The material an object gets when none is authored. Per Default Material Realism the
 * default is a REAL material (not a matterless abstraction) — a neutral solid plastic —
 * and callers can flag `defaulted` so honesty is preserved (the object is real-by-default,
 * not silently materialless).
 */
export const DEFAULT_MATERIAL_NAME = 'plastic';

export interface MaterialResolution {
  readonly material: Material;
  /** True when the name was absent/unknown and the default was substituted. */
  readonly defaulted: boolean;
}

/** Resolve a `material:` name to real matter. Unknown/empty -> DEFAULT (flagged). */
export function resolveMaterial(name?: unknown): MaterialResolution {
  const key = String(name ?? '')
    .trim()
    .toLowerCase();
  const canonical = ALIAS[key];
  if (canonical && MATERIALS[canonical])
    return { material: MATERIALS[canonical], defaulted: false };
  return { material: MATERIALS[DEFAULT_MATERIAL_NAME], defaulted: true };
}

/** All known material names (for gates / benchmarks / docs). */
export function materialNames(): string[] {
  return Object.keys(MATERIALS);
}

// ── volume + mass (mass is DERIVED, never asserted) ───────────────────────────
/** Volume (m^3) of a canonical primitive given a radius and half-extents. */
export function primitiveVolume(
  kind: string,
  radius: number,
  half: readonly [number, number, number]
): number {
  switch (kind) {
    case 'sphere':
      return (4 / 3) * Math.PI * radius * radius * radius;
    case 'cylinder':
      return Math.PI * radius * radius * (half[1] * 2);
    case 'cone':
      return (1 / 3) * Math.PI * radius * radius * (half[1] * 2);
    case 'torus': {
      const tube = radius * 0.3;
      return 2 * Math.PI * Math.PI * radius * tube * tube;
    }
    default:
      return (
        Math.max(1e-6, half[0] * 2) * Math.max(1e-6, half[1] * 2) * Math.max(1e-6, half[2] * 2)
      ); // box
  }
}

/** Mass (kg) = density x volume. */
export function massFor(material: Material, volume: number): number {
  return material.density * Math.max(1e-6, volume);
}

// ── material-pair reactions (objects reacting to OTHER objects) ────────────────
// How two of them bounce is the physics' to say, and only there: the softer decides (restitutionOf
// in @holoscript/engine's PhysicsWorldImpl.ts).
/** Kinetic friction for a contact between two materials (geometric mean). */
export function combineFriction(a: Material, b: Material): number {
  return Math.sqrt(Math.max(0, a.friction) * Math.max(0, b.friction));
}
