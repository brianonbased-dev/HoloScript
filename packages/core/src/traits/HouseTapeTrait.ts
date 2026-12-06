/**
 * @house_tape — read-only house BTC tape (stdlib trait, existing `@trait { ... }` form).
 *
 * A labelled BRIDGE: the value is a wrapped-BTC pool price, house-computed by a Harbor-compatible
 * reader the user runs (fifteen-minute-ride `services/own-tape-reader`, READER_VERSION 0.1). It is
 * not BTC spot and not a native Bitcoin price. v1 binds ONLY to a reader URL the user supplies
 * (Chief Linguist Q1); HoloScript ships no endpoint of its own. BTC only (Q4). Output is marked
 * "ungraded" until Harbor's #647 shadow grade lands (Q5). Spot is `measured`, TWAP `derived`
 * (Q3, the 2D provenance words already on main). A frozen, stale or empty tape reads UNKNOWN with a
 * reason; the last live number is never reused (is-right beats looks-right).
 *
 * The trait is read-only: it has no write, publish or feed API, and the compiler rejects trading
 * and liquidity verbs on it. If a composition holding a tape shows a simulated P&L, hit rate or
 * "would have" figure, the compiler requires the 17 CFR 4.41(b)(1)(i) legend in the same visual
 * block (CoS Q6 ruling + Lawyer placement rules, Dec 5 2026).
 *
 * Spec: btc-tape language proposal (sha256 1088b47f…), sections 1, 3, 4, 6, 8 and the rulings
 * appended to it. Proving tests: compiler/__tests__/HouseTapeCompiler.test.ts and
 * traits/__tests__/HouseTapeTrait.test.ts.
 */

// ── Stdlib constants ────────────────────────────────────────────────────────────────────────────

/**
 * Hypothetical-performance legend, 17 CFR 4.41(b)(1)(i) federal text (not the NFA alternative),
 * byte-for-byte as supplied by Lawyer (667 bytes, sha256
 * 78c874ee772f296cb1d93c77198c65ec4ef2dbc0aba6e9650d4ecab3adf73810, no trailing newline). The
 * official oddities "under-or over-compensated" and "similar to these being shown" are kept on
 * purpose. Do not edit, reflow or "fix" this string; a test asserts its sha256.
 *
 * Source: https://www.ecfr.gov/current/title-17/chapter-I/part-4/subpart-C/section-4.41
 */
export const HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441 =
  'These results are based on simulated or hypothetical performance results that have certain inherent limitations. Unlike the results shown in an actual performance record, these results do not represent actual trading. Also, because these trades have not actually been executed, these results may have under-or over-compensated for the impact, if any, of certain market factors, such as lack of liquidity. Simulated or hypothetical trading programs in general are also subject to the fact that they are designed with the benefit of hindsight. No representation is being made that any account will or is likely to achieve profits or losses similar to these being shown.';

/** The stdlib name an author writes in a `legend` field to place the constant above. */
export const HOUSE_TAPE_LEGEND_NAME = 'HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441';

export const HOUSE_TAPE_TRAIT = 'house_tape';
/** v1 assets (Q4: BTC only; ETH needs its own amendment). */
export const HOUSE_TAPE_ASSETS: readonly string[] = ['BTC'];
export const HOUSE_TAPE_SOURCE_CLASS = 'bridge' as const;
export const HOUSE_TAPE_GRADE = 'ungraded' as const;
/** Appended to every output label until Harbor's #647 shadow grade lands (Q5). */
export const HOUSE_TAPE_UNGRADED_SUFFIX = ', ungraded';
/** Required authoring label, exact form (proposal §3). Group 1 is the pool construction. */
export const HOUSE_TAPE_LABEL_PATTERN = /^wrapped-BTC pool price \(house-computed from ([^()]+)\)$/;
/** Runtime label used only when a caller passes none (the trait itself always requires one). */
export const HOUSE_TAPE_FALLBACK_LABEL = 'wrapped-BTC pool price (house-computed)';
/** Q3: spot is measured (on-chain pool state), TWAP is derived. */
export const HOUSE_TAPE_PROVENANCE = Object.freeze({
  pool_median: 'measured',
  twap_15m: 'derived',
} as const);
/** Value slots that may only be shown under a status guard (§3). */
export const HOUSE_TAPE_VALUE_SLOTS: readonly string[] = ['pool_median', 'twap_15m'];

