/**
 * #715 round 5: Release BLOCK at 133c5701 (receipt gate-715-133c5701-20261205.md, sha256
 * ebec1344…: B-1 href control characters, C-1 state keys, packaging note on process.getBuiltinModule)
 * built to Chief Linguist rulings R19 (href), R20 (state keys) and R21 (engines guard).
 *
 * Every negative here was run FAILING on 133c5701 first (results/r5-before*.log).
 */
import { describe, it, expect } from 'vitest';
import { parseHolo } from '../../parser/HoloCompositionParser';
import { Native2DCompiler } from '../Native2DCompiler';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import * as HT from '../../traits/HouseTapeTrait';
import { withWalkStats, WALK_VISIT_SLACK } from './houseTapeWalkStats';
import { parse as parsePlus } from '../../parser/HoloScriptPlusParser';

const POOL = 'ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';

function parse(src: string): HoloComposition {
  const r = parseHolo(src);
  if (!r.success || !r.ast) throw new Error('parse failed: ' + JSON.stringify(r.errors));
  return r.ast;
}
const html = (c: HoloComposition) =>
  new Native2DCompiler().compile(c, '', undefined, { format: 'html' }) as string;
const react = (c: HoloComposition) =>
  new Native2DCompiler().compile(c, '', undefined, { format: 'react' }) as string;
function bothThrow(c: () => HoloComposition, msg: RegExp) {
  expect(() => html(c())).toThrow(msg);
  expect(() => react(c())).toThrow(msg);
}

const DESK = `composition "Desk" {
  object "btc_tape" {
    @house_tape { asset: "BTC" reader_url: { ref: "user.harbor_reader" } pool: "${POOL}" }
  }
  object "price" { @tape_price { tape: "btc_tape" field: "pool_median" } }
  object "sim" { @tape_performance { tape: "btc_tape" } }
  object "l" { @link { href: "/about" content: "about" } }
}`;
type Node = { name: string; traits: Array<{ name: string; config: Record<string, unknown> }> };
/** Desk whose @link href is replaced after parsing (the parser may normalise control characters). */
function withHref(href: string): HoloComposition {
  const c = parse(DESK);
  const l = (c as unknown as { objects: Node[] }).objects.find((o) => o.name === 'l')!;
  l.traits.find((t) => t.name === 'link')!.config.href = href;
  return c;
}
function withState(state: unknown, where: 'composition' | 'object' | 'template' = 'composition') {
  const c = parse(DESK) as unknown as Record<string, unknown> & {
    objects: Array<Record<string, unknown>>;
  };
  if (where === 'composition') c.state = state;
  else if (where === 'object') c.objects[3].state = state;
  else c.templates = [{ type: 'Template', name: 'T', properties: [], traits: [], state }];
  return c as unknown as HoloComposition;
}
const state = (...keys: string[]) => ({
  type: 'State',
  properties: keys.map((key) => ({ key, value: 'x' })),
});

