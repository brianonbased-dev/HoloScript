/**
 * #715 round 4: Mapping r3 BLOCK at e2cb2c79 (receipt sha256 8b9114eb…, H1–H4 and notes) and
 * Release PASS-with-notes (gate-715-e2cb2c79-20261205.md, sha256 4a24da9e…), built to Chief
 * Linguist rulings R15–R18, A7 revised, A3 refined, R6 reconciled and the R8 additions
 * (PROPOSAL.md sha256 0849d998…, section "Chief Linguist rulings on Mapping r3 BLOCK").
 *
 * Every negative here was run FAILING on e2cb2c79 first (results/r4-before*.log).
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { createHash } from 'node:crypto';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { Native2DCompiler } from '../Native2DCompiler';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import * as HT from '../../traits/HouseTapeTrait';
import { withWalkStats, WALK_VISIT_SLACK } from './houseTapeWalkStats';

const POOL = 'ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
const LEGEND = HT.HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441;
const OUTPUT_LABEL = 'wrapped-BTC pool price (from your reader, unverified), ungraded';

function parse(src: string): HoloComposition {
  const r = parseHolo(src);
  if (!r.success || !r.ast) throw new Error('parse failed: ' + JSON.stringify(r.errors));
  return r.ast;
}
const html = (src: string | HoloComposition) =>
  new Native2DCompiler().compile(typeof src === 'string' ? parse(src) : src, '', undefined, {
    format: 'html',
  }) as string;
const react = (src: string | HoloComposition) =>
  new Native2DCompiler().compile(typeof src === 'string' ? parse(src) : src, '', undefined, {
    format: 'react',
  }) as string;
function bothThrow(src: string | HoloComposition, msg: RegExp) {
  expect(() => html(src)).toThrow(msg);
  expect(() => react(src)).toThrow(msg);
}
function tsxDiagnostics(code: string): string[] {
  const out = ts.transpileModule(code, {
    fileName: 'out.tsx',
    reportDiagnostics: true,
    compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 },
  });
  return (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
}

const TAPE = (name = 'btc_tape', extra = '') => `
  object "${name}" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" ${extra} }
  }`;
const PRICE = (tape = 'btc_tape') => `
  object "price" { @tape_price { tape: "${tape}" field: "reader_value" } }`;
const PERF = (extra = '') => `
  object "sim" { @tape_performance { tape: "btc_tape" ${extra} } }`;
const desk = (
  body = '',
  name = 'Desk'
) => `composition "${name}" {${TAPE()}${PRICE()}${PERF()}${body}
}`;

// ---------------------------------------------------------------------------------------------
describe('H1 / R15: handler JS sinks; only the eight tape-display traits are allowed', () => {
  const replays: Array<[string, string, string]> = [
    [
      'H1a @button onClick fetch to api.coinbase.com',
      `object "buy" { @button { content: "Buy" onClick: "fetch('https://api.coinbase.com/v2/prices/BTC-USD/spot')" } }`,
      '@button',
    ],
    [
      'H1b @button onClick that removes the legend from the DOM',
      `object "x" { @button { content: "x" onClick: "document.querySelector('[data-holo-legend]').remove()" } }`,
      '@button',
    ],
    [
      'H1c @button onClick with a constructed host',
      `object "x" { @button { content: "x" onClick: "fetch(['https://api','coinbase','com'].join('.'))" } }`,
      '@button',
    ],
    [
      'H1d @event handler string',
      `object "x" { @event { name: "click" handler: "fetch('/x')" } }`,
      '@event',
    ],
    [
      'H1e @slot',
      `object "x" { @slot { name: "s" content: "<script>fetch('/x')</script>" } }`,
      '@slot',
    ],
    ['H1f @hook', `object "x" { @hook { name: "useEffect" body: "fetch('/x')" } }`, '@hook'],
    ['H1g @form onSubmit', `object "x" { @form { onSubmit: "fetch('/x')" } }`, '@form'],
    ['R15 @wallet', `object "w" { @wallet { provider: "coinbase" } }`, '@wallet'],
    ['R15 @icon', `object "i" { @icon { name: "<script>alert(1)</script>" } }`, '@icon'],
    ['R15 @image', `object "i" { @image { src: "/a.png" alt: "a" } }`, '@image'],
  ];
  for (const [title, body, trait] of replays) {
    it(`${title} is HT_TRAIT and the error names ${trait}`, () => {
      for (const run of [html, react]) {
        let msg = '';
        try {
          run(desk(body));
        } catch (e) {
          msg = (e as Error).message;
        }
        expect(msg).toMatch(/\[HT_TRAIT\]/);
        expect(msg).toContain(trait);
      }
    });
  }
  it('R15 an on* handler key on an allowed trait (@text onClick) is HT_TRAIT and names the key', () => {
    const src = desk(`
  object "t" { @text { content: "hi" onClick: "fetch('https://api.coinbase.com')" } }`);
    bothThrow(src, /\[HT_TRAIT\].*onClick/);
  });
  it('R15 a composition-level trait other than the eight (@metadata) is HT_TRAIT', () => {
    const c = parse(desk());
    (c as unknown as { traits: unknown[] }).traits = [
      { type: 'ObjectTrait', name: 'metadata', config: { title: 'x' } },
    ];
    bothThrow(c, /\[HT_TRAIT\].*@metadata/);
  });
  it('R15 positive: the allow-list is exactly the eight ruled traits', () => {
    expect([...HT.HOUSE_TAPE_ALLOWED_TRAITS].sort()).toEqual(
      [
        'house_tape',
        'layout',
        'link',
        'panel',
        'tailwind',
        'tape_performance',
        'tape_price',
        'text',
      ].sort()
    );
  });
});

// ---------------------------------------------------------------------------------------------
describe('H2 / R16: every text, name and title is escaped on every target', () => {
  const STYLE = `<style>[data-holo-legend]{display:none!important}</style>`;
  const SCRIPT = `<script>document.querySelector('[data-holo-legend]').remove()</script>`;
  /** React may carry the text only as a JSON string expression (rendered as text, never markup). */
  const reactRawOutsideStrings = (code: string, payload: string) =>
    code.split(JSON.stringify(payload)).join('').includes(payload.slice(0, 8));
  for (const [label, payload, tag] of [
    ['<style> hiding the legend', STYLE, 'style'],
    ['<script> removing the legend', SCRIPT, 'script'],
  ]) {
    it(`H2 @text content with ${label} is escaped in HTML and never markup in React`, () => {
      const src = desk(`
  object "t" { @text { content: "${payload}" } }`);
      const h = html(src);
      expect(h).not.toContain(payload);
      expect(h).not.toContain(payload.slice(0, 12));
      expect(h).toContain(`&lt;${tag}&gt;`);
      const r = react(src);
      expect(reactRawOutsideStrings(r, payload)).toBe(false);
      expect(tsxDiagnostics(r)).toEqual([]);
    });
    it(`H2 @link content with ${label} is escaped in HTML and never markup in React`, () => {
      const src = desk(`
  object "l" { @link { href: "/about" content: "${payload}" } }`);
      const h = html(src);
      expect(h).not.toContain(payload.slice(0, 12));
      expect(h).toContain(`&lt;${tag}&gt;`);
      const r = react(src);
      expect(reactRawOutsideStrings(r, payload)).toBe(false);
      expect(tsxDiagnostics(r)).toEqual([]);
    });
  }
  it('H2 / N-new-2 a composition name that closes <title> is escaped in the HTML title', () => {
    const h = html(desk('', 'Desk</title><script>alert(1)</script>'));
    expect(h).not.toContain('</title><script>');
    expect(h).toContain('&lt;/title&gt;');
  });
  it('N-new-2 a trigger word in composition.name is HT_TRIGGER', () => {
    bothThrow(desk('', 'Paper P&L Desk'), /\[HT_TRIGGER\]/);
  });
  it('N-new-6 / R16 a tape name containing a double quote is HT_NAME', () => {
    const c = parse(desk());
    const objs = (c as unknown as { objects: Array<{ name: string }> }).objects;
    objs[0].name = 'btc"tape';
    bothThrow(c, /\[HT_NAME\]/);
  });
  for (const bad of ['BTC_tape', 'tape-1', '1tape', 'a'.repeat(33), 'btc tape']) {
    it(`R16 tape name "${bad.length > 12 ? bad.slice(0, 6) + '…' : bad}" fails ^[a-z][a-z0-9_]{0,31}$ (HT_NAME)`, () => {
      const c = parse(desk());
      const o = c as unknown as {
        objects: Array<{
          name: string;
          traits: Array<{ name: string; config: Record<string, unknown> }>;
        }>;
      };
      o.objects[0].name = bad;
      for (const ob of o.objects.slice(1))
        for (const t of ob.traits) if (t.config?.tape) t.config.tape = bad;
      bothThrow(c, /\[HT_NAME\]/);
    });
  }
  it('R16 positive: a 32-character lowercase tape name compiles', () => {
    const n = 'b' + 'a'.repeat(31);
    expect(() =>
      html(`composition "Desk" {${TAPE(n)}${PRICE(n)}
}`)
    ).not.toThrow();
  });
  it('R16 compile-time JSX parse: a parse failure is HT_EMIT', () => {
    expect(() =>
      HT.checkHouseTapeJsx('export default function A() { return <div>{; }', ts)
    ).toThrow(/\[HT_EMIT\]/);
  });
  it('R16 compile-time JSX parse: with no TypeScript parser available it fails closed (HT_EMIT)', () => {
    expect(() =>
      HT.checkHouseTapeJsx('export default function A() { return <div/>; }', null)
    ).toThrow(/\[HT_EMIT\]/);
  });
  it('R16 positive: valid TSX passes the compile-time parse, and a real desk is parsed at compile time', () => {
    expect(() =>
      HT.checkHouseTapeJsx('export default function A() { return <div/>; }', ts)
    ).not.toThrow();
    expect(HT.loadHouseTapeTsParser()).not.toBeNull();
    expect(tsxDiagnostics(react(desk()))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe('H3 / R17: allow-list inputs must be the exact type', () => {
  const cases: Array<[string, string]> = [
    ['@panel { tag: ["style"] }', `object "p" { @panel { tag: ["style"] } }`],
    ['@tailwind { classes: ["hidden"] }', `object "p" { @tailwind { classes: ["hidden"] } }`],
    [
      '@tailwind { classes: ["fixed inset-0 z-50 bg-black"] }',
      `object "p" { @tailwind { classes: ["fixed inset-0 z-50 bg-black"] } }`,
    ],
    ['@tailwind { classes: 5 }', `object "p" { @tailwind { classes: 5 } }`],
    ['@tailwind { classes: { a: 1 } }', `object "p" { @tailwind { classes: { a: 1 } } }`],
    ['@text { content: 5 }', `object "p" { @text { content: 5 } }`],
    ['@link { target: "_top" }', `object "p" { @link { href: "/a" content: "a" target: "_top" } }`],
    ['@tape_performance { spoken: "yes" }', ''],
  ];
  for (const [title, body] of cases) {
    it(`H3 ${title} is HT_STYLE`, () => {
      const src =
        body === ''
          ? `composition "Desk" {${TAPE()}${PRICE()}${PERF('spoken: "yes"')}
}`
          : desk(`
  ${body}`);
      bothThrow(src, /\[HT_STYLE\]/);
    });
  }
});

// ---------------------------------------------------------------------------------------------
// H4 / R18: detection covers every node kind, and every public compile entry is gated.
const tapeNode = () => ({
  type: 'Object',
  name: 'btc_tape',
  properties: [],
  children: [],
  traits: [
    {
      type: 'ObjectTrait',
      name: 'house_tape',
      config: { asset: 'BTC', reader_url: { ref: 'user.r' }, pool: POOL },
    },
  ],
});
const plain = () =>
  parse(`composition "Plain" {
  object "t" { @text { content: "hi" } }
}`);
const nodeKinds: Array<[string, (c: Record<string, unknown>) => void]> = [
  ['scenes[].objects', (c) => (c.scenes = [{ type: 'Scene', name: 's', objects: [tapeNode()] }])],
  [
    'conditionals[].objects',
    (c) => (c.conditionals = [{ type: 'Conditional', condition: 'x', objects: [tapeNode()] }]),
  ],
  [
    'iterators[].objects',
    (c) =>
      (c.iterators = [{ type: 'Iterator', variable: 'i', iterable: 'xs', objects: [tapeNode()] }]),
  ],
  ['worlds[].children', (c) => (c.worlds = [{ type: 'World', name: 'w', children: [tapeNode()] }])],
  [
    'zones[]',
    (c) =>
      (c.zones = [
        { type: 'Zone', name: 'z', properties: [], handlers: [], traits: tapeNode().traits },
      ]),
  ],
  ['composition-level traits', (c) => (c.traits = tapeNode().traits)],
  [
    'templates[]',
    (c) =>
      (c.templates = [{ type: 'Template', name: 'T', properties: [], traits: tapeNode().traits }]),
  ],
];

describe('H4 / R18: @house_tape detection covers every node kind', () => {
  for (const [kind, inject] of nodeKinds) {
    it(`R18 node kind ${kind}: compositionHasHouseTape sees it`, () => {
      const c = plain() as unknown as Record<string, unknown>;
      inject(c);
      expect(HT.compositionHasHouseTape(c as unknown as HoloComposition)).toBe(true);
    });
    it(`R18 node kind ${kind}: a CompilerBase target without the validator rejects it (HT_TARGET)`, async () => {
      const { CompilerBase } = await import('../CompilerBase');
      class EchoCompiler extends (CompilerBase as unknown as new () => {
        compile(...a: unknown[]): unknown;
      }) {
        protected readonly compilerName = 'EchoCompiler';
        compile(..._a: unknown[]): string {
          return 'ok';
        }
      }
      const c = plain() as unknown as Record<string, unknown>;
      inject(c);
      expect(() => new EchoCompiler().compile(c, '')).toThrow(/\[HT_TARGET\]/);
    });
    it(`R18 node kind ${kind}: Native2D refuses a tape outside the walked objects`, () => {
      const c = plain() as unknown as Record<string, unknown>;
      inject(c);
      bothThrow(c as unknown as HoloComposition, /\[HT_PLACEMENT\]|\[HT_TRAIT\]/);
    });
  }
  it('R18 positive: a plain composition is not tape (no false detection)', () => {
    expect(HT.compositionHasHouseTape(plain())).toBe(false);
  });
});

describe('H4 / R18: every public compile entry point calls the target gate', () => {
  const tapeComp = () => parse(desk());
  it('R18 entry ThreeDTilesCompiler.compileToBundle rejects @house_tape', async () => {
    const { ThreeDTilesCompiler } = await import('../ThreeDTilesCompiler');
    expect(() => new ThreeDTilesCompiler().compileToBundle(tapeComp())).toThrow(/\[HT_TARGET\]/);
  });
  it('R18 entry FMUCompiler.compileToBundle rejects @house_tape', async () => {
    const { FMUCompiler } = await import('../FMUCompiler');
    expect(() => new FMUCompiler().compileToBundle(tapeComp())).toThrow(/\[HT_TARGET\]/);
  });
  it('R18 entry HoloMCPCompiler.compileModule rejects @house_tape', async () => {
    const { HoloMCPCompiler } = await import('../HoloMCPCompiler');
    expect(() => new HoloMCPCompiler().compileModule(tapeComp(), '')).toThrow(/\[HT_TARGET\]/);
  });
  it('R18 entry WASMCompiler.compileAST rejects an HSPlus AST carrying @house_tape', async () => {
    const { WASMCompiler } = await import('../WASMCompiler');
    const ast = {
      type: 'Program',
      root: {
        type: 'object',
        id: 'btc_tape',
        directives: [{ type: 'trait', name: 'house_tape', config: { asset: 'BTC' } }],
        traits: new Map([['house_tape', { asset: 'BTC' }]]),
        children: [],
      },
    };
    expect(() =>
      new WASMCompiler().compileAST(
        ast as unknown as Parameters<InstanceType<typeof WASMCompiler>['compileAST']>[0]
      )
    ).toThrow(/\[HT_TARGET\]/);
  });
  it('R18 entry PCGGraphCompiler.compileDetailed rejects @house_tape', async () => {
    const { PCGGraphCompiler } = await import('../PCGGraphCompiler');
    expect(() => new PCGGraphCompiler().compileDetailed(tapeComp())).toThrow(/\[HT_TARGET\]/);
  });
  it('R18 entry CompilerBase.compileToFiles (base default) rejects @house_tape', async () => {
    const { FMUCompiler } = await import('../FMUCompiler');
    const { CompilerBase } = await import('../CompilerBase');
    // AndroidXR/Android/PCG/FMU override it; call the base default through a subclass that does not.
    const { ThreeDTilesCompiler } = await import('../ThreeDTilesCompiler');
    expect(
      Object.prototype.hasOwnProperty.call(ThreeDTilesCompiler.prototype, 'compileToFiles')
    ).toBe(false);
    expect(typeof CompilerBase.prototype.compileToFiles).toBe('function');
    expect(() => new ThreeDTilesCompiler().compileToFiles(tapeComp(), '')).toThrow(/\[HT_TARGET\]/);
    expect(() => new FMUCompiler().compileToFiles(tapeComp(), '')).toThrow(/\[HT_TARGET\]/);
  });
  it('R18 entry arrow-function field compile (assigned after super) rejects @house_tape', async () => {
    const { CompilerBase } = await import('../CompilerBase');
    class ArrowCompiler extends (CompilerBase as unknown as new () => {
      compile: (...a: unknown[]) => unknown;
    }) {
      protected readonly compilerName = 'ArrowCompiler';
      compile = (..._a: unknown[]): string => 'ok';
    }
    expect(() => new ArrowCompiler().compile(tapeComp(), '')).toThrow(/\[HT_TARGET\]/);
    expect(new ArrowCompiler().compile(plain(), '')).toBe('ok');
  });
  it('R18 entry async compile rejects (a rejected promise, not a sync throw)', async () => {
    const { CompilerBase } = await import('../CompilerBase');
    class AsyncCompiler extends (CompilerBase as unknown as new () => {
      compile(...a: unknown[]): Promise<unknown>;
    }) {
      protected readonly compilerName = 'AsyncCompiler';
      async compile(..._a: unknown[]): Promise<string> {
        return 'ok';
      }
    }
    await expect(new AsyncCompiler().compile(tapeComp(), '')).rejects.toThrow(/\[HT_TARGET\]/);
    await expect(new AsyncCompiler().compile(plain(), '')).resolves.toBe('ok');
  });
  it('R18 entry a compile method reassigned on the instance later is still gated', async () => {
    const { CompilerBase } = await import('../CompilerBase');
    class LateCompiler extends (CompilerBase as unknown as new () => {
      compile(...a: unknown[]): unknown;
      compileToBundle?: (...a: unknown[]) => unknown;
    }) {
      protected readonly compilerName = 'LateCompiler';
      compile(..._a: unknown[]): string {
        return 'ok';
      }
    }
    const c = new LateCompiler();
    c.compileToBundle = () => 'bundle';
    expect(() => c.compileToBundle!(tapeComp())).toThrow(/\[HT_TARGET\]/);
  });
  it('R18 entry NextJS redirect branch validates the tape composition first (HT_TRAIT for @page)', async () => {
    const { NextJSCompiler } = await import('../NextJSCompiler');
    const c = parse(desk());
    (c as unknown as { traits: unknown[] }).traits = [
      {
        type: 'ObjectTrait',
        name: 'page',
        config: { route: '/x', redirect: 'https://api.coinbase.com/' },
      },
    ];
    await expect(new NextJSCompiler().compile(c, '')).rejects.toThrow(/\[HT_TRAIT\].*@page/);
  });
  it('R18 positive: NextJS compiles a tape desk with no @page and its output parses', async () => {
    const { NextJSCompiler } = await import('../NextJSCompiler');
    const out = (await new NextJSCompiler().compile(parse(desk()), '')) as { code: string };
    expect(tsxDiagnostics(out.code)).toEqual([]);
  });
  it('R18 positive: gated targets still compile non-tape compositions', async () => {
    const { ThreeDTilesCompiler } = await import('../ThreeDTilesCompiler');
    expect(() => new ThreeDTilesCompiler().compileToBundle(plain())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------------------------
describe('A7 revised / N-new-1: @tape_performance shows UNKNOWN + legend + label; no figure, n or period', () => {
  for (const f of ['figure: "+4.2%"', 'n: 12', 'period: "Nov 2026"']) {
    it(`A7r negative: ${f.split(':')[0]} on @tape_performance is HT_LEGEND`, () => {
      bothThrow(
        `composition "Desk" {${TAPE()}${PRICE()}${PERF(f)}
}`,
        /\[HT_LEGEND\].*no figure, n or period/
      );
    });
  }
  it('A7r positive: HTML and React show UNKNOWN, the 667-byte legend and the label in one element', () => {
    for (const out of [html(desk()), react(desk())]) {
      const i = out.indexOf('data-holo-tape-performance');
      const block = out.slice(i, i + 3000);
      expect(block).toContain('UNKNOWN');
      expect(block).toContain(LEGEND);
      expect(block).toContain(OUTPUT_LABEL);
      expect(block).not.toContain('entered by author');
    }
    expect(Buffer.byteLength(LEGEND)).toBe(667);
  });
});

// ---------------------------------------------------------------------------------------------
describe('A3 refined / N-new-7: a tape-name mention is an error only in binding or expression positions', () => {
  const named = (body: string) => `composition "Desk" {${TAPE('btc')}${PRICE('btc')}
  object "note" { ${body} }
}`;
  it('A3r positive: prose that mentions the tape name "btc" compiles (escaped plain text)', () => {
    expect(() => html(named('@text { content: "The btc price is shown above." }'))).not.toThrow();
    expect(() => react(named('@text { content: "The btc price is shown above." }'))).not.toThrow();
  });
  it('A3r negative: the tape name inside an expression {btc.pool_median} is HT_VALUE', () => {
    bothThrow(named('@text { content: "now {btc.pool_median}" }'), /\[HT_VALUE\]/);
  });
});

// ---------------------------------------------------------------------------------------------
describe('R6 reconciled / N-new-4: more verbs, optional chaining; R8 additions; camelCase', () => {
  for (const v of [
    'bridge',
    'lend',
    'borrow',
    'leverage',
    'margin',
    'liquidate',
    'redeem',
    'settle',
  ]) {
    it(`R6 verb ${v} is a banned stem (and in camelCase: ${v}Now)`, () => {
      expect(HT.identHasBannedStem(v)).toBe(true);
      expect(HT.identHasBannedStem(`${v}Now`)).toBe(true);
    });
  }
  it('R6 position is a short stem matched as a whole segment (position yes, reposition no)', () => {
    expect(HT.identHasBannedStem('position')).toBe(true);
    expect(HT.identHasBannedStem('positionSize')).toBe(true);
    expect(HT.identHasBannedStem('reposition')).toBe(false);
  });
  it('R6 optional chaining a?.swap?.(1) is normalized and the verb found', () => {
    expect(HT.houseTapeCalledNames('a?.swap?.(1)')).toContain('swap');
  });
  for (const t of [
    'Returned 4% last week',
    'A profitable window',
    'Gains this week',
    'gain of 3%',
    'APY 12%',
    'pnlCard',
  ]) {
    it(`R8 trigger "${t}" is matched`, () => {
      expect(HT.houseTapeTriggerMatch(t)).not.toBeNull();
    });
  }
  it('R8 trigger in text compiles to HT_TRIGGER (Returned 4%)', () => {
    bothThrow(
      desk(`
  object "t" { @text { content: "Returned 4% last week" } }`),
      /\[HT_TRIGGER\]/
    );
  });
  it('R8 camelCase split: an object named pnlCard is HT_TRIGGER', () => {
    bothThrow(
      desk(`
  object "pnlCard" { @text { content: "hi" } }`),
      /\[HT_TRIGGER\]/
    );
  });
});

// ---------------------------------------------------------------------------------------------
describe('Mapping minor notes: N-new-3, de-dupe, D5a', () => {
  it("N-new-3 a network key (api_url) on the tape's own @house_tape config is HT_NETWORK", () => {
    bothThrow(
      `composition "Desk" {${TAPE('btc_tape', 'api_url: "https://example.org/x"')}${PRICE()}
}`,
      /\[HT_NETWORK\]/
    );
  });
  it('de-dupe is linear: 10k distinct trigger objects yield 10k HT_TRIGGER diagnostics, 20k yield 20k', () => {
    const build = (n: number) => {
      const objects: unknown[] = [tapeNode()];
      for (let i = 0; i < n; i++) {
        objects.push({
          type: 'Object',
          name: `o${i}`,
          properties: [],
          children: [],
          traits: [
            { type: 'ObjectTrait', name: 'text', config: { content: 'would have made 4%' } },
          ],
        });
      }
      const c = plain() as unknown as Record<string, unknown>;
      c.objects = objects;
      return c as unknown as HoloComposition;
    };
    const check = (n: number) => {
      const c = build(n);
      // Validation walk only (detection would double the visit count).
      const { result: walked, stats, nodes } = withWalkStats([c], (w) => HT.houseTapeWalk(w));
      expect(walked.truncated).toBe(false);
      expect(stats.visits).toBeLessThanOrEqual(nodes + WALK_VISIT_SLACK);
      const plan = HT.checkHouseTapeComposition(c);
      const triggers = plan.diagnostics.filter((d) => d.code === 'HT_TRIGGER');
      expect(triggers.length).toBe(n);
      return { visits: stats.visits, nodes };
    };
    const a = check(10_000);
    const b = check(20_000);
    expect(b.visits).toBeLessThanOrEqual(a.visits * 2 + WALK_VISIT_SLACK);
  }, 60_000);
  // Base 45b10b29 hashes of the same fixtures (results/r4-byte-identity.txt reproduces them).
  const BASE: Record<string, string> = {
    'text.html': 'c6db9cbc44c362e055ee1fefb75abb9d9c4963cc929b7b49ca5d806df0f4b5af',
    'text.react': 'ed889e9c38029c011fd0d2d012c1373cf8742c075f288dda498dc907ea9af1ef',
    'layout.html': 'a964b7d59234c831f31ae5e290d9bae9ca4da665be0a8eb032de762d6a168f76',
    'layout.react': '4095aaf28c4802bdf191f647918cf83529ce96557cd767e497a11cd0983f70aa',
    'fetchEach.html': '6291fc06719aa7cc10a07ed7bbabe3cdae95f8f9308c4dc86713b01745916be0',
    'fetchEach.react': '3755fa0b4752b893af1b53eeb09216b1520462d48ac4a0922f6a69cd6fb9ee5c',
    'theme.html': '5aaa89bed0408f2f1a3e764fa6652cdfe2de51ebc21ee078ae7d09b4c5d6be7f',
    'theme.react': 'c2c2918cc8f67c6e483185bfe0a1e7ca16e157d7f7c5b99055bbbffd9b09af3f',
  };
  const F: Record<string, string> = {
    text: `composition "A" {
  object "t" { @text { content: "hello" variant: "h1" } }
}`,
    layout: `composition "B" {
  object "card" { @panel { tag: "section" } @tailwind("flex flex-col gap-4 p-4 opacity-50 absolute") @layout { flex: "row" gap: 8 }
    object "b" { @button { content: "Go" onClick: "ui.swap()" } }
    object "l" { @link { href: "https://example.com" content: "x" } }
  }
}`,
    fetchEach: `composition "C" {
  object "rows" { @fetch { endpoint: "/api/rows" into: "rows" } object "row" { @text { content: "{{name}} profit" } } }
  object "w" { @when { state: "s", path: "ok", eq: true } @text { content: "would have made 4%" } }
  object "e" { @each { state: "items", as: "it" } @bind { state: "it", path: "name" } }
}`,
    theme: `composition "D" {
  environment { theme: "light" }
  object "x" { @theme { style: "font-size: 12px" } @text { content: "P&L" } }
  object "img" { @image { src: "/a.png" alt: "a" } }
}`,
  };
  for (const [k, src] of Object.entries(F)) {
    for (const fmt of ['html', 'react'] as const) {
      it(`D5a non-tape output is byte-identical to base 45b10b29: ${k}.${fmt}`, () => {
        const code = (fmt === 'html' ? html : react)(src);
        expect(createHash('sha256').update(code).digest('hex')).toBe(BASE[`${k}.${fmt}`]);
      });
    }
  }
});
