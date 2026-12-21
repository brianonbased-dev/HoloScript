/**
 * @house_tape — read-only BTC/WETH display tape (stdlib trait, existing `@trait { ... }` form).
 *
 * A labelled BRIDGE: the value is a wrapped-BTC pool price, read from a Harbor-compatible
 * reader the user runs (fifteen-minute-ride `services/own-tape-reader`, READER_VERSION 0.3).
 * It is not BTC spot and not a native Bitcoin price. v1 binds ONLY to a reader URL the user
 * supplies (Chief Linguist Q1); HoloScript ships no endpoint of its own. Closed BTC/ETH map (2026-12-17 clerk conditions, docs/house-tape-clerk-conditions-2026-12-17.md; not Lawyer's six).
 * HoloScript fetches nothing; the host reads only the reader address it supplies
 * and hands the payload in. Without that host read, the dial stays UNKNOWN.
 *
 * Until a reader-identity handshake exists (named gap, Chief Linguist R7), the output label is
 * "wrapped-BTC pool price (from your reader, unverified), ungraded" — not "house-computed".
 * Users never write the label (R2): the compiler builds it after a pool id (chain + 0x-address)
 * is validated. Free text in the label slot is a compile error. Reader value and TWAP are `derived`; computed is wmean or median-fallback, not a pool median. A frozen, stale, empty, or invalid-clock tape reads UNKNOWN with a reason;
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
export const HOUSE_TAPE_PRICE_FIELDS: readonly string[] = ['reader_value', 'twap_15m'];
export type HouseTapeAsset = 'BTC' | 'ETH';
export const HOUSE_TAPE_ASSETS: readonly HouseTapeAsset[] = ['BTC', 'ETH'];
export const HOUSE_TAPE_READER_VERSION = '0.3' as const;
export const HOUSE_TAPE_SOURCE_CLASS = 'bridge' as const;
export const HOUSE_TAPE_GRADE = 'ungraded' as const;
/** Appended to every output label until Harbor's #647 shadow grade lands (Q5). */
export const HOUSE_TAPE_UNGRADED_SUFFIX = ', ungraded';

/**
 * Display label until a reader-identity handshake exists (Chief Linguist R7). Named gap:
 * "house-computed" returns once the reader proves it is Harbor's.
 */
export const HOUSE_TAPE_LABEL = 'wrapped-BTC pool price (from your reader, unverified)';
export const HOUSE_TAPE_LABELS = Object.freeze({
  BTC: HOUSE_TAPE_LABEL,
  ETH: 'WETH pool price (from your reader, unverified)',
} as const);
export function houseTapeOutputLabel(asset: HouseTapeAsset): string {
  const label = HOUSE_TAPE_ASSETS.includes(asset)
    ? HOUSE_TAPE_LABELS[asset]
    : 'unknown tape asset (from your reader, unverified)';
  return `${label}${HOUSE_TAPE_UNGRADED_SUFFIX}; not spot, not a contract's settlement`;
}
export const HOUSE_TAPE_OUTPUT_LABEL = houseTapeOutputLabel('BTC');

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

/** Reader value (wmean/median-fallback) and TWAP are derived. */
export const HOUSE_TAPE_PROVENANCE = Object.freeze({
  reader_value: 'derived',
  twap_15m: 'derived',
} as const);

/** Tape value slots (every pool_median* / twap*); only the owned components may show them (R8). */
export const HOUSE_TAPE_VALUE_SLOT_PATTERN = /^(pool_median|reader_value|computed_price|computed|twap)([A-Za-z0-9_]*)$/i;

/** Harbor reader constants (reader.py) the tape mirrors. */
export const HOUSE_TAPE_BREAKER_BP = 75;
export const HOUSE_TAPE_STALE_BLOCK_S = 45;
export const HOUSE_TAPE_FRESH_SAMPLE_S = 30;
/** Construction floor (§4 Lawyer #3 analog). */
export const HOUSE_TAPE_FLOOR = Object.freeze({ pools: 3, wrappers: 2, quoteLegs: 2 });
export const HOUSE_TAPE_FLOORS = Object.freeze({
  BTC: HOUSE_TAPE_FLOOR,
  // WETH is the only ETH wrapper form; quote-2 evidenced 2026-12-14..16.
  ETH: Object.freeze({ pools: 3, wrappers: 1, quoteLegs: 2 }),
});
/** TWAP refreshes at most every 60s in reader v0.3; 180s is three intervals. */
export const HOUSE_TAPE_TWAP_FRESH_S = 180;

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
  // R6 reconciled (9:50 PM MST): defence in depth once R15 removes handlers.
  'bridge',
  'lend',
  'borrow',
  'leverage',
  'margin',
  'liquidate',
  'redeem',
  'settle',
  // Proposal §4 names mint, burn, seed_liquidity and pull_liquidity.
  'mint',
  'burn',
  'liquidity',
];
/** The only `method` values the tape accepts (§4: "any method other than read/GET"). */
export const HOUSE_TAPE_ALLOWED_METHODS: readonly string[] = ['get', 'read'];

/**
 * Host deny-list (clerk condition 2): these registrable domains and every suffix/subdomain.
 * Host-based, so a `@wallet` provider named "coinbase" is not banned. PublicNode is NOT
 * on the list (Q7).
 */
export const HOUSE_TAPE_DENIED_DOMAINS: readonly string[] = ['kalshi.com', 'coinbase.com', 'deribit.com', 'okx.com'];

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
    'This tape is a bridge (wrapped-BTC or WETH pool data from your reader address), not spot.',
  denied:
    'Kalshi, Coinbase, Deribit and OKX cannot be used as a source for this tape. Point it at your reader address.',
  readOnly:
    'This tape is read-only. It cannot trade, place an order, bet, swap, or add or pull liquidity.',
  asset: 'This tape asset must be BTC or ETH (WETH pools).',
  duplicateTape: 'Each @house_tape needs its own name. Two tapes with one name cannot be told apart.',
  value:
    'Show tape values only with @tape_price or @tape_performance. Binds, charts, @each, @when and expressions on a tape value are not allowed.',
  componentTape:
    'This tape component must name a @house_tape object in this composition (tape: "<name>").',
  componentField: '@tape_price can show field "reader_value" or "twap_15m".',
  trigger: (word: string) =>
    `This text uses the word "${word}". Rephrase it, or put the figure inside @tape_performance.`,
  src: "An absolute src on an image, media or iframe makes a network request. This composition's only network source is the tape's reader address.",
  href: "A link in a tape composition may only be a full http or https address to a host that isn't denied, or a path on this site that starts with a single / and uses only letters, digits and - . _ ~ / ? # = & % +.",
  shape: (where: string) =>
    `This tape composition has a malformed ${where}. Trait lists and child lists must be arrays of objects (the shape the parser writes), and names must be text.`,
  limit:
    'This tape composition is too large to check (more than 200000 nodes), so it will not build.',
  state:
    'A state name in a tape composition must start with a lowercase letter, use only letters, digits and _ (32 characters at most), and not be a JavaScript reserved word.',
  legend: "HoloScript writes the legend inside @tape_performance. Don't write a legend yourself.",
  performanceFields:
    '@tape_performance takes no figure, n or period in v1. It shows UNKNOWN with the legend and label with no performance figure.',
  trait: (name: string) =>
    `This tape composition can't use @${name}. In v1 it may use only @house_tape, @tape_price, @tape_performance, @panel, @layout, @tailwind, @text and @link.`,
  handler: (key: string) =>
    `This tape composition can't have the handler "${key}". In v1 it is a read-only display with no interactivity.`,
  tapeName:
    'A tape name must start with a lowercase letter and use only lowercase letters, digits and _ (32 characters at most).',
  types:
    'Each layout, style, text and link setting must be the documented type: a string, or the documented number or choice. Lists, objects and unknown settings are not allowed.',
  emit: 'HoloScript could not check the code it built for this tape composition, so it will not build it.',
  emitUnavailable:
    'This build cannot check tape output (the TypeScript parser is not available), so it cannot build a tape composition.',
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
export type HouseTapeState = 'fresh' | 'stale' | 'invalid' | 'mismatched' | 'breaker' | 'missing';
export type HouseTapeField = 'reader_value' | 'twap_15m';

export interface HouseTapeReading {
  asset: HouseTapeAsset;
  state: HouseTapeState;
  status: HouseTapeStatus;
  reason: string | null;
  reasonCode: string | null;
  recovery: string | null;
  reader_value: string | null;
  twap_15m: string | null;
  twap_age_s: number | null;
  age_s: number | null;
  breaker: { state: string; divergence_bp: number | null };
  pools: number | null;
  version: string | null;
  computed_src: string | null;
  shape: 'second' | 'health' | null;
  gap: string | null;
  label: string;
  source: typeof HOUSE_TAPE_SOURCE_CLASS;
  grade: typeof HOUSE_TAPE_GRADE;
  provenance: typeof HOUSE_TAPE_PROVENANCE;
}

export interface HouseTapeReadOptions {
  readerUrl: string;
  asset: HouseTapeAsset;
  field?: HouseTapeField;
  readerVersion?: string;
  poolId?: string;
  label?: string;
  nowS?: number;
}

