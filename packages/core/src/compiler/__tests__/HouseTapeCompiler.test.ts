/**
 * HouseTapeCompiler.test.ts — spec-vs-compiler proof for the `@house_tape` stdlib trait.
 *
 * Spec: language proposal "read-only house BTC tape" (sha256 1088b47f…), sections 3, 4, 6, 8,
 * Chief Linguist's Q1-Q7 rulings, the CoS Q6 ruling and Lawyer's legend/placement section.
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
    'This tape is a bridge (wrapped-BTC pool data over your RPC), not a native Bitcoin price.',
  denied:
    'Kalshi and Coinbase cannot be used as a source for this tape. Point it at your reader address.',
  readOnly:
    'This tape is read-only. It cannot trade, place an order, bet, swap, or add or pull liquidity.',
  status:
    "Don't show this price as live unless its status is ok. When the freeze gate trips or the data is stale, show unknown and the reason.",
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

const GUARDED_READOUT = `
  object "readout" {
    @when { state: "btc_tape", path: "status", eq: "ok" }
    @text { content: "{btc_tape.pool_median}  {btc_tape.label}  age {btc_tape.age_s}s" }
  }
  object "paused" {
    @text { content: "unknown: {btc_tape.reason}" }
  }`;

// ---------------------------------------------------------------------------------------------
describe('@house_tape — stdlib trait in the existing @trait form (§1)', () => {
  it('R1.1 positive: the §5 desk (pinned to main @when form) compiles in html and react', () => {
    const { h, r } = bothCompile(comp(tape() + GUARDED_READOUT));
    expect(h).toContain('data-holo-house-tape');
    expect(r).toContain('data-holo-house-tape');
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

  it('R3.8 negative: @text showing pool_median with no status guard is a compile error (§3, §6)', () => {
    const src = comp(
      tape() +
        `
  object "readout" { @text { content: "{btc_tape.pool_median}" } }`
    );
    bothThrow(src, MSG.status);
  });

  it('R3.9 negative: @bind of twap_15m with no status guard is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "twap" { @bind { state: "btc_tape", path: "twap_15m" } }`
    );
    bothThrow(src, MSG.status);
  });

  it('R3.10 negative: a guard on the wrong value (eq "stale") does not count as a status guard', () => {
    const src = comp(
      tape() +
        `
  object "readout" {
    @when { state: "btc_tape", path: "status", eq: "stale" }
    @text { content: "{btc_tape.pool_median}" }
  }`
    );
    bothThrow(src, MSG.status);
  });

  it('R3.11 positive: a value under a parent guarded on status eq "ok" compiles', () => {
    const src = comp(
      tape() +
        `
  object "box" {
    @when { state: "btc_tape", path: "status", eq: "ok" }
    object "v" { @text { content: "{btc_tape.twap_15m}" } }
  }`
    );
    expect(() => bothCompile(src)).not.toThrow();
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
// Q6 (CoS) + Lawyer legend section: the compiler enforces the 17 CFR 4.41(b)(1)(i) legend.
// ---------------------------------------------------------------------------------------------
const LEGEND_FIELDS = (extra = '') =>
  `legend: "${LEGEND_NAME}" n: 12 period: "2026-11-01 to 2026-11-30" ${extra}`;

/** A section block holding a simulated figure and (optionally) a sibling legend object. */
const figureBlock = (
  figureText: string,
  legendObj = '',
  figureExtra = '',
  blockExtra = '',
  withContext = true
) => {
  const ctx =
    withContext && !/\bn\s*:/.test(figureExtra) ? 'n: 12 period: "2026-11-01 to 2026-11-30"' : '';
  return `
  object "sim_card" {
    @panel { tag: "section" }
    ${blockExtra}
    object "sim_figure" {
      @when { state: "btc_tape", path: "status", eq: "ok" }
      @text { content: "${figureText}" ${ctx} ${figureExtra} }
    }
    ${legendObj}
  }`;
};
const siblingLegend = (extra = '', objExtra = '') => `
    object "sim_legend" {
      @text { legend: "${LEGEND_NAME}" n: 12 period: "2026-11-01 to 2026-11-30" ${extra} }
      ${objExtra}
    }`;

