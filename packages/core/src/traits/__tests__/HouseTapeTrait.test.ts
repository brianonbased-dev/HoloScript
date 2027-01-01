/**
 * HouseTapeTrait.test.ts — runtime + stdlib-constant proof for `@house_tape`.
 *
 * Covers proposal §3 (closed reason mapping, value null when not ok, provenance), §4 Lawyer #1/#3/#6
 * (no publish API, construction floor, runtime deny-list), §8 runtime negatives, Q2/Q4/Q5, and
 * Lawyer's legend section (constant byte-for-byte + sha256; voice/video must speak it).
 *
 * The module is loaded with a dynamic import so that, on main before the change, every test here
 * fails on its own (module missing) instead of the whole file failing to collect.
 */
import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHolo } from '../../parser/HoloCompositionParser';

const MOD = '../HouseTapeTrait';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = async (): Promise<any> => import(/* @vite-ignore */ MOD);

const LEGEND_SHA256 = '78c874ee772f296cb1d93c77198c65ec4ef2dbc0aba6e9650d4ecab3adf73810';
const READER = 'https://tape.example.net/health';
const LABEL = 'wrapped-BTC pool price (from your reader, unverified)';
const OUTPUT_LABEL = `${LABEL}, ungraded; not spot, not a contract's settlement`;
const POOL = 'ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';

/** The reader /health body (reader.py make_handler), v0.5. */
function health(btc: Record<string, unknown> | null, extra: Record<string, unknown> = {}) {
  return {
    ok: true,
    service: 'own-tape-reader',
    version: '0.5',
    assets: btc ? { BTC: btc } : {},
    ...extra,
  };
}
const OK = {
  computed: 97123.45,
  twap_15m: 97110.5,
  breaker: { state: 'ok', divergence_bp: 3.2 },
  pools: 5,
  age_s: 2.1,
};

describe('stdlib legend constant (Lawyer, 17 CFR 4.41(b)(1)(i))', () => {
  it('R-L0a HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441 has sha256 78c874ee… and 667 bytes', async () => {
    const m = await load();
    const buf = Buffer.from(m.HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441, 'utf8');
    expect(buf.length).toBe(667);
    expect(createHash('sha256').update(buf).digest('hex')).toBe(LEGEND_SHA256);
  });

  it('R-L0b keeps the official oddities and has no trailing newline', async () => {
    const m = await load();
    const s: string = m.HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441;
    expect(s).toContain('under-or over-compensated');
    expect(s).toContain('similar to these being shown');
    expect(s.endsWith('\n')).toBe(false);
  });

  it('R-L0c the constant doc comment cites the eCFR URL', () => {
    const src = readFileSync(resolve(__dirname, '../HouseTapeTrait.ts'), 'utf8');
    const at = src.indexOf('export const HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441');
    expect(at).toBeGreaterThan(-1);
    const doc = src.slice(Math.max(0, src.lastIndexOf('/**', at)), at);
    expect(doc).toContain(
      'https://www.ecfr.gov/current/title-17/chapter-I/part-4/subpart-C/section-4.41'
    );
  });

  it('R-L0d no placeholder survives (LEGEND_PENDING_LAWYER is gone)', () => {
    const src = readFileSync(resolve(__dirname, '../HouseTapeTrait.ts'), 'utf8');
    expect(src).not.toContain('LEGEND_PENDING_LAWYER');
  });

  it('R-N2 readHouseTape is exported from the traits barrel (compiled output still does not call it)', () => {
    const barrel = readFileSync(resolve(__dirname, '../index.ts'), 'utf8');
    expect(barrel).toMatch(/export \{ readHouseTape, houseTapeDisplayBlock \} from '\.\/HouseTapeTrait'/);
    const compiler = readFileSync(resolve(__dirname, '../../compiler/Native2DCompiler.ts'), 'utf8');
    expect(compiler).not.toMatch(/\breadHouseTape\s*\(/);
  });
});

describe('the display accepts the reader that ships beside it', () => {
  it('R-RV1 examples/house-price-reader stamps the version the trait declares', async () => {
    const m = await load();
    const src = readFileSync(
      resolve(__dirname, '../../../../../examples/house-price-reader/reader.py'),
      'utf8'
    );
    expect(/^READER_VERSION = "([^"]+)"$/m.exec(src)?.[1]).toBe(m.HOUSE_TAPE_READER_VERSION);
  });

  it('R-RV2 any other reader version reads UNKNOWN and names both versions', async () => {
    const m = await load();
    for (const version of ['0.3', '0.4', '0.6', undefined]) {
      const r = m.readHouseTape(health(OK, { version }), { asset: 'BTC', readerUrl: READER });
      expect(r.status).toBe('unknown');
      expect(r.reader_value).toBeNull();
      expect(r.reasonCode).toBe('version');
      expect(r.reason).toContain(m.HOUSE_TAPE_READER_VERSION);
    }
  });
});