interface Normalized {
  shape: 'second' | 'health';
  computed: unknown; twap: unknown; twapAge: number | null;
  breaker: { state: string; divergence_bp: number | null } | null;
  pools: number | null; wrappers: string[] | null; quoteLegs: string[] | null;
  components: Array<Record<string, unknown>>;
  ageS: number | null; clockInvalid: boolean; version: string | null;
  computedSrc: string | null;
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
function ageOrInvalid(v: unknown): { age: number | null; clockInvalid: boolean } {
  if (v === undefined || v === null) return { age: null, clockInvalid: false };
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return { age: null, clockInvalid: true };
  return { age: v, clockInvalid: false };
}
function normalizeBreaker(b: unknown): Normalized['breaker'] {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  return typeof o.state === 'string' ? { state: o.state, divergence_bp: num(o.divergence_bp) } : null;
}
/** Bounded, cycle-safe payload check. Deny-lists catch labels, not provenance. */
function payloadIssue(payload: unknown): 'invalid' | 'venue' | 'depth' | null {
  // Source-like keys by pattern, not an exact list (Claude round 2, widened
  // at cure12 on Problem Finder's cure11 plants and at cure13 on its
  // cure12 observation): a key whose letters carry
  // a sourc/provid/servic stem (gerunds like sourcing and servicing
  // included), a suppl or from form (supplier, data_from, derived_from), an
  // attribution, channel or platform stem, a proven stem, or a
  // vendor/origin/upstream/venue/exchange/label/feed/endpoint/src stem,
  // plurals and compounds included, and every nested or array value under
  // it inherits the check.
  // Attribution, channel and platform are judged in, with receipts in the
  // cure12 report: they are ordinary provenance labels, and a false stop
  // under one still fails only to UNKNOWN with a reason and a fix, never
  // to a wrong number. The proven stem is judged in at cure13, with
  // receipts in the cure13 report: the word it names is the most ordinary
  // label of all for where a payload says its numbers came from, the
  // pattern is stem-based throughout (sourc covers sourcing, provid
  // covers providing), and proven is that word's stem; the only ordinary
  // collision is a key built on the word unproven, which is not a
  // plausible payload key, and a false stop there fails the same way.
  // Values read as NFKC + lowercase + letters only, so
  // space, hyphen, fullwidth and zero-width spellings count like the plain
  // name; substrings, not word boundaries ("KalshiExchange" is a venue
  // label). A label split into fragments under one object's source-like
  // keys also counts like the plain label: the string leaves under those
  // keys, joined in key order inside the same bounded walk, are read as
  // one label, so an array of fragments, a fragment object, and fragments
  // spread across sibling source-like keys of one object all stop; a
  // label split across separate objects is beyond this check, named in
  // the cure12 report. The trade-off is a few false stops ("look x" reads
  // as okx), each failing closed to UNKNOWN with a reason and a fix.
  // Cure14 (Claude round 3) widens where values are read, not the key
  // pattern: a barred venue named under ordinary keys — an address or
  // URL key (url, api_url, rpc, host), a market key (market, ticker,
  // symbol, pair), a settlement or grading key (settlement, settled_by,
  // graded_by, oracle, index, benchmark) — read fresh, because only
  // source-like keys carried the check. Those classes name the same
  // facts the source-like keys name, in the places an honest host
  // writes them, and a stem list for them would be one more list the
  // next ordinary key escapes. So every string leaf is now read for a
  // venue name, whatever its key, and the leaves of one field's value
  // are read together, so a label fragmented inside one field's value
  // stops under an ordinary key as it already did under a source-like
  // key. The wider join across sibling keys of one object stays scoped
  // to source-like keys: joining every field of an object would let
  // innocent neighbours spell a venue by accident (a breaker state of
  // ok beside an x-initial note). Named bounds, honestly: a label
  // fragmented across sibling ordinary keys of one object is beyond
  // this check, as is one split across separate objects; a venue name
  // carried as a key itself is not read, because keys are not values;
  // unlabelled venue data stays the spoof bound below. The false-stop
  // direction is unchanged: UNKNOWN with a reason and a fix, never a
  // wrong number. A present depth is floored in the same walk (clerk
  // condition 7): on any object in the payload — top, component,
  // breaker, or nested — the field named depth must hold a positive
  // finite number or the read stops. Reader v0.3 carries no depth
  // field; the floor stands for any payload that carries one, and an
  // absent depth keeps the behaviour it always had. (Wording restated
  // at cure16 on the round-5 answer: the comment now matches the
  // walk's reach, and the breaker and nested placements are pinned.)
  // Unlabelled venue data stays the named spoof bound (labels, not
  // provenance). Diacritic, homoglyph and leet respellings of a value are
  // likewise beyond the four named respellings, named residual since
  // cure11.
  const letters = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^a-z]/g, '');
  const venueName = /(kalshi|coinbase|deribit|okx)/;
  const sourceLike = (key: string) =>
    /(sourc|src|provid|proven|suppl|from|vendor|origin|upstream|venue|exchange|label|feed|servic|endpoint|attribution|channel|platform)/.test(letters(key));
  // String leaves of a value in key order, bounded like the walk below.
  const collect = (v: unknown, d: number, budget: { n: number }): string[] => {
    if (d > 8 || budget.n-- <= 0) return [];
    if (typeof v === 'string') return [letters(v)];
    if (Array.isArray(v)) return v.flatMap(x => collect(x, d + 1, budget));
    if (v && typeof v === 'object')
      return Object.values(v as Record<string, unknown>).flatMap(x => collect(x, d + 1, budget));
    return [];
  };
  let nodes = 0;
  const seen = new Set<unknown>();
  const stack: Array<[unknown, number, boolean]> = [[payload, 0, false]];
  while (stack.length) {
    const [v, d, src] = stack.pop()!;
    if (++nodes > 2000 || d > 8) return 'invalid';
    if (typeof v === 'string') {
      if (v.length > 4096) return 'invalid';
      if (venueName.test(letters(v))) return 'venue';
    } else if (v && typeof v === 'object') {
      if (seen.has(v)) return 'invalid';
      seen.add(v);
      if (Array.isArray(v)) { if (v.length > 256) return 'invalid'; for (const x of v) stack.push([x, d + 1, src]); }
      else {
        const o = v as Record<string, unknown>;
        if (Object.prototype.hasOwnProperty.call(o, 'depth')) {
          const dv = o.depth;
          if (dv !== undefined &&
              !(typeof dv === 'number' && Number.isFinite(dv) && dv > 0)) return 'depth';
        }
        const entries = Object.entries(o);
        const frag: string[] = [];
        for (const [k, x] of entries) {
          const budget = { n: 512 };
          const leaves = collect(x, d + 1, budget);
          if (budget.n <= 0) return 'invalid';
          if (leaves.length && venueName.test(leaves.join(''))) return 'venue';
          if (sourceLike(k)) frag.push(...leaves);
        }
        if (frag.length && venueName.test(frag.join(''))) return 'venue';
        for (const [k, x] of entries) stack.push([x, d + 1, src || sourceLike(k)]);
      }
    }
  }
  try { if (JSON.stringify(payload)?.length > 65536) return 'invalid'; } catch { return 'invalid'; }
  return null;
}
function normalize(payload: unknown, asset: HouseTapeAsset, nowS?: number):
  { n: Normalized } | { error: HouseTapeState; code: string; reason: string } {
  if (!payload || typeof payload !== 'object') return { error: 'missing', code: 'no_data', reason: HOUSE_TAPE_REASONS.noData };
  const p = payload as Record<string, unknown>;
  if (p.type === 'second') {
    if (p.asset !== asset) return { error: 'mismatched', code: 'asset', reason: `payload asset is not ${asset}` };
    const comps = Array.isArray(p.components) ? p.components.filter((c): c is Record<string, unknown> => !!c && typeof c === 'object') : [];
    const t = num(p.t); let clockInvalid = false; let ageS: number | null = null;
    if (nowS === undefined || !Number.isFinite(nowS) || nowS < 0 || t === null || t < 0 || nowS - t < 0) clockInvalid = true;
    else ageS = nowS - t;
    const tw = ageOrInvalid(p.twap_age_s); if (tw.clockInvalid) clockInvalid = true;
    return { n: { shape: 'second', computed: p.computed_price, twap: p.twap_15m, twapAge: tw.age,
      breaker: normalizeBreaker(p.breaker), pools: comps.length,
      wrappers: [...new Set(comps.map(c => c.wrapper).filter((x): x is string => typeof x === 'string'))],
      quoteLegs: [...new Set(comps.map(c => c.quote).filter((x): x is string => typeof x === 'string'))],
      components: comps, ageS, clockInvalid,
      version: typeof p.version === 'string' ? p.version : null,
      computedSrc: typeof p.computed_src === 'string' ? p.computed_src : null } };
  }
  const assets = p.assets as Record<string, unknown> | undefined;
  const a = assets && typeof assets === 'object' ? assets[asset] as Record<string, unknown> : null;
  if (!a || typeof a !== 'object') return { error: 'missing', code: 'no_data', reason: HOUSE_TAPE_REASONS.noData };
  const age = ageOrInvalid(a.age_s);
  return { n: { shape: 'health', computed: a.computed, twap: a.twap_15m, twapAge: null,
    breaker: normalizeBreaker(a.breaker), pools: num(a.pools), wrappers: null, quoteLegs: null,
    components: [], ageS: age.age, clockInvalid: age.clockInvalid,
    version: typeof p.version === 'string' ? p.version : null, computedSrc: null } };
}
/** Reader v0.3 live pool specs: the closed chain/wrapper/quote sets per asset. */
const HOUSE_TAPE_COMPONENT_SETS = Object.freeze({
  BTC: { chains: ['ethereum', 'base'], wrappers: ['WBTC', 'cbBTC'], quotes: ['USDC', 'USDT', 'WETH'] },
  ETH: { chains: ['ethereum', 'base'], wrappers: ['WETH'], quotes: ['USDC', 'USDT'] },
} as const);
/**
 * The floor counts pools, not rows: distinct chain + address identities,
 * each carrying
 * pool/chain/wrapper/quote in the closed v0.3 sets, a pool id that matches
 * its own chain/wrapper/quote, and a positive finite component price.
 * A spoofed payload can still invent all of this — unauthenticated bound.
 */
