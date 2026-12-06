/**
 * @house_tape — read-only house BTC tape (stdlib trait, existing `@trait { ... }` form).
 *
 * A labelled BRIDGE: the value is a wrapped-BTC pool price, read from a Harbor-compatible
 * reader the user runs (fifteen-minute-ride `services/own-tape-reader`, READER_VERSION 0.1).
 * It is not BTC spot and not a native Bitcoin price. v1 binds ONLY to a reader URL the user
 * supplies (Chief Linguist Q1); HoloScript ships no endpoint of its own. BTC only (Q4).
 *
 * Until a reader-identity handshake exists (named gap, Chief Linguist R7), the output label is
 * "wrapped-BTC pool price (from your reader, unverified), ungraded" — not "house-computed".
 * Users never write the label (R2): the compiler builds it after a pool id (chain + 0x-address)
 * is validated. Free text in the label slot is a compile error. Spot is `measured`, TWAP
 * `derived` (Q3). A frozen, stale, empty, or invalid-clock tape reads UNKNOWN with a reason;
 * the last live number is never reused.
 *
 * The trait is read-only: it has no write, publish or feed API. The compiler rejects trading
 * stems on identifiers and member calls (R6 and its amendment).
 *
 * Allow-lists, not deny-lists (R8–R14): in a @house_tape composition, tape values reach the
 * screen only through two compiler-owned stdlib components. `@tape_price` shows the value with
 * its stamped label; `@tape_performance` (a direct child of the composition root) shows a
 * simulated figure with the 17 CFR 4.41(b)(1)(i) legend, n, period and label in ONE block with
 * fixed inline styles. Any other use of a tape value or trigger text, any style utility off the
 * allow-list, and any network source other than reader_url is a compile error.
 *
 * Spec: btc-tape language proposal (sha256 fd9468a6…), Chief Linguist rulings R1–R14 and the R6
 * amendment (8:55 PM MST Dec 5, 2026). Proving tests: HouseTapeCompiler.test.ts,
 * HouseTapeBypass.test.ts, HouseTapeR3.test.ts, HouseTapeTrait.test.ts.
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

/** The stdlib name of the constant above (authors never write the legend; R8). */
export const HOUSE_TAPE_LEGEND_NAME = 'HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441';

export const HOUSE_TAPE_TRAIT = 'house_tape';
/** Compiler-owned display components (R8). */
export const HOUSE_TAPE_PRICE_TRAIT = 'tape_price';
export const HOUSE_TAPE_PERFORMANCE_TRAIT = 'tape_performance';
/** Fields @tape_price may show. */
export const HOUSE_TAPE_PRICE_FIELDS: readonly string[] = ['pool_median', 'twap_15m'];
/** v1 assets (Q4: BTC only; ETH needs its own amendment). */
export const HOUSE_TAPE_ASSETS: readonly string[] = ['BTC'];
export const HOUSE_TAPE_SOURCE_CLASS = 'bridge' as const;
export const HOUSE_TAPE_GRADE = 'ungraded' as const;
/** Appended to every output label until Harbor's #647 shadow grade lands (Q5). */
export const HOUSE_TAPE_UNGRADED_SUFFIX = ', ungraded';

/**
 * Display label until a reader-identity handshake exists (Chief Linguist R7). Named gap:
 * "house-computed" returns once the reader proves it is Harbor's.
 */
export const HOUSE_TAPE_LABEL = 'wrapped-BTC pool price (from your reader, unverified)';
export const HOUSE_TAPE_OUTPUT_LABEL = `${HOUSE_TAPE_LABEL}${HOUSE_TAPE_UNGRADED_SUFFIX}`;

/** Chains a pool id may name (R11). */
export const HOUSE_TAPE_CHAINS: readonly string[] = [
  'ethereum',
  'base',
  'arbitrum',
  'optimism',
  'polygon',
];
/** Validated pool id: an allow-listed chain plus a 0x-address (40 hex chars) (R2, R11). */
export const HOUSE_TAPE_POOL_PATTERN =
  /^(?:ethereum|base|arbitrum|optimism|polygon):0x[0-9a-fA-F]{40}$/;

/** Q3: spot is measured (on-chain pool state), TWAP is derived. */
export const HOUSE_TAPE_PROVENANCE = Object.freeze({
  pool_median: 'measured',
  twap_15m: 'derived',
} as const);

/** Tape value slots (every pool_median* / twap*); only the owned components may show them (R8). */
export const HOUSE_TAPE_VALUE_SLOT_PATTERN = /^(pool_median|twap)([A-Za-z0-9_]*)$/i;

/** Harbor reader constants (reader.py) the tape mirrors. */
export const HOUSE_TAPE_BREAKER_BP = 75;
export const HOUSE_TAPE_STALE_BLOCK_S = 45;
export const HOUSE_TAPE_FRESH_SAMPLE_S = 30;
/** Construction floor (§4 Lawyer #3 analog). */
export const HOUSE_TAPE_FLOOR = Object.freeze({ pools: 3, wrappers: 2, quoteLegs: 2 });

/**
 * Read-only stems (R6 and its amendment). Matched case-insensitively per identifier segment
 * (camelCase, _ and - split): short stems (HOUSE_TAPE_SHORT_STEMS, including position) match a
 * whole segment only, so reposition and positioned are allowed; position and positionSize are
 * not. Longer stems match a segment prefix. Checked on trait names and keys on the tape object and on
 * every called member name in a tape composition. Text content is not checked.
 */
export const HOUSE_TAPE_BANNED_STEMS: readonly string[] = [
  'swap',
  'buy',
  'sell',
  'trade',
  'order',
  'bet',
  'wager',
  'stake',
  'bid',
  'fill',
  'execute',
  'long',
  'short',
  'position',
  // R6 amendment.
  'approve',
  'transfer',
  'send',
  'deposit',
  'withdraw',
  // Proposal §4 names mint, burn, seed_liquidity and pull_liquidity.
  'mint',
  'burn',
  'liquidity',
];
/** The only `method` values the tape accepts (§4: "any method other than read/GET"). */
export const HOUSE_TAPE_ALLOWED_METHODS: readonly string[] = ['get', 'read'];

/**
 * Host deny-list (§4, Lawyer #6): these registrable domains and every suffix/subdomain.
 * Host-based, so a `@wallet` provider named "coinbase" is not banned. PublicNode is NOT
 * on the list (Q7).
 */