describe('Q6 trigger: simulated P&L, hit rate, "would have" need the legend (n and period on the figure; compiler injects)', () => {
  const figures: Array<[string, string]> = [
    ['simulated P&L', 'simulated P&L {btc_tape.pool_median}'],
    ['hit rate', 'hit rate 61% on {btc_tape.pool_median}'],
    ['"would have"', 'would have made 4.2% at {btc_tape.twap_15m}'],
  ];
  for (const [kind, text] of figures) {
    it(`R-Q6a negative: a ${kind} figure with no n/period is a compile error`, () => {
      bothThrow(
        comp(tape() + figureBlock(text, '', '', '', false)),
        /show n and the period|hypothetical-performance legend/
      );
    });
    it(`R-Q6b positive: a ${kind} figure with n/period compiles and the compiler injects the legend as the next sibling`, () => {
      const { h, r } = bothCompile(comp(tape() + figureBlock(text)));
      for (const out of [h, r]) {
        const at = out.indexOf(text.includes('{') ? text.split('{')[0].trim() : text);
        expect(at).toBeGreaterThan(-1);
        const after = out.slice(at);
        // Injected as a sibling after the figure's closing tag, not a footer/link.
        expect(after).toContain(LEGEND_HEAD);
        expect(after).toContain('data-holo-legend="17cfr4.41b1i"');
      }
    });
  }

  it('R-Q6c positive: n/period on the figure itself injects the legend as the next sibling, not inside the figure element', () => {
    const src = comp(tape() + figureBlock('would have made 4.2%'));
    const { h } = bothCompile(src);
    const figAt = h.indexOf('would have made 4.2%');
    expect(figAt).toBeGreaterThan(-1);
    const close = h.indexOf('</p>', figAt);
    const inside = h.slice(figAt, close);
    expect(inside).not.toContain(LEGEND_HEAD);
    expect(h.indexOf(LEGEND_HEAD, close)).toBeGreaterThan(close);
  });

  it('R-Q6d negative: a paraphrased legend (not the stdlib constant) is a compile error', () => {
    const legend = `
    object "sim_legend" { @text { legend: "Past results are hypothetical." n: 12 period: "Nov 2026" } }`;
    bothThrow(comp(tape() + figureBlock('hit rate 61%', legend)), /word for word/);
  });
});

describe('Lawyer placement (R5): compiler injects the next sibling; footer/link/tooltip/page user legends are errors', () => {
  it('R-L3a positive: injected legend is the next sibling, full text, same @when as the figure', () => {
    const { h, r } = bothCompile(comp(tape() + figureBlock('hit rate 61%')));
    for (const out of [h, r]) {
      const start = out.indexOf('hit rate 61%');
      expect(start).toBeGreaterThan(-1);
      const after = out.slice(start);
      expect(after).toContain(LEGEND_HEAD);
      expect(after).toContain('similar to these being shown.');
      expect(after).toContain('under-or over-compensated');
      expect(after).toContain('data-holo-legend="17cfr4.41b1i"');
    }
  });

  it('R-L3b negative: footer-only user legend is a compile error', () => {
    const src = comp(
      tape() +
        figureBlock('hit rate 61%') +
        `
  object "page_footer" {
    @panel { tag: "footer" }
    object "f_legend" { @text { ${LEGEND_FIELDS()} } }
  }`
    );
    bothThrow(src, /fixed styling|cannot inject|footer/i);
  });

  it('R-L3c negative: footer-only legend even when the footer sits inside the same block', () => {
    const legend = `
    object "card_footer" {
      @panel { tag: "footer" }
      object "f_legend" { @text { ${LEGEND_FIELDS()} } }
    }`;
    bothThrow(
      comp(tape() + figureBlock('hit rate 61%', legend)),
      /fixed styling|cannot inject|footer/i
    );
  });

  it('R-L3d negative: link-only legend is a compile error', () => {
    const legend = `
    object "legend_link" {
      @link { href: "/disclosures" content: "Read the disclosure" }
      @text { ${LEGEND_FIELDS()} }
    }`;
    bothThrow(
      comp(tape() + figureBlock('hit rate 61%', legend)),
      /fixed styling|cannot inject|link/i
    );
  });

  it('R-L3e negative: tooltip-only legend is a compile error', () => {
    const tooltip = `tooltip: { ${LEGEND_FIELDS()} }`;
    bothThrow(
      comp(tape() + figureBlock('hit rate 61%', '', tooltip)),
      /fixed styling|tooltip|word for word/i
    );
  });

  it('R-L3f negative: legend on a separate page is a compile error', () => {
    const src = comp(
      tape() +
        `
  object "results_page" {
    @page { path: "/results" }
    ${figureBlock('would have made 4.2%', '', '', '', false)}
  }
  object "legal_page" {
    @page { path: "/legal" }
    object "legal_block" {
      @panel { tag: "section" }
      object "l" { @text { ${LEGEND_FIELDS()} } }
    }
  }`
    );
    bothThrow(src, /show n and the period|fixed styling|separate page/i);
  });

  it('R-L3g negative: a user legend elsewhere on the same page is not the injected sibling', () => {
    const src = comp(
      tape() +
        figureBlock('would have made 4.2%', '', '', '', false) +
        `
  object "other_block" {
    @panel { tag: "section" }
    object "l" { @text { ${LEGEND_FIELDS()} } }
  }`
    );
    bothThrow(src, /show n and the period|fixed styling|same block/i);
  });
});