function componentsWellShaped(comps: Array<Record<string, unknown>>, asset: HouseTapeAsset): boolean {
  const sets = HOUSE_TAPE_COMPONENT_SETS[asset];
  const ids = new Set<string>();
  for (const c of comps) {
    if (typeof c.pool !== 'string' || typeof c.chain !== 'string' ||
        typeof c.wrapper !== 'string' || typeof c.quote !== 'string') return false;
    if (!(sets.chains as readonly string[]).includes(c.chain) ||
        !(sets.wrappers as readonly string[]).includes(c.wrapper) ||
        !(sets.quotes as readonly string[]).includes(c.quote)) return false;
    if (!new RegExp(`^${c.chain}:${c.wrapper}/${c.quote}@0x[0-9a-fA-F]{8}$`).test(c.pool)) return false;
    if (typeof c.price !== 'number' || !Number.isFinite(c.price) || c.price <= 0) return false;
    // Identity is chain + address, not the whole label (Claude round 2):
    // one address relabelled under several wrapper/quote labels, or in
    // another hex case, is one pool and cannot fill the floor, depth or
    // diversity; the same address on two chains stays two contracts.
    // Malformed or missing identity already failed the shape checks above.
    const id = `${c.chain}:${c.pool.slice(c.pool.indexOf('@') + 1).toLowerCase()}`;
    if (ids.has(id)) return false;
    ids.add(id);
  }
  return true;
}
function positive(v: unknown): string | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? String(v) : null;
}

/**
 * Pure host-supplied payload read. HoloScript ships no endpoint, default, key,
 * demo data or fetch; the payload is unauthenticated and spoofable. The host
 * source must be lawful; standalone resale is unsupported. Never reuses a value.
 */
export function readHouseTape(payload: unknown, options: HouseTapeReadOptions): HouseTapeReading {
  const asset = options.asset;
  const field = options.field ?? 'reader_value';
  const issue = payloadIssue(payload);
  const got = issue ? null : normalize(payload, asset, options.nowS);
  const n = got && 'n' in got ? got.n : null;
  const base = { asset, twap_age_s: null as number | null, age_s: n?.ageS ?? null,
    breaker: n?.breaker ?? { state: 'no_data', divergence_bp: null }, pools: n?.pools ?? null,
    version: n?.version ?? null, computed_src: n?.computedSrc ?? null, shape: n?.shape ?? null,
    gap: n?.shape === 'health' ? 'wrappers/quote/depth unmeasured (health shape)' : n ? 'depth unmeasured' : null,
    label: houseTapeOutputLabel(asset), source: HOUSE_TAPE_SOURCE_CLASS,
    grade: HOUSE_TAPE_GRADE, provenance: HOUSE_TAPE_PROVENANCE };
  const recoveryFor = (s: HouseTapeState) => s === 'mismatched'
    ? 'Point this tape at the declared asset and reader version, and remove any venue source.'
    : s === 'missing' ? 'Check your reader is running and supplying this asset.'
    : 'Check your reader is running, fresh, and supplying the declared v0.3 shape.';
  const bad = (state: HouseTapeState, code: string, reason: string): HouseTapeReading => ({
    ...base, state, status: 'unknown', reason, reasonCode: code, recovery: recoveryFor(state),
    reader_value: null, twap_15m: null });
  if (!HOUSE_TAPE_ASSETS.includes(asset)) return bad('invalid', 'asset', 'unknown tape asset');
  if (!HOUSE_TAPE_PRICE_FIELDS.includes(field)) return bad('invalid', 'field', 'unknown tape field');
  if (typeof options.readerUrl !== 'string' || !options.readerUrl.trim())
    return bad('invalid', 'endpoint', HOUSE_TAPE_MESSAGES.endpoint);
  const classified = classifyHouseTapeUrl(options.readerUrl);
  if (!classified.ok) return bad(classified.issue === 'denied' ? 'mismatched' : 'invalid', classified.issue, messageForIssue(classified.issue));
  if (issue === 'venue') return bad('mismatched', 'venue_payload', HOUSE_TAPE_MESSAGES.denied);
  if (issue === 'depth') return bad('invalid', 'depth', 'a present depth is not a positive finite number');
  if (issue) return bad('invalid', 'payload_bounds', 'payload is malformed or too large');
  if (!got || !('n' in got)) return bad(got?.error ?? 'missing', got?.code ?? 'no_data', got?.reason ?? HOUSE_TAPE_REASONS.noData);
  if (!n) return bad('missing', 'no_data', HOUSE_TAPE_REASONS.noData);
  const declared = options.readerVersion ?? HOUSE_TAPE_READER_VERSION;
  if (declared !== HOUSE_TAPE_READER_VERSION || n.version !== declared)
    return bad('mismatched', 'version', `reader version ${String(n.version)} is not declared ${declared}`);
  if (n.clockInvalid) return bad('invalid', 'clock', HOUSE_TAPE_REASONS.clockInvalid);
  if (!n.breaker) return bad('missing', 'no_data', HOUSE_TAPE_REASONS.noData);
  if (options.poolId) {
    const [chain, addr] = options.poolId.split(':');
    const ok = n.components.some(c => c.chain === chain && typeof c.pool === 'string' &&
      c.pool.toLowerCase().includes('@' + String(addr).slice(0, 10).toLowerCase()));
    if (!ok) return bad('mismatched', 'pool', 'declared pool is not in this payload');
  }
  switch (n.breaker.state) {
    case 'ok':
      // The state never outranks its number: real v0.3 ok always has both medians.
      if (n.breaker.divergence_bp === null || n.breaker.divergence_bp < 0 ||
          n.breaker.divergence_bp > HOUSE_TAPE_BREAKER_BP)
        return bad('breaker', 'breaker_divergence',
          'freeze gate: breaker says ok without a divergence at or under 75 bp');
      break;
    case 'stale': return bad('stale', 'breaker_stale', HOUSE_TAPE_REASONS.stale);
    case 'no_data': return bad('missing', 'no_data', HOUSE_TAPE_REASONS.noData);
    case 'single_set': return bad('breaker', 'single_set', HOUSE_TAPE_REASONS.singleSet);
    case 'tripped': return bad('breaker', 'tripped', HOUSE_TAPE_REASONS.tripped(
      n.breaker.divergence_bp === null ? 'unknown' : n.breaker.divergence_bp.toFixed(1)));
    default: return bad('invalid', 'breaker_state', HOUSE_TAPE_REASONS.unknownState(n.breaker.state.slice(0, 64)));
  }
  if (n.ageS === null) return bad('stale', 'sample_age', HOUSE_TAPE_REASONS.notFresh);
  if (n.ageS > HOUSE_TAPE_FRESH_SAMPLE_S) return bad('stale', 'sample_age', HOUSE_TAPE_REASONS.notFresh);
  const floor = HOUSE_TAPE_FLOORS[asset];
  const wrappersOk = n.wrappers === null || (asset === 'ETH'
    ? n.wrappers.length === 1 && n.wrappers[0] === 'WETH'
    : n.wrappers.length >= 2 && n.wrappers.every(w => w === 'WBTC' || w === 'cbBTC'));
  if (n.pools === null || !Number.isInteger(n.pools) || n.pools < floor.pools || !wrappersOk ||
      (n.shape === 'second' && !componentsWellShaped(n.components, asset)) ||
      (n.quoteLegs !== null && n.quoteLegs.length < floor.quoteLegs))
    return bad('invalid', 'floor', asset === 'BTC' ? HOUSE_TAPE_REASONS.floor
      : 'not enough pools to trust this tape (need at least 3 WETH pools and 2 quote legs).');
  if (n.shape === 'second' && n.computedSrc !== 'wmean' && n.computedSrc !== 'median-fallback')
    return bad('invalid', 'computed_src', 'reader computed_src is missing or unknown');
  if (field === 'twap_15m' && n.shape === 'health')
    return bad('missing', 'twap_health_gap', 'TWAP age and floor fields are unmeasured (health shape)');
  const value = positive(n.computed); const twap = positive(n.twap);
  if (field === 'reader_value' && value === null) return bad('invalid', 'value', 'reader value is not a positive finite number');
  if (field === 'twap_15m') {
    if (twap === null) return bad('invalid', 'twap', 'TWAP is not a positive finite number');
    if (n.twapAge === null || n.twapAge + n.ageS > HOUSE_TAPE_TWAP_FRESH_S)
      return bad('stale', 'twap_age', 'stale: TWAP is older than 180 seconds');
  }
  return { ...base, state: 'fresh', status: 'ok', reason: null, reasonCode: null, recovery: null,
    twap_age_s: n.twapAge, reader_value: field === 'reader_value' ? value : null,
    twap_15m: field === 'twap_15m' ? twap : null };
}

const escapeHouseTapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** One display-only consumer block over a host-supplied payload. Drives only this block; HoloScript fetches nothing, and there are no handlers. */
export function houseTapeDisplayBlock(payload: unknown, options: HouseTapeReadOptions & { field: HouseTapeField }) {
  const reading = readHouseTape(payload, options);
  const value = options.field === 'twap_15m' ? reading.twap_15m : reading.reader_value;
  const text = reading.state === 'fresh' && value !== null
    ? `${value} — ${reading.label}; age ${reading.age_s}s${reading.computed_src ? `; ${reading.computed_src}` : ''}; ${reading.gap}`
    : `UNKNOWN — ${reading.label}; ${reading.reason}. ${reading.recovery}`;
  return { state: reading.state, status: reading.status, field: options.field, text,
    html: `<div data-holo-tape-status="${reading.state}">${escapeHouseTapeText(text)}</div>`, reading };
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
  tapeAssets: Record<string, HouseTapeAsset>;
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

function compositionRoots(composition: unknown): Cfg[] {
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
  return out;
}

function rootsOf(composition: unknown, objects?: unknown[]): Cfg[] {
  const out = compositionRoots(composition);
  const seen = new Set<unknown>(out);
  for (const x of Array.isArray(objects) ? objects : []) {
    if (x && typeof x === 'object' && !seen.has(x)) {
      seen.add(x);
      out.push(x as Cfg);
    }
  }
  return out;
}

/**
 * Canonical identity of a plain AST node: every key and value, in sorted-key order, except
 * `loc` (source position is not meaning) and undefined-valued keys (a JSON copy drops them).
 * Bounded and iterative, like this file's other walks (cure4, PF cure3 fault): no recursion
 * to overflow, an explicit depth / work / text budget shared across one de-dupe call, and
 * identity-memoised interned tokens instead of an expanded string, so a shared-subobject DAG
 * costs its unique nodes, never its expansions. Interning is exact, not a hash: a token is
 * the node's own keys and primitive tokens plus its children's token ids, so two nodes share
 * an id only when every field matches. Returns null for anything that is not plain data
 * (cycles, Maps, binary, functions) and for anything over budget — such a node is never
 * treated as a copy of another, so it stays and is validated (fail closed).
 */
const HOUSE_TAPE_CANONICAL_DEPTH = 1_000;
// Entries/elements/objects across both views: the validation cap counts objects only, and
// a copied view presents the composition twice, so the work budget is ten walk caps.
const HOUSE_TAPE_CANONICAL_WORK = 2_000_000;
const HOUSE_TAPE_CANONICAL_TEXT = 8_000_000;

interface CanonicalState {
  intern: Map<string, number>;
  memo: Map<object, number>;
  work: number;
  text: number;
}

function canonicalPrimitive(v: unknown, state: CanonicalState): string | null {
  let token: string;
  if (v === null) token = 'null';
  else if (typeof v === 'string') {
    if (v.length > HOUSE_TAPE_CANONICAL_TEXT - state.text) return null;
    token = JSON.stringify(v);
  } else if (typeof v === 'number') token = Object.is(v, -0) ? '-0' : String(v);
  else if (typeof v === 'boolean' || typeof v === 'undefined') token = String(v);
  else if (typeof v === 'bigint') token = `${v}n`;
  else return null; // functions, symbols: not plain data
  state.text += token.length;
  return state.text > HOUSE_TAPE_CANONICAL_TEXT ? null : token;
}

function canonicalAstNode(root: object, state: CanonicalState): number | null {
  const known = state.memo.get(root);
  if (known !== undefined) return known;
  interface Frame {
    v: object;
    depth: number;
    keys: string[] | null; // sorted keys, or null for an array (order kept)
    size: number;
    i: number;
    parts: string[];
    pending: string; // prefix awaiting the child frame's token id
  }
  const onPath = new Set<object>();
  const stack: Frame[] = [];
  const enter = (v: object, depth: number): boolean => {
    let keys: string[] | null = null;
    let size: number;
    if (Array.isArray(v)) {
      size = v.length;
    } else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) return false;
      keys = Object.keys(v as Cfg).filter((k) => k !== 'loc' && (v as Cfg)[k] !== undefined);
      size = keys.length;
    }
    state.work += size + 1;
    if (state.work > HOUSE_TAPE_CANONICAL_WORK) return false;
    if (keys) keys.sort();
    onPath.add(v);
    stack.push({ v, depth, keys, size, i: 0, parts: [], pending: '' });
    return true;
  };
  if (!enter(root, 0)) return null;
  while (stack.length) {
    const f = stack[stack.length - 1];
    if (f.i < f.size) {
      const k = f.keys ? f.keys[f.i] : null;
      const child = k === null ? (f.v as unknown[])[f.i] : (f.v as Cfg)[k];
      f.i++;
      const prefix = k === null ? '' : `${JSON.stringify(k)}:`;
      state.text += prefix.length;
      if (state.text > HOUSE_TAPE_CANONICAL_TEXT) return null;
      if (!child || typeof child !== 'object') {
        const token = canonicalPrimitive(child, state);
        if (token === null) return null;
        f.parts.push(prefix + token);
        continue;
      }
      const id = state.memo.get(child);
      if (id !== undefined) {
        f.parts.push(`${prefix}#${id}`);
        continue;
      }
      // A cycle, or deeper than the budget: never a copy.
      if (onPath.has(child) || f.depth + 1 > HOUSE_TAPE_CANONICAL_DEPTH) return null;
      f.pending = prefix;
      if (!enter(child, f.depth + 1)) return null;
      continue;
    }
    const signature = f.keys ? `{${f.parts.join(',')}}` : `[${f.parts.join(',')}]`;
    state.text += signature.length;
    if (state.text > HOUSE_TAPE_CANONICAL_TEXT) return null;
    let id = state.intern.get(signature);
    if (id === undefined) {
      id = state.intern.size;
      state.intern.set(signature, id);
    }
    state.memo.set(f.v, id);
    onPath.delete(f.v);
    stack.pop();
    if (!stack.length) return id;
    const parent = stack[stack.length - 1];
    parent.parts.push(`${parent.pending}#${id}`);
  }
  return null;
}

/**
 * The `objects` argument is a second VIEW of the composition, not a second declaration:
 * compile() and NextJS pass composition.objects / ui.elements, and identity de-dupe has
 * always counted that once. A separately-parsed copy of the same node (R20) is the same
 * view, so an objects root structurally identical to a composition root — every field
 * but `loc` — is dropped, one copy per composition root. Anything that differs in any
 * field (asset, reader, pool, traits, extra keys) stays and is validated, so a same-name
 * tape with a different config is still HT_DUPLICATE; duplicates WITHIN either view are
 * never de-duped here. An empty view, and a view of the composition's own nodes by
 * identity, do no canonical work at all.
 */