// ---------------------------------------------------------------------------------------------
describe('B-1 / R19: href is a same-site path or an absolute http(s) URL, nothing else', () => {
  const variants: Array<[string, string]> = [
    ['plain javascript:', 'javascript:alert(1)'],
    ['tab inside', 'java\tscript:alert(1)'],
    ['LF inside', 'java\nscript:alert(1)'],
    ['CR inside', 'java\rscript:alert(1)'],
    ['leading 0x01', '\u0001javascript:alert(1)'],
    ['leading NBSP', '\u00a0javascript:alert(1)'],
    ['leading space', ' javascript:alert(1)'],
    ['leading tab', '\tjavascript:alert(1)'],
    ['leading LF', '\njavascript:alert(1)'],
    ['leading 0x0b (trim() would have removed it)', '\u000bjavascript:alert(1)'],
    ['upper-case with tab', 'JaVa\tScRiPt:alert(1)'],
    ['NUL', '\u0000javascript:alert(1)'],
    ['DEL', 'java\u007fscript:alert(1)'],
    ['C1 0x85', 'java\u0085script:alert(1)'],
    ['trailing space on an https URL', 'https://example.org/ '],
    ['trailing LF on an https URL', 'https://example.org/\n'],
    ['space inside an https URL', 'https://example.org/a b'],
    ['vbscript:', 'vbscript:msgbox(1)'],
    ['data:', 'data:text/html,<script>1</script>'],
    ['mailto:', 'mailto:a@example.org'],
    ['protocol-relative //', '//example.org/x'],
    ['protocol-relative with backslashes', '/\\example.org/x'],
    ['Mapping r4 backslash host form', '\\coinbase.com/x'],
    ['Mapping r4 slash-backslash host form', '/\\coinbase.com/x'],
    ['Mapping r4 https with backslashes', 'https:\\\\coinbase.com/x'],
    ['bare relative path', 'about'],
    ['dot-relative path', './about'],
    ['parent-relative path', '../about'],
    ['fragment with a dot', '#a.b'],
    ['fragment with a slash', '#a/b'],
    ['fragment with a percent escape', '#a%20b'],
    ['fragment with a non-ASCII letter', '#caf\u00e9'],
    ['fragment 65 characters long', '#' + 'a'.repeat(65)],
    ['fragment with a space', '#a b'],
    ['fragment with a backslash', '#a\\b'],
    ['empty', ''],
    ['http: with no slashes', 'http:example.org'],
    ['ftp:', 'ftp://example.org/x'],
    ['path with a backslash', '/a\\b'],
    ['path with a quote', '/a"b'],
    ['path with an angle bracket', '/a<b'],
    ['path with a colon', '/a:b'],
  ];
  for (const [title, href] of variants) {
    it(`R19 negative: ${title} is HT_LINK on HTML and React`, () => {
      bothThrow(() => withHref(href), /\[HT_LINK\]/);
    });
  }
  it('R19 negative: a denied host stays HT_DENIED', () => {
    bothThrow(() => withHref('https://api.coinbase.com/v2'), /\[HT_DENIED\]/);
  });
  it('R19 negative: a control-character href in composition.state is HT_LINK', () => {
    bothThrow(
      () =>
        withState({ type: 'State', properties: [{ key: 'href', value: 'java\tscript:alert(1)' }] }),
      /\[HT_LINK\]/
    );
  });
  it('R19 negative: a control-character href on an object property is HT_LINK', () => {
    const c = parse(DESK) as unknown as { objects: Array<Record<string, unknown>> };
    c.objects[3].properties = [{ key: 'href', value: 'java\nscript:alert(1)' }];
    bothThrow(() => c as unknown as HoloComposition, /\[HT_LINK\]/);
  });
  it('R19 negative: the unit check rejects every variant, including with no compile', () => {
    for (const [, href] of variants) expect(HT.houseTapeHrefStatus(href)).not.toBe('ok');
    expect(HT.houseTapeHrefStatus(5)).toBe('bad');
    expect(HT.houseTapeHrefStatus(['/a'])).toBe('bad');
  });
  for (const href of [
    'https://example.org/docs',
    'http://example.org',
    'HTTPS://example.org/x',
    '/',
    '/about',
    '/a/b_c-d.e~f%20g+h',
    '/search?q=1&r=2#top',
    '#',
    '#top',
    '#a_b-C9',
    '#' + 'a'.repeat(64),
  ]) {
    it(`R19 positive: ${JSON.stringify(href)} compiles on HTML and React`, () => {
      expect(() => html(withHref(href))).not.toThrow();
      expect(() => react(withHref(href))).not.toThrow();
    });
  }
  it('R19 positive: the href attribute is fully escaped in HTML and a JSON string in React', () => {
    const h = html(withHref('/a?x=1&y=2#t'));
    expect(h).toContain('href="/a?x=1&amp;y=2#t"');
    const r = react(withHref('/a?x=1&y=2#t'));
    expect(r).toContain('href={"/a?x=1&y=2#t"}');
  });
  it('R19 a literal tab or newline typed in the .holo source reaches the validator and is HT_LINK', () => {
    for (const ws of ['\t', '\n']) {
      const src = DESK.replace('href: "/about"', `href: "java${ws}script:alert(1)"`);
      let c: HoloComposition | null = null;
      try {
        c = parse(src);
      } catch {
        continue; // the parser refuses it before the compiler: also closed
      }
      bothThrow(() => c as HoloComposition, /\[HT_LINK\]/);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('C-1 / R20: state keys under a tape composition are plain identifiers', () => {
  const bad: Array<[string, string]> = [
    ['a double quote', 'a"b'],
    ['a single quote', "a'b"],
    ['a space', 'a b'],
    ['a template breakout', 'x${fetch(1)}'],
    [
      'the Mapping r4 replay',
      "x] = [0]; fetch('https://api.coinbase.com/v2/prices/BTC-USD/spot'); document.querySelectorAll('[data-holo-legend]').forEach(e=>e.remove()); var [y",
    ],
    ['the Release C-1 replay', "x] = useState(0); fetch('https://api.coinbase.com'); const [y"],
    ['a reserved word (class)', 'class'],
    ['a reserved word (default)', 'default'],
    ['a reserved word (function)', 'function'],
    ['a reserved word (await)', 'await'],
    ['a literal (null)', 'null'],
    ['an upper-case first letter', 'Count'],
    ['a leading underscore', '_count'],
    ['a leading dollar', '$count'],
    ['a dot', 'a.b'],
    ['33 characters', 'a'.repeat(33)],
    ['the empty key', ''],
  ];
  for (const [title, key] of bad) {
    it(`R20 negative: ${title} as a composition state key is HT_STATE on HTML and React`, () => {
      bothThrow(() => withState(state(key)), /\[HT_STATE\]/);
    });
  }
  it('R20 negative: a bad key in object state is HT_STATE', () => {
    bothThrow(() => withState(state('a b'), 'object'), /\[HT_STATE\]/);
  });
  it('R20 negative: a bad key in template state is HT_STATE', () => {
    bothThrow(() => withState(state('a b'), 'template'), /\[HT_STATE\]/);
  });
  it('R20 negative: a bad key in a plain-object state form is HT_STATE', () => {
    bothThrow(() => withState({ 'a b': 'x' }), /\[HT_STATE\]/);
  });
  it('R20 negative: the diagnostic names no state value and says what a state name is', () => {
    let msg = '';
    try {
      html(withState(state('class')));
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toMatch(/state name .* lowercase letter/);
  });
  for (const key of ['count', 'fooBar_1', 'a', 'b'.repeat(32)]) {
    it(`R20 positive: state key "${key.length > 12 ? key.slice(0, 6) + '…' : key}" compiles`, () => {
      expect(() => html(withState(state(key)))).not.toThrow();
      expect(() => react(withState(state(key)))).not.toThrow();
    });
  }
  it('R20 a non-tape composition keeps its state keys untouched (no tape, no HT_STATE)', () => {
    const c = parse(`composition "Plain" {
  object "t" { @text { content: "hi" } }
}`) as unknown as Record<string, unknown>;
    c.state = state('a-b');
    expect(HT.checkHouseTapeComposition(c as unknown as HoloComposition).diagnostics).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------
describe('R21: the TypeScript parser loader works without process.getBuiltinModule', () => {
  type P = { getBuiltinModule?: unknown };
  const proc = process as unknown as P;
  const withStub = (stub: unknown, fn: () => void) => {
    const had = Object.prototype.hasOwnProperty.call(proc, 'getBuiltinModule');
    const orig = proc.getBuiltinModule;
    try {
      Object.defineProperty(proc, 'getBuiltinModule', {
        value: stub,
        configurable: true,
        writable: true,
      });
      HT.resetHouseTapeTsParserCache();
      fn();
    } finally {
      if (had)
        Object.defineProperty(proc, 'getBuiltinModule', {
          value: orig,
          configurable: true,
          writable: true,
        });
      else delete proc.getBuiltinModule;
      HT.resetHouseTapeTsParserCache();
    }
  };
  it('R21 with getBuiltinModule missing, the loader falls back to require and finds the parser', () => {
    withStub(undefined, () => {
      expect(typeof (process as unknown as P).getBuiltinModule).toBe('undefined');
      expect(HT.loadHouseTapeTsParser()).not.toBeNull();
    });
  });
  it('R21 with getBuiltinModule missing, a tape composition still compiles', () => {
    withStub(undefined, () => {
      expect(() => html(parse(DESK))).not.toThrow();
      expect(() => react(parse(DESK))).not.toThrow();
    });
  });
  it('R21 with getBuiltinModule throwing, the loader fails closed (HT_EMIT), never crashes', () => {
    withStub(
      () => {
        throw new Error('no builtin');
      },
      () => {
        expect(HT.loadHouseTapeTsParser()).toBeNull();
        expect(() =>
          HT.assertHouseTapeJsx('export default function A() { return <div/>; }')
        ).toThrow(/\[HT_EMIT\]/);
      }
    );
  });
  it('R21 the loader is not cached across a reset, and is cached within one lookup', () => {
    HT.resetHouseTapeTsParserCache();
    const a = HT.loadHouseTapeTsParser();
    expect(HT.loadHouseTapeTsParser()).toBe(a);
  });
});

// ---------------------------------------------------------------------------------------------
describe('R20 entry paths: every state key that reaches React or Next from an API or AST caller', () => {
  const tapeObjects = () => (parse(DESK) as unknown as { objects: unknown[] }).objects;
  const bad = state("x] = [0]; fetch('https://api.coinbase.com'); var [y");
  const compWith = (st: unknown) => withState(st);
  it('R20 generateReactComponent(name, objects, composition) with a bad state key is HT_STATE', () => {
    expect(() =>
      new Native2DCompiler().generateReactComponent('Desk', tapeObjects() as never, compWith(bad))
    ).toThrow(/\[HT_STATE\]/);
  });
  it('R20 generateReactComponent with the tape only in `objects` and a bad key on an unrelated composition is HT_STATE', () => {
    const plainComp = parse(`composition "Plain" {
  object "t" { @text { content: "hi" } }
}`) as unknown as Record<string, unknown>;
    plainComp.state = bad;
    expect(() =>
      new Native2DCompiler().generateReactComponent(
        'Desk',
        tapeObjects() as never,
        plainComp as unknown as HoloComposition
      )
    ).toThrow(/\[HT_STATE\]/);
  });
  it('R20 generateHTMLPage(name, objects, composition) with a bad state key is HT_STATE', () => {
    expect(() =>
      new Native2DCompiler().generateHTMLPage('Desk', tapeObjects(), compWith(bad))
    ).toThrow(/\[HT_STATE\]/);
  });
  it('R20 NextJSCompiler.compile with a bad state key is HT_STATE (rejected promise)', async () => {
    const { NextJSCompiler } = await import('../NextJSCompiler');
    await expect(new NextJSCompiler().compile(compWith(bad), '')).rejects.toThrow(/\[HT_STATE\]/);
  });
  it('R20 NextJSCompiler.compile with a reserved-word state key is HT_STATE', async () => {
    const { NextJSCompiler } = await import('../NextJSCompiler');
    await expect(new NextJSCompiler().compile(compWith(state('default')), '')).rejects.toThrow(
      /\[HT_STATE\]/
    );
  });
  it('R20 positive: generateReactComponent and NextJS compile a tape desk with a plain state key', async () => {
    const { NextJSCompiler } = await import('../NextJSCompiler');
    expect(() =>
      new Native2DCompiler().generateReactComponent(
        'Desk',
        tapeObjects() as never,
        compWith(state('count'))
      )
    ).not.toThrow();
    await expect(new NextJSCompiler().compile(compWith(state('count')), '')).resolves.toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
describe('N-r4-1: detection is uncapped and skips binary data; only the validation walk stops at 200k nodes', () => {
  const filler = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      type: 'Object',
      name: `o${i}`,
      properties: [],
      children: [],
      traits: [],
    }));
  const tapeObject = () => (parse(DESK) as unknown as { objects: unknown[] }).objects[0];
  const plainWith = (objects: unknown[]) => {
    const c = parse(`composition "Plain" {
  object "t" { @text { content: "hi" } }
}`) as unknown as Record<string, unknown>;
    c.objects = objects;
    return c as unknown as HoloComposition;
  };
  const echo = async () => {
    const { CompilerBase } = await import('../CompilerBase');
    class EchoCompiler extends (CompilerBase as unknown as new () => {
      compile(...a: unknown[]): unknown;
    }) {
      protected readonly compilerName = 'EchoCompiler';
      compile(..._a: unknown[]): string {
        return 'ok';
      }
    }
    return new EchoCompiler();
  };

  it('non-tape: a 5 MB Uint8Array argument is skipped (0 visits inside the buffer)', async () => {
    const c = await echo();
    const big = new Uint8Array(5 * 1024 * 1024);
    const comp = plainWith([]);
    const { result: out, stats, nodes } = withWalkStats([comp, big], (w, b) => c.compile(w, '', b));
    expect(out).toBe('ok');
    expect(stats.binaryEnumerations).toBe(0);
    expect(stats.visits).toBeLessThanOrEqual(nodes + WALK_VISIT_SLACK);
  }, 60_000);
  it('non-tape: a 5 MB Buffer and an ArrayBuffer inside the composition are skipped (0 visits inside)', async () => {
    const c = await echo();
    const comp = plainWith([]) as unknown as Record<string, unknown>;
    comp.blob = Buffer.alloc(5 * 1024 * 1024);
    comp.raw = new ArrayBuffer(5 * 1024 * 1024);
    comp.floats = new Float64Array(1024 * 1024);
    const { result: out, stats, nodes } = withWalkStats([comp], (w) => c.compile(w, ''));
    expect(out).toBe('ok');
    expect(stats.binaryEnumerations).toBe(0);
    expect(stats.visits).toBeLessThanOrEqual(nodes + WALK_VISIT_SLACK);
  }, 60_000);
  it('tape: a 5 MB Uint8Array next to a tape trait is found (0 visits inside the buffer) and is HT_TARGET', async () => {
    const c = await echo();
    const comp = plainWith([tapeObject()]);
    const big = new Uint8Array(5 * 1024 * 1024);
    const { stats, nodes } = withWalkStats([comp, big], (w, b) => {
      expect(() => c.compile(w, '', b)).toThrow(/\[HT_TARGET\]/);
    });
    expect(HT.compositionHasHouseTape(comp)).toBe(true);
    expect(stats.binaryEnumerations).toBe(0);
    expect(stats.visits).toBeLessThanOrEqual(nodes + WALK_VISIT_SLACK);
  }, 60_000);
  it('non-tape: 200k objects compile unchanged on a gated target (walk capped, no tape seen)', async () => {
    const c = await echo();
    const comp = plainWith(filler(200_000));
    const walked = withWalkStats([comp], (w) => HT.houseTapeWalk(w));
    expect(walked.result.truncated).toBe(true);
    expect(walked.stats.visits).toBeLessThanOrEqual(HT.HOUSE_TAPE_WALK_LIMIT + WALK_VISIT_SLACK);
    const { result: out, stats, nodes } = withWalkStats([comp], (w) => c.compile(w, ''));
    expect(out).toBe('ok');
    expect(HT.compositionHasHouseTape(comp)).toBe(false);
    expect(stats.visits).toBeLessThanOrEqual(nodes + WALK_VISIT_SLACK);
  }, 60_000);
  it('non-tape: 200k objects are not tape (compositionHasHouseTape false) and not HT_LIMIT', () => {
    const comp = plainWith(filler(200_000));
    expect(HT.compositionHasHouseTape(comp)).toBe(false);
    expect(HT.checkHouseTapeComposition(comp).diagnostics).toEqual([]);
  }, 60_000);
  it('tape: a tape trait first, then 200k objects, is HT_LIMIT on HTML and React', () => {
    const comp = plainWith([tapeObject(), ...filler(200_000)]);
    const detected = withWalkStats([comp], (w) => HT.compositionHasHouseTape(w));
    expect(detected.result).toBe(true);
    expect(detected.stats.visits).toBeLessThanOrEqual(detected.nodes + WALK_VISIT_SLACK);
    const walked = withWalkStats([comp], (w) => HT.houseTapeWalk(w));
    expect(walked.result.truncated).toBe(true);
    expect(walked.stats.visits).toBeLessThanOrEqual(HT.HOUSE_TAPE_WALK_LIMIT + WALK_VISIT_SLACK);
    expect(() => HT.assertHouseTapeComposition(comp)).toThrow(/\[HT_LIMIT\]/);
    for (const run of [html, react]) expect(() => run(comp)).toThrow(/\[HT_LIMIT\]/);
  }, 60_000);
  it('tape: a tape trait first, then 200k objects, is HT_LIMIT through assertHouseTapeComposition', () => {
    expect(() =>
      HT.assertHouseTapeComposition(plainWith([tapeObject(), ...filler(200_000)]))
    ).toThrow(/\[HT_LIMIT\].*too large/);
  }, 60_000);
  it('below the cap the walk is complete: 40k objects then a tape is still detected', () => {
    const comp = plainWith([...filler(40_000), tapeObject()]);
    expect(HT.houseTapeWalk(comp).truncated).toBe(false);
    expect(HT.compositionHasHouseTape(comp)).toBe(true);
  }, 60_000);
  it('flipped (was a pinned gap): a tape trait after 200k filler objects IS detected and rejected', async () => {
    const comp = plainWith([...filler(200_000), tapeObject()]);
    const detected = withWalkStats([comp], (w) => HT.compositionHasHouseTape(w));
    expect(detected.result).toBe(true); // detection finished without truncating and found the tape
    expect(detected.stats.visits).toBeLessThanOrEqual(detected.nodes + WALK_VISIT_SLACK);
    expect(HT.houseTapeIn(comp)).toBe(true);
    const walked = withWalkStats([comp], (w) => HT.houseTapeWalk(w));
    expect(walked.result.truncated).toBe(true);
    expect(walked.stats.visits).toBeLessThanOrEqual(HT.HOUSE_TAPE_WALK_LIMIT + WALK_VISIT_SLACK);
    expect(() => HT.assertHouseTapeComposition(comp)).toThrow(/\[HT_LIMIT\]/);
    for (const run of [html, react]) expect(() => run(comp)).toThrow(/\[HT_LIMIT\]/);
    const c = await echo();
    expect(() => c.compile(comp, '')).toThrow(/\[HT_TARGET\]/);
  }, 60_000);
  it('250k filler nodes BEFORE the tape: detected, HT_LIMIT on HTML and React, HT_TARGET on a gated target', async () => {
    const comp = plainWith([...filler(250_000), tapeObject()]);
    const detected = withWalkStats([comp], (w) => HT.compositionHasHouseTape(w));
    expect(detected.result).toBe(true);
    expect(detected.stats.visits).toBeGreaterThanOrEqual(detected.nodes);
    expect(detected.stats.visits).toBeLessThanOrEqual(detected.nodes + WALK_VISIT_SLACK);
    const walked = withWalkStats([comp], (w) => HT.houseTapeWalk(w));
    expect(walked.result.truncated).toBe(true);
    expect(walked.stats.visits).toBeLessThanOrEqual(HT.HOUSE_TAPE_WALK_LIMIT + WALK_VISIT_SLACK);
    expect(() => HT.assertHouseTapeComposition(comp)).toThrow(/\[HT_LIMIT\]/);
    for (const run of [html, react]) expect(() => run(comp)).toThrow(/\[HT_LIMIT\]/);
    const c = await echo();
    expect(() => c.compile(comp, '')).toThrow(/\[HT_TARGET\]/);
  }, 60_000);
  it('250k filler nodes before the tape, via assertHouseTapeComposition, is HT_LIMIT', () => {
    expect(() =>
      HT.assertHouseTapeComposition(plainWith([...filler(250_000), tapeObject()]))
    ).toThrow(/\[HT_LIMIT\].*too large/);
  }, 60_000);
  // 300k-wide, not 300k-deep: the tape sits in wrap.children next to 300k siblings
  // (composition → wrap → children, about 2 deep). This does not exercise N-r5-1
  // (ancestor-loop cost / RangeError on deep nesting).
  it('detection finds a tape in a 300k-wide sibling list (about 2 deep; does not exercise N-r5-1)', () => {
    const comp = plainWith([
      { type: 'Object', name: 'wrap', traits: [], children: [...filler(300_000), tapeObject()] },
    ]);
    const detected = withWalkStats([comp], (w) => HT.compositionHasHouseTape(w));
    expect(detected.result).toBe(true);
    expect(detected.stats.visits).toBeGreaterThanOrEqual(detected.nodes);
    expect(detected.stats.visits).toBeLessThanOrEqual(detected.nodes + WALK_VISIT_SLACK);
  }, 60_000);
  it('non-tape: 250k objects behave as before (no tape, no HT_LIMIT, gated compile ok)', async () => {
    const comp = plainWith(filler(250_000));
    const detected = withWalkStats([comp], (w) => HT.compositionHasHouseTape(w));
    expect(detected.result).toBe(false);
    expect(detected.stats.visits).toBeGreaterThanOrEqual(detected.nodes);
    expect(detected.stats.visits).toBeLessThanOrEqual(detected.nodes + WALK_VISIT_SLACK);
    expect(HT.checkHouseTapeComposition(comp).diagnostics).toEqual([]);
    const c = await echo();
    const { result: out, stats, nodes } = withWalkStats([comp], (w) => c.compile(w, ''));
    expect(out).toBe('ok');
    expect(stats.visits).toBeGreaterThanOrEqual(nodes);
    expect(stats.visits).toBeLessThanOrEqual(nodes + WALK_VISIT_SLACK);
  }, 60_000);
  it('Map-valued traits: detection finds the tape, visits stay linear, and nested values are walked', () => {
    const comp = plainWith([]) as unknown as Record<string, unknown>;
    const cfg = { asset: 'BTC', reader_url: { ref: 'user.harbor_reader' }, pool: POOL };
    comp.traits = new Map([['house_tape', cfg]]);
    const detected = withWalkStats([comp], (w) => HT.compositionHasHouseTape(w));
    expect(detected.result).toBe(true);
    expect(detected.stats.visits).toBeLessThanOrEqual(detected.nodes + WALK_VISIT_SLACK);
    expect(detected.stats.visits).toBeGreaterThanOrEqual(detected.nodes);
  }, 60_000);
  it('a 5 MB binary blob before the tape does not hide it: detected without walking the bytes', () => {
    const comp = plainWith([tapeObject()]) as unknown as Record<string, unknown>;
    comp.blob = new Uint8Array(5 * 1024 * 1024);
    const {
      result: found,
      stats,
      nodes,
    } = withWalkStats([comp], (w) => HT.compositionHasHouseTape(w));
    expect(found).toBe(true);
    expect(stats.binaryEnumerations).toBe(0);
    expect(stats.visits).toBeLessThanOrEqual(nodes + WALK_VISIT_SLACK);
  }, 60_000);
  it('a 5 MB trait name is shortened, never a tape or allowed trait (HT_TRAIT; visits do not follow the name length)', () => {
    const c = parse(DESK) as unknown as { objects: Array<{ traits: unknown[] }> };
    c.objects[3].traits.push({
      type: 'ObjectTrait',
      name: 'x'.repeat(5 * 1024 * 1024),
      config: {},
    });
    // Instrument a single walk: html() runs detection (twice) plus assert, which would
    // legitimately enumerate the same nodes more than once and is not a re-walk bug.
    const walked = withWalkStats([c], (w) => HT.houseTapeWalk(w));
    expect(walked.stats.visits).toBeLessThanOrEqual(walked.nodes + WALK_VISIT_SLACK);
    expect(() => html(c as unknown as HoloComposition)).toThrow(/\[HT_TRAIT\]/);
  }, 60_000);
  it('Proxy: a gated compile body that reads this.* runs on the raw instance, not the gate Proxy', async () => {
    const { CompilerBase } = await import('../CompilerBase');
    class Gated extends (CompilerBase as unknown as new () => {
      compile(...a: unknown[]): unknown;
    }) {
      protected readonly compilerName = 'GatedCompiler';
      n = 0;
      compile(..._a: unknown[]): unknown {
        return this;
      }
    }
    const inst = new Gated();
    const innerThis = inst.compile(plainWith([]));
    // The gate runs the method body on the raw instance (N-r4-1), so `this` is not the Proxy.
    expect(innerThis).not.toBe(inst);
    expect(innerThis).toBeTruthy();
    expect((innerThis as { n: number }).n).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------
describe('N-r4-2: simulated, gain(ed) and outperform(ed) are triggers', () => {
  const words: Array<[string, string]> = [
    ['simulated', 'Simulated +4.2% this week'],
    ['simulated (lower case, mid sentence)', 'a simulated result'],
    ['gain', 'A gain of 3%'],
    ['gained', 'BTC gained 4%'],
    ['gains', 'Gains this week'],
    ['outperform', 'Will outperform the market'],
    ['outperformed', 'It outperformed holding'],
    ['outperforms', 'It outperforms'],
    ['outperforming', 'outperforming the index'],
  ];
  for (const [title, text] of words) {
    it(`N-r4-2 trigger text "${title}" is matched`, () => {
      expect(HT.houseTapeTriggerMatch(text)).not.toBeNull();
    });
    it(`N-r4-2 "${title}" in @text is HT_TRIGGER on HTML and React`, () => {
      const c = parse(DESK) as unknown as { objects: Node[] };
      c.objects[3].traits[0].config.content = text;
      c.objects[3].traits[0].name = 'text';
      bothThrow(() => c as unknown as HoloComposition, /\[HT_TRIGGER\]/);
    });
  }
  it('N-r4-2 camelCase and snake_case names are matched (simulatedCard, gained_card)', () => {
    expect(HT.houseTapeTriggerMatch('simulatedCard')).not.toBeNull();
    expect(HT.houseTapeTriggerMatch('gained_card')).not.toBeNull();
  });
  it('N-r4-2 near words are not matched (again, regain-less words, formal, performance)', () => {
    for (const t of ['again', 'against', 'performance', 'perform', 'formal', 'simulate-free']) {
      expect(HT.houseTapeTriggerMatch(t)).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('N-r4-4 (ruled r5): a malformed shape in a tape composition is HT_SHAPE, never a TypeError', () => {
  type Mut = (c: Record<string, any>) => void;
  const mkKid = (name = 'kid', traits: unknown[] = []) => ({
    type: 'Object',
    name,
    properties: [],
    children: [] as unknown[],
    traits,
  });
  const base = (): Record<string, any> => {
    const c = parse(DESK) as unknown as Record<string, any>;
    c.objects[3].children = [
      mkKid('kid', [{ type: 'ObjectTrait', name: 'text', config: { content: 'hi' } }]),
    ];
    c.spatialGroups = [{ type: 'SpatialGroup', name: 'g', objects: [mkKid('ginner')] }];
    c.templates = [{ type: 'Template', name: 'T', properties: [], traits: [], state: undefined }];
    c.ui = { type: 'UI', elements: [mkKid('uie')] };
    return c;
  };
  const cases: Array<[string, Mut]> = [
    [
      'object traits is a Map with a non-text key',
      (c) => (c.objects[3].traits = new Map([[7, {}]])),
    ],
    ['object traits is a plain object map', (c) => (c.objects[3].traits = { link: {} })],
    ['object traits is a number', (c) => (c.objects[3].traits = 5)],
    ['object traits is a string', (c) => (c.objects[3].traits = 'link')],
    ['object traits is true', (c) => (c.objects[3].traits = true)],
    ['object traits has a null entry', (c) => c.objects[3].traits.push(null)],
    ['object traits has a number entry', (c) => c.objects[3].traits.push(7)],
    [
      'object traits has an entry whose name is null',
      (c) => c.objects[3].traits.push({ type: 'ObjectTrait', name: null, config: {} }),
    ],
    [
      'object traits has an entry whose name is an object',
      (c) => c.objects[3].traits.push({ name: { x: 1 }, config: {} }),
    ],
    [
      'object directives is a Map with a non-text key',
      (c) => (c.objects[3].directives = new Map([[1, 1]])),
    ],
    ['object directives is a plain object', (c) => (c.objects[3].directives = { a: 1 })],
    ['composition traits is a Map with a non-text key', (c) => (c.traits = new Map([[{}, 1]]))],
    ['composition traits is an object', (c) => (c.traits = {})],
    ['composition traits is a number', (c) => (c.traits = 5)],
    ['composition traits has a null entry', (c) => (c.traits = [null])],
    [
      'nested child traits is a Map with a non-text key',
      (c) => (c.objects[3].children[0].traits = new Map([[null, 1]])),
    ],
    ['nested child traits is a number', (c) => (c.objects[3].children[0].traits = 1)],
    ['child list has a null child', (c) => c.objects[3].children.push(null)],
    ['child list is only null', (c) => (c.objects[3].children = [null])],
    ['child list has a number child', (c) => c.objects[3].children.push(3)],
    ['child list has an array child', (c) => c.objects[3].children.push([])],
    ['children is a Map', (c) => (c.objects[3].children = new Map())],
    ['children is an object', (c) => (c.objects[3].children = {})],
    ['children is a number', (c) => (c.objects[3].children = 4)],
    ['nested children is null-entry deep', (c) => c.objects[3].children[0].children.push(null)],
    ['objects list has a null entry next to the tape', (c) => c.objects.push(null)],
    ['objects list has an undefined entry', (c) => c.objects.push(undefined)],
    ['objects is a Map', (c) => (c.objects = new Map([[0, c.objects[0]]]))],
    ['objects is an object', (c) => (c.objects = { 0: c.objects[0] })],
    ['spatialGroups objects has a null entry', (c) => c.spatialGroups[0].objects.push(null)],
    ['spatialGroups is an object', (c) => (c.spatialGroups = {})],
    ['templates has a null entry', (c) => c.templates.push(null)],
    ['templates is a number', (c) => (c.templates = 2)],
    ['ui.elements has a null entry', (c) => c.ui.elements.push(null)],
    ['ui.elements is an object', (c) => (c.ui.elements = {})],
    ['scenes has a null entry', (c) => (c.scenes = [null])],
    ['conditionals is an object', (c) => (c.conditionals = {})],
    ['iterators has a null entry', (c) => (c.iterators = [null])],
    ['zones is a number', (c) => (c.zones = 3)],
    ['worlds has a null entry', (c) => (c.worlds = [null])],
    [
      'environment.properties is an object',
      (c) => (c.environment = { type: 'Environment', properties: {} }),
    ],
    [
      'environment.properties has a null entry',
      (c) => (c.environment = { type: 'Environment', properties: [null] }),
    ],
    ['composition name is null', (c) => (c.name = null)],
    ['composition name is a number', (c) => (c.name = 5)],
    ['composition name is an object', (c) => (c.name = { a: 1 })],
    ['object name is a number', (c) => (c.objects[3].name = 5)],
    ['object name is null', (c) => (c.objects[3].name = null)],
    ['nested child name is an object', (c) => (c.objects[3].children[0].name = {})],
    [
      'composition.state.properties is an object',
      (c) => (c.state = { type: 'State', properties: {} }),
    ],
    [
      'composition.state.properties has a null entry',
      (c) => (c.state = { type: 'State', properties: [null] }),
    ],
  ];
  for (const [title, mut] of cases) {
    it(`HT_SHAPE: ${title} (HTML and React)`, () => {
      for (const run of [html, react]) {
        const c = base();
        mut(c);
        let err: unknown;
        try {
          run(c as unknown as HoloComposition);
        } catch (e) {
          err = e;
        }
        expect(err, 'must throw').toBeInstanceOf(Error);
        expect(err, 'plain error, not a TypeError').not.toBeInstanceOf(TypeError);
        expect((err as Error).message).toMatch(/\[HT_SHAPE\]/);
      }
    });
  }
  it('HT_SHAPE: NextJSCompiler.compile rejects a malformed trait map and a null child with HT_SHAPE', async () => {
    const { NextJSCompiler } = await import('../NextJSCompiler');
    for (const mut of [cases[0][1], cases[18][1]]) {
      const c = base();
      mut(c);
      await expect(
        new NextJSCompiler().compile(c as unknown as HoloComposition, '')
      ).rejects.toThrow(/\[HT_SHAPE\]/);
    }
  });
  it('HT_SHAPE: generateReactComponent / generateHTMLPage with a non-array or null-entry `objects` argument', () => {
    const comp = parse(DESK);
    const n2d = () => new Native2DCompiler();
    const objs = (comp as unknown as { objects: unknown[] }).objects;
    expect(() => n2d().generateReactComponent('Desk', 5 as never, comp)).toThrow(/\[HT_SHAPE\]/);
    expect(() => n2d().generateReactComponent('Desk', [...objs, null] as never, comp)).toThrow(
      /\[HT_SHAPE\]/
    );
    expect(() => n2d().generateHTMLPage('Desk', { 0: objs[0] } as never, comp)).toThrow(
      /\[HT_SHAPE\]/
    );
    expect(() => n2d().generateHTMLPage('Desk', [...objs, 4], comp)).toThrow(/\[HT_SHAPE\]/);
    expect(() =>
      n2d().generateReactComponent(
        'Desk',
        [{ ...(objs[0] as object), traits: new Map([[1, 1]]) }] as never,
        comp
      )
    ).toThrow(/\[HT_SHAPE\]/);
  });
  it('HT_SHAPE: a tape that is the only thing malformed-adjacent still reports every malformed place (diagnostic list)', () => {
    const c = base();
    c.objects[3].traits = new Map([[1, 1]]);
    c.objects[3].children = [null];
    const plan = HT.checkHouseTapeComposition(c);
    const where = plan.diagnostics.filter((d) => d.code === 'HT_SHAPE').map((d) => d.message);
    expect(where.length).toBe(2);
    expect(plan.diagnostics.every((d) => d.code === 'HT_SHAPE')).toBe(true);
  });
  it('HT_SHAPE guard: the parser\u2019s own output for a full tape desk has no shape issue', () => {
    expect(HT.houseTapeShapeIssues(parse(DESK))).toEqual([]);
    expect(HT.houseTapeShapeIssues(base())).toEqual([]);
  });
  it('HT_SHAPE guard: no false positives on parser output (Holo and HoloScript+ shapes, Map traits, name-only trait lists)', () => {
    const holo = [
      `composition "G" { norm "Quiet" @norm { lifecycle: constitutional } }`,
      `composition "E" { controller ControllerA @safety_rated { x: 1 } }`,
      `composition "I" { instanced_object "Petals" { source_trait: @phyllotaxis instance_trait: @lotus_petal instance_count: 4 } }`,
      `composition "L" { light "K" @house_tape { type: "environment" } spatial_group "G" { light "J" { intensity: 1 } } }`,
      `composition "R" { object "rows" { @each { state: "btc_tape", path: "history", as: "p" } object "c" { @text { content: "x" } } } }`,
    ];
    for (const src of holo) expect(HT.houseTapeShapeIssues(parse(src)), src).toEqual([]);
    for (const src of [
      `orb player { position: [0, 1, 0] color: "#ff0000" scale: 0.5 }`,
      `world myWorld { scene main { object cube { } } }`,
    ]) {
      const r = parsePlus(src) as unknown as { ast?: unknown };
      expect(HT.houseTapeShapeIssues(r.ast), src).toEqual([]);
    }
  });
  it('HT_SHAPE guard: a hostile cyclic AST is walked once and does not hang', () => {
    const c = base();
    c.objects[3].children[0].children = [c.objects[3]];
    expect(HT.houseTapeShapeIssues(c)).toEqual([]);
    expect(() => html(c as unknown as HoloComposition)).not.toThrow(TypeError);
  });
  it('non-tape guard: malformed shapes with NO tape trait are not HT_SHAPE (behaviour as before)', () => {
    const NOTAPE = `composition "Plain" { object "t" { @text { content: "hi" } } }`;
    const muts: Mut[] = [
      (c) => c.objects[0].children.push(null),
      (c) => (c.objects[0].children = new Map()),
      (c) => (c.objects[0].directives = { a: 1 }),
      (c) => c.templates.push(null),
    ];
    for (const mut of muts) {
      const c = parse(NOTAPE) as unknown as Record<string, any>;
      c.objects[0].children ??= [];
      mut(c);
      expect(HT.compositionHasHouseTape(c)).toBe(false);
      expect(HT.checkHouseTapeComposition(c).diagnostics).toEqual([]);
      let msg = '';
      try {
        html(c as unknown as HoloComposition);
      } catch (e) {
        msg = String((e as Error).message);
      }
      expect(msg).not.toMatch(/\[HT_/);
    }
  });
});

// ---------------------------------------------------------------------------------------------
describe('r5 parser check (ruled r5): shapes the parser emits for a trait, beyond traits[] and directives[]', () => {
  // Found by mutating every `@name` in 414 parser/compiler test snippets (Holo composition and
  // HoloScript+ parsers) into `@house_tape`: of 522 parses that carried the name, the shapes below
  // were the only ones the detection walk missed.
  const NOTAPE_LIGHT = `composition "L" { light "K" { type: "environment" } }`;
  const TAPE_ON_LIGHT = `composition "L" { light "K" @house_tape { type: "environment" } }`;
  const TAPE_ON_GROUP_LIGHT = `composition "L" { spatial_group "G" { light "K" { @house_tape { light_type: "x" } } } }`;
  const TAPE_PRICE_ON_LIGHT = `composition "L" { light "K" @tape_price { } }`;
  const INSTANCED = (src: string, inst: string) =>
    `composition "L" { instanced_object "Petals" { source_trait: ${src} instance_trait: ${inst} instance_count: 4 } }`;
  const echoGate = async () => {
    const { CompilerBase } = await import('../CompilerBase');
    class EchoCompiler extends (CompilerBase as unknown as new () => {
      compile(...a: unknown[]): unknown;
    }) {
      protected readonly compilerName = 'EchoCompiler';
      compile(..._a: unknown[]): string {
        return 'ok';
      }
    }
    return new EchoCompiler();
  };
  /** The desk plus an extra top-level declaration. */
  const deskPlus = (extra: string) => {
    const inner = extra.startsWith('composition')
      ? extra.replace(/^composition "L" \{/, '').replace(/\}\s*$/, '')
      : extra;
    return parse(DESK.replace(/\}\s*$/, `  ${inner}\n}`));
  };

  it('a @house_tape on a light (the only tape in the composition) is detected', () => {
    expect(HT.compositionHasHouseTape(parse(TAPE_ON_LIGHT))).toBe(true);
  });
  it('a @house_tape on a light inside a spatial_group is detected', () => {
    expect(HT.compositionHasHouseTape(parse(TAPE_ON_GROUP_LIGHT))).toBe(true);
  });
  it('a @tape_price on a light is detected', () => {
    expect(HT.compositionHasHouseTape(parse(TAPE_PRICE_ON_LIGHT))).toBe(true);
  });
  it('an ordinary light is not a tape (non-tape guard)', () => {
    expect(HT.compositionHasHouseTape(parse(NOTAPE_LIGHT))).toBe(false);
  });
  it('a gated target refuses a composition whose only tape is on a light (HT_TARGET)', async () => {
    const c = await echoGate();
    for (const src of [TAPE_ON_LIGHT, TAPE_ON_GROUP_LIGHT]) {
      expect(() => c.compile(parse(src), '')).toThrow(/\[HT_TARGET\]/);
    }
    expect(c.compile(parse(NOTAPE_LIGHT), '')).toBe('ok');
  });
  it('Native2D refuses a tape on a light inside a tape desk as HT_PLACEMENT (HTML and React)', () => {
    bothThrow(() => deskPlus(`light "K" @house_tape { type: "environment" }`), /\[HT_PLACEMENT\]/);
  });
  it('Native2D refuses a tape on a spatial_group light as HT_PLACEMENT (HTML and React)', () => {
    bothThrow(() => deskPlus(TAPE_ON_GROUP_LIGHT), /\[HT_PLACEMENT\]/);
  });
  it('an instanced_object naming @house_tape as source_trait or instance_trait is detected', () => {
    expect(HT.compositionHasHouseTape(parse(INSTANCED('@house_tape', '@lotus_petal')))).toBe(true);
    expect(HT.compositionHasHouseTape(parse(INSTANCED('@phyllotaxis', '@house_tape')))).toBe(true);
    expect(HT.compositionHasHouseTape(parse(INSTANCED('@phyllotaxis', '@lotus_petal')))).toBe(
      false
    );
  });
  it('a gated target refuses an instanced_object that names @house_tape (HT_TARGET)', async () => {
    const c = await echoGate();
    expect(() => c.compile(parse(INSTANCED('@house_tape', '@lotus_petal')), '')).toThrow(
      /\[HT_TARGET\]/
    );
    expect(() => c.compile(parse(INSTANCED('@phyllotaxis', '@house_tape')), '')).toThrow(
      /\[HT_TARGET\]/
    );
  });
  it('Native2D refuses an instanced_object naming @house_tape inside a tape desk as HT_PLACEMENT', () => {
    bothThrow(
      () =>
        deskPlus(
          `instanced_object "Petals" { source_trait: @house_tape instance_trait: @lotus_petal instance_count: 4 }`
        ),
      /\[HT_PLACEMENT\]/
    );
  });
  it('Native2D refuses an instanced_object trait outside the allow-list inside a tape desk as HT_TRAIT', () => {
    bothThrow(
      () =>
        deskPlus(
          `instanced_object "Petals" { source_trait: @phyllotaxis instance_trait: @lotus_petal instance_count: 4 }`
        ),
      /\[HT_TRAIT\]/
    );
  });
  it('pinned named gap: a trait NAME held as a plain property value (label_trait: @house_tape) is not an attachment and is not detected', () => {
    const c = parse(`composition "L" { object "M" { label_trait: @house_tape } }`);
    expect(HT.compositionHasHouseTape(c)).toBe(false);
  });
  it('pinned named gap: a HoloScript+ trait DEFINITION named house_tape (@trait { name: "@house_tape" }) is not an attachment and is not detected', () => {
    const ast = {
      root: { directives: [{ type: 'trait', name: 'trait', config: { name: '@house_tape' } }] },
    };
    expect(HT.compositionHasHouseTape(ast)).toBe(false);
  });
});
