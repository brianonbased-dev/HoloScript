/**
 * Bypass negatives for Mapping B1-B5 / N1 and Release N1/N3.
 * These must FAIL on ab0688a5 (the check lets the bypass through) and PASS
 * once the R1-R7 + N1-N4 fix is applied.
 *
 * Authoring in this file follows whatever the current compiler accepts for a
 * 'valid' tape so only the bypass under test is the reason for a throw.
 * After the fix, helpers may be updated (pool id, no free-text label) but
 * the test ids stay the same.
 */
import { describe, it, expect } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { Native2DCompiler } from '../Native2DCompiler';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import { readHouseTape } from '../../traits/HouseTapeTrait';

const LABEL = 'wrapped-BTC pool price (from your reader, unverified)';
const LEGEND_NAME = 'HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441';
const POOL = 'ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';

function parse(src: string): HoloComposition {
  const r = parseHolo(src);
  if (!r.success || !r.ast) throw new Error('parse failed: ' + JSON.stringify(r.errors));
  return r.ast;
}
const compiler = () => new Native2DCompiler();
const html = (src: string) =>
  compiler().compile(parse(src), '', undefined, { format: 'html' }) as string;
const react = (src: string) =>
  compiler().compile(parse(src), '', undefined, { format: 'react' }) as string;
function bothThrow(src: string, msg?: string | RegExp) {
  expect(() => html(src)).toThrow(msg);
  expect(() => react(src)).toThrow(msg);
}

/** Valid tape authoring after R2/R7: pool id, no free-text label. */
const tapeFields = () => `asset: "BTC"
      reader_url: { ref: "user.harbor_reader" }
      source: "bridge"
      pool: "${POOL}"`;

const tape = (extra = '', more = '', name = 'btc_tape') => `
  object "${name}" {
    @house_tape {
      ${tapeFields()}
      ${extra}
    }
    ${more}
  }`;
const comp = (body: string) => `composition "Desk" {${body}
}`;
const figure = (text: string, extra = '', more = '') => `
  object "sim_card" {
    @panel { tag: "section" }
    object "sim_figure" {
      @when { state: "btc_tape", path: "status", eq: "ok" }
      @text { content: "${text}" ${extra} }
    }
    ${more}
  }`;
const siblingLegend = (extra = '', objExtra = '') => `
    object "sim_legend" {
      @text { legend: "${LEGEND_NAME}" n: 12 period: "2026-11-01 to 2026-11-30" ${extra} }
      ${objExtra}
    }`;

const OK = {
  computed: 97123.45,
  twap_15m: 97110.5,
  breaker: { state: 'ok' as const, divergence_bp: 3.2 },
  pools: 5,
  age_s: 2.1,
};
// SYNTHETIC-FIXTURE-LEGACY (declared 2026-12-17): hand-written test
// row below; not spot or a contract's settlement, no performance claim.
// The declaration covers only the exact inventoried payload occurrence
// in this file; a declaration scanner does not certify numeric
// provenance, so review still checks construction.
const secondRow = (t: number) => ({
  type: 'second',
  t,
  asset: 'BTC',
  computed_price: 97000.1,
    computed_src: 'wmean',
  twap_15m: 96990.2,
  twap_age_s: 12.5,
  components: [
    { pool: 'ethereum:cbBTC/USDC@0x54e58c98', chain: 'ethereum', wrapper: 'cbBTC', quote: 'USDC', price: 96990.1 },
    { pool: 'ethereum:WBTC/WETH@0x4585fe77', chain: 'ethereum', wrapper: 'WBTC', quote: 'WETH', price: 97010.2 },
    { pool: 'ethereum:WBTC/USDC@0x99ac8ca7', chain: 'ethereum', wrapper: 'WBTC', quote: 'USDC', price: 97000.1 },
  ],
  breaker: { state: 'ok', divergence_bp: 1 },
  version: '0.3',
});