/** Harbor reader constants (reader.py) the tape mirrors. */
export const HOUSE_TAPE_BREAKER_BP = 75;
export const HOUSE_TAPE_STALE_BLOCK_S = 45;
export const HOUSE_TAPE_FRESH_SAMPLE_S = 30;
/** Construction floor (§4 Lawyer #3 analog). */
export const HOUSE_TAPE_FLOOR = Object.freeze({ pools: 3, wrappers: 2, quoteLegs: 2 });

/** Read-only: verbs rejected on the tape object or as an action on it (§4). */
export const HOUSE_TAPE_BANNED_VERBS: readonly string[] = [
  'trade',
  'order',
  'bet',
  'swap',
  'buy',
  'sell',
  'mint',
  'burn',
  'place_order',
  'seed_liquidity',
  'pull_liquidity',
];
/** The only `method` values the tape accepts (§4: "any method other than read/GET"). */
export const HOUSE_TAPE_ALLOWED_METHODS: readonly string[] = ['get', 'read'];

/**
 * Host deny-list (§4, Lawyer #6): these registrable domains and every subdomain. Host-based, so a
 * `@wallet` provider named "coinbase" is not banned. PublicNode is NOT on the list (Q7).
 */
export const HOUSE_TAPE_DENIED_DOMAINS: readonly string[] = ['kalshi.com', 'coinbase.com'];

/** Plain-word compile errors (proposal §6, verbatim where §6 gives the text). */
export const HOUSE_TAPE_MESSAGES = Object.freeze({
  endpoint: 'This tape needs your own node or RPC address. HoloScript does not ship one.',
  label: (pool: string) =>
    `This number is a wrapped-BTC pool price, house-computed from ${pool}, not BTC spot. Please use that label.`,
  source:
    'This tape is a bridge (wrapped-BTC pool data over your RPC), not a native Bitcoin price.',
  denied:
    'Kalshi and Coinbase cannot be used as a source for this tape. Point it at your own node or RPC.',
  readOnly:
    'This tape is read-only. It cannot trade, place an order, bet, swap, or add or pull liquidity.',
  statusGuard:
    "Don't show this price as live unless its status is ok. When the freeze gate trips or the data is stale, show unknown and the reason.",
  // Not in §6 — drafted plain words, pending Chief Linguist wording review:
  asset: 'This tape is BTC only in v1. ETH (labelled wrapped-ETH) needs its own amendment.',
  legendMissing:
    'This figure is a simulated P&L, hit rate or "would have" number, so it needs the hypothetical-performance legend in the same block (legend: "HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441").',
  legendText:
    'The legend must be the stdlib text HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441, word for word. It cannot be rewritten.',
  legendPlacement: (found: string) =>
    `The legend must sit in the same block as the figure. A footer, link, tooltip or separate page is not allowed (found: ${found}).`,
  legendLegibility:
    'The legend must be at least as easy to read as the figure: not smaller, fainter or hidden.',
  legendCollapsible: 'The legend must not be collapsible. It has to stay open next to the figure.',
  legendContext:
    'Next to the legend, show n and the period (for example n: 12 period: "2026-11-01 to 2026-11-30"). HoloScript adds "house-computed, ungraded".',
  legendSpoken:
    'A voice or video target must speak the legend. Set spoken: true on the legend, or this target cannot build.',
});

/** Closed runtime reason mapping (proposal §3 and §6). */
export const HOUSE_TAPE_REASONS = Object.freeze({
  tripped: (bp: string) => `freeze gate: second-pool divergence ${bp} is over 75 bp`,
  stale: 'stale: the newest block is older than 45 seconds',
  noData: 'no pool data',
  notFresh: 'stale: the last sample is older than 30 seconds',
  singleSet: 'only one pool set; the freeze gate cannot run',
  floor:
    'not enough pools to trust this tape (need at least 3 pools, 2 wrappers, and 2 quote legs).',
  // Not in §3 — drafted, fail-closed for a breaker state Harbor does not document:
  unknownState: (s: string) => `unknown breaker state: ${s}`,
});

