/**
 * HouseTapeCompiler.test.ts — spec-vs-compiler proof for the `@house_tape` stdlib trait.
 *
 * Spec: language proposal "read-only house BTC tape" (sha256 fd9468a6…), sections 3, 4, 6, 8,
 * Chief Linguist's Q1-Q7 and R1-R14 rulings, the CoS Q6 ruling and Lawyer's legend section.
 * Since R8 (round 3) tape values and simulated figures reach the screen only through the
 * compiler-owned @tape_price and @tape_performance.
 * Every test goes through the REAL parser (`parseHolo`) and the REAL `Native2DCompiler`.
 * Test names carry the rule id used in the rule->test table (results/RULE-TEST-TABLE.md).
 *
 * Forms pinned to what main actually accepts (proposal §5 note): the status guard is main's
 * `@when { state, path, eq }`, not the `eq: { ref, value }` shape sketched in §5.
 */
import { describe, it, expect } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { Native2DCompiler } from '../Native2DCompiler';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';

const LABEL = 'wrapped-BTC pool price (from your reader, unverified)';
const OUTPUT_LABEL = `${LABEL}, ungraded`;
const POOL = 'ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
const LEGEND_NAME = 'HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441';
const LEGEND_HEAD = 'These results are based on simulated or hypothetical performance results';

const MSG = {
  endpoint: 'This tape needs your reader address. HoloScript does not ship one.',
  label: "Don't write a label for this tape.",
  source:
    'This tape is a bridge (wrapped-BTC pool data from your reader address), not a native Bitcoin price.',
  denied:
    'Kalshi and Coinbase cannot be used as a source for this tape. Point it at your reader address.',
  readOnly:
    'This tape is read-only. It cannot trade, place an order, bet, swap, or add or pull liquidity.',
  value: 'Show tape values only with @tape_price or @tape_performance.',
};

function parse(src: string): HoloComposition {
  const r = parseHolo(src);
  if (!r.success || !r.ast) throw new Error('parse failed: ' + JSON.stringify(r.errors));
  return r.ast;
}
const html = (src: string) =>
  new Native2DCompiler().compile(parse(src), '', undefined, { format: 'html' }) as string;
const react = (src: string) =>
  new Native2DCompiler().compile(parse(src), '', undefined, { format: 'react' }) as string;
/** Both Native2D output formats must agree on every verdict. */
function bothThrow(src: string, msg: string | RegExp) {
  expect(() => html(src)).toThrow(msg);
  expect(() => react(src)).toThrow(msg);
}
function bothCompile(src: string): { h: string; r: string } {
  return { h: html(src), r: react(src) };
}

/** A tape object; `extra` is appended inside the @house_tape block, `more` after it. */
const tape = (extra = '', more = '', name = 'btc_tape') => `
  object "${name}" {
    @house_tape {
      asset: "BTC"
      reader_url: { ref: "user.harbor_reader" }
      source: "bridge"
      pool: "${POOL}"
      ${extra}
    }
    ${more}
  }`;
const comp = (body: string) => `composition "Desk" {${body}
}`;

/** The §5 desk under R8: the readout is the compiler-owned @tape_price. */
const OWNED_READOUT = `
  object "readout" { @tape_price { tape: "btc_tape" field: "pool_median" } }
  object "twap" { @tape_price { tape: "btc_tape" field: "twap_15m" } }`;