// ---------------------------------------------------------------------------------------------
describe('B1: shared validator on every emit path', () => {
  const banned = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: "https://api.exchange.coinbase.com" source: "bridge" pool: "${POOL}" }
    @swap { pool: "displayed" }
  }`);

  it('B1a negative: generateReactComponent on a Coinbase + @swap tape is a compile error', () => {
    const ast = parse(banned);
    expect(() =>
      compiler().generateReactComponent(ast.name, ast.objects ?? [], ast, { format: 'react' })
    ).toThrow(/Kalshi, Coinbase, Deribit and OKX|read-only|reader address/);
  });

  it('B1b negative: generateHTMLPage on a Coinbase + @swap tape is a compile error', () => {
    const ast = parse(banned);
    expect(() => compiler().generateHTMLPage(ast.name, ast.objects ?? [], ast)).toThrow(
      /Kalshi, Coinbase, Deribit and OKX|read-only|reader address/
    );
  });
});

// ---------------------------------------------------------------------------------------------
describe('B2: free-text label / pool slot cannot name Coinbase, Kalshi, or BTC spot', () => {
  for (const pool of ['Coinbase', 'kalshi.com', 'BTC spot']) {
    it(`B2a negative: label pool slot "${pool}" is a compile error`, () => {
      const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } label: "wrapped-BTC pool price (house-computed from ${pool})" source: "bridge" }
  }`);
      bothThrow(src, /label|pool|BTC spot|Coinbase|Kalshi|reader/i);
    });
  }

  it('B2b negative: a free-text label slot is a compile error (compiler builds the label)', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" label: "${LABEL}" source: "bridge" }
  }`);
    bothThrow(src, /label/i);
  });
});

// ---------------------------------------------------------------------------------------------
describe('B3 / Release N3: host normalisation, schemes, every URL, public IPs', () => {
  const denied = /Kalshi, Coinbase, Deribit and OKX|reader address|absolute http/;

  const compileCases: Array<[string, string, string]> = [
    ['trailing-dot kalshi.com.', 'reader_url', 'https://kalshi.com.'],
    ['trailing-dot kalshi.com./', 'reader_url', 'https://kalshi.com./'],
    ['KALSHI.COM', 'reader_url', 'https://KALSHI.COM'],
    ['api.coinbase.com', 'reader_url', 'https://api.coinbase.com'],
    ['trailing-dot api.coinbase.com.', 'reader_url', 'https://api.coinbase.com./v2'],
    ['trailing-dot api.elections.kalshi.com.', 'reader_url', 'https://api.elections.kalshi.com./x'],
    ['schemeless api.coinbase.com/v2', 'reader_url', 'api.coinbase.com/v2'],
    ['schemeless coinbase.com', 'reader_url', 'coinbase.com'],
    ['protocol-relative //api.coinbase.com/v2', 'reader_url', '//api.coinbase.com/v2'],
    ['public IP literal 1.1.1.1', 'reader_url', 'https://1.1.1.1/'],
  ];
  for (const [name, field, url] of compileCases) {
    it(`B3a negative: compile ${name} is a compile error`, () => {
      const endpoint = field === 'reader_url' ? '' : 'reader_url: { ref: "user.harbor_reader" }';
      const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" ${endpoint} ${field}: "${url}" source: "bridge" pool: "${POOL}" }
  }`);
      bothThrow(src, denied);
    });
  }

  it('B3b negative: a @fetch endpoint at Coinbase in a tape composition is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "feed" { @fetch { into: "tick" endpoint: "https://api.exchange.coinbase.com/products/BTC-USD/ticker" method: "GET" } }`
    );
    bothThrow(src, denied);
  });

  const runtimeUrls: Array<[string, string]> = [
    ['trailing-dot kalshi.com.', 'https://kalshi.com.'],
    ['KALSHI.COM', 'https://KALSHI.COM'],
    ['api.coinbase.com', 'https://api.coinbase.com'],
    ['trailing-dot api.coinbase.com.', 'https://api.coinbase.com./v2'],
    ['schemeless api.coinbase.com/v2', 'api.coinbase.com/v2'],
    ['protocol-relative', '//api.coinbase.com/v2'],
    ['public IP 1.1.1.1', 'https://1.1.1.1/'],
  ];
  for (const [name, url] of runtimeUrls) {
    it(`B3c negative: runtime ${name} fails closed (no price)`, () => {
      const r = readHouseTape(
        { ok: true, service: 'own-tape-reader', version: '0.3', assets: { BTC: OK } },
        { asset: 'BTC', readerUrl: url, label: LABEL }
      );
      expect(r.status).toBe('unknown');
      expect(r.reader_value).toBeNull();
    });
  }
});