// ── Shared helpers ──────────────────────────────────────────────────────────────────────────────

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    const m = /^[a-z][a-z0-9+.-]*:\/\/([^/:?#]+)/i.exec(url.trim());
    return m ? m[1].toLowerCase() : null;
  }
}

/** True when `url` points at a denied host (Kalshi or Coinbase, any subdomain). */
export function isDeniedHouseTapeHost(url: unknown): boolean {
  if (typeof url !== 'string' || !url) return false;
  const host = hostOf(url);
  if (!host) return false;
  return HOUSE_TAPE_DENIED_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

// ── Runtime read ────────────────────────────────────────────────────────────────────────────────

export type HouseTapeStatus = 'ok' | 'unknown';

export interface HouseTapeReading {
  asset: 'BTC';
  status: HouseTapeStatus;
  reason: string | null;
  /** Decimal string; null whenever status is not ok. */
  pool_median: string | null;
  /** Decimal string; null whenever status is not ok. */
  twap_15m: string | null;
  twap_age_s: number | null;
  age_s: number | null;
  breaker: { state: string; divergence_bp: number | null };
  pools: number | null;
  version: string | null;
  label: string;
  source: typeof HOUSE_TAPE_SOURCE_CLASS;
  grade: typeof HOUSE_TAPE_GRADE;
  provenance: typeof HOUSE_TAPE_PROVENANCE;
}

export interface HouseTapeReadOptions {
  /** The reader URL as resolved at run time (from the user's ref or literal). Required. */
  readerUrl: string;
  /** The authored label (must already match HOUSE_TAPE_LABEL_PATTERN at compile time). */
  label?: string;
  /** Wall clock in epoch seconds; only used to age a Harbor second row (`t`). */
  nowS?: number;
}

interface Normalized {
  computed: unknown;
  twap: unknown;
  twapAge: number | null;
  breaker: { state: string; divergence_bp: number | null } | null;
  pools: number | null;
  wrappers: number | null;
  quoteLegs: number | null;
  ageS: number | null;
  version: string | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function normalizeBreaker(b: unknown): Normalized['breaker'] {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  if (typeof o.state !== 'string') return null;
  return { state: o.state, divergence_bp: num(o.divergence_bp) };
}

/** Accepts Harbor's /health body (assets.BTC) or one Harbor second row (type "second"). */
function normalize(payload: unknown, nowS?: number): Normalized | null {
  if (!payload || typeof payload !== 'object') return null;
  const p = payload as Record<string, unknown>;
  if (p.type === 'second') {
    if (p.asset !== 'BTC') return null;
    const comps = Array.isArray(p.components)
      ? (p.components as Array<Record<string, unknown>>)
      : [];
    const t = num(p.t);
    return {
      computed: p.computed_price,
      twap: p.twap_15m,
      twapAge: num(p.twap_age_s),
      breaker: normalizeBreaker(p.breaker),
      pools: comps.length,
      wrappers: new Set(comps.map((c) => c?.wrapper).filter((w) => typeof w === 'string')).size,
      quoteLegs: new Set(comps.map((c) => c?.quote).filter((q) => typeof q === 'string')).size,
      ageS: t !== null && typeof nowS === 'number' ? Math.max(0, nowS - t) : null,
      version: typeof p.version === 'string' ? p.version : null,
    };
  }
  const assets = p.assets as Record<string, unknown> | undefined;
  const a = assets && typeof assets === 'object' ? (assets.BTC as Record<string, unknown>) : null;
  if (!a || typeof a !== 'object') return null;
  return {
    computed: a.computed,
    twap: a.twap_15m,
    twapAge: num(a.twap_age_s),
    breaker: normalizeBreaker(a.breaker),
    pools: num(a.pools),
    // Harbor's /health body carries a pool count only; wrapper and quote-leg counts are checked
    // when the payload carries components (a second row). See receipt: not proven for /health.
    wrappers: null,
    quoteLegs: null,
    ageS: num(a.age_s),
    version: typeof p.version === 'string' ? p.version : null,
  };
}

function decimalString(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v)) return v;
  return null;
}

