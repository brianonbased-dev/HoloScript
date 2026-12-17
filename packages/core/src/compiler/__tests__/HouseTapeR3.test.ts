/**
 * #715 round 3: Mapping r2 BLOCK at 56963f16 (receipt sha256 69477344…) and Release r2
 * residuals, built to Chief Linguist rulings R8–R14 and the R6 amendment (PROPOSAL.md sha256
 * fd9468a6…). Allow-lists replace deny-lists: tape values reach the screen only through the
 * compiler-owned @tape_price and @tape_performance.
 *
 * Every negative here was run FAILING on 56963f16 first (results/r3-before*.log).
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { Native2DCompiler } from '../Native2DCompiler';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import * as HT from '../../traits/HouseTapeTrait';

const POOL = 'ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
const HEX40 = '1F98431c8aD98523631AE4a59f267346ea31F984';
const LEGEND = HT.HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441;
const OUTPUT_LABEL = 'wrapped-BTC pool price (from your reader, unverified), ungraded';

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
function bothThrow(src: string, msg: RegExp) {
  expect(() => html(src)).toThrow(msg);
  expect(() => react(src)).toThrow(msg);
}

const TAPE = (extra = '', more = '') => `
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" ${extra} }
    ${more}
  }`;
const PRICE = `
  object "price" { @tape_price { tape: "btc_tape" field: "reader_value" } }`;
/** A7 revised (9:50 PM MST): @tape_performance takes no figure, n or period in v1. */
const PERF = (extra = '') => `
  object "sim" { @tape_performance { tape: "btc_tape" ${extra} } }`;
const desk = (body = '', tapeExtra = '', tapeMore = '') => `composition "Desk" {${TAPE(
  tapeExtra,
  tapeMore
)}${PRICE}${PERF()}${body}
}`;
/** tape_price nested under a wrapper object carrying `wrapTraits`. */
const wrapped = (wrapTraits: string, siblings = '') => `composition "Desk" {${TAPE()}
  object "wrap" {
    ${wrapTraits}
    object "price" { @tape_price { tape: "btc_tape" field: "reader_value" } }
    ${siblings}
  }${PERF()}
}`;