// ---------------------------------------------------------------------------------------------
describe('B4: non-finite or negative age or clock → UNKNOWN clock invalid', () => {
  const health = (btc: Record<string, unknown>) => ({
    ok: true,
    service: 'own-tape-reader',
    version: '0.3',
    assets: { BTC: btc },
  });

  it('B4a negative: nowS = NaN on a second row is UNKNOWN "clock invalid"', () => {
    const r = readHouseTape(secondRow(1_000_000), {
      asset: 'BTC',
      readerUrl: 'https://tape.example.net/health',
      label: LABEL,
      nowS: NaN,
    });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('clock invalid');
    expect(r.reader_value).toBeNull();
  });

  it('B4b negative: nowS = Infinity is UNKNOWN "clock invalid"', () => {
    const r = readHouseTape(secondRow(1_000_000), {
      asset: 'BTC',
      readerUrl: 'https://tape.example.net/health',
      label: LABEL,
      nowS: Infinity,
    });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('clock invalid');
    expect(r.reader_value).toBeNull();
  });

  it('B4c negative: a /health payload with age_s = -1 is UNKNOWN "clock invalid"', () => {
    const r = readHouseTape(health({ ...OK, age_s: -1 }), {
      asset: 'BTC',
      readerUrl: 'https://tape.example.net/health',
      label: LABEL,
    });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('clock invalid');
    expect(r.reader_value).toBeNull();
  });

  it('B4d negative: a /health payload with age_s = NaN is UNKNOWN "clock invalid"', () => {
    const r = readHouseTape(health({ ...OK, age_s: NaN }), {
      asset: 'BTC',
      readerUrl: 'https://tape.example.net/health',
      label: LABEL,
    });
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('clock invalid');
    expect(r.reader_value).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
describe('B5: legend injection, carriers, tape-object figures, wider trigger', () => {
  it('B5a negative: a triggering figure inside @slot is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "slot_card" {
    @slot { name: "Chart" component: "Chart" import: "@/components/Chart" }
    object "sim_figure" {
      @text { content: "hit rate 61%" n: 12 period: "2026-11" }
    }
  }`
    );
    bothThrow(src, /slot|semantic|cannot inject|\[HT_TRIGGER\]/i);
  });

  it('B5b negative: a triggering figure inside @semantic_entity is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "sem" {
    @semantic_entity { type: "metric" }
    object "sim_figure" {
      @text { content: "would have made 4%" n: 12 period: "2026-11" }
    }
  }`
    );
    bothThrow(src, /slot|semantic|cannot inject|\[HT_TRIGGER\]/i);
  });

  it('B5c negative: a triggering figure inside @semantic_layout is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "sem" {
    @semantic_layout { flow: "stack" }
    object "sim_figure" {
      @text { content: "backtest return 4%" n: 12 period: "2026-11" }
    }
  }`
    );
    bothThrow(src, /slot|semantic|cannot inject|\[HT_TRIGGER\]/i);
  });

  it('B5d negative: a legend carrier with @semantic_entity never renders — that is a compile error', () => {
    const src = comp(
      tape() +
        figure(
          'hit rate 61%',
          '',
          `
    object "sim_legend" {
      @semantic_entity { type: "disclosure" }
      @text { legend: "${LEGEND_NAME}" n: 12 period: "2026-11" }
    }`
        )
    );
    bothThrow(src, /slot|semantic|style|legend/i);
  });

  it('B5e negative: P&L text on the tape object itself needs the legend (n and period)', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { ${tapeFields()} }
    @text { content: "P&L +4%" }
  }`);
    bothThrow(src, /\[HT_TRIGGER\]|\[HT_VALUE\]/);
  });

  it('B5f negative: a "win rate" figure without n/period is a compile error (widened trigger)', () => {
    const src = comp(tape() + figure('win rate 61%'));
    bothThrow(src, /\[HT_TRIGGER\]|\[HT_VALUE\]/);
  });

  it('B5g negative: a "would\'ve" figure without n/period is a compile error', () => {
    const src = comp(tape() + figure("would've made 4%"));
    bothThrow(src, /\[HT_TRIGGER\]|\[HT_VALUE\]/);
  });

  it('B5h negative: a "paper return" figure without n/period is a compile error', () => {
    const src = comp(tape() + figure('paper return 3%'));
    bothThrow(src, /\[HT_TRIGGER\]|\[HT_VALUE\]/);
  });

  it('B5i negative: a "backtest" figure without n/period is a compile error', () => {
    const src = comp(tape() + figure('backtest result +2%'));
    bothThrow(src, /\[HT_TRIGGER\]|\[HT_VALUE\]/);
  });

  it('B5j negative: user styling on a legend (variant caption) is a compile error', () => {
    const src = comp(
      tape() +
        figure('hit rate 61%', 'n: 12 period: "2026-11"', siblingLegend('variant: "caption"'))
    );
    bothThrow(src, /style|legend|easy to read/i);
  });
});