/**
 * Turn one Harbor-compatible reader payload into a tape reading. Pure: it never remembers an
 * earlier value, so a frozen or stale tape can never show the last live number.
 */
export function readHouseTape(payload: unknown, options: HouseTapeReadOptions): HouseTapeReading {
  const label = `${options.label || HOUSE_TAPE_FALLBACK_LABEL}${HOUSE_TAPE_UNGRADED_SUFFIX}`;
  const n = normalize(payload, options.nowS);
  const base = {
    asset: 'BTC' as const,
    twap_age_s: null as number | null,
    age_s: n?.ageS ?? null,
    breaker: n?.breaker ?? { state: 'no_data', divergence_bp: null },
    pools: n?.pools ?? null,
    version: n?.version ?? null,
    label,
    source: HOUSE_TAPE_SOURCE_CLASS,
    grade: HOUSE_TAPE_GRADE,
    provenance: HOUSE_TAPE_PROVENANCE,
  };
  const unknown = (reason: string): HouseTapeReading => ({
    ...base,
    status: 'unknown',
    reason,
    pool_median: null,
    twap_15m: null,
  });

  if (typeof options.readerUrl !== 'string' || !options.readerUrl.trim()) {
    return unknown(HOUSE_TAPE_MESSAGES.endpoint);
  }
  if (isDeniedHouseTapeHost(options.readerUrl)) return unknown(HOUSE_TAPE_MESSAGES.denied);
  if (!n || !n.breaker) return unknown(HOUSE_TAPE_REASONS.noData);

  switch (n.breaker.state) {
    case 'ok':
      break;
    case 'stale':
      return unknown(HOUSE_TAPE_REASONS.stale);
    case 'no_data':
      return unknown(HOUSE_TAPE_REASONS.noData);
    case 'single_set':
      return unknown(HOUSE_TAPE_REASONS.singleSet);
    case 'tripped': {
      const bp = n.breaker.divergence_bp;
      return unknown(HOUSE_TAPE_REASONS.tripped(bp === null ? 'unknown' : bp.toFixed(1)));
    }
    default:
      return unknown(HOUSE_TAPE_REASONS.unknownState(n.breaker.state));
  }

  const median = decimalString(n.computed);
  if (n.ageS === null || n.ageS > HOUSE_TAPE_FRESH_SAMPLE_S || median === null) {
    return unknown(HOUSE_TAPE_REASONS.notFresh);
  }
  if (
    n.pools === null ||
    n.pools < HOUSE_TAPE_FLOOR.pools ||
    (n.wrappers !== null && n.wrappers < HOUSE_TAPE_FLOOR.wrappers) ||
    (n.quoteLegs !== null && n.quoteLegs < HOUSE_TAPE_FLOOR.quoteLegs)
  ) {
    return unknown(HOUSE_TAPE_REASONS.floor);
  }
  return {
    ...base,
    twap_age_s: n.twapAge,
    status: 'ok',
    reason: null,
    pool_median: median,
    twap_15m: decimalString(n.twap),
  };
}

// ── Compile-time check ──────────────────────────────────────────────────────────────────────────

export type HouseTapeSurface = 'visual' | 'voice' | 'video';

export interface HouseTapeDiagnostic {
  code: string;
  object: string;
  message: string;
}

export interface HouseTapePlan {
  /** True when the composition declares at least one @house_tape. */
  active: boolean;
  tapes: string[];
  diagnostics: HouseTapeDiagnostic[];
  /** Voice/video only: the script each figure's legend must speak (constant + n/period + stamp). */
  spokenLegends: Array<{ figure: string; legend: string; text: string }>;
}

type Cfg = Record<string, unknown>;
interface Node {
  obj: Cfg;
  name: string;
  traits: Map<string, Cfg>;
  parent: Node | null;
  page: Node | null;
}

/** Simulated-performance triggers (Lawyer: "any simulated P&L, hit rate or 'would have' figure"). */
const TRIGGER =
  /\bp\s*&\s*l\b|\bpnl\b|\bprofit\s*(?:and|&)\s*loss\b|\bhit[\s_-]*rate\b|\bhitrate\b|\bwould[\s_-]*have\b/i;