export const HOUSE_TAPE_DENIED_DOMAINS: readonly string[] = ['kalshi.com', 'coinbase.com'];

/** Plain-word compile errors (proposal §6, with N4 wording; new messages drafted for R2–R7). */
export const HOUSE_TAPE_MESSAGES = Object.freeze({
  endpoint: 'This tape needs your reader address. HoloScript does not ship one.',
  scheme: 'This tape needs an absolute http or https reader address.',
  tooLong: 'This reader address is too long. Use one under 2048 characters.',
  publicIp:
    'This tape cannot use a public IP address as a source. Point it at your reader address.',
  label:
    "Don't write a label for this tape. HoloScript builds the label from your pool id (a chain and a 0x address).",
  pool: 'This tape needs a pool id on ethereum, base, arbitrum, optimism or polygon, then a 0x address (for example ethereum:0x followed by 40 hex digits).',
  source:
    'This tape is a bridge (wrapped-BTC pool data from your reader address), not a native Bitcoin price.',
  denied:
    'Kalshi and Coinbase cannot be used as a source for this tape. Point it at your reader address.',
  readOnly:
    'This tape is read-only. It cannot trade, place an order, bet, swap, or add or pull liquidity.',
  asset: 'This tape is BTC only in v1. ETH (labelled wrapped-ETH) needs its own amendment.',
  value:
    'Show tape values only with @tape_price or @tape_performance. Binds, charts, @each, @when and expressions on a tape value are not allowed.',
  componentTape:
    'This tape component must name a @house_tape object in this composition (tape: "<name>").',
  componentField: '@tape_price can show field "pool_median" or "twap_15m".',
  trigger: (word: string) =>
    `This text uses the word "${word}". Rephrase it, or put the figure inside @tape_performance.`,
  src: "An absolute src on an image, media or iframe makes a network request. This composition's only network source is the tape's reader address.",
  href: "A link in a tape composition may only be http or https to a host that isn't denied.",
  legend:
    'HoloScript writes the legend inside @tape_performance. Give it a figure, n (a positive whole number) and a period; do not write a legend yourself.',
  legendSpoken:
    'A voice or video target must speak the legend. Set spoken: true on @tape_performance, or this target cannot build.',
  placement:
    '@tape_performance must sit directly under the composition. Tape components take no other traits or children, and can only sit inside plain layout objects (@panel, @layout, @tailwind).',
  when: "@when cannot wrap a tape component. The component shows unknown on its own when the tape isn't ok.",
  style:
    'A tape composition only accepts the allow-listed layout utilities. Style objects, @theme, <style>, positioning, z-index, transforms, negative margins, overflow or clip, heights, font sizes, colours and opacity are not allowed.',
  network:
    "This composition's only network source is the tape's reader address. Remove other fetches, endpoints and ${...} interpolation.",
  target:
    'This compile target cannot check @house_tape, so it cannot build a composition that uses it. Use the Native2D (HTML or React) or Next.js target.',
});

/** Closed runtime reason mapping (proposal §3 and §6; R4 clock invalid). */
export const HOUSE_TAPE_REASONS = Object.freeze({
  tripped: (bp: string) => `freeze gate: second-pool divergence ${bp} is over 75 bp`,
  stale: 'stale: the newest block is older than 45 seconds',
  noData: 'no pool data',
  notFresh: 'stale: the last sample is older than 30 seconds',
  singleSet: 'only one pool set; the freeze gate cannot run',
  floor:
    'not enough pools to trust this tape (need at least 3 pools, 2 wrappers, and 2 quote legs).',
  clockInvalid: 'clock invalid',
  unknownState: (s: string) => `unknown breaker state: ${s}`,
});

// ── URL / host helpers (R3, R12: capped and linear) ─────────────────────────────────────────────

/** Input caps (R12). Anything longer is rejected before it is classified. */
export const HOUSE_TAPE_LIMITS = Object.freeze({ url: 2048, host: 253, labels: 127 });

function normalizeHost(host: string): string {
  const h = host.trim().toLowerCase();
  let end = h.length;
  while (end > 0 && h.charCodeAt(end - 1) === 46) end--;
  return h.slice(0, end);
}

/** Linear suffix check: the host equals a denied domain or ends with "." + it (R3, R12). */
function hostDenied(host: string): boolean {
  const h = normalizeHost(host);
  return HOUSE_TAPE_DENIED_DOMAINS.some((d) => h === d || h.endsWith('.' + d));
}

function hostTooBig(host: string): boolean {
  if (host.length > HOUSE_TAPE_LIMITS.host) return true;
  let labels = 1;
  for (let i = 0; i < host.length; i++) if (host.charCodeAt(i) === 46) labels++;
  return labels > HOUSE_TAPE_LIMITS.labels;
}

function ipv4Octets(host: string): number[] | null {
  if (host.length > 15 || !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
  const o = host.split('.').map((n) => Number(n));
  if (o.some((n) => n > 255)) return null;
  return o;
}

function stripBrackets(h: string): string {
  return h.startsWith('[') && h.endsWith(']') ? h.slice(1, -1) : h;
}

function isLoopbackOrPrivateIp(host: string): boolean {
  const h = stripBrackets(normalizeHost(host));
  if (h === 'localhost' || h.endsWith('.localhost')) return true;
  const o = ipv4Octets(h);
  if (o) {
    if (o[0] === 127 || o[0] === 10 || o[0] === 0) return true;
    if (o[0] === 192 && o[1] === 168) return true;
    if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true;
    if (o[0] === 169 && o[1] === 254) return true;
    return false;
  }
  if (h === '::1' || h === '::') return true;
  if (h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
  if (h.startsWith('::ffff:')) return isLoopbackOrPrivateIp(h.slice(7));
  return false;
}

function isIpLiteral(host: string): boolean {
  const h = stripBrackets(normalizeHost(host));
  if (ipv4Octets(h)) return true;
  return h.includes(':') && h.length <= 45 && /^[0-9a-f:.]+$/i.test(h);
}

export type HouseTapeUrlIssue = 'scheme' | 'denied' | 'public_ip' | 'malformed' | 'too_long';

/**
 * Parse a literal with URL(). Absolute http(s) only. Hosts are lowercased, trailing dots
 * stripped, and IDNA-normalised by URL(), then checked against the deny-list (equal or a
 * subdomain). Loopback and private IPs are allowed; public IP literals are rejected (R3).
 * Inputs over HOUSE_TAPE_LIMITS are rejected first (R12).
 */
export function classifyHouseTapeUrl(
  raw: unknown
): { ok: true; url: URL; host: string } | { ok: false; issue: HouseTapeUrlIssue } {
  if (typeof raw !== 'string') return { ok: false, issue: 'malformed' };
  if (raw.length > HOUSE_TAPE_LIMITS.url) return { ok: false, issue: 'too_long' };
  const s = raw.trim();
  if (!s) return { ok: false, issue: 'malformed' };
  if (s.startsWith('//') || !/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    // Still name a denied host hiding in a schemeless or protocol-relative value.
    const body = s.startsWith('//') ? s.slice(2) : s;
    let end = 0;
    while (end < body.length && !'/:?#'.includes(body[end])) end++;
    const host = normalizeHost(body.slice(0, end));
    if (host && hostDenied(host)) return { ok: false, issue: 'denied' };
    return { ok: false, issue: 'scheme' };
  }
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return { ok: false, issue: 'malformed' };
  }
  const host = normalizeHost(url.hostname);
  if (host && hostTooBig(host)) return { ok: false, issue: 'too_long' };
  if (host && hostDenied(host)) return { ok: false, issue: 'denied' };
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, issue: 'scheme' };
  if (!host) return { ok: false, issue: 'malformed' };
  if (isIpLiteral(host) && !isLoopbackOrPrivateIp(host)) return { ok: false, issue: 'public_ip' };
  return { ok: true, url, host };
}