function objectsBeyondComposition(composition: unknown, objects?: unknown[]): unknown[] | undefined {
  if (!Array.isArray(objects) || objects.length === 0) return objects;
  const roots = compositionRoots(composition);
  // Identity first: each composition root answers for one occurrence of itself.
  const unconsumed = new Set<object>(roots);
  const rest = objects.filter((x) => {
    if (!x || typeof x !== 'object' || !unconsumed.has(x)) return true;
    unconsumed.delete(x);
    return false;
  });
  if (rest.length === 0 || unconsumed.size === 0) return rest;
  const state: CanonicalState = { intern: new Map(), memo: new Map(), work: 0, text: 0 };
  const counts = new Map<number, number>();
  for (const r of unconsumed) {
    const k = canonicalAstNode(r, state);
    if (k !== null) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return rest.filter((x) => {
    if (!x || typeof x !== 'object') return true;
    const k = canonicalAstNode(x, state);
    const n = k === null ? 0 : (counts.get(k) ?? 0);
    if (k === null || n === 0) return true;
    counts.set(k, n - 1);
    return false;
  });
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
  /(?:^|[^a-z0-9])((?:profits?|profitable|loss(?:es)?|returns?|returned|roi|apy|gain(?:s|ed)?|simulated|outperform(?:s|ed|ing)?|p ?\/ ?l|p ?& ?l|pn ?l|back ?test(?:ed|ing|s)?|win ?rate|hit ?rate|would have|would've|wouldve|papers?))(?![a-z0-9])/;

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
  if (m) return m[1];
  // R8 addition: split camelCase before matching (pnlCard, winRate, returnedValue).
  const split = normalizeText(s.replace(/([a-z0-9])([A-Z])/g, '$1 $2')).match(TRIGGER);
  return split ? split[1] : null;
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
/** Optional chaining normalised (R6 reconciled): a?.b → a.b, f?.( → f(, a?.[ → a[. */
function dropOptionalChaining(toks: Tok[]): Tok[] {
  const out: Tok[] = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.k === 'p' && t.v === '?' && toks[i + 1]?.k === 'p' && toks[i + 1].v === '.') {
      const after = toks[i + 2];
      if (after && after.k === 'p' && (after.v === '(' || after.v === '[')) i++;
      continue;
    }
    out.push(t);
  }
  return out;
}

function calledNames(rawToks: Tok[]): string[] {
  const toks = dropOptionalChaining(rawToks);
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

/** Names called in a code string, after optional-chaining normalization (R6, N-new-4). */
export function houseTapeCalledNames(code: string): string[] {
  return calledNames(tokenize(code));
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
    label: houseTapeOutputLabel(cfg.asset as HouseTapeAsset),
    source: HOUSE_TAPE_SOURCE_CLASS,
    grade: HOUSE_TAPE_GRADE,
    pool: typeof cfg.pool === 'string' ? cfg.pool : null,
    reader,
    provenance: HOUSE_TAPE_PROVENANCE,
  };
}

/**
 * A7 revised (9:50 PM MST): @tape_performance takes no author-typed figure, n or period in v1.
 * It renders UNKNOWN, the legend and the label ; no performance figure is wired.
 */
export const HOUSE_TAPE_PERFORMANCE_VALUE = 'UNKNOWN';

/** What the compiler renders for one @tape_performance (after validation). */
export function houseTapePerformanceBlock(cfg: Cfg, asset: HouseTapeAsset = 'BTC'): {
  tape: string;
  figure: string;
  legend: string;
  context: string;
} {
  return {
    tape: String(cfg.tape ?? ''),
    figure: HOUSE_TAPE_PERFORMANCE_VALUE,
    legend: HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441,
    context: houseTapeOutputLabel(asset),
  };
}

/** What the compiler renders for one @tape_price (after validation). Static value is UNKNOWN; host consumer supplies payload. */
export function houseTapePriceBlock(cfg: Cfg, asset: HouseTapeAsset = 'BTC'): {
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
    label: houseTapeOutputLabel(asset),
    value: 'UNKNOWN',
  };
}

const isTapeComponent = (n: Node) =>
  n.traits.has(HOUSE_TAPE_PRICE_TRAIT) || n.traits.has(HOUSE_TAPE_PERFORMANCE_TRAIT);

// ── Shared AST walk (R18) ───────────────────────────────────────────────────────────────────────

const TAPE_TRAITS: ReadonlySet<string> = new Set([
  HOUSE_TAPE_TRAIT,
  HOUSE_TAPE_PRICE_TRAIT,
  HOUSE_TAPE_PERFORMANCE_TRAIT,
]);

/** The only traits a @house_tape composition may use (R15). */
export const HOUSE_TAPE_ALLOWED_TRAITS: ReadonlySet<string> = new Set([
  HOUSE_TAPE_TRAIT,
  HOUSE_TAPE_PRICE_TRAIT,
  HOUSE_TAPE_PERFORMANCE_TRAIT,
  'panel',
  'layout',
  'tailwind',
  'text',
  'link',
]);

/** Keys under which an AST node lists its traits (HoloComposition, HSPlus, decorators). */
const TRAIT_LIST_KEYS: ReadonlySet<string> = new Set(['traits', 'directives', 'decorators']);

/** One trait attachment found anywhere in an AST. */
export interface HouseTapeTraitSite {
  name: string;
  /** The array, Map or object that lists the trait (identity used for placement checks). */
  list: unknown;
  /** Name of the node that carries the trait, when it has one. */
  owner: string;
  /** The AST node that carries the trait (identity used for placement checks). */
  node: unknown;
}

/**
 * Node cap for the VALIDATION walk only (N-r4-1, ruled r5). The detection walk
 * (houseTapeTraitSites, houseTapeIn, compositionHasHouseTape) has no cap.
 */
export const HOUSE_TAPE_WALK_LIMIT = 200_000;

/** A trait name over the R12 host cap can be neither a tape trait nor an allowed one: shorten it. */
const capTraitName = (raw: string): string => {
  const head = raw.length > HOUSE_TAPE_LIMITS.host ? raw.slice(0, 64) + '\u2026' : raw;
  return head.replace(/^@/, '').toLowerCase();
};

const traitNameOf = (v: unknown): string | null => {
  if (typeof v === 'string') return capTraitName(v);
  if (v && typeof v === 'object' && typeof (v as Cfg).name === 'string') {
    return capTraitName((v as Cfg).name as string);
  }
  return null;
};

/** Binary data (ArrayBuffer views, Buffers, ArrayBuffers) is never walked. */
const isBinary = (v: object): boolean =>
  ArrayBuffer.isView(v) ||
  v instanceof ArrayBuffer ||
  (typeof SharedArrayBuffer !== 'undefined' && v instanceof SharedArrayBuffer);

/** Result of a walk. */
export interface HouseTapeWalk {
  sites: HouseTapeTraitSite[];
  /** True when the walk stopped at its node limit (only the validation walk has one). */
  truncated: boolean;
}

/**
 * DETECTION walk: every trait attachment anywhere under `roots` (R18). One iterative pass over
 * the whole AST, whatever the node kind: objects, ui elements, spatial groups, scenes,
 * conditionals, iterators, worlds, zones, composition-level traits, templates, HSPlus
 * directives and Maps. Uncapped, cycle-safe and linear in the AST size; binary data is skipped,
 * so a tape trait cannot hide behind filler (N-r4-1, ruled r5).
 */
export function houseTapeTraitSites(...roots: unknown[]): HouseTapeTraitSite[] {
  return houseTapeWalkTo(Infinity, roots).sites;
}

/**
 * VALIDATION walk: the same pass, stopped at HOUSE_TAPE_WALK_LIMIT nodes, and reporting whether
 * it stopped (N-r4-1). Nodes are visited in document order. Below the cap the result is exactly
 * the full walk.
 */
export function houseTapeWalk(...roots: unknown[]): HouseTapeWalk {
  return houseTapeWalkTo(HOUSE_TAPE_WALK_LIMIT, roots);
}

function houseTapeWalkTo(limit: number, roots: unknown[]): HouseTapeWalk {
  const sites: HouseTapeTraitSite[] = [];
  const seen = new Set<unknown>();
  const recorded = new Set<unknown>();
  const stack: Array<[unknown, string, unknown]> = [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push([roots[i], '', null]);
  let visited = 0;
  let truncated = false;
  while (stack.length) {
    const [v, key, parent] = stack.pop()!;
    if (!v || typeof v !== 'object' || seen.has(v) || isBinary(v)) continue;
    if (++visited > limit) {
      truncated = true;
      break;
    }
    seen.add(v);
    const owner =
      parent && typeof parent === 'object' && typeof (parent as Cfg).name === 'string'
        ? String((parent as Cfg).name)
        : '';
    const listed = TRAIT_LIST_KEYS.has(key);
    if (v instanceof Map) {
      const entries = [...v];
      for (const [k, val] of entries) {
        if (listed && typeof k === 'string') {
          sites.push({ name: capTraitName(k), list: v, owner, node: parent });
        }
      }
      for (let i = entries.length - 1; i >= 0; i--) stack.push([entries[i][1], '', parent]);
      continue;
    }
    if (Array.isArray(v)) {
      for (const el of v) {
        if (listed) {
          const name = traitNameOf(el);
          if (name) {
            sites.push({ name, list: v, owner, node: parent });
            if (el && typeof el === 'object') recorded.add(el);
          }
        }
      }
      for (let i = v.length - 1; i >= 0; i--) stack.push([v[i], listed ? '#trait' : key, parent]);
      continue;
    }
    const o = v as Cfg;
    if (listed) {
      // Object-map form: traits: { house_tape: {...} }.
      for (const k of Object.keys(o)) {
        sites.push({ name: capTraitName(k), list: o, owner, node: parent });
      }
    } else if (
      !recorded.has(o) &&
      typeof o.type === 'string' &&
      /trait|directive|decorator/i.test(o.type) &&
      typeof o.name === 'string'
    ) {
      sites.push({ name: capTraitName(String(o.name)), list: o, owner, node: parent });
    }
    // Parser shapes outside traits[]/directives[] (r5 parser check, ruled r5):
    //  - the composition parser writes a trait on a `light` as a LightProperty { key: 'house_tape' };
    //  - an instanced_object names traits in instanceMetadata.sourceTrait / instanceTraits[].
    // These carry no placement the emitters know, so `node` is the entry itself (HT_PLACEMENT).
    if (o.type === 'LightProperty' && typeof o.key === 'string') {
      const n = capTraitName(o.key);
      if (TAPE_TRAITS.has(n)) sites.push({ name: n, list: o, owner, node: o });
    } else if (o.type === 'InstancedObjectMetadata') {
      if (typeof o.sourceTrait === 'string') {
        sites.push({ name: capTraitName(o.sourceTrait), list: o, owner, node: o });
      }
      if (Array.isArray(o.instanceTraits)) {
        for (const t of o.instanceTraits) {
          if (typeof t === 'string') sites.push({ name: capTraitName(t), list: o, owner, node: o });
        }
      }
    }
    const next = key === '#trait' ? parent : o;
    const kids = Object.entries(o);
    for (let i = kids.length - 1; i >= 0; i--) {
      const [k, val] = kids[i];
      if (val && typeof val === 'object') stack.push([val, k, next]);
    }
  }
  return { sites, truncated };
}

/** Keys whose value is a list of child nodes or entries (parser shape: an array of objects). */
const SHAPE_LIST_KEYS: ReadonlySet<string> = new Set([
  'children',
  'objects',
  'elements',
  'spatialGroups',
  'templates',
  'scenes',
  'conditionals',
  'iterators',
  'worlds',
  'zones',
]);

/**
 * Keys whose value is an object that carries a `properties` array the emitters iterate
 * (composition.state.properties, composition.environment.properties). Other `properties` fields
 * are records in parser output (norms, instanced_object metadata), so they are not checked.
 */
const SHAPE_PROPS_HOLDERS: ReadonlySet<string> = new Set(['state', 'environment']);

/** Keys the shape walk does not enter: trait configs and property values are free-form. */
const SHAPE_SKIP_KEYS: ReadonlySet<string> = new Set(['config', 'value']);

const shapeSeg = (s: string): string => (s.length > 32 ? s.slice(0, 32) + '\u2026' : s);

/**
 * N-r4-4 (ruled r5): the structural contract the emitters rely on. In a tape composition every
 * trait list ('traits', 'directives', 'decorators') is an array of objects with a text name,
 * every child or entry list is an array of objects, and every node name is text. Returns one
 * entry per malformed place (at most 20), as short paths; empty when the shape is sound.
 * Iterative and cycle-safe, so a hostile AST gets a plain HT_SHAPE and never a TypeError.
 */
export function houseTapeShapeIssues(composition: unknown, objects?: unknown): string[] {
  const issues: string[] = [];
  const add = (where: string) => {
    if (issues.length < 20 && !issues.includes(where)) issues.push(where);
  };
  const seen = new Set<unknown>();
  const stack: Array<[unknown, string, boolean]> = [];
  if (composition !== undefined && composition !== null) {
    if (typeof composition !== 'object' || Array.isArray(composition)) add('composition');
    else stack.push([composition, 'composition', true]);
  }
  if (objects !== undefined && objects !== null) {
    if (!Array.isArray(objects)) add('objects argument');
    else
      for (let i = objects.length - 1; i >= 0; i--) {
        const o = objects[i];
        if (!o || typeof o !== 'object' || Array.isArray(o)) add('objects argument entry');
        else stack.push([o, 'objects argument', true]);
      }
  }
  while (stack.length && issues.length < 20) {
    const [v, path, isNode] = stack.pop()!;
    if (seen.has(v)) continue;
    seen.add(v);
    if (v instanceof Map) {
      // A Map is never a valid container here; the key that held it reports it.
      continue;
    }
    const o = v as Cfg;
    if (isNode && o.name !== undefined && typeof o.name !== 'string') add(`${path} name`);
    for (const k of Object.keys(o)) {
      const val = o[k];
      if (val === null || val === undefined || typeof val !== 'object') {
        if (TRAIT_LIST_KEYS.has(k) && val !== null && val !== undefined)
          add(`${shapeSeg(path)} ${k}`);
        else if (SHAPE_LIST_KEYS.has(k) && val !== null && val !== undefined) {
          add(`${shapeSeg(path)} ${k}`);
        }
        continue;
      }
      if (isBinary(val) || SHAPE_SKIP_KEYS.has(k)) continue;
      if (SHAPE_PROPS_HOLDERS.has(k) && !Array.isArray(val)) {
        const props = (val as Cfg).properties;
        if (props !== undefined && props !== null) {
          if (!Array.isArray(props)) add(`${shapeSeg(path)} ${k} properties`);
          else if (props.some((e) => !e || typeof e !== 'object' || Array.isArray(e))) {
            add(`${shapeSeg(path)} ${k} properties entry`);
          }
        }
      }
      if (TRAIT_LIST_KEYS.has(k)) {
        // Parser shapes: an array of { name, config } objects or of plain names (domain blocks,
        // norms), or HoloScript+'s Map keyed by trait name. Anything else is malformed.
        if (val instanceof Map) {
          for (const mk of val.keys())
            if (typeof mk !== 'string') add(`${shapeSeg(path)} ${k} key`);
          continue;
        }
        if (!Array.isArray(val)) {
          add(`${shapeSeg(path)} ${k}`);
          continue;
        }
        for (const e of val) {
          const bad =
            typeof e === 'string'
              ? false
              : !e || typeof e !== 'object' || Array.isArray(e) || (e as Cfg).name === null
                ? true
                : (e as Cfg).name !== undefined && typeof (e as Cfg).name !== 'string';
          if (bad) add(`${shapeSeg(path)} ${k} entry`);
        }
        // Trait entries are walked too (a trait can carry nested nodes), but they are not nodes.
        for (let i = val.length - 1; i >= 0; i--) {
          const e = val[i];
          if (e && typeof e === 'object' && !Array.isArray(e))
            stack.push([e, `${path} ${k}`, false]);
        }
        continue;
      }
      if (SHAPE_LIST_KEYS.has(k)) {
        if (!Array.isArray(val)) {
          add(`${shapeSeg(path)} ${k}`);
          continue;
        }
        for (let i = val.length - 1; i >= 0; i--) {
          const e = val[i];
          if (!e || typeof e !== 'object' || Array.isArray(e)) {
            add(`${shapeSeg(path)} ${k} entry`);
            continue;
          }
          const nm = (e as Cfg).name;
          stack.push([
            e,
            `${path} ${k}${typeof nm === 'string' ? ' "' + shapeSeg(nm) + '"' : ''}`,
            true,
          ]);
        }
        continue;
      }
      if (Array.isArray(val)) {
        for (let i = val.length - 1; i >= 0; i--) {
          const e = val[i];
          if (e && typeof e === 'object' && !Array.isArray(e))
            stack.push([e, `${path} ${k}`, false]);
        }
      } else {
        stack.push([val, `${path} ${k}`, false]);
      }
    }
  }
  return issues;
}

/** Does any of these ASTs (any node kind) attach @house_tape, @tape_price or @tape_performance? */
export function houseTapeIn(...roots: unknown[]): boolean {
  return houseTapeTraitSites(...roots).some((s) => TAPE_TRAITS.has(s.name));
}

/** Does this composition (or these objects) declare a @house_tape or a tape component? */
export function compositionHasHouseTape(composition: unknown, objects?: unknown[]): boolean {
  return houseTapeIn(composition, objects);
}

function isAbsoluteUrl(s: string): boolean {
  const v = s.trim();
  return v.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(v);
}

/** R19: any control, space or C1 character, or a backslash, anywhere in an href rejects it, before any trim. */
const HREF_CONTROL_CHARS = /[\u0000-\u0020\u007f-\u009f\\]/;
/** R19: a fragment-only href: '#' then up to 64 of [A-Za-z0-9_-]. */
const HREF_FRAGMENT = /^#[A-Za-z0-9_-]{0,64}$/;
/** R19(b): a same-site path. One leading slash (no //), a fixed safe alphabet, nothing else. */
const HREF_SAME_SITE_PATH = /^\/(?!\/)[A-Za-z0-9\-._~/?#=&%+]*$/;

/**
 * R19: an href is either (a) a URL that parses as absolute http: or https: to a host that is not
 * denied, or (b) a same-site path. Everything else is 'bad' (HT_LINK): protocol-relative //,
 * javascript:, data:, vbscript:, mailto:, bare relative paths, and anything with a control,
 * space or C1 character (checked first, before any trimming).
 */
export function houseTapeHrefStatus(s: unknown): 'ok' | 'denied' | 'bad' {
  if (typeof s !== 'string' || HREF_CONTROL_CHARS.test(s)) return 'bad';
  if (HREF_SAME_SITE_PATH.test(s) || HREF_FRAGMENT.test(s)) return 'ok';
  if (!/^https?:\/\//i.test(s)) return 'bad';
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    return 'bad';
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return 'bad';
  if (hostDenied(url.hostname)) return 'denied';
  return 'ok';
}
const hrefStatus = houseTapeHrefStatus;

/** R20: a state key under an active tape composition. */
export const HOUSE_TAPE_STATE_KEY = /^[a-z][A-Za-z0-9_]{0,31}$/;
/** Reserved words (ES2023 keywords, literals, strict-mode and module reserved words). */
const JS_RESERVED_WORDS: ReadonlySet<string> = new Set(
  (
    'break case catch class const continue debugger default delete do else enum export extends ' +
    'false finally for function if import in instanceof new null return super switch this throw ' +
    'true try typeof var void while with yield let static implements interface package private ' +
    'protected public await eval arguments'
  ).split(' ')
);

/** Tape object names (R16): also what the emitter writes into data attributes. */
export const HOUSE_TAPE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;

/** Text variants @text accepts in a tape composition (R17). */
const TEXT_VARIANTS: ReadonlySet<string> = new Set([
  'h1',
  'h2',
  'h3',
  'subtitle',
  'body',
  'caption',
]);

/** Display traits whose strings are text, not bindings (refined A3). */
const DISPLAY_TRAITS: ReadonlySet<string> = new Set([
  HOUSE_TAPE_TRAIT,
  HOUSE_TAPE_PRICE_TRAIT,
  HOUSE_TAPE_PERFORMANCE_TRAIT,
  'panel',
  'layout',
  'tailwind',
  'text',
  'link',
]);
/** Keys that bind or evaluate a value; a tape-name mention there is HT_VALUE (refined A3). */
const BIND_KEYS: ReadonlySet<string> = new Set([
  'state',
  'path',
  'bind',
  'from',
  'data',
  'items',
  'value',
  'ref',
  'expr',
  'expression',
  'when',
  'if',
  'each',
  'model',
  'source',
  'into',
]);

/** `{...}`, `{{...}}` and `${...}` segments of a string, linear (refined A3). */
function expressionSegments(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '{') {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (c === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) {
        out.push(s.slice(start, i));
        start = -1;
      }
    }
  }
  if (depth > 0 && start >= 0) out.push(s.slice(start));
  return out;
}

/** Allowed keys and types per display trait (R17). Anything else is HT_STYLE. */
function typesOk(traitName: string, cfg: Cfg): boolean {
  const str = (v: unknown) => typeof v === 'string';
  for (const [k, v] of Object.entries(cfg)) {
    if (k === 'loc' || k === 'type') continue;
    switch (traitName) {
      case 'tailwind':
        if (!(k === 'classes' || k === '_arg0' || k === 'value') || !str(v)) return false;
        break;
      case 'panel':
        if (k !== 'tag' || !str(v)) return false;
        break;
      case 'text':
        if (k === 'content') {
          if (!str(v)) return false;
        } else if (k === 'variant') {
          if (!str(v) || !TEXT_VARIANTS.has(String(v))) return false;
        } else return false;
        break;
      case 'link':
        if (k === 'href' || k === 'content') {
          if (!str(v)) return false;
        } else if (k === 'target') {
          if (v !== '_blank' && v !== '_self') return false;
        } else return false;
        break;
      case HOUSE_TAPE_PRICE_TRAIT:
        if (!((k === 'tape' || k === 'field') && str(v))) return false;
        break;
      case HOUSE_TAPE_PERFORMANCE_TRAIT:
        if (k === 'tape') {
          if (!str(v)) return false;
        } else if (k === 'spoken') {
          if (typeof v !== 'boolean') return false;
        } else if (k !== 'figure' && k !== 'n' && k !== 'period' && k !== 'legend') return false;
        break;
      default:
        break;
    }
  }
  return true;
}

function classesOf(cfg: Cfg | undefined): string[] {
  if (!cfg) return [];
  const raw = cfg.classes ?? cfg.value ?? cfg._arg0;
  return typeof raw === 'string' ? raw.split(/\s+/).filter(Boolean) : [];
}

/**
 * Compile-time rules for a composition that declares @house_tape (R8–R18 allow-lists, plus the
 * tape config rules from §3/§4, Q1, R2, R3, R6, R11). Returns every diagnostic; the caller decides.
 */
export function checkHouseTapeComposition(
  composition: unknown,
  options: { surface?: HouseTapeSurface; objects?: unknown[] } = {}
): HouseTapePlan {
  const surface = options.surface ?? 'visual';
  // Detection walk (uncapped): is there a tape trait anywhere? Non-tape compositions of any
  // size leave here exactly as before.
  if (!houseTapeIn(composition, options.objects)) {
    return { active: false, tapes: [], tapeAssets: Object.create(null), diagnostics: [], spokenLegends: [] };
  }
  // One declaration, however many views: drop objects roots that are the composition's
  // own nodes copied (R20), then validate what remains exactly as before.
  const objects = objectsBeyondComposition(composition, options.objects);
  // Validation walk (capped at HOUSE_TAPE_WALK_LIMIT).
  const walked = houseTapeWalk(composition, objects);
  const sites = walked.sites;
  // Null-prototype map: a tape named "constructor" is a lawful name, and
  // the prototype must never answer for a tape that was not declared.
  const plan: HouseTapePlan = { active: true, tapes: [], tapeAssets: Object.create(null), diagnostics: [], spokenLegends: [] };
  // N-r4-1: a tape composition larger than the validation cap cannot be fully checked. Fail closed.
  if (walked.truncated) {
    plan.diagnostics.push({
      code: 'HT_LIMIT',
      object: String((composition as Cfg | null)?.name ?? ''),
      message: HOUSE_TAPE_MESSAGES.limit,
    });
    return plan;
  }
  // N-r4-4: a malformed shape gets a plain HT_SHAPE, before any later check can trip on it.
  const shapeIssues = houseTapeShapeIssues(composition, objects);
  if (shapeIssues.length) {
    for (const where of shapeIssues) {
      plan.diagnostics.push({
        code: 'HT_SHAPE',
        object: String(
          typeof (composition as Cfg | null)?.name === 'string' ? (composition as Cfg).name : ''
        ),
        message: HOUSE_TAPE_MESSAGES.shape(where),
      });
    }
    return plan;
  }
  const nodes = walk(rootsOf(composition, objects));
  const tapes = nodes.filter((n) => n.traits.has(HOUSE_TAPE_TRAIT));
  plan.tapes = tapes.map((t) => t.name);
  for (const t of tapes) {
    const a = t.traits.get(HOUSE_TAPE_TRAIT)!.asset;
    if ((a === 'BTC' || a === 'ETH') && !Object.prototype.hasOwnProperty.call(plan.tapeAssets, t.name)) plan.tapeAssets[t.name] = a;
  }
  // Linear de-dupe (R8 addition).
  const seenDiag = new Set<string>();
  const diag = (code: string, n: { name: string }, message: string) => {
    const k = `${code}\u0000${n.name}\u0000${message}`;
    if (seenDiag.has(k)) return;
    seenDiag.add(k);
    plan.diagnostics.push({ code, object: n.name, message });
  };
  const tapeNames = new Set(tapes.map((t) => t.name));
  // One name, one tape: a duplicate (mixed or same asset) cross-wires every
  // component that names it, so it is a diagnostic, never last-wins.
  {
    const seen = new Set<string>();
    for (const t of tapes) {
      if (seen.has(t.name)) diag('HT_DUPLICATE', t, HOUSE_TAPE_MESSAGES.duplicateTape);
      seen.add(t.name);
    }
  }
  const comp = (composition ?? {}) as Cfg;
  const compNode = { name: String(comp.name ?? '') };

  // 0. R15 trait allow-list and R18 placement, over every node kind.
  // Objects carry their traits twice (traits[] and the directives[] mirror); placement is judged
  // by the carrying node, not the list.
  const walkedNodes = new Set<unknown>(nodes.map((n) => n.obj));
  for (const site of sites) {
    const at = { name: site.owner || compNode.name };
    if (!HOUSE_TAPE_ALLOWED_TRAITS.has(site.name)) {
      diag('HT_TRAIT', at, HOUSE_TAPE_MESSAGES.trait(site.name));
    } else if (TAPE_TRAITS.has(site.name) && !walkedNodes.has(site.node)) {
      diag('HT_PLACEMENT', at, HOUSE_TAPE_MESSAGES.placement);
    }
  }

  // Composition name (Mapping N-new-2): scanned like any text; escaped by the emitter (R16).
  {
    const word = houseTapeTriggerMatch(compNode.name);
    if (word) diag('HT_TRIGGER', compNode, HOUSE_TAPE_MESSAGES.trigger(word));
    if (compNode.name.includes('${')) diag('HT_NETWORK', compNode, HOUSE_TAPE_MESSAGES.network);
  }

  // 1. The tape itself (§3/§4, Q1, R2, R3, R10, R11, R16 name).
  for (const t of tapes) {
    const cfg = t.traits.get(HOUSE_TAPE_TRAIT)!;
    if (!HOUSE_TAPE_NAME_PATTERN.test(t.name)) diag('HT_NAME', t, HOUSE_TAPE_MESSAGES.tapeName);
    if (typeof cfg.asset !== 'string' || !HOUSE_TAPE_ASSETS.includes(cfg.asset as HouseTapeAsset)) {
      diag('HT_ASSET', t, HOUSE_TAPE_MESSAGES.asset);
    }
    const r = cfg.reader_url;
    const isRef =
      !!r &&
      typeof r === 'object' &&
      !Array.isArray(r) &&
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

    // 2. Object names (R8 trigger list includes pnl_* identifiers, camelCase split).
    {
      const word = houseTapeTriggerMatch(n.name);
      if (word) diag('HT_TRIGGER', n, HOUSE_TAPE_MESSAGES.trigger(word));
    }

    // 3. Owned components (R8, R9, R13, A7 revised).
    if (price || performance) {
      const cfg = (price ?? performance)!;
      const tapeRef = cfg.tape;
      if (typeof tapeRef !== 'string' || !tapeNames.has(tapeRef)) {
        diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.componentTape);
      } else if (cfg.asset !== undefined && cfg.asset !== (Object.prototype.hasOwnProperty.call(plan.tapeAssets, tapeRef) ? plan.tapeAssets[tapeRef] : undefined)) {
        diag('HT_ASSET', n, HOUSE_TAPE_MESSAGES.asset);
      }
      if (price && !HOUSE_TAPE_PRICE_FIELDS.includes(String(price.field))) {
        diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.componentField);
      }
      if (performance) {
        if (n.parent !== null) diag('HT_PLACEMENT', n, HOUSE_TAPE_MESSAGES.placement);
        if (
          performance.figure !== undefined ||
          performance.n !== undefined ||
          performance.period !== undefined
        ) {
          diag('HT_LEGEND', n, HOUSE_TAPE_MESSAGES.performanceFields);
        }
        if (surface !== 'visual') {
          if (performance.spoken !== true)
            diag('HT_LEGEND_SPOKEN', n, HOUSE_TAPE_MESSAGES.legendSpoken);
          else {
            const tapeAsset = Object.prototype.hasOwnProperty.call(plan.tapeAssets, String(performance.tape))
              ? plan.tapeAssets[String(performance.tape)] : undefined;
            if (tapeAsset) {
              const b = houseTapePerformanceBlock(performance, tapeAsset);
              plan.spokenLegends.push({
                figure: n.name,
                legend: b.legend,
                text: `${b.figure}. ${b.legend} ${b.context}`,
              });
            }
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

    // 4. Per-trait rules: handlers (R15), network (R10), style and types (R9, R17), legend (R8),
    //    values (R8, refined A3), verbs (R6).
    for (const [traitName, cfg] of n.traits) {
      const isOwnTapeCfg = traitName === HOUSE_TAPE_TRAIT && cfg === ownTape;
      const isComponentCfg =
        traitName === HOUSE_TAPE_PRICE_TRAIT || traitName === HOUSE_TAPE_PERFORMANCE_TRAIT;
      const isDisplay = DISPLAY_TRAITS.has(traitName);

      if (NETWORK_TRAITS.has(traitName.toLowerCase()))
        diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
      if (traitName === 'theme') diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
      if (isDisplay && !typesOk(traitName, cfg)) diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.types);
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
        cfg.tag !== undefined &&
        !(typeof cfg.tag === 'string' && HOUSE_TAPE_PANEL_TAGS.has(cfg.tag.toLowerCase()))
      ) {
        diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
      }

      for (const k of keyNames(cfg)) {
        const kl = k.toLowerCase();
        if (/^on[a-z_]/i.test(k)) diag('HT_TRAIT', n, HOUSE_TAPE_MESSAGES.handler(k));
        if (STYLE_KEYS.has(kl)) diag('HT_STYLE', n, HOUSE_TAPE_MESSAGES.style);
        // Mapping N-new-3: no self-exemption; reader_url is not a NETWORK_KEYS entry.
        if (NETWORK_KEYS.has(kl)) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
        if (kl === 'legend') diag('HT_LEGEND', n, HOUSE_TAPE_MESSAGES.legend);
      }

      const entries = stringEntries(cfg);
      for (const [key, s] of entries) {
        const kl = key.toLowerCase();
        if (s.includes('${')) diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.network);
        {
          const word = houseTapeTriggerMatch(s);
          if (word) diag('HT_TRIGGER', n, HOUSE_TAPE_MESSAGES.trigger(word));
        }
        if (kl === 'src' && isAbsoluteUrl(s)) {
          diag('HT_NETWORK', n, HOUSE_TAPE_MESSAGES.src);
        }
        if (kl === 'href') {
          const st = hrefStatus(s);
          if (st === 'denied') diag('HT_DENIED', n, HOUSE_TAPE_MESSAGES.denied);
          else if (st === 'bad') diag('HT_LINK', n, HOUSE_TAPE_MESSAGES.href);
        }
        if (isOwnTapeCfg || (isComponentCfg && kl === 'tape') || (isComponentCfg && kl === 'field'))
          continue;
        if (s.length > 65_536) {
          diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
          continue;
        }
        // Refined A3: a tape-name mention is HT_VALUE only in a binding or expression position:
        // any string of a non-display trait, a binding key, or a {…} / ${…} segment.
        const bindingPosition = !isDisplay || BIND_KEYS.has(kl);
        const toks = tokenize(s);
        const exprToks = bindingPosition ? toks : tokenize(expressionSegments(s).join(' '));
        for (const tn of tapeNames) {
          if (mentionsIdent(exprToks, tn)) diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
        }
        if (!TEXT_KEYS.has(kl) || !isDisplay) {
          if (mentionsValueSlot(toks)) diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
          if (calledNames(toks).some(identHasBannedStem))
            diag('HT_READ_ONLY', n, HOUSE_TAPE_MESSAGES.readOnly);
        } else if (mentionsValueSlot(exprToks)) {
          diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
        }
      }
    }

    // 5. Object properties count as configuration too (Mapping r2 B3(c)). They are never
    //    rendered in a tape composition (R16 emitter), but they are still checked.
    for (const k of keyNames(n.obj.properties)) {
      if (/^on[a-z_]/i.test(k)) diag('HT_TRAIT', n, HOUSE_TAPE_MESSAGES.handler(k));
    }
    if (Array.isArray(n.obj.properties)) {
      for (const p of n.obj.properties as Cfg[]) {
        const k = String(p?.key ?? '');
        if (/^on[a-z_]/i.test(k)) diag('HT_TRAIT', n, HOUSE_TAPE_MESSAGES.handler(k));
      }
    }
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
        else if (st === 'bad') diag('HT_LINK', n, HOUSE_TAPE_MESSAGES.href);
      }
      const toks = tokenize(s.length > 65_536 ? '' : s);
      const exprToks = BIND_KEYS.has(key.toLowerCase())
        ? toks
        : tokenize(expressionSegments(s).join(' '));
      for (const tn of tapeNames)
        if (mentionsIdent(exprToks, tn)) diag('HT_VALUE', n, HOUSE_TAPE_MESSAGES.value);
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
    scanState(n, n.obj.state, true);
  }

  // A10: composition.state, environment and template state are walked for triggers, ${},
  // endpoint keys and the src/href rules, so a state string cannot bypass R8.
  scanState(compNode, comp.state, true);
  scanState(compNode, comp.environment);
  for (const t of (Array.isArray(comp.templates) ? comp.templates : []) as Cfg[]) {
    scanState({ name: String(t.name ?? 'template') }, t.state, true);
  }

  return plan;

  function scanState(n: { name: string }, v: unknown, checkKeys = false) {
    if (v == null) return;
    if (checkKeys) {
      // R20: Native2D turns each state key into a React hook binding, so a key must be a plain
      // identifier that is not a reserved word.
      const props = (v as Cfg).properties;
      const keys: unknown[] = Array.isArray(props)
        ? props.map((p) => (p as Cfg | null)?.key)
        : Array.isArray(v)
          ? (v as Cfg[]).map((p) => p?.key)
          : Object.keys(v as object).filter((k) => k !== 'type');
      for (const k of keys) {
        if (typeof k !== 'string' || !HOUSE_TAPE_STATE_KEY.test(k) || JS_RESERVED_WORDS.has(k)) {
          diag('HT_STATE', n, HOUSE_TAPE_MESSAGES.state);
        }
      }
    }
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
        else if (st === 'bad') diag('HT_LINK', n, HOUSE_TAPE_MESSAGES.href);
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
 * R14 / R18: a compile target without the shared validator calls this first, with every argument
 * of the entry point. Any @house_tape, @tape_price or @tape_performance anywhere in any of them
 * (any node kind) makes the target refuse with a plain error.
 */
export function rejectHouseTapeForTarget(
  composition: unknown,
  target: string,
  ...more: unknown[]
): void {
  if (houseTapeIn(composition, ...more)) {
    throw new Error(`@house_tape [HT_TARGET] ${target}: ${HOUSE_TAPE_MESSAGES.target}`);
  }
}

// ── Compile-time JSX check (R16) ────────────────────────────────────────────────────────────────

/** Minimal shape of the TypeScript module this check uses. */
export interface HouseTapeTsParser {
  createSourceFile: (
    fileName: string,
    text: string,
    languageVersion: number,
    setParentNodes?: boolean,
    scriptKind?: number
  ) => unknown;
  ScriptTarget: { Latest: number };
  ScriptKind: { TSX: number };
}

let tsParserCache: HouseTapeTsParser | null | undefined;

/**
 * Load the TypeScript parser for R16 without a static import (core also runs in browsers).
 * Returns null when it cannot be loaded; callers then fail closed.
 */
/** Test hook (R21): forget the cached parser lookup. */
export function resetHouseTapeTsParserCache(): void {
  tsParserCache = undefined;
}

export function loadHouseTapeTsParser(): HouseTapeTsParser | null {
  if (tsParserCache !== undefined) return tsParserCache;
  tsParserCache = null;
  try {
    const proc = (globalThis as { process?: Record<string, any> }).process;
    // R21: process.getBuiltinModule needs Node 20.16+/22.3+. Where it is missing, fall back to a
    // CommonJS `require` when the build has one (it reaches node:module the same way). With
    // neither, there is no synchronous way to resolve the parser, and callers fail closed.
    let mod: { createRequire?: (from: string) => (id: string) => unknown } | undefined;
    if (typeof proc?.getBuiltinModule === 'function') {
      mod = proc.getBuiltinModule('node:module');
    } else if (typeof require === 'function') {
      mod = require('node:module');
    }
    if (mod?.createRequire) {
      const bases: string[] = [];
      try {
        const metaUrl = (import.meta as { url?: string }).url;
        if (metaUrl) bases.push(metaUrl);
      } catch {
        /* no import.meta in this build */
      }
      if (typeof proc?.cwd === 'function') bases.push(`${proc.cwd()}/`);
      for (const base of bases) {
        try {
          const ts = mod.createRequire(base)('typescript') as HouseTapeTsParser;
          if (ts && typeof ts.createSourceFile === 'function') {
            tsParserCache = ts;
            break;
          }
        } catch {
          /* try the next base */
        }
      }
    }
  } catch {
    tsParserCache = null;
  }
  return tsParserCache;
}

/**
 * R16: parse emitted tape-composition JSX with the TypeScript parser. Any parse diagnostic, or no
 * parser at all, is a compile error (fail closed).
 */
export function checkHouseTapeJsx(code: string, ts: HouseTapeTsParser | null): void {
  if (!ts) throw new Error(`@house_tape [HT_EMIT] output: ${HOUSE_TAPE_MESSAGES.emitUnavailable}`);
  const sf = ts.createSourceFile(
    'tape.tsx',
    code,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TSX
  ) as { parseDiagnostics?: unknown[] };
  if ((sf.parseDiagnostics ?? []).length > 0) {
    throw new Error(`@house_tape [HT_EMIT] output: ${HOUSE_TAPE_MESSAGES.emit}`);
  }
}

export function assertHouseTapeJsx(code: string): void {
  checkHouseTapeJsx(code, loadHouseTapeTsParser());
}