// ---------------------------------------------------------------------------------------------
describe('@house_tape — stdlib trait in the existing @trait form (§1)', () => {
  it('R1.1 positive: the §5 desk (readout through @tape_price, R8) compiles in html and react', () => {
    const { h, r } = bothCompile(comp(tape() + OWNED_READOUT));
    for (const out of [h, r]) {
      expect(out).toContain('data-holo-house-tape');
      expect(out).toContain('data-holo-tape-price');
      expect(out).toContain(OUTPUT_LABEL);
    }
  });

  it('R1.2 positive: the parser knows @house_tape (no HS1006 unknown-trait warning)', () => {
    const r = parseHolo(comp(tape()));
    expect(r.success).toBe(true);
    const unknown = (r.warnings ?? []).filter(
      (w) => w.code === 'HS1006' && /house_tape/.test(w.message)
    );
    expect(unknown).toEqual([]);
  });

  it('R1.3 negative-control: a composition with no @house_tape is untouched by the tape checks (§7)', () => {
    const src = comp(`
  object "cache" { @text { content: "hit rate 98% would have been 99%" } }`);
    expect(() => html(src)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
describe('§3 honest labels and output stamp', () => {
  it('R3.1 positive: compiled tape carries label + ", ungraded", source class bridge, grade ungraded (Q5)', () => {
    const { h, r } = bothCompile(comp(tape()));
    for (const out of [h, r]) {
      expect(out).toContain(OUTPUT_LABEL);
      expect(out).toMatch(
        /&quot;source&quot;:&quot;bridge&quot;|"source":"bridge"|\\"source\\":\\"bridge\\"/
      );
      expect(out).toMatch(/ungraded/);
    }
  });

  it('R3.2 positive: compiled tape stamps pool_median measured and twap_15m derived (Q3)', () => {
    const { h } = bothCompile(comp(tape()));
    expect(h).toContain('&quot;pool_median&quot;:&quot;measured&quot;');
    expect(h).toContain('&quot;twap_15m&quot;:&quot;derived&quot;');
  });

  for (const bad of ['BTC spot', 'BTC price', 'Bitcoin price']) {
    it(`R3.3 negative: label "${bad}" is a compile error with the §6 label message`, () => {
      const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" label: "${bad}" source: "bridge" }
  }`);
      bothThrow(src, MSG.label);
    });
  }

  it('R3.4 positive: a missing label is fine — the compiler builds it from the pool id (R2, R7)', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } source: "bridge" pool: "${POOL}" }
  }`);
    const { h } = bothCompile(src);
    expect(h).toContain(OUTPUT_LABEL);
  });

  it('R3.5 negative: a free-text label (including the old house-computed form) is a compile error (R2)', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" label: "wrapped-BTC pool price (house-computed)" source: "bridge" }
  }`);
    bothThrow(src, MSG.label);
  });

  it('R3.6 negative: source "native" is a compile error with the §6 bridge message', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" source: "native" }
  }`);
    bothThrow(src, MSG.source);
  });

  it('R3.7 positive: a missing source is fine — the compiler stamps source "bridge"', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" }
  }`);
    const { h } = bothCompile(src);
    expect(h).toMatch(/"source":"bridge"|(&quot;|\\")source(&quot;|\\"):(&quot;|\\")bridge/);
  });

  it('R3.8 negative: @text showing pool_median outside @tape_price is a compile error (R8)', () => {
    const src = comp(
      tape() +
        `
  object "readout" { @text { content: "{btc_tape.pool_median}" } }`
    );
    bothThrow(src, MSG.value);
  });

  it('R3.9 negative: @bind of twap_15m is a compile error (R8)', () => {
    const src = comp(
      tape() +
        `
  object "twap" { @bind { state: "btc_tape", path: "twap_15m" } }`
    );
    bothThrow(src, MSG.value);
  });

  it('R3.10 negative: a value under a wrong guard (eq "stale") is a compile error (R8)', () => {
    const src = comp(
      tape() +
        `
  object "readout" {
    @when { state: "btc_tape", path: "status", eq: "stale" }
    @text { content: "{btc_tape.pool_median}" }
  }`
    );
    bothThrow(src, MSG.value);
  });

  it('R3.11 negative: a value under a parent guarded on status eq "ok" is still a compile error (R8: only owned components show values)', () => {
    const src = comp(
      tape() +
        `
  object "box" {
    @when { state: "btc_tape", path: "status", eq: "ok" }
    object "v" { @text { content: "{btc_tape.twap_15m}" } }
  }`
    );
    bothThrow(src, MSG.value);
  });
});

// ---------------------------------------------------------------------------------------------
describe('§4/§6 endpoint: user-supplied reader URL only, no default (Q1)', () => {
  it('R4.1a negative: no reader_url (the §5 bad_default) is a compile error with the §6 message', () => {
    const src = comp(`
  object "bad_default" { @house_tape { asset: "BTC" source: "bridge" pool: "${POOL}" } }`);
    bothThrow(src, MSG.endpoint);
  });

  it('R4.1b negative: rpc only (no reader_url) is a compile error — v1 binds only a reader URL (Q1)', () => {
    const src = comp(`
  object "t" { @house_tape { asset: "BTC" rpc: { ref: "user.eth_rpc" } source: "bridge" pool: "${POOL}" } }`);
    bothThrow(src, MSG.endpoint);
  });

  it('R4.1c negative: an empty reader_url is a compile error', () => {
    const src = comp(`
  object "t" { @house_tape { asset: "BTC" reader_url: "" source: "bridge" pool: "${POOL}" } }`);
    bothThrow(src, MSG.endpoint);
  });

  it('R4.1d positive: a ref reader_url compiles and the output ships no endpoint of its own', () => {
    const { h, r } = bothCompile(comp(tape()));
    for (const out of [h, r]) {
      expect(out).not.toMatch(/publicnode/i);
      expect(out).not.toContain('/api/data');
      expect(out).toContain('user.harbor_reader');
    }
  });

  it('R4.1e positive: a user-typed PublicNode URL is allowed (Q7) and is the only URL emitted', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: "https://ethereum-rpc.publicnode.com" source: "bridge" pool: "${POOL}" }
  }`);
    const { h } = bothCompile(src);
    expect(h).toContain('https://ethereum-rpc.publicnode.com');
    expect(h).not.toContain('base-rpc.publicnode.com');
  });
});

