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
 * stems on identifiers (R6). If a composition holding a tape shows a simulated P&L, hit rate,
 * "would have" or other triggering figure, the compiler INJECTS the 17 CFR 4.41(b)(1)(i)
 * legend as the immediate next sibling of the figure, with fixed styling (R5).
 *
 * Spec: btc-tape language proposal (sha256 a5b7b662…), including Chief Linguist rulings R1–R7
 * (8:08 PM MST Dec 5, 2026) and Release notes N1–N4. Proving tests: HouseTapeCompiler.test.ts,
 * HouseTapeBypass.test.ts, HouseTapeTrait.test.ts.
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

/** The stdlib name an author may write in a `legend` field to name the constant above. */
export const HOUSE_TAPE_LEGEND_NAME = 'HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441';

export const HOUSE_TAPE_TRAIT = 'house_tape';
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

/** Validated pool id: a chain name plus a 0x-address (40 hex chars). One line, no spaces (R2). */
export const HOUSE_TAPE_POOL_PATTERN = /^[a-z][a-z0-9-]*:0x[0-9a-fA-F]{40}$/;

/** Q3: spot is measured (on-chain pool state), TWAP is derived. */
export const HOUSE_TAPE_PROVENANCE = Object.freeze({
  pool_median: 'measured',
  twap_15m: 'derived',
} as const);

/** Value slots that may only be shown under a status guard (§3, R6: every pool_median* / twap*). */
export const HOUSE_TAPE_VALUE_SLOT_PATTERN = /^(pool_median|twap)([A-Za-z0-9_]*)$/i;

/** Harbor reader constants (reader.py) the tape mirrors. */
export const HOUSE_TAPE_BREAKER_BP = 75;
export const HOUSE_TAPE_STALE_BLOCK_S = 45;
export const HOUSE_TAPE_FRESH_SAMPLE_S = 30;
/** Construction floor (§4 Lawyer #3 analog). */
export const HOUSE_TAPE_FLOOR = Object.freeze({ pools: 3, wrappers: 2, quoteLegs: 2 });

/**
 * Read-only stems (R6). Matched case-insensitively as identifier stems (trait names, keys,
 * member and bracket access). Text content is not checked.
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
  // Proposal §4 also names these; R6 widens the check but does not drop them.
  'mint',
  'burn',
  'seed',
  'pull',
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
  publicIp:
    'This tape cannot use a public IP address as a source. Point it at your reader address.',
  label:
    "Don't write a label for this tape. HoloScript builds the label from your pool id (a chain and a 0x address).",
  pool: 'This tape needs a pool id as a chain name and a 0x address (for example ethereum:0x followed by 40 hex digits).',
  source:
    'This tape is a bridge (wrapped-BTC pool data over your RPC), not a native Bitcoin price.',
  denied:
    'Kalshi and Coinbase cannot be used as a source for this tape. Point it at your reader address.',
  readOnly:
    'This tape is read-only. It cannot trade, place an order, bet, swap, or add or pull liquidity.',
  statusGuard:
    "Don't show this price as live unless its status is ok. When the freeze gate trips or the data is stale, show unknown and the reason.",
  asset: 'This tape is BTC only in v1. ETH (labelled wrapped-ETH) needs its own amendment.',
  legendMissing:
    'This figure is a simulated P&L, hit rate or "would have" number, so it needs the hypothetical-performance legend in the same block. Put n and the period on the figure; HoloScript places the legend.',
  legendText:
    'The legend must be the stdlib text HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441, word for word. It cannot be rewritten.',
  legendStyle:
    'HoloScript places the legend with fixed styling. Do not add your own style or trait on the legend.',
  legendCarrier:
    'A triggering figure cannot sit inside @slot, @semantic_entity or @semantic_layout: those paths cannot inject the legend.',
  legendContext:
    'Next to the legend, show n and the period (for example n: 12 period: "2026-11-01 to 2026-11-30"). HoloScript adds "from your reader, unverified; ungraded".',
  legendSpoken:
    'A voice or video target must speak the legend. Set spoken: true on the figure, or this target cannot build.',
  pathUnvalidated:
    'This path cannot emit a @house_tape composition because it cannot run the shared tape validator.',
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

// ── URL / host helpers (R3) ─────────────────────────────────────────────────────────────────────

function normalizeHost(host: string): string {
  let h = host.trim().toLowerCase();
  while (h.endsWith('.')) h = h.slice(0, -1);
  return h;
}

function hostSuffixes(host: string): string[] {
  const h = normalizeHost(host);
  if (!h) return [];
  const labels = h.split('.').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < labels.length; i++) out.push(labels.slice(i).join('.'));
  return out;
}

function hostDenied(host: string): boolean {
  const suffixes = new Set(hostSuffixes(host));
  return HOUSE_TAPE_DENIED_DOMAINS.some((d) => suffixes.has(normalizeHost(d)));
}

function ipv4Octets(host: string): number[] | null {
  if (!/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return null;
  const o = host.split('.').map((n) => Number(n));
  if (o.some((n) => n > 255)) return null;
  return o;
}

function isLoopbackOrPrivateIp(host: string): boolean {
  const h = normalizeHost(host).replace(/^\[|\]$/g, '');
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
  if (/^fe80:/i.test(h) || /^fc/i.test(h) || /^fd/i.test(h)) return true;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(h);
  if (mapped) return isLoopbackOrPrivateIp(mapped[1]);
  return false;
}

function isIpLiteral(host: string): boolean {
  const h = normalizeHost(host).replace(/^\[|\]$/g, '');
  if (ipv4Octets(h)) return true;
  return h.includes(':') && /^[0-9a-f:]+$/i.test(h);
}

export type HouseTapeUrlIssue = 'scheme' | 'denied' | 'public_ip' | 'malformed';

/**
 * Parse a literal with URL(). Absolute http(s) only. Hosts are lowercased, trailing dots
 * stripped, and IDNA-normalised by URL(). Every host suffix is checked against the deny-list.
 * Loopback and private IPs are allowed; public IP literals are rejected (R3).
 */