describe('runtime read: ok path (§8 positive)', () => {
  it('R-RT1 breaker ok + fresh → status ok, decimal-string prices, derived', async () => {
    const m = await load();
    const r = m.readHouseTape(health(OK), { asset: 'BTC', readerUrl: READER, label: LABEL });
    expect(r.status).toBe('ok');
    expect(r.reason).toBeNull();
    expect(r.reader_value).toBe('97123.45');
    expect(typeof r.reader_value).toBe('string');
    expect(r.twap_15m).toBeNull(); // health TWAP held UNKNOWN
    expect(r.provenance).toEqual({ reader_value: 'derived', twap_15m: 'derived' });
    expect(r.age_s).toBe(2.1);
    expect(r.breaker).toEqual({ state: 'ok', divergence_bp: 3.2 });
    expect(r.version).toBe('0.5');
  });

  it('R-RT2 output is always labelled bridge + ungraded (Q5), even when ok', async () => {
    const m = await load();
    const r = m.readHouseTape(health(OK), { asset: 'BTC', readerUrl: READER, label: LABEL });
    expect(r.label).toBe(OUTPUT_LABEL);
    expect(r.source).toBe('bridge');
    expect(r.grade).toBe('ungraded');
    expect(r.asset).toBe('BTC');
  });
});

describe('runtime read: UNKNOWN with a reason, value null (§3, §8, Q2)', () => {
  const cases: Array<[string, Record<string, unknown>, string]> = [
    [
      'tripped',
      { ...OK, breaker: { state: 'tripped', divergence_bp: 81.27 } },
      'freeze gate: second-pool divergence 81.3 is over 75 bp',
    ],
    [
      'stale',
      { ...OK, breaker: { state: 'stale', divergence_bp: null } },
      'stale: the newest block is older than 45 seconds',
    ],
    ['no_data', { ...OK, breaker: { state: 'no_data', divergence_bp: null } }, 'no pool data'],
    [
      'single_set',
      { ...OK, breaker: { state: 'single_set', divergence_bp: null } },
      'only one pool set; the freeze gate cannot run',
    ],
  ];
  for (const [state, btc, reason] of cases) {
    it(`R-RT3 breaker ${state} → unknown, reason set, prices null even if the payload carries a number`, async () => {
      const m = await load();
      const r = m.readHouseTape(health(btc), { asset: 'BTC', readerUrl: READER, label: LABEL });
      expect(r.status).toBe('unknown');
      expect(r.reason).toBe(reason);
      expect(r.reader_value).toBeNull();
      expect(r.twap_15m).toBeNull();
      expect(r.label).toBe(OUTPUT_LABEL);
    });
  }

  it('R-RT4 sample older than 30 s → unknown "stale: the last sample is older than 30 seconds"', async () => {
    const m = await load();
    const r = m.readHouseTape(health({ ...OK, age_s: 31 }), { asset: 'BTC', readerUrl: READER, label: LABEL });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('stale: the last sample is older than 30 seconds');
    expect(r.reader_value).toBeNull();
  });

  it('R-RT5 no BTC asset in the payload → unknown "no pool data"', async () => {
    const m = await load();
    const r = m.readHouseTape(health(null), { asset: 'BTC', readerUrl: READER, label: LABEL });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('no pool data');
  });

  it('R-RT6 last price is never reused: ok then tripped gives null, not the old number', async () => {
    const m = await load();
    const a = m.readHouseTape(health(OK), { asset: 'BTC', readerUrl: READER, label: LABEL });
    expect(a.reader_value).toBe('97123.45');
    const b = m.readHouseTape(
      health({
        ...OK,
        computed: null,
        twap_15m: null,
        breaker: { state: 'tripped', divergence_bp: 90 },
      }),
      { asset: 'BTC', readerUrl: READER, label: LABEL }
    );
    expect(b.reader_value).toBeNull();
    expect(b.status).toBe('unknown');
  });

  it('R-RT7 a fixture that would look live if the last price were shown still reads unknown', async () => {
    const m = await load();
    // breaker says stale but the body still carries a plausible number and a young age
    const r = m.readHouseTape(health({ ...OK, breaker: { state: 'stale', divergence_bp: 2 } }), {
      asset: 'BTC',
      readerUrl: READER,
      label: LABEL,
    });
    expect(r.status).not.toBe('ok');
    expect(r.reader_value).toBeNull();
  });
});