// ---------------------------------------------------------------------------------------------
describe('§4/§6 deny-list: Kalshi and Coinbase hosts (Lawyer #6)', () => {
  const cases: Array<[string, string]> = [
    ['rpc', 'https://api.exchange.coinbase.com'],
    ['reader_url', 'https://api.exchange.coinbase.com/products/BTC-USD/ticker'],
    ['reader_url', 'https://api.elections.kalshi.com/trade-api/v2'],
    ['reader_url', 'https://kalshi.com'],
    ['base_rpc', 'wss://ws-feed.exchange.coinbase.com'],
    ['reader_url', 'https://coinbase.com/'],
  ];
  for (const [field, url] of cases) {
    it(`R4.2 negative: literal ${field} ${url} is a compile error with the §6 message`, () => {
      const endpoint = field === 'reader_url' ? '' : 'reader_url: { ref: "user.harbor_reader" }';
      const src = comp(`
  object "bad_source" {
    @house_tape { asset: "BTC" ${endpoint} ${field}: "${url}" source: "bridge" pool: "${POOL}" }
  }`);
      bothThrow(src, MSG.denied);
    });
  }

  it('R4.2 positive: a @wallet provider named "coinbase" elsewhere is not banned (host-based list)', () => {
    const src = comp(
      tape() +
        `
  object "w" { @wallet { provider: "coinbase" } }`
    );
    expect(() => bothCompile(src)).not.toThrow();
  });

  it('R4.2 positive: a lookalike host (notcoinbase.example) is not denied', () => {
    const src = comp(`
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: "https://tape.notcoinbase.example/health" source: "bridge" pool: "${POOL}" }
  }`);
    expect(() => bothCompile(src)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
describe('§4/§6 read-only: no trading or liquidity verbs (Lawyer #4)', () => {
  it('R4.3a negative: @swap on the tape object (the §5 bad_trade) is a compile error', () => {
    bothThrow(comp(tape('', '@swap { pool: "displayed" }')), MSG.readOnly);
  });

  for (const verb of [
    'trade',
    'order',
    'bet',
    'buy',
    'sell',
    'mint',
    'burn',
    'place_order',
    'seed_liquidity',
    'pull_liquidity',
  ]) {
    it(`R4.3b negative: @${verb} on the tape object is a compile error`, () => {
      bothThrow(comp(tape('', `@${verb} { pool: "displayed" }`)), MSG.readOnly);
    });
  }

  it('R4.3c negative: method "POST" on the tape is a compile error', () => {
    bothThrow(comp(tape('method: "POST"')), MSG.readOnly);
  });

  it('R4.3d negative: a verb as an action on the tape from another object is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "go" { @button { content: "Go" onClick: "btc_tape.swap(1)" } }`
    );
    bothThrow(src, MSG.readOnly);
  });

  it('R4.3e negative: a verb key inside the @house_tape block is a compile error', () => {
    bothThrow(comp(tape('bet: "over"')), MSG.readOnly);
  });

  it('R4.3f positive: method "GET" is allowed', () => {
    expect(() => bothCompile(comp(tape('method: "GET"')))).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
describe('Q4: BTC only in v1', () => {
  it('R-Q4a negative: asset "ETH" is a compile error', () => {
    const src = comp(`
  object "t" { @house_tape { asset: "ETH" reader_url: { ref: "user.harbor_reader" } source: "bridge" pool: "${POOL}" } }`);
    bothThrow(src, /BTC only/);
  });
  it('R-Q4b negative: a missing asset is a compile error', () => {
    const src = comp(`
  object "t" { @house_tape { reader_url: { ref: "user.harbor_reader" } source: "bridge" pool: "${POOL}" } }`);
    bothThrow(src, /BTC only/);
  });
});

// ---------------------------------------------------------------------------------------------
// Q6 (CoS) + Lawyer legend section, rebuilt for R8/R9/R13: @tape_performance is the only place a
// simulated figure may appear; the compiler emits figure + legend + n/period/label as ONE block.
// ---------------------------------------------------------------------------------------------
const PERIOD = '2026-11-01 to 2026-11-30';
const perf = (figure: string, fields = `n: 12 period: "${PERIOD}"`, extra = '') => `
  object "sim" { @tape_performance { tape: "btc_tape" figure: "${figure}" ${fields} ${extra} } }`;
const plainFigure = (text: string, wrapper = '', objExtra = '') => `
  object "sim_card" {
    ${wrapper}
    object "sim_figure" { @text { content: "${text}" } ${objExtra} }
  }`;
/** The first `<div data-holo-tape-performance` … `</div>` block (it has no inner div). */
function performanceBlock(out: string): string {
  const i = out.indexOf('<div data-holo-tape-performance');
  return i < 0 ? '' : out.slice(i, out.indexOf('</div>', i) + 6);
}

describe('Q6 trigger: simulated P&L, hit rate, "would have" only inside @tape_performance (R8)', () => {
  const figures: Array<[string, string]> = [
    ['simulated P&L', 'Simulated P&L: +$412'],
    ['hit rate', 'Hit rate 61% over the window'],
    ['"would have"', 'You would have made 4.2%'],
  ];
  for (const [kind, text] of figures) {
    it(`R-Q6a negative: a ${kind} figure outside @tape_performance is a compile error`, () => {
      bothThrow(comp(tape() + plainFigure(text)), /\[HT_TRIGGER\]/);
    });
    it(`R-Q6b positive: a ${kind} figure in @tape_performance compiles with the legend in the same element`, () => {
      const { h, r } = bothCompile(comp(tape() + perf(text)));
      for (const out of [h, r]) {
        const b = performanceBlock(out);
        expect(b).toContain(LEGEND_HEAD);
        expect(b).toContain('n=12');
      }
    });
  }

  it('R-Q6c negative: n/period on a plain figure no longer makes it legal (the compiler does not inject outside @tape_performance)', () => {
    const src = comp(
      tape() +
        `
  object "sim_figure" { @text { content: "Simulated P&L: +$412" n: 12 period: "${PERIOD}" } }`
    );
    bothThrow(src, /\[HT_TRIGGER\]/);
  });

  it('R-Q6d negative: a user-written legend (paraphrase or not) is a compile error', () => {
    bothThrow(
      comp(
        tape() +
          perf('Simulated P&L: +$412') +
          `
  object "l" { @text { legend: "Past results may differ." } }`
      ),
      /\[HT_LEGEND\]/
    );
  });
});

describe('Lawyer placement under R8/R9: the legend is inside the @tape_performance element; user legends are errors', () => {
  it('R-L3a positive: figure, full legend, n, period and label are one element', () => {
    const { h, r } = bothCompile(comp(tape() + perf('Simulated P&L: +$412')));
    for (const out of [h, r]) {
      const b = performanceBlock(out);
      expect(b).toContain(LEGEND_HEAD);
      expect(b).toContain('similar to these being shown.');
      expect(b).toContain(PERIOD);
      expect(b).toContain(OUTPUT_LABEL);
    }
  });

  it('R-L3b negative: footer-only user legend is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "foot" { @panel { tag: "footer" } object "l" { @text { legend: "${LEGEND_NAME}" } } }`
    );
    bothThrow(src, /\[HT_LEGEND\]/);
  });

  it('R-L3c negative: @tape_performance inside a footer (not a direct child of the root) is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "foot" { @panel { tag: "footer" } ${perf('Simulated P&L: +$412')} }`
    );
    bothThrow(src, /\[HT_PLACEMENT\]/);
  });

  it('R-L3d negative: link-only legend is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "l" { @link { href: "/legend" content: "${LEGEND_NAME}" legend: "${LEGEND_NAME}" } }`
    );
    bothThrow(src, /\[HT_LEGEND\]/);
  });

  it('R-L3e negative: tooltip-only legend is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "l" { @text { content: "i" tooltip: { legend: "${LEGEND_NAME}" } } }`
    );
    bothThrow(src, /\[HT_LEGEND\]/);
  });

  it('R-L3f negative: @tape_performance inside a separate page object is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "legal" { @page { route: "/legal" } ${perf('Simulated P&L: +$412')} }`
    );
    bothThrow(src, /\[HT_PLACEMENT\]/);
  });

  it('R-L3g negative: a user legend elsewhere on the same page is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "elsewhere" { @text { legend: "${LEGEND_NAME}" n: 12 period: "${PERIOD}" } }`
    );
    bothThrow(src, /\[HT_LEGEND\]/);
  });
});