function messageForIssue(issue: HouseTapeUrlIssue): string {
  if (issue === 'denied') return HOUSE_TAPE_MESSAGES.denied;
  if (issue === 'public_ip') return HOUSE_TAPE_MESSAGES.publicIp;
  if (issue === 'scheme') return HOUSE_TAPE_MESSAGES.scheme;
  if (issue === 'too_long') return HOUSE_TAPE_MESSAGES.tooLong;
  return HOUSE_TAPE_MESSAGES.endpoint;
}

/** True when `url` points at a denied host (Kalshi or Coinbase, the domain or a subdomain). */
export function isDeniedHouseTapeHost(url: unknown): boolean {
  if (typeof url !== 'string' || !url) return false;
  const c = classifyHouseTapeUrl(url);
  return !c.ok && c.issue === 'denied';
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
  /** Ignored: the runtime label is always HOUSE_TAPE_OUTPUT_LABEL (R7). Kept for call-site compat. */
  label?: string;
  /** Wall clock in epoch seconds; used to age a Harbor second row (`t`). */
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
  /** True when an age or clock value was present but non-finite, negative, or in the future (R4, R14). */
  clockInvalid: boolean;
  version: string | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function ageOrInvalid(v: unknown): { age: number | null; clockInvalid: boolean } {
  if (v === undefined || v === null) return { age: null, clockInvalid: false };
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0)
    return { age: null, clockInvalid: true };
  return { age: v, clockInvalid: false };
}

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
    let clockInvalid = false;
    let ageS: number | null = null;
    if (nowS !== undefined) {
      if (typeof nowS !== 'number' || !Number.isFinite(nowS) || nowS < 0) {
        clockInvalid = true;
      } else if (t === null || t < 0) {
        clockInvalid = true;
      } else {
        // R14: a future timestamp (negative age) is a clock error, never "fresh".
        const age = nowS - t;
        if (!Number.isFinite(age) || age < 0) clockInvalid = true;
        else ageS = age;
      }
    }
    const twap = ageOrInvalid(p.twap_age_s);
    if (twap.clockInvalid) clockInvalid = true;
    return {
      computed: p.computed_price,
      twap: p.twap_15m,
      twapAge: twap.age,
      breaker: normalizeBreaker(p.breaker),
      pools: comps.length,
      wrappers: new Set(comps.map((c) => c?.wrapper).filter((w) => typeof w === 'string')).size,
      quoteLegs: new Set(comps.map((c) => c?.quote).filter((q) => typeof q === 'string')).size,
      ageS,
      clockInvalid,
      version: typeof p.version === 'string' ? p.version : null,
    };
  }
  const assets = p.assets as Record<string, unknown> | undefined;
  const a = assets && typeof assets === 'object' ? (assets.BTC as Record<string, unknown>) : null;
  if (!a || typeof a !== 'object') return null;
  const age = ageOrInvalid(a.age_s);
  const twap = ageOrInvalid(a.twap_age_s);
  return {
    computed: a.computed,
    twap: a.twap_15m,
    twapAge: twap.age,
    breaker: normalizeBreaker(a.breaker),
    pools: num(a.pools),
    wrappers: null,
    quoteLegs: null,
    ageS: age.age,
    clockInvalid: age.clockInvalid || twap.clockInvalid,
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
  const n = normalize(payload, options.nowS);
  const base = {
    asset: 'BTC' as const,
    twap_age_s: null as number | null,
    age_s: n?.ageS ?? null,
    breaker: n?.breaker ?? { state: 'no_data', divergence_bp: null },
    pools: n?.pools ?? null,
    version: n?.version ?? null,
    label: HOUSE_TAPE_OUTPUT_LABEL,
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
  const classified = classifyHouseTapeUrl(options.readerUrl);
  if (!classified.ok) return unknown(messageForIssue(classified.issue));
  if (n?.clockInvalid) return unknown(HOUSE_TAPE_REASONS.clockInvalid);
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

// ── Compile-time check (allow-lists, R8–R14) ────────────────────────────────────────────────────

export type HouseTapeSurface = 'visual' | 'voice' | 'video';

export interface HouseTapeDiagnostic {
  code: string;
  object: string;
  message: string;
}

export interface HouseTapePlan {
  /** True when the composition declares a @house_tape or a tape component. */
  active: boolean;
  tapes: string[];
  diagnostics: HouseTapeDiagnostic[];
  /** Voice/video only: the script each @tape_performance must speak (legend + n/period + label). */
  spokenLegends: Array<{ figure: string; legend: string; text: string }>;
}

type Cfg = Record<string, unknown>;
interface Node {
  obj: Cfg;
  name: string;
  traits: Map<string, Cfg>;
  parent: Node | null;
}

/** traitsOf: keep string configs and @tailwind("cls") / { _arg0 } the way extractTraits does. */
function asTraitConfig(name: string, config: unknown): Cfg {
  if (typeof config === 'string') {
    return name === 'tailwind' ? { classes: config } : { value: config };
  }
  if (config && typeof config === 'object') {
    const c = config as Cfg;
    if (name === 'tailwind' && typeof c.classes !== 'string' && typeof c._arg0 === 'string') {
      return { ...c, classes: c._arg0 };
    }
    return c;
  }
  return {};
}

function traitsOf(obj: Cfg): Map<string, Cfg> {
  const m = new Map<string, Cfg>();
  const ts = obj.traits as Array<{ name?: string; config?: unknown }> | undefined;
  for (const t of ts ?? []) {
    if (t && typeof t.name === 'string') m.set(t.name, asTraitConfig(t.name, t.config));
  }
  return m;
}

function childrenOf(obj: Cfg): Cfg[] {
  const c = (obj.children ?? obj.objects) as unknown;
  return Array.isArray(c) ? (c as Cfg[]) : [];
}

function rootsOf(composition: unknown, objects?: unknown[]): Cfg[] {
  const c = (composition ?? {}) as Cfg;
  const ui = c.ui as Cfg | undefined;
  const out: Cfg[] = [];
  const seen = new Set<unknown>();
  const add = (xs: unknown) => {
    if (!Array.isArray(xs)) return;
    for (const x of xs) {
      if (x && typeof x === 'object' && !seen.has(x)) {
        seen.add(x);
        out.push(x as Cfg);
      }
    }
  };
  add(ui?.elements);
  add(c.objects);
  for (const g of (Array.isArray(c.spatialGroups) ? c.spatialGroups : []) as Cfg[]) {
    add(g?.objects);
  }
  add(objects);
  return out;
}

function walk(roots: Cfg[]): Node[] {
  const out: Node[] = [];
  const visit = (obj: Cfg, parent: Node | null) => {
    const node: Node = { obj, name: String(obj.name ?? ''), traits: traitsOf(obj), parent };
    out.push(node);
    for (const ch of childrenOf(obj)) if (ch && typeof ch === 'object') visit(ch, node);
  };
  for (const r of roots) visit(r, null);
  return out;
}

/** Every (key, string) pair under `v`, iteratively (no recursion depth limit to hit). */
function stringEntries(v: unknown, key = ''): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const stack: Array<[string, unknown]> = [[key, v]];
  while (stack.length) {
    const [k, x] = stack.pop()!;
    if (typeof x === 'string') out.push([k, x]);
    else if (Array.isArray(x)) for (const y of x) stack.push([k, y]);
    else if (x && typeof x === 'object') {
      for (const [kk, y] of Object.entries(x as Cfg)) stack.push([kk, y]);
    }
  }
  return out;
}

/** Every key name under `v` (iterative). */
function keyNames(v: unknown): string[] {
  const out: string[] = [];
  const stack: unknown[] = [v];
  while (stack.length) {
    const x = stack.pop();
    if (Array.isArray(x)) for (const y of x) stack.push(y);
    else if (x && typeof x === 'object') {
      for (const [kk, y] of Object.entries(x as Cfg)) {
        out.push(kk);
        stack.push(y);
      }
    }
  }
  return out;
}

function propertyStrings(n: Node): Array<[string, string]> {
  const props = n.obj.properties as unknown;
  if (!Array.isArray(props)) return [];
  const out: Array<[string, string]> = [];
  for (const p of props as Cfg[]) {
    if (p && typeof p === 'object') {
      for (const e of stringEntries(p.value, String(p.key ?? ''))) out.push(e);
    }
  }
  return out;
}

// ── Allow-lists (R9, R10) ───────────────────────────────────────────────────────────────────────

const SPACING = [
  '0',
  '0.5',
  '1',
  '1.5',
  '2',
  '2.5',
  '3',
  '3.5',
  '4',
  '5',
  '6',
  '8',
  '10',
  '12',
  '16',
];

function buildStyleAllowlist(): string[] {
  const out: string[] = [
    'block',
    'flex',
    'grid',
    'flex-row',
    'flex-col',
    'flex-wrap',
    'flex-1',
    'items-start',
    'items-center',
    'items-end',
    'items-stretch',
    'items-baseline',
    'justify-start',
    'justify-center',
    'justify-end',
    'justify-between',
    'justify-around',
    'justify-evenly',
    'self-start',
    'self-center',
    'self-end',
    'self-stretch',
    'mx-auto',
    'w-full',
    'w-auto',
    'min-w-0',
    'text-left',
    'text-center',
    'text-right',
    'font-normal',
    'font-medium',
    'font-semibold',
    'font-bold',
    'tabular-nums',
    'rounded',
    'rounded-none',
    'rounded-sm',
    'rounded-md',
    'rounded-lg',
    'rounded-xl',
    'rounded-2xl',
    'rounded-full',
    'border',
    'border-0',
    'border-2',
    'shadow',
    'shadow-sm',
    'shadow-md',
    'shadow-lg',
  ];
  for (const n of ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12']) {
    out.push(`grid-cols-${n}`);
  }
  for (const s of [
    'sm',
    'md',
    'lg',
    'xl',
    '2xl',
    '3xl',
    '4xl',
    '5xl',
    '6xl',
    '7xl',
    'full',
    'prose',
  ]) {
    out.push(`max-w-${s}`);
  }
  for (const p of [
    'p',
    'px',
    'py',
    'pt',
    'pb',
    'pl',
    'pr',
    'm',
    'mx',
    'my',
    'mt',
    'mb',
    'ml',
    'mr',
  ]) {
    for (const s of SPACING) out.push(`${p}-${s}`);
  }
  for (const g of ['gap', 'gap-x', 'gap-y', 'space-x', 'space-y']) {
    for (const s of SPACING) out.push(`${g}-${s}`);
  }
  return out;
}

/**
 * The only utility classes a @house_tape composition accepts (R9), exact match, no variant
 * prefixes (md:, hover:), no `!`, no arbitrary `[...]` values. Layout, spacing (non-negative),
 * alignment, font weight, borders, rounding and shadows only: no positioning, z-index,
 * transforms, negative margins, overflow/clip/line-clamp, heights, font sizes, colours or opacity.
 */
export const HOUSE_TAPE_STYLE_ALLOWLIST: ReadonlySet<string> = new Set(buildStyleAllowlist());

/** @panel tags a tape composition accepts (R9). `style`, `script`, `iframe`, `details`… are not. */
export const HOUSE_TAPE_PANEL_TAGS: ReadonlySet<string> = new Set([
  'div',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'nav',
  'ul',
  'ol',
  'li',
  'p',
  'span',
  'h1',
  'h2',
  'h3',
  'h4',
]);

const LAYOUT_ENUMS: Record<string, ReadonlySet<string>> = {
  flex: new Set(['row', 'column']),
  justify: new Set([
    'start',
    'center',
    'end',
    'flex-start',
    'flex-end',
    'space-between',
    'space-around',
    'space-evenly',
  ]),
  align: new Set(['start', 'center', 'end', 'flex-start', 'flex-end', 'stretch', 'baseline']),
};

function layoutOk(cfg: Cfg): boolean {
  for (const [k, v] of Object.entries(cfg)) {
    if (k in LAYOUT_ENUMS) {
      if (typeof v !== 'string' || !LAYOUT_ENUMS[k].has(v)) return false;
    } else if (k === 'grid') {
      if (v !== true) return false;
    } else if (k === 'columns') {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 12) return false;
    } else if (k === 'gap' || k === 'padding') {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 64) return false;
    } else {
      return false;
    }
  }
  return true;
}