/** Keys that belong to the legend itself, not to the displayed figure. */
const LEGEND_KEYS = new Set(['legend', 'n', 'period', 'spoken']);

const TEXT_SIZE_RANK: Record<string, number> = {
  xs: 1,
  sm: 2,
  base: 3,
  lg: 4,
  xl: 5,
  '2xl': 6,
  '3xl': 7,
  '4xl': 8,
  '5xl': 9,
  '6xl': 10,
  '7xl': 11,
  '8xl': 12,
  '9xl': 13,
};
/** Native2D @text variants → the text size class buildClasses gives them (body = base). */
const VARIANT_RANK: Record<string, number> = {
  caption: 2,
  body: 3,
  h3: 5,
  subtitle: 5,
  emoji: 6,
  h2: 7,
  h1: 9,
};

function traitsOf(obj: Cfg): Map<string, Cfg> {
  const m = new Map<string, Cfg>();
  const ts = obj.traits as Array<{ name?: string; config?: unknown }> | undefined;
  for (const t of ts ?? []) {
    if (t && typeof t.name === 'string') {
      m.set(t.name, t.config && typeof t.config === 'object' ? (t.config as Cfg) : {});
    }
  }
  return m;
}

function childrenOf(obj: Cfg): Cfg[] {
  const c = (obj.children ?? obj.objects) as unknown;
  return Array.isArray(c) ? (c as Cfg[]) : [];
}

function walk(roots: Cfg[]): Node[] {
  const out: Node[] = [];
  const visit = (obj: Cfg, parent: Node | null) => {
    const traits = traitsOf(obj);
    const node: Node = {
      obj,
      name: String(obj.name ?? ''),
      traits,
      parent,
      page: null,
    };
    node.page = traits.has('page') || traits.has('route') ? node : (parent?.page ?? null);
    out.push(node);
    for (const ch of childrenOf(obj)) visit(ch, node);
  };
  for (const r of roots) if (r && typeof r === 'object') visit(r, null);
  return out;
}

function strings(v: unknown, skipKeys?: Set<string>, acc: string[] = []): string[] {
  if (typeof v === 'string') acc.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, skipKeys, acc);
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v as Cfg)) {
      if (skipKeys?.has(k)) continue;
      strings(x, skipKeys, acc);
    }
  }
  return acc;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function tagOf(n: Node): string {
  const t = n.traits.get('panel')?.tag ?? n.traits.get('theme')?.tag ?? n.obj.type;
  return typeof t === 'string' ? t.toLowerCase() : '';
}

function classesOf(n: Node): string[] {
  const out: string[] = [];
  const tw = n.traits.get('tailwind');
  if (typeof tw?.classes === 'string') out.push(...tw.classes.split(/\s+/));
  const th = n.traits.get('theme');
  if (typeof th?.className === 'string') out.push(...th.className.split(/\s+/));
  return out.filter(Boolean);
}

function sizeRank(n: Node, legendCfg?: Cfg): number {
  let rank: number | null = null;
  for (const c of classesOf(n)) {
    const m = /^text-(xs|sm|base|lg|[2-9]?xl)$/.exec(c);
    if (m) rank = TEXT_SIZE_RANK[m[1]];
  }
  if (rank !== null) return rank;
  const variant = legendCfg?.variant ?? n.traits.get('text')?.variant;
  return typeof variant === 'string' && VARIANT_RANK[variant] ? VARIANT_RANK[variant] : 3;
}

function opacityOf(n: Node): number {
  let o = 100;
  for (const c of classesOf(n)) {
    const m = /^opacity-(\d+)$/.exec(c);
    if (m) o = Number(m[1]);
  }
  return o;
}

function isHidden(n: Node, cfg?: Cfg): boolean {
  if (classesOf(n).some((c) => c === 'hidden' || c === 'sr-only' || c === 'invisible')) return true;
  return cfg?.hidden === true;
}

function isCollapsible(n: Node, cfg?: Cfg): boolean {
  const tag = tagOf(n);
  if (tag === 'details' || tag === 'summary') return true;
  const cfgs = cfg ? [cfg, ...n.traits.values()] : [...n.traits.values()];
  return cfgs.some((c) => c.collapsible === true || c.collapsed === true);
}