describe('Lawyer legibility under R9: fixed inline styles; style off the allow-list is an error', () => {
  it('R-L4a negative: a user variant on a legend is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "l" { @text { legend: "${LEGEND_NAME}" variant: "caption" } }`
    );
    bothThrow(src, /\[HT_LEGEND\]/);
  });

  it('R-L4b negative: opacity-50 anywhere in a tape composition is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "x" { @tailwind("opacity-50") }`
    );
    bothThrow(src, /\[HT_STYLE\]/);
  });

  it('R-L4c negative: sr-only anywhere in a tape composition is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "x" { @tailwind("sr-only") }`
    );
    bothThrow(src, /\[HT_STYLE\]/);
  });

  it('R-L4d positive: the legend and the figure share the same fixed inline font size', () => {
    const h = html(comp(tape() + perf('Simulated P&L: +$412')));
    const b = performanceBlock(h);
    const sizes = [...b.matchAll(/font-size:(\d+px)/g)].map((m) => m[1]);
    expect(sizes.length).toBeGreaterThanOrEqual(4);
    expect(new Set(sizes)).toEqual(new Set(['16px']));
    expect(b).not.toMatch(/inherit|class=/);
  });

  it('R-L5a negative: other traits on @tape_performance (e.g. a collapsible wrapper) are compile errors', () => {
    const src = comp(
      tape() +
        `
  object "sim" { @tape_performance { tape: "btc_tape" figure: "P&L" n: 12 period: "${PERIOD}" } @panel { tag: "section" collapsible: true } }`
    );
    bothThrow(src, /\[HT_PLACEMENT\]/);
  });

  it('R-L5b negative: a <details> panel in a tape composition is a compile error', () => {
    const src = comp(
      tape() +
        perf('Simulated P&L: +$412') +
        `
  object "box" { @panel { tag: "details" } }`
    );
    bothThrow(src, /\[HT_STYLE\]/);
  });
});

describe('Lawyer: n, the period and the label sit next to the legend (R7 label, R8 block)', () => {
  it('R-L6a negative: @tape_performance with no n is a compile error', () => {
    bothThrow(comp(tape() + perf('P&L +3', `period: "${PERIOD}"`)), /\[HT_LEGEND\]/);
  });

  it('R-L6b negative: @tape_performance with no period is a compile error', () => {
    bothThrow(comp(tape() + perf('P&L +3', 'n: 12')), /\[HT_LEGEND\]/);
  });

  it('R-L6c positive: "n=12; period …; entered by author; <label>" is emitted right after the legend', () => {
    const { h, r } = bothCompile(comp(tape() + perf('P&L +3')));
    for (const out of [h, r]) {
      const b = performanceBlock(out);
      const legendAt = b.indexOf(LEGEND_HEAD);
      const ctxAt = b.indexOf(`n=12; period ${PERIOD}; entered by author; ${OUTPUT_LABEL}`);
      expect(legendAt).toBeGreaterThan(0);
      expect(ctxAt).toBeGreaterThan(legendAt);
    }
  });
});