describe('runtime construction floor (Lawyer #3 analog)', () => {
  const FLOOR =
    'not enough pools to trust this tape (need at least 3 pools, 2 wrappers, and 2 quote legs).';
  it('R-RT8a fewer than 3 pools → unknown with the §6 floor reason', async () => {
    const m = await load();
    const r = m.readHouseTape(health({ ...OK, pools: 2 }), { asset: 'BTC', readerUrl: READER, label: LABEL });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe(FLOOR);
    expect(r.reader_value).toBeNull();
  });

  // SYNTHETIC-FIXTURE-LEGACY (declared 2026-12-17): hand-written test
  // row below; not spot or a contract's settlement, no performance claim.
  // The declaration covers only the exact inventoried payload occurrence
  // in this file; a declaration scanner does not certify numeric
  // provenance, so review still checks construction.
  const row = (components: Array<Record<string, unknown>>) => ({
    type: 'second',
    t: 1_000_000,
    asset: 'BTC',
    computed_price: 97000.1,
    computed_src: 'wmean',
    twap_15m: 96990.2,
    twap_age_s: 12.5,
    components,
    breaker: { state: 'ok', divergence_bp: 1 },
    version: '0.5',
  });
  it('R-RT8b one wrapper only (second row components) → unknown floor', async () => {
    const m = await load();
    const comps = [
      { pool: 'ethereum:cbBTC/USDC@0x54e58c98', chain: 'ethereum', wrapper: 'cbBTC', quote: 'USDC', price: 96990.1 },
      { pool: 'ethereum:cbBTC/WETH@0x15aa0158', chain: 'ethereum', wrapper: 'cbBTC', quote: 'WETH', price: 97005.3 },
      { pool: 'base:cbBTC/USDC@0xfbb6eed8', chain: 'base', wrapper: 'cbBTC', quote: 'USDC', price: 96995.4 },
    ];
    const r = m.readHouseTape(row(comps), { asset: 'BTC', readerUrl: READER, label: LABEL, nowS: 1_000_001 });
    expect(r.reason).toBe(FLOOR);
  });
  it('R-RT8c one quote leg only → unknown floor', async () => {
    const m = await load();
    const comps = [
      { pool: 'ethereum:cbBTC/USDC@0x54e58c98', chain: 'ethereum', wrapper: 'cbBTC', quote: 'USDC', price: 96990.1 },
      { pool: 'ethereum:WBTC/USDC@0x99ac8ca7', chain: 'ethereum', wrapper: 'WBTC', quote: 'USDC', price: 97000.1 },
      { pool: 'base:cbBTC/USDC@0xfbb6eed8', chain: 'base', wrapper: 'cbBTC', quote: 'USDC', price: 96995.4 },
    ];
    const r = m.readHouseTape(row(comps), { asset: 'BTC', readerUrl: READER, label: LABEL, nowS: 1_000_001 });
    expect(r.reason).toBe(FLOOR);
  });
  it('R-RT8d floor met in a second row → ok, twap_age_s carried', async () => {
    const m = await load();
    const comps = [
      { pool: 'ethereum:cbBTC/USDC@0x54e58c98', chain: 'ethereum', wrapper: 'cbBTC', quote: 'USDC', price: 96990.1 },
      { pool: 'ethereum:WBTC/WETH@0x4585fe77', chain: 'ethereum', wrapper: 'WBTC', quote: 'WETH', price: 97010.2 },
      { pool: 'ethereum:WBTC/USDC@0x99ac8ca7', chain: 'ethereum', wrapper: 'WBTC', quote: 'USDC', price: 97000.1 },
    ];
    const r = m.readHouseTape(row(comps), { asset: 'BTC', readerUrl: READER, label: LABEL, nowS: 1_000_001 });
    expect(r.status).toBe('ok');
    expect(r.reader_value).toBe('97000.1');
    expect(r.twap_age_s).toBe(12.5);
    expect(r.pools).toBe(3);
  });
});