/** Trait names that open a second network source (R10). */
const NETWORK_TRAITS: ReadonlySet<string> = new Set([
  'fetch',
  'http',
  'http_client',
  'httpclient',
  'websocket',
  'socket',
  'sse',
  'eventsource',
  'graphql',
  'rpc',
  'api',
  'request',
  'xhr',
]);
/** Config keys that name a network endpoint (R10). Only @house_tape `reader_url` is allowed. */
const NETWORK_KEYS: ReadonlySet<string> = new Set([
  'endpoint',
  'endpoints',
  'url',
  'uri',
  'rpc',
  'base_rpc',
  'ws',
  'wss',
  'websocket',
  'socket',
  'api',
  'api_url',
  'base_url',
  'baseurl',
]);
const STYLE_KEYS: ReadonlySet<string> = new Set(['style', 'styles', 'classname', 'class', 'css']);
/** Keys whose strings are display text: no verb or value-slot check on them (R6). */
const TEXT_KEYS: ReadonlySet<string> = new Set([
  'content',
  'text',
  'title',
  'placeholder',
  'alt',
  'description',
  'caption',
  'aria_label',
  'figure',
  'period',
  'note',
]);
/** Traits an ancestor of @tape_price may carry (plain layout only, R9). */
const ANCESTOR_TRAITS: ReadonlySet<string> = new Set(['panel', 'layout', 'tailwind']);