export function classifyHouseTapeUrl(
  raw: unknown
): { ok: true; url: URL; host: string } | { ok: false; issue: HouseTapeUrlIssue } {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, issue: 'malformed' };
  const s = raw.trim();
  if (s.startsWith('//') || !/^[a-z][a-z0-9+.-]*:/i.test(s)) {
    // Still catch a denied host hiding in a schemeless or protocol-relative value.
    const hostMatch = /(?:\/\/)?([^/:?#]+)/.exec(s);
    const host = hostMatch ? normalizeHost(hostMatch[1]) : '';
    if (host && hostDenied(host)) return { ok: false, issue: 'denied' };
    return { ok: false, issue: 'scheme' };
  }
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return { ok: false, issue: 'malformed' };
  }
  const earlyHost = normalizeHost(url.hostname);
  if (earlyHost && hostDenied(earlyHost)) return { ok: false, issue: 'denied' };
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, issue: 'scheme' };
  const host = normalizeHost(url.hostname);
  if (!host) return { ok: false, issue: 'malformed' };
  if (hostDenied(host)) return { ok: false, issue: 'denied' };
  if (isIpLiteral(host) && !isLoopbackOrPrivateIp(host)) return { ok: false, issue: 'public_ip' };
  return { ok: true, url, host };
}

function messageForIssue(issue: HouseTapeUrlIssue): string {
  if (issue === 'denied') return HOUSE_TAPE_MESSAGES.denied;
  if (issue === 'public_ip') return HOUSE_TAPE_MESSAGES.publicIp;
  if (issue === 'scheme') return HOUSE_TAPE_MESSAGES.scheme;
  return HOUSE_TAPE_MESSAGES.endpoint;
}