describe('runtime deny-list and endpoint (Lawyer #6, §4, Q1)', () => {
  for (const url of [
    'https://api.exchange.coinbase.com/products/BTC-USD/ticker',
    'https://api.elections.kalshi.com/trade-api/v2',
    'https://KALSHI.com/',
  ]) {
    it(`R-RT9 resolved reader URL ${url} fails closed before any value is read`, async () => {
      const m = await load();
      const r = m.readHouseTape(health(OK), { asset: 'BTC', readerUrl: url, label: LABEL });
      expect(r.status).toBe('unknown');
      expect(r.reader_value).toBeNull();
      expect(r.reason).toBe(
        'Kalshi, Coinbase, Deribit and OKX cannot be used as a source for this tape. Point it at your reader address.'
      );
    });
  }
  it('R-RT10 no resolved reader URL → unknown with the §6 endpoint message (no default)', async () => {
    const m = await load();
    const r = m.readHouseTape(health(OK), { asset: 'BTC', readerUrl: '', label: LABEL });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('This tape needs your reader address. HoloScript does not ship one.');
  });
  it('R-RT11b positive: a loopback reader URL is allowed (R3 sovereign case)', async () => {
    const m = await load();
    const r = m.readHouseTape(health(OK), {
      asset: 'BTC',
      readerUrl: 'http://127.0.0.1:8080/health',
      label: LABEL,
    });
    expect(r.status).toBe('ok');
    expect(r.reader_value).toBe('97123.45');
  });

  it('R-RT11 the module ships no default endpoint (no URL literal other than the eCFR cite)', () => {
    const src = readFileSync(resolve(__dirname, '../HouseTapeTrait.ts'), 'utf8');
    const urls = (src.match(/[a-z]+:\/\/[^\s'"`)]+/gi) ?? []).filter(
      (u) => !u.startsWith('https://www.ecfr.gov/')
    );
    expect(urls).toEqual([]);
  });
});

describe('Lawyer #1: no publish/feed API on the trait', () => {
  it('R-L1 the module exports nothing that publishes, shares, or resells the tape', async () => {
    const m = await load();
    const names = Object.keys(m);
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((n) => /publish|feed|resell|share|export|serve|upload/i.test(n))).toEqual(
      []
    );
  });
});

describe('Lawyer oral surfaces: voice and video must speak the legend (v1)', () => {
  const src = (spoken: string) => `composition "Desk" {
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } source: "bridge" pool: "${POOL}" }
  }
  object "fig" {
    @tape_performance { tape: "btc_tape" ${spoken} }
  }
}`;
  const ast = (s: string) => {
    const r = parseHolo(s);
    if (!r.ast) throw new Error('parse failed');
    return r.ast;
  };
  for (const surface of ['voice', 'video']) {
    it(`R-L7a negative: a ${surface} target without a spoken legend is a compile error`, async () => {
      const m = await load();
      expect(() => m.assertHouseTapeComposition(ast(src('')), { surface })).toThrow(
        /must speak the legend/
      );
    });
    it(`R-L7b positive: a ${surface} target with spoken: true builds and its script speaks the exact legend`, async () => {
      const m = await load();
      const plan = m.assertHouseTapeComposition(ast(src('spoken: true')), { surface });
      expect(plan.spokenLegends.length).toBe(1);
      expect(plan.spokenLegends[0].text).toContain(m.HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441);
      // A7 revised (9:50 PM MST): UNKNOWN + legend + label; no author figure, n or period.
      expect(plan.spokenLegends[0].text.startsWith('UNKNOWN.')).toBe(true);
      expect(plan.spokenLegends[0].text).toContain(
        'wrapped-BTC pool price (from your reader, unverified), ungraded'
      );
      expect(plan.spokenLegends[0].text).not.toContain('entered by author');
    });
  }
  it('R-L7c positive: the visual surface does not require spoken', async () => {
    const m = await load();
    expect(() => m.assertHouseTapeComposition(ast(src('')), { surface: 'visual' })).not.toThrow();
  });
});