function isLink(n: Node): boolean {
  const tag = tagOf(n);
  return n.traits.has('link') || tag === 'a' || tag === 'link';
}

function isAncestorOrSelf(a: Node, b: Node): boolean {
  for (let x: Node | null = b; x; x = x.parent) if (x === a) return true;
  return false;
}

interface LegendSite {
  node: Node;
  cfg: Cfg;
  viaTooltip: boolean;
}

function legendSites(n: Node): LegendSite[] {
  const out: LegendSite[] = [];
  for (const [name, cfg] of n.traits) {
    if (name === HOUSE_TAPE_TRAIT) continue;
    if ('legend' in cfg) out.push({ node: n, cfg, viaTooltip: name === 'tooltip' });
    for (const k of ['tooltip', 'title']) {
      const sub = cfg[k];
      if (sub && typeof sub === 'object' && 'legend' in (sub as Cfg)) {
        out.push({ node: n, cfg: sub as Cfg, viaTooltip: true });
      }
    }
  }
  return out;
}

function legendTextOk(v: unknown): boolean {
  if (v === HOUSE_TAPE_LEGEND_NAME) return true;
  if (v && typeof v === 'object') {
    const ref = (v as Cfg).ref;
    return ref === HOUSE_TAPE_LEGEND_NAME || ref === `stdlib.${HOUSE_TAPE_LEGEND_NAME}`;
  }
  return false;
}

function contextOk(cfg: Cfg): boolean {
  const n = cfg.n;
  const nOk =
    (typeof n === 'number' && Number.isInteger(n) && n >= 0) ||
    (typeof n === 'string' && /^\d+$/.test(n));
  const p = cfg.period;
  return nOk && typeof p === 'string' && p.trim().length > 0;
}

/** The line kept next to the legend: n, the period, and the house stamp. */
export function houseTapeLegendContext(cfg: { n?: unknown; period?: unknown }): string {
  return `n=${String(cfg.n)}; period ${String(cfg.period)}; house-computed, ungraded`;
}

/** If this object's traits place the legend directly (not via tooltip), return its fields. */
export function houseTapeLegendOf(
  traits: Record<string, unknown>
): { legend: string; context: string } | null {
  for (const [name, cfg] of Object.entries(traits)) {
    if (name === HOUSE_TAPE_TRAIT || name === 'tooltip') continue;
    if (cfg && typeof cfg === 'object' && 'legend' in (cfg as Cfg)) {
      return {
        legend: HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441,
        context: houseTapeLegendContext(cfg as Cfg),
      };
    }
  }
  return null;
}

/** The machine-readable stamp the compiler puts on a tape element (label, bridge, ungraded). */
export function houseTapeDescriptor(cfg: Record<string, unknown>): Record<string, unknown> {
  const r = cfg.reader_url;
  const reader =
    typeof r === 'string' ? r : r && typeof r === 'object' ? { ref: (r as Cfg).ref } : null;
  return {
    asset: cfg.asset,
    label: `${String(cfg.label)}${HOUSE_TAPE_UNGRADED_SUFFIX}`,
    source: HOUSE_TAPE_SOURCE_CLASS,
    grade: HOUSE_TAPE_GRADE,
    reader,
    provenance: HOUSE_TAPE_PROVENANCE,
  };
}

/**
 * Check a composition against every @house_tape rule. Compositions with no @house_tape are
 * untouched (`active: false`, no diagnostics) — nothing existing changes meaning (§7).
 */