// ── Triggers (R8) ───────────────────────────────────────────────────────────────────────────────

const ZERO_WIDTH = /[\u00AD\u200B-\u200F\u2060\uFEFF]/g;
/**
 * Case-insensitive simulated-performance trigger (R8): profit(s), loss(es), return(s), ROI, P/L,
 * P&L, PnL / pnl_*, backtest(ed|ing|s) incl. back-test, win/hit rate, would have / would've /
 * wouldve, paper(s). Linear: no nested quantifiers; input is normalised first.
 */
const TRIGGER =
  /(?:^|[^a-z0-9])((?:profits?|loss(?:es)?|returns?|roi|p ?\/ ?l|p ?& ?l|pnl|back ?test(?:ed|ing|s)?|win ?rate|hit ?rate|would have|would've|wouldve|papers?))(?![a-z0-9])/;

function normalizeText(s: string): string {
  return s
    .normalize('NFKC')
    .replace(ZERO_WIDTH, '')
    .replace(/&amp;|&#0*38;|&#x0*26;/gi, '&')
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .toLowerCase()
    .replace(/[_\-\s]+/g, ' ');
}

/** The trigger word matched in `s`, or null. The compile error names this word (A4). */
export function houseTapeTriggerMatch(s: string): string | null {
  const m = normalizeText(s).match(TRIGGER);
  return m ? m[1] : null;
}

export function houseTapeTriggerHit(s: string): boolean {
  return houseTapeTriggerMatch(s) !== null;
}

// ── Identifier scanning (R6 amendment, R8) — single pass, linear ───────────────────────────────

interface Tok {
  k: 'id' | 'str' | 'p';
  v: string;
}

function tokenize(s: string): Tok[] {
  const out: Tok[] = [];
  const n = s.length;
  let i = 0;
  while (i < n) {
    const c = s.charCodeAt(i);
    const ch = s[i];
    if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36) {
      let j = i + 1;
      while (j < n) {
        const d = s.charCodeAt(j);
        if (
          (d >= 65 && d <= 90) ||
          (d >= 97 && d <= 122) ||
          (d >= 48 && d <= 57) ||
          d === 95 ||
          d === 36
        )
          j++;
        else break;
      }
      out.push({ k: 'id', v: s.slice(i, j) });
      i = j;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < n && s[j] !== ch) j += s[j] === '\\' ? 2 : 1;
      out.push({ k: 'str', v: s.slice(i + 1, Math.min(j, n)) });
      i = j + 1;
    } else if (c <= 32) {
      i++;
    } else if (c >= 48 && c <= 57) {
      let j = i + 1;
      while (j < n && /[0-9.]/.test(s[j])) j++;
      i = j;
    } else {
      out.push({ k: 'p', v: ch });
      i++;
    }
  }
  return out;
}

/** Short stems match whole identifier segments only; longer stems match a segment prefix. */
export const HOUSE_TAPE_SHORT_STEMS: readonly string[] = [
  'bet',
  'buy',
  'bid',
  'long',
  'short',
  'fill',
  'position',
];

function segments(ident: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < ident.length; i++) {
    const ch = ident[i];
    const isUpper = ch >= 'A' && ch <= 'Z';
    const isLower = ch >= 'a' && ch <= 'z';
    if (!isUpper && !isLower) {
      if (cur) out.push(cur);
      cur = '';
      continue;
    }
    if (isUpper && cur) {
      const prev = ident[i - 1];
      const next = ident[i + 1];
      const prevLower = prev >= 'a' && prev <= 'z';
      const nextLower = next !== undefined && next >= 'a' && next <= 'z';
      const prevUpper = prev >= 'A' && prev <= 'Z';
      if (prevLower || (prevUpper && nextLower)) {
        out.push(cur);
        cur = '';
      }
    }
    cur += ch;
  }
  if (cur) out.push(cur);
  return out.map((x) => x.toLowerCase());
}