// ---------------------------------------------------------------------------------------------
describe('R6 / Mapping N1: verb stems, case, bracket access; status guard normalisation', () => {
  const verbs: Array<[string, string]> = [
    ['@Swap', '@Swap { pool: "displayed" }'],
    ['@stake', '@stake { amount: 1 }'],
    ['@swap_tokens', '@swap_tokens { pool: "displayed" }'],
    ['@buy_btc', '@buy_btc { qty: 1 }'],
    ['@placeOrder', '@placeOrder { size: 1 }'],
    ['@wager', '@wager { on: "over" }'],
    ['nested swap key', ''], // handled below
  ];
  it('R6a negative: @Swap on the tape object is a compile error', () => {
    bothThrow(comp(tape('', '@Swap { pool: "displayed" }')), /read-only/);
  });
  it('R6b negative: @stake on the tape object is a compile error', () => {
    bothThrow(comp(tape('', '@stake { amount: 1 }')), /read-only/);
  });
  it('R6c negative: @swap_tokens on the tape object is a compile error', () => {
    bothThrow(comp(tape('', '@swap_tokens { pool: "displayed" }')), /read-only/);
  });
  it('R6d negative: @buy_btc on the tape object is a compile error', () => {
    bothThrow(comp(tape('', '@buy_btc { qty: 1 }')), /read-only/);
  });
  it('R6e negative: @placeOrder on the tape object is a compile error', () => {
    bothThrow(comp(tape('', '@placeOrder { size: 1 }')), /read-only/);
  });
  it('R6f negative: @wager on the tape object is a compile error', () => {
    bothThrow(comp(tape('', '@wager { on: "over" }')), /read-only/);
  });
  it('R6g negative: a nested swap key in @house_tape is a compile error', () => {
    // authoring: options: { swap: true } — if the parser keeps nested objects
    bothThrow(comp(tape('options: { swap: true }')), /read-only/);
  });
  it('R6h negative: btc_tape["swap"](1) is a compile error', () => {
    bothThrow(
      comp(
        tape() + `\n  object "go" { @button { content: "Go" onClick: "btc_tape[\\"swap\\"](1)" } }`
      ),
      /read-only/
    );
  });
  it('R6i negative: btc_tape?.swap(1) is a compile error', () => {
    bothThrow(
      comp(tape() + `\n  object "go" { @button { content: "Go" onClick: "btc_tape?.swap(1)" } }`),
      /read-only/
    );
  });
  it('R6j negative: btc_tape.buyBtc() is a compile error', () => {
    bothThrow(
      comp(tape() + `\n  object "go" { @button { content: "Go" onClick: "btc_tape.buyBtc()" } }`),
      /read-only/
    );
  });
  it('R6k negative: unguarded {btc_tape?.pool_median} is a compile error', () => {
    bothThrow(
      comp(tape() + `\n  object "readout" { @text { content: "{btc_tape?.pool_median}" } }`),
      /\[HT_VALUE\]/
    );
  });
  it('R6l negative: unguarded btc_tape["pool_median"] is a compile error', () => {
    bothThrow(
      comp(tape() + `\n  object "readout" { @text { content: "{btc_tape[\\"pool_median\\"]}" } }`),
      /\[HT_VALUE\]/
    );
  });
  it('R6m negative: unguarded pool_median_series is a compile error', () => {
    bothThrow(
      comp(
        tape() + `\n  object "chart" { @bind { state: "btc_tape", path: "pool_median_series" } }`
      ),
      /\[HT_VALUE\]/
    );
  });
  it('R6n negative: an @each alias of a tape value without a status guard is a compile error', () => {
    bothThrow(
      comp(
        tape() +
          `
  object "rows" {
    @each { state: "btc_tape", path: "history", as: "p" }
    object "cell" { @bind { state: "p", path: "pool_median" } }
  }`
      ),
      /\[HT_VALUE\]/
    );
  });
});

// ---------------------------------------------------------------------------------------------
describe('Release N1: string-form @tailwind and hide classes cannot hide a legend', () => {
  const HIDE = [
    'hidden',
    'sr-only',
    'invisible',
    'collapse',
    'opacity-0',
    'opacity-[0]',
    'md:opacity-0',
    'md:hidden',
    'print:hidden',
    'h-0',
    'w-0',
    'size-0',
    'max-h-0',
    'max-w-0',
    'scale-0',
    'scale-x-0',
    'scale-y-0',
    'text-transparent',
    'text-opacity-0',
    'text-[1px]',
    '-translate-x-full',
    '-left-[9999px]',
  ];

  for (const cls of HIDE) {
    it(`N1a negative: string-form @tailwind("${cls}") on a legend is a compile error`, () => {
      const src = comp(
        tape() + figure('hit rate 61%', '', siblingLegend('', `@tailwind("${cls}")`))
      );
      bothThrow(src, /style|legend|easy to read|hidden|collapsible/i);
    });
    it(`N1b negative: object-form @tailwind { classes: "${cls}" } on a legend is a compile error`, () => {
      const src = comp(
        tape() + figure('hit rate 61%', '', siblingLegend('', `@tailwind { classes: "${cls}" }`))
      );
      bothThrow(src, /style|legend|easy to read|hidden|collapsible/i);
    });
  }
});