function tsxDiagnostics(code: string): string[] {
  const out = ts.transpileModule(code, {
    fileName: 'out.tsx',
    reportDiagnostics: true,
    compilerOptions: {
      jsx: ts.JsxEmit.Preserve,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
    },
  });
  return (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}
/** Every JsxElement whose opening tag carries `attr`, as source text. */
function jsxBlocks(code: string, attr: string): string[] {
  const sf = ts.createSourceFile('out.tsx', code, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isJsxElement(n)) {
      const has = n.openingElement.attributes.properties.some(
        (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === attr
      );
      if (has) out.push(n.getText(sf));
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
function htmlBlock(page: string, attr: string): string {
  const i = page.indexOf(`<div ${attr}`);
  if (i < 0) return '';
  const j = page.indexOf('</div>', i);
  return page.slice(i, j + 6);
}
function timed(fn: () => unknown): number {
  const t0 = performance.now();
  try {
    fn();
  } catch {
    /* outcome asserted separately */
  }
  return performance.now() - t0;
}
function perf(id: string, ms: number) {
  // Wall-clock figures may be logged but must not be a pass/fail threshold (r6 ruling).
  console.log(`PERF ${id} ${ms.toFixed(2)} ms`);
}

// ---------------------------------------------------------------------------------------------
describe('R8/R13 positive: compiler-owned @tape_price and @tape_performance', () => {
  it('P1 a desk with @tape_price and @tape_performance compiles for html and react', () => {
    expect(() => html(desk())).not.toThrow();
    expect(() => react(desk())).not.toThrow();
  });

  it('P2 React output parses with the TypeScript parser (no diagnostics)', () => {
    expect(tsxDiagnostics(react(desk()))).toEqual([]);
  });

  it('P3 React: @tape_performance is ONE element holding UNKNOWN, the legend and the label (A7 revised)', () => {
    const blocks = jsxBlocks(react(desk()), 'data-holo-tape-performance');
    expect(blocks.length).toBe(1);
    const b = blocks[0];
    expect(b).toContain('UNKNOWN');
    expect(b).toContain(LEGEND);
    expect(b).toContain(OUTPUT_LABEL);
    expect(b).not.toMatch(/n=\d/);
  });

  it('P4 HTML: @tape_performance is ONE element holding UNKNOWN, the legend and the label (A7 revised)', () => {
    const b = htmlBlock(html(desk()), 'data-holo-tape-performance');
    expect(b).toContain('UNKNOWN');
    expect(b).toContain(LEGEND);
    expect(b).toContain(OUTPUT_LABEL);
    expect(b).not.toMatch(/n=\d/);
  });

  it('P5 the legend carries fixed inline styles (fixed font size, no inherit) in both outputs', () => {
    const r = jsxBlocks(react(desk()), 'data-holo-legend')[0] ?? '';
    expect(r).toMatch(/fontSize: ?"16px"/);
    expect(r).not.toMatch(/inherit/);
    const h = html(desk());
    const i = h.indexOf('data-holo-legend=');
    expect(i).toBeGreaterThan(0);
    const tag = h.slice(h.lastIndexOf('<', i), h.indexOf('>', i));
    expect(tag).toMatch(/style="[^"]*font-size:16px/);
    expect(tag).not.toMatch(/inherit/);
  });

  it('P6 @tape_price is ONE element holding the value and the stamped label', () => {
    const b = jsxBlocks(react(desk()), 'data-holo-tape-price');
    expect(b.length).toBe(1);
    expect(b[0]).toContain(OUTPUT_LABEL);
    expect(b[0]).toContain('UNKNOWN');
    expect(htmlBlock(html(desk()), 'data-holo-tape-price')).toContain(OUTPUT_LABEL);
  });

  it('P7 allow-listed style utilities compile in a tape composition', () => {
    const src = wrapped('@tailwind("flex flex-col gap-4 p-4 mx-auto max-w-2xl rounded border")');
    expect(() => html(src)).not.toThrow();
    expect(tsxDiagnostics(react(src))).toEqual([]);
  });

  it('P8 loopback and PublicNode reader URLs still compile (R3 sovereign case, Q7)', () => {
    for (const u of ['http://127.0.0.1:8080/health', 'https://ethereum-rpc.publicnode.com']) {
      const src = desk('').replace(
        'reader_url: { ref: "user.harbor_reader" }',
        `reader_url: "${u}"`
      );
      expect(() => html(src)).not.toThrow();
    }
  });

  it('P9 every allow-listed chain compiles (R11)', () => {
    for (const chain of ['ethereum', 'base', 'arbitrum', 'optimism', 'polygon']) {
      const src = desk().replace(POOL, `${chain}:0x${HEX40}`);
      expect(() => html(src)).not.toThrow();
    }
  });

  it('P10 R6 amendment: short stems match whole segments only (beta, shortcut, longform, betaTest are not stems)', () => {
    // R15 removed handlers from tape compositions, so this is checked on the stem matcher itself.
    for (const m of ['beta', 'shortcut', 'longform', 'betaTest']) {
      expect(HT.identHasBannedStem(m)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('Mapping D1 (legend coverable) — R9 style allow-list', () => {
  it('D1a negative: parent style object with fontSize 0 is a compile error', () => {
    bothThrow(wrapped('@theme { style: { fontSize: "0" } }'), /\[HT_STYLE\]/);
  });
  it('D1b negative: parent h-6 overflow-hidden is a compile error', () => {
    bothThrow(wrapped('@tailwind("h-6 overflow-hidden")'), /\[HT_STYLE\]/);
  });
  it('D1c negative: parent line-clamp-1 is a compile error', () => {
    bothThrow(wrapped('@tailwind("line-clamp-1")'), /\[HT_STYLE\]/);
  });
  it('D1d negative: parent text-[0px] is a compile error', () => {
    bothThrow(wrapped('@tailwind("text-[0px]")'), /\[HT_STYLE\]/);
  });
  it('D1e negative: later sibling overlay absolute inset-0 z-50 bg-black is a compile error', () => {
    bothThrow(
      wrapped('', 'object "cover" { @tailwind("absolute inset-0 z-50 bg-black") }'),
      /\[HT_STYLE\]/
    );
  });
  it('D1f negative: later sibling -mt-20 bg-white h-20 is a compile error', () => {
    bothThrow(wrapped('', 'object "cover" { @tailwind("-mt-20 bg-white h-20") }'), /\[HT_STYLE\]/);
  });
  it('D1g negative: a <style> object hiding the legend is a compile error', () => {
    bothThrow(
      desk(`
  object "css" { @panel { tag: "style" } @text { content: "[data-holo-legend]{display:none !important}" } }`),
      /\[HT_STYLE\]/
    );
  });
  it('D1h negative: opacity, fixed/sticky, transforms and variant prefixes are compile errors', () => {
    for (const cls of [
      'opacity-50',
      'fixed',
      'sticky',
      'rotate-180',
      'md:flex',
      'text-white',
      'text-xs',
    ]) {
      bothThrow(wrapped(`@tailwind("${cls}")`), /\[HT_STYLE\]/);
    }
  });
  it('D1i negative: a user style key on any object is a compile error', () => {
    bothThrow(wrapped('@layout { flex: "column" position: "absolute" }'), /\[HT_STYLE\]/);
  });
});

describe('Mapping D2 / R12: capped inputs, linear algorithms (40 KB rejected by the length cap, no ReDoS)', () => {
  const dotted = 'http://' + 'a.'.repeat(20_000) + 'com/';
  it('D2a classifyHouseTapeUrl on a 40 KB dotted URL is rejected as too_long (length cap, no ReDoS)', () => {
    HT.classifyHouseTapeUrl('http://a.com/');
    let r: unknown;
    const ms = timed(() => (r = HT.classifyHouseTapeUrl(dotted)));
    perf('D2a-classify-40KB-dotted-url', ms);
    expect((r as { ok: boolean }).ok).toBe(false);
    expect((r as { issue: string }).issue).toBe('too_long');
    expect(dotted.length).toBeGreaterThan(HT.HOUSE_TAPE_LIMITS.url);
  }, 60_000);
  it('D2b a 40 KB host of dots is rejected as too_long (length cap, no ReDoS)', () => {
    const dots = 'http://x' + '.'.repeat(40_000) + 'y/';
    HT.classifyHouseTapeUrl('http://a.com/');
    let r: unknown;
    const ms = timed(() => (r = HT.classifyHouseTapeUrl(dots)));
    perf('D2b-classify-40KB-dots', ms);
    expect((r as { ok: boolean }).ok).toBe(false);
    expect((r as { issue: string }).issue).toBe('too_long');
    expect(dots.length).toBeGreaterThan(HT.HOUSE_TAPE_LIMITS.url);
  }, 60_000);
  it('D2c compile with a 40 KB dotted reader_url throws HT_ENDPOINT', () => {
    const ast = parse(
      desk().replace('reader_url: { ref: "user.harbor_reader" }', `reader_url: "${dotted}"`)
    );
    compiler().compile(parse(desk()), '', undefined, { format: 'html' });
    const ms = timed(() => compiler().compile(ast, '', undefined, { format: 'html' }));
    perf('D2c-compile-40KB-reader-url', ms);
    expect(() => compiler().compile(ast, '', undefined, { format: 'html' })).toThrow(
      /\[HT_ENDPOINT\]/
    );
  }, 60_000);
  it('D2d compile with btc_tape + 40 KB of spaces in a handler throws HT_VALUE or HT_READ_ONLY', () => {
    const ast = parse(
      desk(`
  object "b" { @button { content: "Go" onClick: "btc_tape${' '.repeat(40_000)}.swap(1)" } }`)
    );
    compiler().compile(parse(desk()), '', undefined, { format: 'html' });
    const ms = timed(() => compiler().compile(ast, '', undefined, { format: 'html' }));
    perf('D2d-compile-40KB-spaces-handler', ms);
    expect(() => compiler().compile(ast, '', undefined, { format: 'html' })).toThrow(
      /\[HT_VALUE\]|\[HT_READ_ONLY\]/
    );
  }, 60_000);
  it('D2e compile with 40 KB of text ending in a trigger word throws HT_TRIGGER', () => {
    const ast = parse(
      desk(`
  object "t" { @text { content: "${'a '.repeat(20_000)}profits" } }`)
    );
    compiler().compile(parse(desk()), '', undefined, { format: 'html' });
    const ms = timed(() => compiler().compile(ast, '', undefined, { format: 'html' }));
    perf('D2e-compile-40KB-trigger-text', ms);
    expect(() => compiler().compile(ast, '', undefined, { format: 'html' })).toThrow(
      /\[HT_TRIGGER\]/
    );
  }, 60_000);
  it('D2f compile with a 40 KB member chain in a handler throws HT_READ_ONLY', () => {
    const ast = parse(
      desk(`
  object "b" { @button { content: "Go" onClick: "${'a.'.repeat(20_000)}swap()" } }`)
    );
    compiler().compile(parse(desk()), '', undefined, { format: 'html' });
    const ms = timed(() => compiler().compile(ast, '', undefined, { format: 'html' }));
    perf('D2f-compile-40KB-member-chain', ms);
    expect(() => compiler().compile(ast, '', undefined, { format: 'html' })).toThrow(
      /\[HT_READ_ONLY\]/
    );
  }, 60_000);
  it('D2g a URL over 2048 characters is rejected (cap)', () => {
    const long = 'https://reader.local/' + 'p'.repeat(2048);
    expect(HT.classifyHouseTapeUrl(long).ok).toBe(false);
  });
});

describe('Mapping D3 / R13: React and Next output stay valid JSX', () => {
  it('D3a negative: @when on @tape_performance is a compile error (HTML would ignore it)', () => {
    const src = desk().replace(
      '@tape_performance {',
      '@when { state: "btc_tape", path: "status", eq: "ok" } @tape_performance {'
    );
    bothThrow(src, /\[HT_WHEN\]/);
  });
  it('D3b negative: @each above @tape_price is a compile error', () => {
    bothThrow(wrapped('@each { state: "rows", as: "r" }'), /\[HT_STYLE\]|\[HT_PLACEMENT\]/);
  });
  it('D3c Next output for a tape desk parses with the TypeScript parser', async () => {
    const { NextJSCompiler } = await import('../NextJSCompiler');
    const out = (await new NextJSCompiler().compile(parse(desk()), '')) as { code: string };
    expect(out.code).toContain('data-holo-tape-performance');
    expect(tsxDiagnostics(out.code)).toEqual([]);
  });
});

describe('Mapping D4: HTML honours or rejects @when; no @fetch template row', () => {
  it('D4a negative: @when on @tape_price is a compile error in HTML and React', () => {
    const src = desk().replace(
      '@tape_price {',
      '@when { state: "btc_tape", path: "status", eq: "ok" } @tape_price {'
    );
    bothThrow(src, /\[HT_WHEN\]/);
  });
  it('D4b negative: a @fetch row in a tape composition is a compile error', () => {
    bothThrow(
      desk(`
  object "rows" { @fetch { endpoint: "/api/rows" into: "rows" } object "row" { @text { content: "x" } } }`),
      /\[HT_NETWORK\]/
    );
  });
});

describe('Mapping D5: non-tape output is unchanged', () => {
  it('D5a a composition without @house_tape emits no tape or legend CSS', () => {
    const h = html(`composition "Plain" {
  object "t" { @text { content: "hello" } }
}`);
    expect(h).not.toMatch(/holo-legend|tape/);
  });
});

describe('Mapping B3 residual / R10: reader_url is the only network source', () => {
  it('S1 negative: a ${} endpoint concatenating Coinbase is a compile error', () => {
    bothThrow(
      desk(`
  object "f" { @fetch { endpoint: "\${'https://api.coin'+'base.com/v2'}" into: "x" } }`),
      /\[HT_NETWORK\]/
    );
  });
  it('S2 negative: ${} inside reader_url is a compile error', () => {
    const src = desk().replace(
      'reader_url: { ref: "user.harbor_reader" }',
      'reader_url: "https://reader.local/${p}"'
    );
    bothThrow(src, /\[HT_NETWORK\]/);
  });
  it('S3 negative: ${} in a link href is a compile error', () => {
    bothThrow(
      desk(`
  object "l" { @link { href: "\${u}" content: "go" } }`),
      /\[HT_NETWORK\]/
    );
  });
  it('S4 negative: rpc / base_rpc next to reader_url is a compile error', () => {
    bothThrow(desk('', 'rpc: "http://127.0.0.1:8545"'), /\[HT_NETWORK\]/);
    bothThrow(desk('', 'base_rpc: "http://127.0.0.1:8546"'), /\[HT_NETWORK\]/);
  });
  it('S5 negative: an @http trait or endpoint key anywhere is a compile error', () => {
    bothThrow(
      desk(`
  object "h" { @http { url: "/api/x" } }`),
      /\[HT_NETWORK\]/
    );
    bothThrow(
      desk(`
  object "h" { @text { content: "x" endpoint: "/api/x" } }`),
      /\[HT_NETWORK\]/
    );
  });
});

describe('Mapping B5(a) / R8: tape values only through owned components', () => {
  const cases: Array<[string, string]> = [
    ['dotted @bind btc_tape.pool_median', '@bind { state: "btc_tape.pool_median" }'],
    ['dotted @bind btc_tape.twap_15m', '@bind { state: "btc_tape.twap_15m" }'],
    [
      '@sparkline btc_tape.pool_median_series',
      '@sparkline { state: "btc_tape.pool_median_series" }',
    ],
    [
      'guarded @bind state/path',
      '@when { state: "btc_tape", path: "status", eq: "ok" } @bind { state: "btc_tape", path: "pool_median" }',
    ],
    ['@chart on the tape', '@chart { state: "btc_tape" path: "history" }'],
    ['@computed arithmetic on a tape slot', '@computed { expr: "btc_tape.pool_median * 2" }'],
  ];
  for (const [name, traits] of cases) {
    it(`Bind negative: ${name} is a compile error`, () => {
      bothThrow(
        desk(`
  object "v" { ${traits} }`),
        /\[HT_VALUE\]/
      );
    });
  }
  it('Bind negative: an @each alias bind to pool_median is a compile error', () => {
    bothThrow(
      desk(`
  object "rows" {
    @each { state: "history", as: "row" }
    object "cell" { @bind { state: "row", path: "pool_median" } }
  }`),
      /\[HT_VALUE\]/
    );
  });
  it('R8 negative: @tape_performance below the root is a compile error (R9 direct child)', () => {
    const src = `composition "Desk" {${TAPE()}${PRICE}
  object "card" {${PERF()}
  }
}`;
    bothThrow(src, /\[HT_PLACEMENT\]/);
  });
  it('R8 negative: a user legend field anywhere is a compile error', () => {
    bothThrow(
      desk(`
  object "l" { @text { legend: "HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441" } }`),
      /\[HT_LEGEND\]/
    );
  });
  it('R8 negative (A7 revised): @tape_performance WITH a figure, n or period is a compile error', () => {
    for (const f of ['figure: "+4.2%"', 'n: 12', 'period: "2026-11-01 to 2026-11-30"']) {
      bothThrow(
        desk().replace(
          '@tape_performance { tape: "btc_tape"',
          `@tape_performance { tape: "btc_tape" ${f}`
        ),
        /\[HT_LEGEND\]/
      );
    }
  });
  it('R8 negative: @tape_price on an unknown field or missing tape is a compile error', () => {
    bothThrow(desk().replace('field: "reader_value"', 'field: "spot"'), /\[HT_VALUE\]/);
    bothThrow(
      desk().replace('@tape_price { tape: "btc_tape"', '@tape_price { tape: "eth_tape"'),
      /\[HT_VALUE\]/
    );
  });
  it('R8 negative: @tape_price without any @house_tape is a compile error', () => {
    bothThrow(
      `composition "Desk" {${PRICE}
}`,
      /\[HT_VALUE\]/
    );
  });
});

describe('Mapping B5(b) / R8: trigger plurals and variants outside @tape_performance', () => {
  const words = [
    'profits this week',
    'losses so far',
    'returns: 4%',
    'ROI 12%',
    'P/L +3',
    'PnL +3',
    'backtested edge',
    'back-test',
    'win rate 61%',
    'hit rate 58%',
    "you would've made",
    'you wouldve made',
    'would have made',
    'paper trading',
    'P&amp;L',
    'pro\u200bfit',
  ];
  for (const w of words) {
    it(`Trigger negative: "${w}" in text outside @tape_performance is a compile error`, () => {
      bothThrow(
        desk(`
  object "t" { @text { content: "${w}" } }`),
        /\[HT_TRIGGER\]/
      );
    });
  }
  it('Trigger negative: object names pnl_card / profit_loss are compile errors', () => {
    bothThrow(
      desk(`
  object "pnl_card" { @text { content: "x" } }`),
      /\[HT_TRIGGER\]/
    );
    bothThrow(
      desk(`
  object "profit_loss" { @text { content: "x" } }`),
      /\[HT_TRIGGER\]/
    );
  });
  it('Trigger negative: trigger text on the tape object itself is a compile error', () => {
    bothThrow(desk('', 'note: "returns 4%"'), /\[HT_TRIGGER\]/);
  });
});

describe('Mapping N1 / R6 amendment: verbs', () => {
  const handlers: Array<[string, RegExp]> = [
    ['(btc_tape).swap(1)', /\[HT_VALUE\]|\[HT_READ_ONLY\]/],
    ['const t=btc_tape; t.swap(1)', /\[HT_VALUE\]|\[HT_READ_ONLY\]/],
    ['btc_tape[`swap`](1)', /\[HT_VALUE\]|\[HT_READ_ONLY\]/],
    ["btc_tape['sw'+'ap'](1)", /\[HT_VALUE\]|\[HT_READ_ONLY\]/],
    ['swap(btc_tape.pool_median)', /\[HT_VALUE\]|\[HT_READ_ONLY\]/],
    ['uniswap.swap(1)', /\[HT_READ_ONLY\]/],
    ['wallet.approve(x)', /\[HT_READ_ONLY\]/],
    ['token.transfer(x)', /\[HT_READ_ONLY\]/],
    ['client.send(x)', /\[HT_READ_ONLY\]/],
    ['vault.deposit(x)', /\[HT_READ_ONLY\]/],
    ['vault.withdraw(x)', /\[HT_READ_ONLY\]/],
    ['ui.buyNow()', /\[HT_READ_ONLY\]/],
    ["ui['place'+'Order']()", /\[HT_READ_ONLY\]/],
  ];
  for (const [h, re] of handlers) {
    it(`Verb negative: handler ${h} is a compile error`, () => {
      bothThrow(
        desk(`
  object "b" { @button { content: "Go" onClick: "${h.replace(/"/g, '\\"')}" } }`),
        re
      );
    });
  }
  it('Verb negative: new stems as trait names on the tape object are compile errors', () => {
    for (const t of ['approve', 'transfer', 'send_btc', 'deposit', 'withdraw']) {
      bothThrow(desk('', '', `@${t} { x: 1 }`), /\[HT_READ_ONLY\]/);
    }
  });
});

describe('Mapping B4 residual / R14: future and negative clocks', () => {
  // SYNTHETIC-FIXTURE-LEGACY (declared 2026-12-17): hand-written test
  // row below; not spot or a contract's settlement, no performance claim.
  // The declaration covers only the exact inventoried payload occurrence
  // in this file; a declaration scanner does not certify numeric
  // provenance, so review still checks construction.
  const row = (t: number) => ({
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
  const read = (payload: unknown, nowS?: number) =>
    HT.readHouseTape(payload, { asset: 'BTC', readerUrl: 'http://127.0.0.1:8080/health', nowS });
  it('Clock negative: a second row 5 s in the future is UNKNOWN "clock invalid"', () => {
    const r = read(row(1_000_005), 1_000_000);
    expect(r.status).toBe('unknown');
    expect(r.reason).toBe('clock invalid');
    expect(r.reader_value).toBeNull();
  });
  it('Clock negative: a second row 1e9 s in the future is UNKNOWN "clock invalid"', () => {
    const r = read(row(1_000_000 + 1e9), 1_000_000);
    expect(r.reason).toBe('clock invalid');
  });
  it('Clock negative: a negative finite clock (nowS = -5) is UNKNOWN "clock invalid"', () => {
    const r = read(row(1_000_000), -5);
    expect(r.reason).toBe('clock invalid');
  });
});

describe('Release r2 residuals', () => {
  it('N11 negative: pool coinbase:0x… is a compile error (chain allow-list, R11)', () => {
    bothThrow(desk().replace(POOL, `coinbase:0x${HEX40}`), /\[HT_POOL\]/);
    bothThrow(desk().replace(POOL, `solana:0x${HEX40}`), /\[HT_POOL\]/);
  });
  it('N16 negative: no user-facing message says RPC or own node (copy)', () => {
    for (const m of Object.values(HT.HOUSE_TAPE_MESSAGES)) {
      const text = typeof m === 'function' ? m('x') : String(m);
      expect(text).not.toMatch(/\bRPC\b|own node/i);
    }
  });
});

describe('R14: generateReactComponent validates its objects; other targets reject the trait', () => {
  it('R14a negative: generateReactComponent(objects with a Coinbase tape, unrelated composition) throws', () => {
    const bad = parse(`composition "X" {
  object "btc_tape" { @house_tape { asset: "BTC" reader_url: "https://api.coinbase.com" pool: "${POOL}" } }
}`);
    const objs = bad.objects as unknown as Record<string, unknown>[];
    const other = parse(`composition "Y" {
  object "t" { @text { content: "hi" } }
}`);
    expect(() => compiler().generateReactComponent('X', objs, other)).toThrow(/@house_tape/);
  });
  it('R14b negative: a non-Native2D CompilerBase target rejects @house_tape with a plain error', async () => {
    const { CompilerBase } = await import('../CompilerBase');
    class EchoCompiler extends (CompilerBase as unknown as new () => {
      compile: (...a: unknown[]) => unknown;
    }) {
      protected readonly compilerName = 'EchoCompiler';
      compile(): string {
        return 'ok';
      }
    }
    const c = new EchoCompiler();
    expect(() => c.compile(parse(desk()), '')).toThrow(/@house_tape.*(cannot|only)/i);
    expect(
      c.compile(
        parse(`composition "Plain" {
  object "t" { @text { content: "hi" } }
}`),
        ''
      )
    ).toBe('ok');
  });
});

// ---------------------------------------------------------------------------------------------
describe('Chief Linguist r3 assumption rulings (A1, A4, A7, A10)', () => {
  const rephrase = /Rephrase it, or put the figure inside @tape_performance/;
  const throwWording = (src: string, word: string) => {
    for (const run of [html, react]) {
      let msg = '';
      try {
        run(src);
      } catch (e) {
        msg = String(e);
      }
      expect(msg, 'expected a compile error').toMatch(/\[HT_TRIGGER\]/);
      expect(msg).toContain(`word "${word}"`);
      expect(msg).toMatch(rephrase);
    }
  };

  it('A1 negative: position() is a compile error (short stem, whole segment)', () => {
    bothThrow(
      desk(`
  object "b" { @button { content: "Go" onClick: "ui.position()" } }`),
      /\[HT_READ_ONLY\]/
    );
  });
  it('A1 negative: positionSize() is a compile error (segment "position")', () => {
    bothThrow(
      desk(`
  object "b" { @button { content: "Go" onClick: "ui.positionSize()" } }`),
      /\[HT_READ_ONLY\]/
    );
  });
  it('A1 positive: reposition is not a stem (whole-segment match; checked on the matcher since R15 removes handlers)', () => {
    expect(HT.identHasBannedStem('reposition')).toBe(false);
    expect(HT.identHasBannedStem('ui.reposition'.split('.')[1])).toBe(false);
  });
  it('A1 positive: positioned is not a stem (whole-segment match; checked on the matcher since R15 removes handlers)', () => {
    expect(HT.identHasBannedStem('positioned')).toBe(false);
    expect(HT.identHasBannedStem('ui.positioned'.split('.')[1])).toBe(false);
  });

  it('A4 negative: "Return home" names the word "return" and tells the author to rephrase', () => {
    throwWording(
      desk(`
  object "t" { @text { content: "Return home" } }`),
      'return'
    );
    expect(() =>
      html(
        desk(`
  object "t" { @text { content: "Return home" } }`)
      )
    ).toThrow(rephrase);
  });
  it('A4 negative: "paper towels" names the word "paper" and tells the author to rephrase', () => {
    throwWording(
      desk(`
  object "t" { @text { content: "paper towels" } }`),
      'paper'
    );
    expect(() =>
      html(
        desk(`
  object "t" { @text { content: "paper towels" } }`)
      )
    ).toThrow(rephrase);
  });

  // A7 revised (9:50 PM MST): no author-typed figure, n or period; UNKNOWN + legend + label.
  it('A7r positive: React @tape_performance shows UNKNOWN, the legend and the label, and no "entered by author"', () => {
    const b = jsxBlocks(react(desk()), 'data-holo-tape-performance')[0] ?? '';
    expect(b).toContain('UNKNOWN');
    expect(b).toContain(LEGEND);
    expect(b).toContain(OUTPUT_LABEL);
    expect(b).not.toContain('entered by author');
  });
  it('A7r positive: HTML @tape_performance shows UNKNOWN, the legend and the label, and no "entered by author"', () => {
    const b = htmlBlock(html(desk()), 'data-holo-tape-performance');
    expect(b).toContain('UNKNOWN');
    expect(b).toContain(LEGEND);
    expect(b).toContain(OUTPUT_LABEL);
    expect(b).not.toContain('entered by author');
  });
  it('A7r positive: spoken @tape_performance says UNKNOWN, the legend and the label', () => {
    const src = `composition "Desk" {${TAPE()}${PRICE}${PERF('spoken: true')}
}`;
    const plan = HT.assertHouseTapeComposition(parse(src), { surface: 'voice' });
    expect(plan.spokenLegends).toHaveLength(1);
    const t = plan.spokenLegends[0].text;
    expect(t.startsWith('UNKNOWN.')).toBe(true);
    expect(t).toContain(LEGEND);
    expect(t).toContain(OUTPUT_LABEL);
    expect(t).not.toContain('entered by author');
  });

  const stateDesk = (state: string, body: string) => `composition "Desk" {
  state { ${state} }
${TAPE()}${PRICE}${PERF()}
  ${body}
}`;

  it('A10 negative: composition.state "profit 40%" bound to @text is a compile error (R8, no bypass)', () => {
    bothThrow(
      stateDesk(
        'headline: "profit 40%"',
        'object "t" { @bind { state: "headline" } @text { content: "x" } }'
      ),
      /\[HT_TRIGGER\][\s\S]*word "profit"/
    );
  });
  it('A10 negative: composition.state with ${} is HT_NETWORK', () => {
    bothThrow(
      stateDesk('path: "/x/${id}"', 'object "t" { @text { content: "x" } }'),
      /\[HT_NETWORK\]/
    );
  });
  it('A10 negative: composition.state endpoint key is HT_NETWORK', () => {
    bothThrow(
      stateDesk('endpoint: "https://example.com/api"', 'object "t" { @text { content: "x" } }'),
      /\[HT_NETWORK\]/
    );
  });
  it('A10 negative: composition.state denied href is HT_DENIED', () => {
    bothThrow(
      stateDesk('href: "https://kalshi.com/x"', 'object "t" { @text { content: "x" } }'),
      /\[HT_DENIED\]/
    );
  });
  it('A10 negative: absolute src on @image is HT_NETWORK', () => {
    bothThrow(
      desk(`
  object "img" { @image { src: "https://example.com/a.png" alt: "a" } }`),
      /\[HT_NETWORK\]/
    );
  });
  it('A10 negative: absolute src on @media is HT_NETWORK', () => {
    bothThrow(
      desk(`
  object "m" { @media { src: "https://example.com/a.mp4" } }`),
      /\[HT_NETWORK\]/
    );
  });
  it('A10 negative: absolute src on @iframe is HT_NETWORK', () => {
    bothThrow(
      desk(`
  object "f" { @iframe { src: "https://example.com/" } }`),
      /\[HT_NETWORK\]/
    );
  });
  it('A10 negative: javascript: href is a compile error', () => {
    bothThrow(
      desk(`
  object "l" { @link { href: "javascript:alert(1)" content: "x" } }`),
      /\[HT_LINK\]/
    );
  });
  it('A10 negative: data: href is a compile error', () => {
    bothThrow(
      desk(`
  object "l" { @link { href: "data:text/html,hi" content: "x" } }`),
      /\[HT_LINK\]/
    );
  });
  it('A10 negative: href to a denied host is HT_DENIED', () => {
    bothThrow(
      desk(`
  object "l" { @link { href: "https://kalshi.com" content: "x" } }`),
      /\[HT_DENIED\]/
    );
    bothThrow(
      desk(`
  object "l" { @link { href: "https://www.coinbase.com/price" content: "x" } }`),
      /\[HT_DENIED\]/
    );
  });
  it('A10 positive: http(s) href to a host that is not denied compiles', () => {
    expect(() =>
      html(
        desk(`
  object "l" { @link { href: "https://example.org/docs" content: "docs" } }`)
      )
    ).not.toThrow();
  });
});