export function identHasBannedStem(ident: string): boolean {
  for (const seg of segments(ident)) {
    for (const stem of HOUSE_TAPE_BANNED_STEMS) {
      const short = HOUSE_TAPE_SHORT_STEMS.includes(stem);
      if (short ? seg === stem : seg.startsWith(stem)) return true;
    }
  }
  return false;
}

/**
 * Member names a code string calls: `a.b(`, `a?.b(`, `a["b"](`, a[`b`](, a['s'+'wap'](, and
 * bare calls `name(`. Parenthesised receivers and whitespace are normalised by the tokenizer.
 */
function calledNames(toks: Tok[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.k === 'id' && toks[i + 1]?.k === 'p' && toks[i + 1].v === '(') out.push(t.v);
    if (t.k === 'p' && t.v === '[') {
      let j = i + 1;
      let name = '';
      let ok = false;
      while (j < toks.length) {
        const u = toks[j];
        if (u.k === 'str') {
          name += u.v;
          ok = true;
        } else if (!(u.k === 'p' && u.v === '+')) break;
        j++;
      }
      if (ok && toks[j]?.k === 'p' && toks[j].v === ']' && toks[j + 1]?.v === '(') out.push(name);
    }
  }
  return out;
}

function mentionsIdent(toks: Tok[], name: string): boolean {
  const lower = name.toLowerCase();
  for (const t of toks) if (t.k === 'id' && t.v.toLowerCase() === lower) return true;
  return false;
}

function mentionsValueSlot(toks: Tok[]): boolean {
  for (const t of toks) if (t.k === 'id' && HOUSE_TAPE_VALUE_SLOT_PATTERN.test(t.v)) return true;
  for (const t of toks) if (t.k === 'str' && HOUSE_TAPE_VALUE_SLOT_PATTERN.test(t.v)) return true;
  return false;
}

function classesOf(cfg: Cfg | undefined): string[] {
  if (!cfg) return [];
  const raw = cfg.classes ?? cfg.value ?? cfg._arg0;
  return typeof raw === 'string' ? raw.split(/\s+/).filter(Boolean) : [];
}

function tagOf(n: Node): string {
  const t = n.traits.get('panel')?.tag ?? n.traits.get('theme')?.tag ?? n.obj.type;
  return typeof t === 'string' ? t.toLowerCase() : '';
}

/** Machine-readable stamp the compiler puts on a tape element after validation (R1, R7). */
export function houseTapeDescriptor(cfg: Record<string, unknown>): Record<string, unknown> {
  const r = cfg.reader_url;
  const reader =
    typeof r === 'string' ? r : r && typeof r === 'object' ? { ref: (r as Cfg).ref } : null;
  return {
    asset: cfg.asset,
    label: HOUSE_TAPE_OUTPUT_LABEL,
    source: HOUSE_TAPE_SOURCE_CLASS,
    grade: HOUSE_TAPE_GRADE,
    pool: typeof cfg.pool === 'string' ? cfg.pool : null,
    reader,
    provenance: HOUSE_TAPE_PROVENANCE,
  };
}

/** The line HoloScript prints under the legend in @tape_performance: n, period and the label. */
/** Marks n and period as author-typed, not house-computed (A7). */
export const HOUSE_TAPE_AUTHOR_NOTE = 'entered by author';

export function houseTapeLegendContext(cfg: { n?: unknown; period?: unknown }): string {
  return `n=${String(cfg.n)}; period ${String(cfg.period)}; ${HOUSE_TAPE_AUTHOR_NOTE}; ${HOUSE_TAPE_OUTPUT_LABEL}`;
}

/** What the compiler renders for one @tape_performance (after validation). */
export function houseTapePerformanceBlock(cfg: Cfg): {
  tape: string;
  figure: string;
  legend: string;
  context: string;
} {
  return {
    tape: String(cfg.tape ?? ''),
    figure: String(cfg.figure ?? ''),
    legend: HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441,
    context: houseTapeLegendContext(cfg),
  };
}

/** What the compiler renders for one @tape_price (after validation). Value is UNKNOWN until wired. */
export function houseTapePriceBlock(cfg: Cfg): {
  tape: string;
  field: string;
  provenance: string;
  label: string;
  value: string;
} {
  const field = String(cfg.field ?? '');
  return {
    tape: String(cfg.tape ?? ''),
    field,
    provenance: (HOUSE_TAPE_PROVENANCE as Record<string, string>)[field] ?? 'unknown',
    label: HOUSE_TAPE_OUTPUT_LABEL,
    value: 'UNKNOWN',
  };
}

const isTapeComponent = (n: Node) =>
  n.traits.has(HOUSE_TAPE_PRICE_TRAIT) || n.traits.has(HOUSE_TAPE_PERFORMANCE_TRAIT);

/** Does this composition (or these objects) declare a @house_tape or a tape component? */
export function compositionHasHouseTape(composition: unknown, objects?: unknown[]): boolean {
  const stack = rootsOf(composition, objects);
  while (stack.length) {
    const o = stack.pop()!;
    const t = traitsOf(o);
    if (
      t.has(HOUSE_TAPE_TRAIT) ||
      t.has(HOUSE_TAPE_PRICE_TRAIT) ||
      t.has(HOUSE_TAPE_PERFORMANCE_TRAIT)
    ) {
      return true;
    }
    for (const ch of childrenOf(o)) if (ch && typeof ch === 'object') stack.push(ch);
  }
  return false;
}

/**
 * Compile-time rules for a composition that declares @house_tape (R8–R14 allow-lists, plus the
 * tape config rules from §3/§4, Q1, R2, R3, R6, R11). Returns every diagnostic; the caller decides.
 */
function isAbsoluteUrl(s: string): boolean {
  const v = s.trim();
  return v.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(v);
}