/** True when `url` points at a denied host (Kalshi or Coinbase, any suffix/subdomain). */
export function isDeniedHouseTapeHost(url: unknown): boolean {
  if (typeof url !== 'string' || !url) return false;
  const c = classifyHouseTapeUrl(url);
  if (c.ok) return false;
  if (c.issue === 'denied') return true;
  const hostMatch = /(?:[a-z][a-z0-9+.-]*:\/\/|\/\/)?([^/:?#]+)/i.exec(url.trim());
  const host = hostMatch ? normalizeHost(hostMatch[1]) : '';
  return !!host && hostDenied(host);
}

/** A string that should be treated as a URL literal in a tape composition (R3: scan every URL). */
export function looksLikeUrlLiteral(s: string): boolean {
  const t = s.trim();
  if (!t) return false;
  if (/^https?:\/\//i.test(t) || t.startsWith('//')) return true;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return true;
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]|$)/i.test(t)) return true;
  if (/^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:[/?#]|$)/.test(t)) return true;
  return false;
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
  /** True when an age or clock value was present but non-finite or negative (R4). */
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
      if (typeof nowS !== 'number' || !Number.isFinite(nowS)) {
        clockInvalid = true;
      } else if (t === null) {
        clockInvalid = true;
      } else {
        const age = nowS - t;
        if (!Number.isFinite(age)) clockInvalid = true;
        else ageS = age < 0 ? 0 : age;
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

export interface HouseTapeInjection {
  legend: string;
  context: string;
  when: { state: string; path: string; eq: unknown } | null;
}

type Cfg = Record<string, unknown>;
interface Node {
  obj: Cfg;
  name: string;
  traits: Map<string, Cfg>;
  parent: Node | null;
  page: Node | null;
}

/** Widened trigger list (R5). Case-insensitive. */
const TRIGGER = new RegExp(
  [
    String.raw`\bp\s*&\s*l\b`,
    String.raw`\bpnl\b`,
    String.raw`\bprofit\b`,
    String.raw`\bloss\b`,
    String.raw`\breturn\b`,
    String.raw`\bbacktest\b`,
    String.raw`\bwin[\s_-]*rate\b`,
    String.raw`\bhit[\s_-]*rate\b`,
    String.raw`\bhitrate\b`,
    String.raw`\bwould[\s_\-]*have\b`,
    String.raw`\bwould've\b`,
    String.raw`\bwould\u2019ve\b`,
    String.raw`\bpaper\b`,
  ].join('|'),
  'i'
);

const LEGEND_KEYS = new Set(['legend', 'n', 'period', 'spoken']);

const HIDE_TOKENS = new Set([
  'hidden',
  'sr-only',
  'invisible',
  'collapse',
  'opacity-0',
  'scale-0',
  'scale-x-0',
  'scale-y-0',
  'h-0',
  'w-0',
  'size-0',
  'max-h-0',
  'max-w-0',
  'text-transparent',
  'text-opacity-0',
]);

function classHides(c: string): boolean {
  const token = c.split(':').pop() ?? c;
  if (HIDE_TOKENS.has(token) || HIDE_TOKENS.has(c)) return true;
  if (/^opacity-\[0*\.?0*\]$/.test(token)) return true;
  if (/^text-\[0*1px\]$/.test(token)) return true;
  if (/(?:^|-)(?:left|top|right|bottom)-\[-?\d{4,}px\]$/.test(token)) return true;
  if (/^-?translate-(?:x-|y-)?full$/.test(token)) return true;
  return false;
}

function identHasBannedStem(ident: string): boolean {
  if (!ident) return false;
  const parts = ident
    .split(/[^A-Za-z0-9]+|(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/)
    .filter(Boolean)
    .map((p) => p.toLowerCase());
  const whole = ident.toLowerCase();
  return HOUSE_TAPE_BANNED_STEMS.some(
    (stem) => parts.some((p) => p === stem || p.startsWith(stem)) || whole.startsWith(stem)
  );
}

function keysHaveBannedStem(v: unknown, depth = 0): boolean {
  if (depth > 8 || !v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some((x) => keysHaveBannedStem(x, depth + 1));
  for (const [k, val] of Object.entries(v as Cfg)) {
    if (identHasBannedStem(k)) return true;
    if (keysHaveBannedStem(val, depth + 1)) return true;
  }
  return false;
}

/** traitsOf: keep string configs and @tailwind("cls") / { _arg0 } the way extractTraits does (N1). */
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

function walk(roots: Cfg[]): Node[] {
  const out: Node[] = [];
  const visit = (obj: Cfg, parent: Node | null) => {
    const traits = traitsOf(obj);
    const node: Node = { obj, name: String(obj.name ?? ''), traits, parent, page: null };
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

function tagOf(n: Node): string {
  const t = n.traits.get('panel')?.tag ?? n.traits.get('theme')?.tag ?? n.obj.type;
  return typeof t === 'string' ? t.toLowerCase() : '';
}

function classesOf(n: Node): string[] {
  const out: string[] = [];
  const tw = n.traits.get('tailwind');
  if (typeof tw?.classes === 'string') out.push(...tw.classes.split(/\s+/));
  else if (typeof tw?._arg0 === 'string') out.push(...String(tw._arg0).split(/\s+/));
  const th = n.traits.get('theme');
  if (typeof th?.className === 'string') out.push(...th.className.split(/\s+/));
  return out.filter(Boolean);
}

function isHiddenClassed(n: Node): boolean {
  return classesOf(n).some(classHides);
}

function isStyledLegend(n: Node, cfg: Cfg): boolean {
  const allowedOnText = new Set(['legend', 'n', 'period', 'spoken', 'content']);
  for (const k of Object.keys(cfg)) {
    if (!allowedOnText.has(k)) return true;
  }
  if (
    n.traits.has('tailwind') ||
    n.traits.has('theme') ||
    n.traits.has('link') ||
    n.traits.has('panel')
  ) {
    return true;
  }
  for (const name of n.traits.keys()) {
    if (name !== 'text' && name !== 'when' && name !== HOUSE_TAPE_TRAIT) return true;
  }
  if (isHiddenClassed(n)) return true;
  return false;
}

function isSlotOrSemantic(n: Node): boolean {
  return n.traits.has('slot') || n.traits.has('semantic_entity') || n.traits.has('semantic_layout');
}

function isForbiddenCarrier(n: Node): boolean {
  const tag = tagOf(n);
  if (isSlotOrSemantic(n)) return true;
  if (n.traits.has('link') || tag === 'a' || tag === 'link') return true;
  if (tag === 'footer' || tag === 'details' || tag === 'summary') return true;
  return false;
}

function ancestorHas(n: Node, pred: (x: Node) => boolean, includeSelf = true): boolean {
  for (let x: Node | null = includeSelf ? n : n.parent; x; x = x.parent) if (pred(x)) return true;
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

function contextFrom(node: Node): Cfg | null {
  for (const cfg of node.traits.values()) {
    if (contextOk(cfg)) return cfg;
  }
  return null;
}

/** The line kept next to the legend: n, the period, and the R7 stamp. */
export function houseTapeLegendContext(cfg: { n?: unknown; period?: unknown }): string {
  return `n=${String(cfg.n)}; period ${String(cfg.period)}; from your reader, unverified; ungraded`;
}

function nestedLegendCfgs(cfg: Cfg, acc: Cfg[] = []): Cfg[] {
  if ('legend' in cfg) acc.push(cfg);
  for (const k of ['tooltip', 'title']) {
    const sub = cfg[k];
    if (sub && typeof sub === 'object') nestedLegendCfgs(sub as Cfg, acc);
  }
  return acc;
}

function legendTextOk(v: unknown): boolean {
  if (v === HOUSE_TAPE_LEGEND_NAME) return true;
  if (v && typeof v === 'object') {
    const ref = (v as Cfg).ref;
    return ref === HOUSE_TAPE_LEGEND_NAME || ref === `stdlib.${HOUSE_TAPE_LEGEND_NAME}`;
  }
  return false;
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

function whenOf(n: Node): { state: string; path: string; eq: unknown } | null {
  const w = n.traits.get('when');
  if (!w || typeof w.state !== 'string') return null;
  return { state: String(w.state), path: String(w.path ?? ''), eq: w.eq };
}

/**
 * After validation has passed: the injection the compiler emits as the immediate next sibling
 * of a triggering figure (R5). Returns null when the object does not carry n/period.
 */
export function houseTapeInjectionFor(obj: unknown): HouseTapeInjection | null {
  const traits = traitsOf((obj ?? {}) as Cfg);
  const fake: Node = {
    obj: (obj ?? {}) as Cfg,
    name: String(((obj ?? {}) as Cfg).name ?? ''),
    traits,
    parent: null,
    page: null,
  };
  const ctx = contextFrom(fake);
  if (!ctx) return null;
  const hasLegend = [...traits.values()].some((c) => 'legend' in c);
  const bound = [...traits.values()].some(
    (c) =>
      typeof c.path === 'string' &&
      HOUSE_TAPE_VALUE_SLOT_PATTERN.test(String(c.path).split('.').pop() ?? '')
  );
  const textHit = strings(
    Object.fromEntries([...traits.entries()].filter(([k]) => k !== 'when')),
    new Set([...LEGEND_KEYS])
  ).some((s) => TRIGGER.test(s));
  const nameHit = TRIGGER.test(fake.name);
  if (!hasLegend && !bound && !textHit && !nameHit) return null;
  return {
    legend: HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441,
    context: houseTapeLegendContext(ctx),
    when: whenOf(fake),
  };
}

/** Kept for the compiler's "does this composition declare a tape?" check without a full walk. */
export function compositionHasHouseTape(composition: unknown, objects?: unknown[]): boolean {
  const c = (composition ?? {}) as Cfg;
  const ui = c.ui as Cfg | undefined;
  const roots = ((ui?.elements as Cfg[] | undefined) ??
    (c.objects as Cfg[] | undefined) ??
    (objects as Cfg[] | undefined) ??
    []) as Cfg[];
  const visit = (o: Cfg): boolean => {
    if (traitsOf(o).has(HOUSE_TAPE_TRAIT)) return true;
    return childrenOf(o).some(visit);
  };
  return roots.some((o) => o && typeof o === 'object' && visit(o));
}

function actionMentionsTape(s: string, tapeName: string): boolean {
  const n = tapeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stem = HOUSE_TAPE_BANNED_STEMS.join('|');
  const forms = [
    new RegExp(String.raw`\b${n}\s*\??\s*\.\s*(${stem})[A-Za-z0-9_]*\b`, 'i'),
    new RegExp(String.raw`\b${n}\s*\??\s*\[\s*['"](${stem})[A-Za-z0-9_]*['"]\s*\]`, 'i'),
  ];
  return forms.some((re) => re.test(s));
}

function valueMentionsTape(s: string, tapeName: string, aliases: Set<string>): boolean {
  const names = [tapeName, ...aliases].map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const name = names.join('|');
  const slot = String.raw`(?:pool_median|twap)[A-Za-z0-9_]*`;
  const forms = [
    new RegExp(String.raw`\b(?:${name})\s*\??\s*\.\s*${slot}\b`, 'i'),
    new RegExp(String.raw`\b(?:${name})\s*\??\s*\[\s*['"]${slot}['"]\s*\]`, 'i'),
  ];
  return forms.some((re) => re.test(s));
}

function eachAliases(nodes: Node[], tapeName: string): Map<Node, Set<string>> {
  const map = new Map<Node, Set<string>>();
  for (const n of nodes) {
    const each = n.traits.get('each');
    if (!each) continue;
    const state = String(each.state ?? '');
    const as = String(each.as ?? 'item');
    const root = state.split('.')[0];
    if (root === tapeName) {
      const set = map.get(n) ?? new Set<string>();
      set.add(as);
      map.set(n, set);
    }
  }
  for (const n of nodes) {
    const inherited = new Set<string>();
    for (let x: Node | null = n; x; x = x.parent) {
      const s = map.get(x);
      if (s) for (const a of s) inherited.add(a);
    }
    if (inherited.size) map.set(n, inherited);
  }
  return map;
}

function guardedFor(n: Node, tapeName: string): boolean {
  for (let x: Node | null = n; x; x = x.parent) {
    const w = x.traits.get('when');
    if (!w) continue;
    const state = String(w.state ?? '');
    const path = String(w.path ?? '');
    if (state === tapeName && path === 'status' && w.eq === 'ok') return true;
  }
  return false;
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
    const isRef =
      !!r &&
      typeof r === 'object' &&
      typeof (r as Cfg).ref === 'string' &&
      !!String((r as Cfg).ref).trim();
    if (typeof r === 'string') {
      const classified = classifyHouseTapeUrl(r);
      if (!classified.ok) diag('HT_ENDPOINT', t, messageForIssue(classified.issue));
    } else if (!isRef) {
      diag('HT_ENDPOINT', t, HOUSE_TAPE_MESSAGES.endpoint);
    }
    for (const f of ['rpc', 'base_rpc'] as const) {
      const v = cfg[f];
      if (typeof v === 'string' && v.trim()) {
        const classified = classifyHouseTapeUrl(v);
        if (!classified.ok) diag('HT_ENDPOINT', t, messageForIssue(classified.issue));
      }
    }
    if (cfg.label !== undefined) diag('HT_LABEL', t, HOUSE_TAPE_MESSAGES.label);
    if (typeof cfg.pool !== 'string' || !HOUSE_TAPE_POOL_PATTERN.test(cfg.pool)) {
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
    if (keysHaveBannedStem(cfg)) diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
    for (const name of t.traits.keys()) {
      if (name !== HOUSE_TAPE_TRAIT && identHasBannedStem(name)) {
        diag('HT_READ_ONLY', t, HOUSE_TAPE_MESSAGES.readOnly);
      }
    }
  }

  // 2. Scan every URL literal in the composition (R3).
  for (const n of nodes) {
    for (const [name, cfg] of n.traits) {
      if (name === HOUSE_TAPE_TRAIT) continue;
      for (const s of strings(cfg)) {
        if (!looksLikeUrlLiteral(s)) continue;
        const classified = classifyHouseTapeUrl(s);
        if (!classified.ok) diag('HT_DENIED', n, messageForIssue(classified.issue));
      }
    }
  }

  // 3. Actions on a tape and unguarded values (R6).
  for (const t of tapes) {
    const aliases = eachAliases(nodes, t.name);
    for (const n of nodes) {
      for (const [name, cfg] of n.traits) {
        if (name === 'when') continue;
        const ss = strings(cfg);
        if (ss.some((s) => actionMentionsTape(s, t.name))) {
          diag('HT_READ_ONLY', n, HOUSE_TAPE_MESSAGES.readOnly);
        }
        const alias = aliases.get(n) ?? new Set<string>();
        const bound =
          typeof cfg.path === 'string' &&
          HOUSE_TAPE_VALUE_SLOT_PATTERN.test(String(cfg.path).split('.').pop() ?? '') &&
          (cfg.state === t.name || alias.has(String(cfg.state ?? '')));
        const mentioned = ss.some((s) => valueMentionsTape(s, t.name, alias));
        if ((bound || mentioned) && !guardedFor(n, t.name)) {
          diag('HT_STATUS_GUARD', n, HOUSE_TAPE_MESSAGES.statusGuard);
        }
      }
    }
  }

  // 4. Triggering figures (R5): n/period required; compiler injects; no user style; no slot/semantic.
  const isFigure = (n: Node): boolean => {
    if (TRIGGER.test(n.name)) return true;
    for (const [name, cfg] of n.traits) {
      if (name === 'when' || name === 'tooltip') continue;
      if (
        strings(cfg, new Set([...LEGEND_KEYS, 'tooltip', 'title'])).some((s) => TRIGGER.test(s))
      ) {
        return true;
      }
      if (
        typeof cfg.path === 'string' &&
        HOUSE_TAPE_VALUE_SLOT_PATTERN.test(String(cfg.path).split('.').pop() ?? '') &&
        tapes.some((t) => cfg.state === t.name)
      ) {
        return true;
      }
    }
    return false;
  };

  for (const f of nodes.filter(isFigure)) {
    if (ancestorHas(f, isSlotOrSemantic, true)) {
      diag('HT_LEGEND_CARRIER', f, HOUSE_TAPE_MESSAGES.legendCarrier);
    }
    const ctx = contextFrom(f);
    if (!ctx) diag('HT_LEGEND_CONTEXT', f, HOUSE_TAPE_MESSAGES.legendContext);
    for (const cfg of f.traits.values()) {
      for (const lc of nestedLegendCfgs(cfg)) {
        if (!legendTextOk(lc.legend)) diag('HT_LEGEND_TEXT', f, HOUSE_TAPE_MESSAGES.legendText);
        // A legend nested under tooltip/title is a disallowed placement.
        if (lc !== cfg || isStyledLegend(f, cfg)) {
          diag('HT_LEGEND_STYLE', f, HOUSE_TAPE_MESSAGES.legendStyle);
        }
      }
    }
    if (ctx && (surface === 'voice' || surface === 'video')) {
      const spoken = [...f.traits.values()].some((c) => c.spoken === true);
      if (!spoken) diag('HT_LEGEND_SPOKEN', f, HOUSE_TAPE_MESSAGES.legendSpoken);
      else {
        plan.spokenLegends.push({
          figure: f.name,
          legend: '(injected)',
          text: `${HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441} ${houseTapeLegendContext(ctx)}`,
        });
      }
    }
  }

  // User-authored legend objects: styling or a forbidden carrier is an error.
  for (const n of nodes) {
    for (const cfg of n.traits.values()) {
      const lcs = nestedLegendCfgs(cfg);
      if (lcs.length === 0) continue;
      for (const lc of lcs) {
        if (!legendTextOk(lc.legend)) diag('HT_LEGEND_TEXT', n, HOUSE_TAPE_MESSAGES.legendText);
        if (lc !== cfg || isStyledLegend(n, cfg) || isHiddenClassed(n)) {
          diag('HT_LEGEND_STYLE', n, HOUSE_TAPE_MESSAGES.legendStyle);
        }
      }
      if (ancestorHas(n, isForbiddenCarrier, true)) {
        diag('HT_LEGEND_STYLE', n, HOUSE_TAPE_MESSAGES.legendStyle);
      }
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