export function checkHouseTapeComposition(
  composition: unknown,
  options: { surface?: HouseTapeSurface } = {}
): HouseTapePlan {
  const surface = options.surface ?? 'visual';
  const c = (composition ?? {}) as Cfg;
  const ui = c.ui as Cfg | undefined;
  const roots = ((ui?.elements as Cfg[] | undefined) ??
    (c.objects as Cfg[] | undefined) ??
    []) as Cfg[];
  const nodes = walk(roots);
  const tapes = nodes.filter((n) => n.traits.has(HOUSE_TAPE_TRAIT));
  const plan: HouseTapePlan = {
    active: tapes.length > 0,
    tapes: tapes.map((t) => t.name),
    diagnostics: [],
    spokenLegends: [],
  };
  if (!plan.active) return plan;
  const diag = (code: string, n: Node, message: string) => {
    if (
      !plan.diagnostics.some((d) => d.code === code && d.object === n.name && d.message === message)
    ) {
      plan.diagnostics.push({ code, object: n.name, message });
    }
  };

  // 1. The tape itself.
  for (const t of tapes) {
    const cfg = t.traits.get(HOUSE_TAPE_TRAIT)!;
    if (typeof cfg.asset !== 'string' || !HOUSE_TAPE_ASSETS.includes(cfg.asset)) {
      diag('HT_ASSET', t, HOUSE_TAPE_MESSAGES.asset);
    }
    const r = cfg.reader_url;
    const endpointOk =
      (typeof r === 'string' && r.trim().length > 0) ||
      (!!r &&
        typeof r === 'object' &&
        typeof (r as Cfg).ref === 'string' &&
        !!((r as Cfg).ref as string).trim());
    if (!endpointOk) diag('HT_ENDPOINT', t, HOUSE_TAPE_MESSAGES.endpoint);
    for (const f of ['reader_url', 'rpc', 'base_rpc']) {
      if (isDeniedHouseTapeHost(cfg[f])) diag('HT_DENIED', t, HOUSE_TAPE_MESSAGES.denied);
    }
    const label = cfg.label;
    if (typeof label !== 'string' || !HOUSE_TAPE_LABEL_PATTERN.test(label)) {
      diag('HT_LABEL', t, HOUSE_TAPE_MESSAGES.label('<pool>'));
    }
    if (cfg.source !== HOUSE_TAPE_SOURCE_CLASS) diag('HT_SOURCE', t, HOUSE_TAPE_MESSAGES.source);
    if (
      cfg.method !== undefined &&
      !(
        typeof cfg.method === 'string' &&
        HOUSE_TAPE_ALLOWED_METHODS.includes(cfg.method.toLowerCase())
      )
    ) {
      diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
    }
    if (Object.keys(cfg).some((k) => HOUSE_TAPE_BANNED_VERBS.includes(k))) {
      diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
    }
    for (const name of t.traits.keys()) {
      if (HOUSE_TAPE_BANNED_VERBS.includes(name))
        diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
    }
  }

  // 2. Actions on a tape and unguarded values, anywhere in the composition.
  const verbs = HOUSE_TAPE_BANNED_VERBS.join('|');
  const slots = HOUSE_TAPE_VALUE_SLOTS.join('|');
  for (const t of tapes) {
    const tn = escapeRe(t.name);
    const actionRe = new RegExp(`\\b${tn}\\s*\\.\\s*(?:${verbs})\\b`);
    const valueRe = new RegExp(`\\b${tn}\\.(?:${slots})\\b`);
    const guarded = (n: Node): boolean => {
      for (let x: Node | null = n; x; x = x.parent) {
        const w = x.traits.get('when');
        if (w && w.state === t.name && w.path === 'status' && w.eq === 'ok') return true;
      }
      return false;
    };
    for (const n of nodes) {
      for (const [name, cfg] of n.traits) {
        if (name === 'when') continue;
        const ss = strings(cfg);
        if (ss.some((s) => actionRe.test(s))) diag('HT_READ_ONLY', n, HOUSE_TAPE_MESSAGES.readOnly);
        if (n === t) continue;
        const bound =
          cfg.state === t.name &&
          typeof cfg.path === 'string' &&
          HOUSE_TAPE_VALUE_SLOTS.includes(String(cfg.path).split('.')[0]);
        if ((bound || ss.some((s) => valueRe.test(s))) && !guarded(n)) {
          diag('HT_STATUS_GUARD', n, HOUSE_TAPE_MESSAGES.statusGuard);
        }
      }
    }
  }

  // 3. Hypothetical-performance legend (CoS Q6 + Lawyer placement).
  const sites = nodes.flatMap(legendSites);
  for (const s of sites) {
    if (!legendTextOk(s.cfg.legend)) diag('HT_LEGEND_TEXT', s.node, HOUSE_TAPE_MESSAGES.legendText);
  }
  const isFigure = (n: Node): boolean => {
    if (n.traits.has(HOUSE_TAPE_TRAIT)) return false;
    if (TRIGGER.test(n.name)) return true;
    for (const [name, cfg] of n.traits) {
      if (name === 'when' || name === 'tooltip') continue;
      if (
        strings(cfg, new Set([...LEGEND_KEYS, 'tooltip', 'title'])).some((s) => TRIGGER.test(s))
      ) {
        return true;
      }
    }
    return false;
  };
  for (const f of nodes.filter(isFigure)) {
    if (sites.length === 0) {
      diag('HT_LEGEND_MISSING', f, HOUSE_TAPE_MESSAGES.legendMissing);
      continue;
    }
    const block = f.parent ?? f;
    const found = new Set<string>();
    const good: LegendSite[] = [];
    for (const s of sites) {
      const l = s.node;
      if (s.viaTooltip) {
        found.add('tooltip');
        continue;
      }
      const inBlock = isAncestorOrSelf(block, l);
      // Chain from the legend up to (not including) the block, or to the root when outside it.
      const chain: Node[] = [];
      for (let x: Node | null = l; x && x !== block; x = x.parent) chain.push(x);
      const foreign = chain.filter((x) => !isAncestorOrSelf(x, f));
      if (foreign.some(isLink)) {
        found.add('link');
        continue;
      }
      if (foreign.some((x) => tagOf(x) === 'footer')) {
        found.add('footer');
        continue;
      }
      if (inBlock && (isCollapsible(l, s.cfg) || foreign.some((x) => isCollapsible(x)))) {
        found.add('collapsible');
        continue;
      }
      if (l.page !== f.page) {
        found.add('separate page');
        continue;
      }
      if (!inBlock) {
        found.add('not in the same block');
        continue;
      }
      good.push(s);
    }
    if (good.length === 0) {
      if (found.size === 1 && found.has('collapsible')) {
        diag('HT_LEGEND_COLLAPSIBLE', f, HOUSE_TAPE_MESSAGES.legendCollapsible);
      } else {
        found.delete('collapsible');
        diag('HT_LEGEND_PLACEMENT', f, HOUSE_TAPE_MESSAGES.legendPlacement([...found].join(', ')));
      }
      continue;
    }
    const figSize = sizeRank(f);
    const figOpacity = opacityOf(f);
    const issues = (s: LegendSite): Array<[string, string]> => {
      const out: Array<[string, string]> = [];
      if (!legendTextOk(s.cfg.legend)) out.push(['HT_LEGEND_TEXT', HOUSE_TAPE_MESSAGES.legendText]);
      if (
        sizeRank(s.node, s.cfg) < figSize ||
        opacityOf(s.node) < figOpacity ||
        isHidden(s.node, s.cfg)
      ) {
        out.push(['HT_LEGEND_LEGIBILITY', HOUSE_TAPE_MESSAGES.legendLegibility]);
      }
      if (!contextOk(s.cfg)) out.push(['HT_LEGEND_CONTEXT', HOUSE_TAPE_MESSAGES.legendContext]);
      if ((surface === 'voice' || surface === 'video') && s.cfg.spoken !== true) {
        out.push(['HT_LEGEND_SPOKEN', HOUSE_TAPE_MESSAGES.legendSpoken]);
      }
      return out;
    };
    const clean = good.find((s) => issues(s).length === 0);
    if (!clean) {
      for (const [code, msg] of issues(good[0])) diag(code, f, msg);
      continue;
    }
    if (surface === 'voice' || surface === 'video') {
      plan.spokenLegends.push({
        figure: f.name,
        legend: clean.node.name,
        text: `${HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441} ${houseTapeLegendContext(clean.cfg)}`,
      });
    }
  }
  return plan;
}

/** Same as checkHouseTapeComposition, but any diagnostic is a compile error (thrown). */
export function assertHouseTapeComposition(
  composition: unknown,
  options: { surface?: HouseTapeSurface } = {}
): HouseTapePlan {
  const plan = checkHouseTapeComposition(composition, options);
  if (plan.diagnostics.length > 0) {
    throw new Error(
      plan.diagnostics
        .map((d) => `@house_tape [${d.code}] object "${d.object}": ${d.message}`)
        .join('\n')
    );
  }
  return plan;
}