/** href: only http(s) to a host that is not denied; javascript: and data: are errors (A10). */
function hrefStatus(s: string): 'ok' | 'denied' | 'bad' {
  const v = s.trim();
  if (!v || !isAbsoluteUrl(v)) return 'ok';
  let url: URL;
  try {
    url = new URL(v.startsWith('//') ? 'https:' + v : v);
  } catch {
    return 'bad';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'bad';
  if (hostDenied(url.hostname)) return 'denied';
  return 'ok';
}

export function checkHouseTapeComposition(
  composition: unknown,
  options: { surface?: HouseTapeSurface; objects?: unknown[] } = {}
): HouseTapePlan {
  const surface = options.surface ?? 'visual';
  const nodes = walk(rootsOf(composition, options.objects));
  const tapes = nodes.filter((n) => n.traits.has(HOUSE_TAPE_TRAIT));
  const plan: HouseTapePlan = {
    active: tapes.length > 0 || nodes.some(isTapeComponent),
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
  const tapeNames = new Set(tapes.map((t) => t.name));

  // 1. The tape itself (§3/§4, Q1, R2, R3, R10, R11).
  for (const t of tapes) {
    const cfg = t.traits.get(HOUSE_TAPE_TRAIT)!;
    if (typeof cfg.asset !== 'string' || !HOUSE_TAPE_ASSETS.includes(cfg.asset)) {
      diag('HT_ASSET', t, HOUSE_TAPE_MESSAGES.asset);
    }
    const r = cfg.reader_url;
    const isRef =
      !!r &&
      typeof r === 'object' &&
      typeof (r as Cfg).ref === 'string' &&
      !!String((r as Cfg).ref).trim();
    if (typeof r === 'string') {
      if (r.includes('${')) diag('HT_NETWORK', t, HOUSE_TAPE_MESSAGES.network);
      const classified = classifyHouseTapeUrl(r);
      if (!classified.ok) diag('HT_ENDPOINT', t, messageForIssue(classified.issue));
    } else if (!isRef) {
      diag('HT_ENDPOINT', t, HOUSE_TAPE_MESSAGES.endpoint);
    }
    for (const f of ['rpc', 'base_rpc'] as const) {
      if (cfg[f] === undefined) continue;
      diag('HT_NETWORK', t, HOUSE_TAPE_MESSAGES.network);
      const v = cfg[f];
      if (typeof v === 'string') {
        const classified = classifyHouseTapeUrl(v);
        if (!classified.ok && classified.issue === 'denied') {
          diag('HT_ENDPOINT', t, HOUSE_TAPE_MESSAGES.denied);
        }
      }
    }
    if (cfg.label !== undefined) diag('HT_LABEL', t, HOUSE_TAPE_MESSAGES.label);
    if (
      typeof cfg.pool !== 'string' ||
      cfg.pool.length > 128 ||
      !HOUSE_TAPE_POOL_PATTERN.test(cfg.pool)
    ) {
      diag('HT_POOL', t, HOUSE_TAPE_MESSAGES.pool);
    }
    if (cfg.source !== undefined && cfg.source !== HOUSE_TAPE_SOURCE_CLASS) {
      diag('HT_SOURCE', t, HOUSE_TAPE_MESSAGES.source);
    }
    if (
      cfg.method !== undefined &&
      !(
        typeof cfg.method === 'string' &&
        HOUSE_TAPE_ALLOWED_METHODS.includes(cfg.method.toLowerCase())
      )
    ) {
      diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
    }
    if (keyNames(cfg).some(identHasBannedStem))
      diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
    for (const name of t.traits.keys()) {
      if (name !== HOUSE_TAPE_TRAIT && identHasBannedStem(name)) {
        diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
      }
    }
  }

  for (const n of nodes) {
    const ownTape = n.traits.get(HOUSE_TAPE_TRAIT);
    const price = n.traits.get(HOUSE_TAPE_PRICE_TRAIT);
    const performance = n.traits.get(HOUSE_TAPE_PERFORMANCE_TRAIT);

    // 2. Object names (R8 trigger list includes pnl_* identifiers).
    {
      const word = houseTapeTriggerMatch(n.name);
      if (word) diag('HT_TRIGGER', n, HOUSE_TAPE_MESSAGES.trigger(word));
    }

    // 3. Owned components (R8, R9, R13).
    if (price || performance) {
      const cfg = (price ?? performance)!;
      const tapeRef = cfg.tape;
      if (typeof tapeRef !== 'string' || !tapeNames.has(tapeRef)) {
        diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.componentTape);
      }
      if (price && !HOUSE_TAPE_PRICE_FIELDS.includes(String(price.field))) {
        diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.componentField);
      }
      if (performance) {
        if (n.parent !== null) diag('HT_PLACEMENT', n, HOUSE_TAPE_MESSAGES.placement);
        const figure = performance.figure;
        const nOk =
          typeof performance.n === 'number' && Number.isInteger(performance.n) && performance.n > 0;
        const periodOk =
          typeof performance.period === 'string' &&
          !!performance.period.trim() &&
          performance.period.length <= 128;
        const figureOk = typeof figure === 'string' && !!figure.trim() && figure.length <= 512;
        if (!nOk || !periodOk || !figureOk) diag('HT_LEGEND', n, HOUSE_TAPE_MESSAGES.legend);
        if (surface !== 'visual') {
          if (performance.spoken !== true)
            diag('HT_LEGEND_SPOKEN', n, HOUSE_TAPE_MESSAGES.legendSpoken);
          else {
            const b = houseTapePerformanceBlock(performance);
            plan.spokenLegends.push({
              figure: n.name,
              legend: b.legend,
              text: `${b.legend} ${b.context}`,
            });
          }
        }
      }
      for (const name of n.traits.keys()) {
        if (name === HOUSE_TAPE_PRICE_TRAIT || name === HOUSE_TAPE_PERFORMANCE_TRAIT) continue;
        diag(
          name === 'when' ? 'HT_WHEN' : 'HT_PLACEMENT',
          n,
          name === 'when' ? HOUSE_TAPE_MESSAGES.when : HOUSE_TAPE_MESSAGES.placement
        );
      }
      if (price && performance) diag('HT_PLACEMENT', n, HOUSE_TAPE_MESSAGES.placement);
      if (childrenOf(n.obj).length > 0) diag('HT_PLACEMENT', n, HOUSE_TAPE_MESSAGES.placement);
      for (let a = n.parent; a; a = a.parent) {
        for (const name of a.traits.keys()) {
          if (ANCESTOR_TRAITS.has(name)) continue;
          diag(
            name === 'when' ? 'HT_WHEN' : 'HT_PLACEMENT',
            a,
            name === 'when' ? HOUSE_TAPE_MESSAGES.when : HOUSE_TAPE_MESSAGES.placement
          );
        }
      }
    }

    // 4. Per-trait rules: network (R10), style (R9), legend (R8), values (R8), verbs (R6).
    for (const [traitName, cfg] of n.traits) {
      const isOwnTapeCfg = traitName === HOUSE_TAPE_TRAIT && cfg === ownTape;
      const isComponentCfg =
        traitName === HOUSE_TAPE_PRICE_TRAIT || traitName === HOUSE_TAPE_PERFORMANCE_TRAIT;

      if (NETWORK_TRAITS.has(traitName.toLowerCase()))
        diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
      if (traitName === 'theme') diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
      if (traitName === 'tailwind') {
        for (const cls of classesOf(cfg)) {
          if (!HOUSE_TAPE_STYLE_ALLOWLIST.has(cls)) {
            diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
            break;
          }
        }
      }
      if (traitName === 'layout' && !layoutOk(cfg)) diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
      if (
        traitName === 'panel' &&
        typeof cfg.tag === 'string' &&
        !HOUSE_TAPE_PANEL_TAGS.has(cfg.tag.toLowerCase())
      ) {
        diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
      }

      for (const k of keyNames(cfg)) {
        const kl = k.toLowerCase();
        if (STYLE_KEYS.has(kl)) diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
        if (NETWORK_KEYS.has(kl) && !isOwnTapeCfg)
          diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
        if (kl === 'legend') diag('HT_LEGEND', n, HOUSE_TAPE_MESSAGES.legend);
      }

      const entries = stringEntries(cfg);
      for (const [key, s] of entries) {
        const kl = key.toLowerCase();
        if (s.includes('${')) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
        if (!(traitName === HOUSE_TAPE_PERFORMANCE_TRAIT && kl === 'figure')) {
          const word = houseTapeTriggerMatch(s);
          if (word) diag('HT_TRIGGER', n, HOUSE_TAPE_MESSAGES.trigger(word));
        }
        if (kl === 'src' && isAbsoluteUrl(s)) {
          diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.src);
        }
        if (kl === 'href') {
          const st = hrefStatus(s);
          if (st === 'denied') diag('HT_DENIED', n, HOUSE_TAPE_MESSAGES.denied);
          else if (st === 'bad') diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.href);
        }
        if (isOwnTapeCfg || (isComponentCfg && kl === 'tape') || (isComponentCfg && kl === 'field'))
          continue;
        if (s.length > 65_536) {
          diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
          continue;
        }
        const toks = tokenize(s);
        for (const tn of tapeNames) {
          if (mentionsIdent(toks, tn)) diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
        }
        if (!TEXT_KEYS.has(kl)) {
          if (mentionsValueSlot(toks)) diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
          if (calledNames(toks).some(identHasBannedStem))
            diag('HT_READ_ONLY', n, HOUSE_TAPE_MESSAGES.readOnly);
        }
      }
    }

    // 5. Object properties count as configuration too (Mapping r2 B3(c)).
    for (const [key, s] of propertyStrings(n)) {
      if (s.includes('${')) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
      if (NETWORK_KEYS.has(key.toLowerCase())) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
      {
        const word = houseTapeTriggerMatch(s);
        if (word) diag('HT_TRIGGER', n, HOUSE_TAPE_MESSAGES.trigger(word));
      }
      if (key.toLowerCase() === 'src' && isAbsoluteUrl(s)) {
        diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.src);
      }
      if (key.toLowerCase() === 'href') {
        const st = hrefStatus(s);
        if (st === 'denied') diag('HT_DENIED', n, HOUSE_TAPE_MESSAGES.denied);
        else if (st === 'bad') diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.href);
      }
      const toks = tokenize(s.length > 65_536 ? '' : s);
      for (const tn of tapeNames)
        if (mentionsIdent(toks, tn)) diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
    }

    // 6. Any other style-bearing tag (<style>, <script>…) via theme/panel/type.
    const tag = tagOf(n);
    if (
      tag &&
      !HOUSE_TAPE_PANEL_TAGS.has(tag) &&
      (n.traits.has('panel') || n.traits.has('theme'))
    ) {
      diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
    }
    scanState(n, n.obj.state);
  }

  // A10: composition.state (and template state) is walked for triggers, ${}, endpoint keys
  // and the src/href deny-list, so a state string cannot bypass R8.
  const comp = (composition ?? {}) as Cfg;
  const stateOwner: Node = {
    obj: comp,
    name: String(comp.name ?? 'state'),
    traits: new Map(),
    parent: null,
  };
  scanState(stateOwner, comp.state);
  for (const t of (Array.isArray(comp.templates) ? comp.templates : []) as Cfg[]) {
    const tn: Node = {
      obj: t,
      name: String(t.name ?? 'template'),
      traits: new Map(),
      parent: null,
    };
    scanState(tn, t.state);
  }

  return plan;

  function scanState(n: Node, v: unknown) {
    if (v == null) return;
    // HoloState is { type: 'State', properties: [{ key, value }] }; walk by property key
    // so endpoint/src/href names are visible (a raw object walk would see only "value").
    const props = (v as Cfg).properties;
    const entries: Array<[string, string]> = Array.isArray(props)
      ? props.flatMap((p) =>
          p && typeof p === 'object'
            ? stringEntries((p as Cfg).value, String((p as Cfg).key ?? ''))
            : []
        )
      : stringEntries(v);
    for (const [key, s] of entries) {
      const kl = key.toLowerCase();
      if (s.includes('${')) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
      if (NETWORK_KEYS.has(kl)) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
      const word = houseTapeTriggerMatch(s);
      if (word) diag('HT_TRIGGER', n, HOUSE_TAPE_MESSAGES.trigger(word));
      if (kl === 'src' && isAbsoluteUrl(s)) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.src);
      if (kl === 'href') {
        const st = hrefStatus(s);
        if (st === 'denied') diag('HT_DENIED', n, HOUSE_TAPE_MESSAGES.denied);
        else if (st === 'bad') diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.href);
      }
    }
  }
}

/** Same as checkHouseTapeComposition, but any diagnostic is a compile error (thrown). */
export function assertHouseTapeComposition(
  composition: unknown,
  options: { surface?: HouseTapeSurface; objects?: unknown[] } = {}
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

/**
 * R14: a compile target without the shared validator calls this first. Any @house_tape,
 * @tape_price or @tape_performance makes the target refuse with a plain error.
 */
export function rejectHouseTapeForTarget(composition: unknown, target: string): void {
  if (compositionHasHouseTape(composition)) {
    throw new Error(`@house_tape [HT_TARGET] ${target}: ${HOUSE_TAPE_MESSAGES.target}`);
  }
}