describe('Lawyer legibility (R5): user styling on the legend is a compile error; the compiler uses fixed styling', () => {
  it('R-L4a negative: user variant on a legend is a compile error', () => {
    const src = comp(
      tape() + figureBlock('hit rate 61%', siblingLegend('variant: "caption"'), 'variant: "h3"')
    );
    bothThrow(src, /fixed styling|easy to read/i);
  });

  it('R-L4b negative: a faded legend (opacity-50) is a compile error', () => {
    const src = comp(
      tape() + figureBlock('hit rate 61%', siblingLegend('', '@tailwind { classes: "opacity-50" }'))
    );
    bothThrow(src, /fixed styling|easy to read/i);
  });

  it('R-L4c negative: a hidden legend (sr-only) is a compile error', () => {
    const src = comp(
      tape() + figureBlock('hit rate 61%', siblingLegend('', '@tailwind { classes: "sr-only" }'))
    );
    bothThrow(src, /fixed styling|easy to read/i);
  });

  it('R-L4d positive: a figure with n/period and no user legend styling compiles (fixed injected styling)', () => {
    const src = comp(tape() + figureBlock('hit rate 61%', '', 'variant: "h3"'));
    const { h } = bothCompile(src);
    expect(h).toContain(LEGEND_HEAD);
    expect(h).toContain('class="holo-legend"');
  });

  it('R-L5a negative: a collapsible legend (collapsible: true) is a compile error', () => {
    const src = comp(tape() + figureBlock('hit rate 61%', siblingLegend('collapsible: true')));
    bothThrow(src, /fixed styling|must not be collapsible/i);
  });

  it('R-L5b negative: a legend inside <details> is a compile error', () => {
    const legend = `
    object "more" {
      @panel { tag: "details" }
      object "l" { @text { ${LEGEND_FIELDS()} } }
    }`;
    bothThrow(
      comp(tape() + figureBlock('hit rate 61%', legend)),
      /fixed styling|must not be collapsible|cannot inject/i
    );
  });
});

describe('Lawyer: keep n, the period and "from your reader, unverified; ungraded" next to the legend (R7 wording)', () => {
  it('R-L6a negative: a figure with no n is a compile error', () => {
    bothThrow(
      comp(tape() + figureBlock('hit rate 61%', '', 'period: "Nov 2026"', '', false)),
      /show n and the period/
    );
  });

  it('R-L6b negative: a figure with no period is a compile error', () => {
    bothThrow(
      comp(tape() + figureBlock('hit rate 61%', '', 'n: 12', '', false)),
      /show n and the period/
    );
  });

  it('R-L6c positive: n, period and "from your reader, unverified; ungraded" are emitted next to the legend', () => {
    const { h, r } = bothCompile(comp(tape() + figureBlock('hit rate 61%')));
    for (const out of [h, r]) {
      const at = out.indexOf(LEGEND_HEAD);
      expect(at).toBeGreaterThan(-1);
      const near = out.slice(at, at + 1200);
      expect(near).toContain('n=12');
      expect(near).toContain('period 2026-11-01 to 2026-11-30');
      expect(near).toContain('from your reader, unverified; ungraded');
    }
  });
});
