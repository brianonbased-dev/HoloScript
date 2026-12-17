/**
 * BTC/ETH amendment proof (2026-12-17 clerk conditions, docs/house-tape-clerk-conditions-2026-12-17.md; not Lawyer's six).
 * SYNTHETIC-FIXTURE: invented test data below — not a reader row, not spot,
 * not a contract's settlement, no performance claim. Constants come from the
 * floor design alone (round prices, fixed test time, invented pool ids,
 * minimal 3-pool floors); only the reader v0.3 shape and closed
 * chain/wrapper/quote classes are preserved. Earlier branch history still
 * carries the earlier rows disclosed in the PR body; this file does not.
 * Host payload is unauthenticated; no endpoint/fetch/default/demo data ships.
 * HoloScript fetches nothing; the host reads only the reader address it supplies.
 */
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import * as HT from '../HouseTapeTrait';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m = HT as any;
// SYNTHETIC-FIXTURE builder: the only route for house-tape payloads in this
// file (guard test below). Prices are round design constants around the
// computed value; TWAP is 99% of it; ages/divergence are fixed round numbers.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const syntheticRow = (asset: string, price: number, components: any[]) => ({
  type: 'second', t: 1_900_000_000, asset, computed_price: price,
  computed_src: 'wmean', twap_15m: price * 0.99, twap_age_s: 30, components,
  crosscheck: null, crosscheck_source: 'second-pool-divergence',
  breaker: { state: 'ok', divergence_bp: 10 }, version: '0.3',
});
const pool = (id: string, chain: string, wrapper: string, quote: string, price: number) => ({
  pool: `${chain}:${wrapper}/${quote}@0x${id}`, chain, wrapper, quote,
  price, twap: price - (price >= 10000 ? 500 : 20), corrected: false,
});
const ETH = syntheticRow('ETH', 2000, [
  pool('000000a1', 'ethereum', 'WETH', 'USDC', 1999),
  pool('000000a2', 'ethereum', 'WETH', 'USDT', 2000),
  pool('000000a3', 'base', 'WETH', 'USDC', 2001),
]);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BTC: any = syntheticRow('BTC', 50000, [
  pool('000000b1', 'ethereum', 'WBTC', 'USDC', 49900),
  pool('000000b2', 'ethereum', 'cbBTC', 'USDT', 50000),
  pool('000000b3', 'base', 'cbBTC', 'USDC', 50100),
]);
const NOW = ETH.t + 1;
const URL_ = 'http://127.0.0.1:8080/health';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const clone = (x: any) => JSON.parse(JSON.stringify(x));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const show = (p: any, o: any = {}) =>
  m.houseTapeDisplayBlock(p, { asset: 'ETH', field: 'reader_value', readerUrl: URL_, nowS: NOW, ...o });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const bad = (b: any, state: string) => {
  assert.equal(b.state, state, b.text);
  assert.match(b.text, /^UNKNOWN/);
  assert.ok(b.reading.reason && b.reading.recovery);
  // Clerk condition 6: every stop gives a reason and a recovery step, in the
  // text a person sees — not only on the reading object (Claude F5, cure5).
  assert.ok(b.reading.recovery.trim().length >= 10, b.text);
  assert.ok(b.text.includes(b.reading.reason), b.text);
  assert.ok(b.text.includes(b.reading.recovery), b.text);
  assert.equal(b.reading.reader_value, null);
  assert.equal(b.reading.twap_15m, null);
};

describe('house tape BTC/ETH display consumer', () => {
  it('clean synthetic ETH and BTC rows, WETH label, age and computed_src, no pool median claim', () => {
    const e = show(clone(ETH)); assert.equal(e.state, 'fresh', e.text);
    assert.match(e.text, /WETH pool price \(from your reader, unverified\), ungraded; not spot, not a contract's settlement/);
    assert.match(e.text, /age 1s/); assert.match(e.text, /wmean/); assert.doesNotMatch(e.text, /pool median/);
    const b = show(clone(BTC), { asset: 'BTC' }); assert.equal(b.state, 'fresh', b.text);
    assert.match(b.text, /wrapped-BTC/);
    assert.equal(show(clone(ETH), { field: 'twap_15m' }).state, 'fresh');
  });
  it('stale sample and breaker', () => {
    bad(show(clone(ETH), { nowS: NOW + 31 }), 'stale');
    const p=clone(ETH); p.breaker.state='stale'; bad(show(p), 'stale');
    const q=clone(ETH); q.twap_age_s=1000; bad(show(q,{field:'twap_15m'}),'stale');
  });
  it('invalid values, TWAP, clock, URL, floor, size', () => {
    for (const v of [0,-1,NaN,'2001',null]) { const p=clone(ETH); p.computed_price=v; bad(show(p),'invalid'); }
    for (const v of [0,-1,NaN,'x',null]) { const p=clone(ETH); p.twap_15m=v; bad(show(p,{field:'twap_15m'}),'invalid'); }
    bad(show(clone(ETH),{nowS:ETH.t-1}),'invalid');
    bad(show(clone(ETH),{readerUrl:'not a url'}),'invalid');
    const p=clone(ETH); p.components=p.components.slice(0,2); bad(show(p),'invalid');
    const q=clone(ETH); q.components[1].quote='USDC'; bad(show(q),'invalid');
    const z=clone(ETH); z.pad='x'.repeat(70000); bad(show(z),'invalid');
  });
  it('mismatched asset both ways, version, pool', () => {
    bad(show(clone(BTC)),'mismatched'); bad(show(clone(ETH),{asset:'BTC'}),'mismatched');
    const p=clone(ETH); p.version='0.2'; bad(show(p),'mismatched');
    bad(show(clone(ETH),{poolId:'ethereum:0x0000000000000000000000000000000000000001'}),'mismatched');
  });
  it('breaker tripped and single set', () => {
    for (const s of ['tripped','single_set']) { const p=clone(ETH); p.breaker.state=s; bad(show(p),'breaker'); }
  });
  it('missing ETH beside fresh BTC does not cross-wire', () => {
    const h={version:'0.3',assets:{BTC:{computed:50000,twap_15m:49500,breaker:{state:'ok',divergence_bp:10},pools:3,age_s:1}}};
    bad(show(h),'missing'); assert.equal(show(h,{asset:'BTC'}).state,'fresh');
    bad(show(h,{asset:'BTC',field:'twap_15m'}),'missing');
  });
  it('four venues in URL and payload', () => {
    for (const v of ['kalshi','coinbase','deribit','okx']) {
      bad(show(clone(ETH),{readerUrl:`https://api.${v}.com/x`}),'mismatched');
      const p=clone(ETH); p.source=v; bad(show(p),'mismatched');
    }
  });
  it('no last-value reuse and HTML injection escaped', () => {
    assert.equal(show(clone(ETH)).state,'fresh');
    const p=clone(ETH); p.breaker.state='tripped'; const b=show(p); bad(b,'breaker');
    assert.doesNotMatch(b.text,/2000/);
    const q=clone(ETH); q.version='<script>alert(1)</script>'; const c=show(q);
    assert.doesNotMatch(c.html,/<script>/); assert.match(c.html,/&lt;script&gt;|mismatched/);
  });
  it('compile plants: unknown asset, crossed component, handler/expression', () => {
    const pool='ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const comp=(asset:string,extra:any[]=[],cfg:any={})=>({name:'Desk',objects:[
      {name:'eth_tape',traits:[{name:'house_tape',config:{asset,reader_url:{ref:'user.reader'},source:'bridge',pool}}]},
      {name:'readout',traits:[{name:'tape_price',config:{tape:'eth_tape',field:'reader_value',...cfg}}]},
      ...extra]});
    assert.deepEqual(m.checkHouseTapeComposition(comp('ETH')).diagnostics,[]);
    assert.ok(m.checkHouseTapeComposition(comp('SOL')).diagnostics.length);
    assert.ok(m.checkHouseTapeComposition(comp('ETH',[],{asset:'BTC'})).diagnostics.length);
    assert.ok(m.checkHouseTapeComposition(comp('ETH',[{name:'x',traits:[{name:'text',config:{content:'{eth_tape.reader_value}'}}]}])).diagnostics.length);
    assert.ok(m.checkHouseTapeComposition(comp('ETH',[{name:'x',traits:[{name:'button',config:{onClick:'go()'}}]}])).diagnostics.length);
    assert.equal(m.checkHouseTapeComposition({name:'Plain',objects:[]}).active,false);
  });
  it('performance stays UNKNOWN with verbatim legend', () => {
    const b=m.houseTapePerformanceBlock({tape:'eth_tape'},'ETH');
    assert.equal(b.figure,'UNKNOWN'); assert.equal(b.legend,m.HYPOTHETICAL_PERFORMANCE_LEGEND_17CFR441);
    assert.match(b.context,/WETH/);
  });
  // Problem Finder cure plants (2026-12-17): RED on dc383505, green cured.
  it('duplicate tape name is a diagnostic, mixed or same asset', () => {
    const pool='ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
    const tape=(name:string,asset:string)=>({name,traits:[{name:'house_tape',config:{asset,reader_url:{ref:'user.reader'},source:'bridge',pool}}]});
    const readout={name:'readout',traits:[{name:'tape_price',config:{tape:'tape',field:'reader_value'}}]};
    for (const assets of [['BTC','ETH'],['ETH','ETH']]) {
      const plan=m.checkHouseTapeComposition({name:'Desk',objects:[tape('tape',assets[0]),tape('tape',assets[1]),readout]});
      assert.ok(plan.diagnostics.some((d:{code:string})=>d.code==='HT_DUPLICATE'), JSON.stringify(plan.diagnostics));
    }
    const clean=m.checkHouseTapeComposition({name:'Desk',objects:[tape('btc_tape','BTC'),tape('eth_tape','ETH'),
      {name:'r1',traits:[{name:'tape_price',config:{tape:'eth_tape',field:'reader_value'}}]}]});
    assert.deepEqual(clean.diagnostics,[]);
  });
  it('breaker ok requires a finite divergence at or under 75bp', () => {
    for (const v of [500,75.001,null,NaN,-1,'10']) { const p=clone(ETH); p.breaker.divergence_bp=v; bad(show(p),'breaker'); }
    const p=clone(ETH); p.breaker.divergence_bp=75; assert.equal(show(p).state,'fresh');
    const h={version:'0.3',assets:{ETH:{computed:2000,twap_15m:1980,breaker:{state:'ok',divergence_bp:500},pools:3,age_s:1}}};
    bad(show(h),'breaker');
  });
  it('floor counts distinct well-shaped pools in closed chain/quote sets', () => {
    const dup=clone(ETH); dup.components=[clone(dup.components[0]),clone(dup.components[0]),{...clone(dup.components[0]),quote:'USDT'}];
    bad(show(dup),'invalid');
    const fake=clone(ETH); fake.components.forEach((x:{quote:string},i:number)=>x.quote=['AAA','BBB','AAA'][i]); bad(show(fake),'invalid');
    for (const k of ['pool','chain','wrapper','quote']) { const p=clone(ETH); delete p.components[0][k]; bad(show(p),'invalid'); }
    const chain=clone(ETH); chain.components[0].chain='solana'; bad(show(chain),'invalid');
    const neg=clone(ETH); neg.components[0].price=-5; bad(show(neg),'invalid');
    const btcFake=clone(BTC); btcFake.components[0].quote='AAA'; bad(show(btcFake,{asset:'BTC'}),'invalid');
    assert.equal(show(clone(ETH)).state,'fresh'); assert.equal(show(clone(BTC),{asset:'BTC'}).state,'fresh');
  });
  it('venue labels in source-like fields match as substrings', () => {
    for (const k of ['source','label','crosscheck_source','service','endpoint','provider','origin','venue','exchange']) {
      const p=clone(ETH); p[k]='KalshiExchange'; bad(show(p),'mismatched');
    }
    const p=clone(ETH); p.provider='coinbase'; bad(show(p),'mismatched');
    const q=clone(ETH); q.origin='xOKXy'; bad(show(q),'mismatched');
    // Unlabelled data stays the named spoof bound: labels, not provenance.
    assert.equal(show(clone(ETH)).state,'fresh');
  });
  it('unknown runtime asset never prints an undefined label', () => {
    const b=show(clone(ETH),{asset:'SOL'}); bad(b,'invalid');
    assert.doesNotMatch(b.text,/undefined/);
  });
  // Problem Finder cure2 plants (2026-12-17): RED on 315ee014, green cured.
  it('pool floor counts a hex-case duplicate once', () => {
    const dup=clone(ETH);
    const d=clone(dup.components[0]); d.pool='ethereum:WETH/USDC@0x000000A1';
    dup.components=[clone(dup.components[0]),d,clone(dup.components[1])];
    bad(show(dup),'invalid');
    // Uppercase hex on a genuinely distinct pool is still lawful.
    const ok=clone(ETH); ok.components[0].pool='ethereum:WETH/USDC@0x000000A1';
    assert.equal(show(ok).state,'fresh');
  });
  it('a tape named constructor keeps its asset; prototype names never leak in', () => {
    const pool='ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
    const tape=(name:string,asset:string)=>({name,traits:[{name:'house_tape',config:{asset,reader_url:{ref:'user.reader'},source:'bridge',pool}}]});
    const readout=(t:string)=>({name:'readout',traits:[{name:'tape_price',config:{tape:t,field:'reader_value'}}]});
    const plan=m.checkHouseTapeComposition({name:'Desk',objects:[tape('constructor','ETH'),readout('constructor')]});
    assert.deepEqual(plan.diagnostics,[]);
    assert.ok(Object.prototype.hasOwnProperty.call(plan.tapeAssets,'constructor'));
    assert.equal(plan.tapeAssets.constructor,'ETH');
    const perf={name:'perf',traits:[{name:'tape_performance',config:{tape:'constructor',spoken:true}}]};
    const voice=m.checkHouseTapeComposition({name:'Desk',objects:[tape('constructor','ETH'),perf]},{surface:'voice'});
    assert.deepEqual(voice.diagnostics,[]);
    assert.equal(voice.spokenLegends.length,1);
    assert.match(voice.spokenLegends[0].text,/WETH pool price/);
    assert.doesNotMatch(voice.spokenLegends[0].text,/unknown tape asset/);
    // No such tape: the prototype must not answer for it.
    const none=m.checkHouseTapeComposition({name:'Desk',objects:[tape('tape','ETH'),readout('constructor')]});
    assert.ok(none.diagnostics.some((d:{code:string})=>d.code==='HT_VALUE'));
    // Other prototype-family names fail the tape-name rule, never silently register.
    for (const name of ['toString','__proto__','hasOwnProperty','valueOf']) {
      const q=m.checkHouseTapeComposition({name:'Desk',objects:[tape(name,'ETH'),readout(name)]});
      assert.ok(q.diagnostics.some((d:{code:string})=>d.code==='HT_NAME'), name);
    }
  });
  // Lane R20 cure (2026-12-17): RED on 0ad2ca53, green cured. The objects argument is a
  // second view of the composition; a separately-copied identical node is one declaration.
  it('a copied view of the same tape is one tape; any differing field is HT_DUPLICATE', () => {
    const pool='ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tape=(name:string,asset:string,cfg:any={})=>({name,traits:[{name:'house_tape',config:{asset,reader_url:{ref:'user.reader'},source:'bridge',pool,...cfg}}]});
    const readout={name:'readout',traits:[{name:'tape_price',config:{tape:'tape',field:'reader_value'}}]};
    const comp={name:'Desk',objects:[tape('tape','ETH'),readout]};
    const copy=JSON.parse(JSON.stringify(comp.objects));
    assert.deepEqual(m.checkHouseTapeComposition(comp,{objects:copy}).diagnostics,[]);
    // Source position is not meaning.
    const moved=JSON.parse(JSON.stringify(comp.objects));
    moved[0].loc={start:{line:99,column:1},end:{line:99,column:9}};
    assert.deepEqual(m.checkHouseTapeComposition(comp,{objects:moved}).diagnostics,[]);
    const dup=(p:{diagnostics:Array<{code:string}>})=>p.diagnostics.some(d=>d.code==='HT_DUPLICATE');
    // Same name/asset, different reader or pool; different asset; extra field: all duplicates.
    assert.ok(dup(m.checkHouseTapeComposition(comp,{objects:[tape('tape','ETH',{reader_url:{ref:'user.other'}})]})));
    assert.ok(dup(m.checkHouseTapeComposition(comp,{objects:[tape('tape','ETH',{pool:'ethereum:0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640'})]})));
    assert.ok(dup(m.checkHouseTapeComposition(comp,{objects:[tape('tape','BTC')]})));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const extra:any=tape('tape','ETH'); extra.extra=1;
    assert.ok(dup(m.checkHouseTapeComposition(comp,{objects:[extra]})));
    // Duplicates within either view are never de-duped: two copies vs one, identical pair.
    assert.ok(dup(m.checkHouseTapeComposition(comp,{objects:[tape('tape','ETH'),tape('tape','ETH')]})));
    assert.ok(dup(m.checkHouseTapeComposition({name:'Desk',objects:[tape('tape','ETH'),tape('tape','ETH'),readout]})));
  });
  // Cure4 (2026-12-17, PF cure3 fault): RED on 33cf49b4 — the canonical form was uncapped
  // recursion building an expanded string, run even for an empty view. Bounded, iterative
  // and identity-memoised now; over budget is never a copy, so it fails closed.
  it('deep or shared ASTs never crash or hang the copied-view check', () => {
    const pool='ethereum:0x1F98431c8aD98523631AE4a59f267346ea31F984';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const tape=(meta:any)=>({name:'tape',meta,traits:[{name:'house_tape',config:{asset:'ETH',reader_url:{ref:'user.reader'},source:'bridge',pool}}]});
    const readout={name:'readout',traits:[{name:'tape_price',config:{tape:'tape',field:'reader_value'}}]};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const deep=(n:number)=>{let x:any={v:1};for(let i=0;i<n;i++)x={x};return x;};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const dag=(n:number,leaf='leaf')=>{let x:any={v:leaf};for(let i=0;i<n;i++)x={a:x,b:x};return x;};
    const dup=(p:{diagnostics:Array<{code:string}>})=>p.diagnostics.some(d=>d.code==='HT_DUPLICATE');
    const deepComp={name:'Desk',objects:[tape(deep(20000)),readout]};
    // Empty and identity views do no canonical work; a copy over the depth budget fails closed.
    assert.deepEqual(m.checkHouseTapeComposition(deepComp,{objects:[]}).diagnostics,[]);
    assert.deepEqual(m.checkHouseTapeComposition(deepComp,{objects:deepComp.objects}).diagnostics,[]);
    assert.ok(dup(m.checkHouseTapeComposition(deepComp,{objects:[tape(deep(20000))]})));
    // Within budget a deep copy is still one tape.
    assert.deepEqual(m.checkHouseTapeComposition({name:'Desk',objects:[tape(deep(500)),readout]},{objects:[tape(deep(500))]}).diagnostics,[]);
    // A shared-subobject DAG costs its unique nodes, and a differing leaf is never merged.
    const dagComp={name:'Desk',objects:[tape(dag(24)),readout]};
    assert.deepEqual(m.checkHouseTapeComposition(dagComp,{objects:[tape(dag(24))]}).diagnostics,[]);
    assert.ok(dup(m.checkHouseTapeComposition(dagComp,{objects:[tape(dag(24,'other'))]})));
  });

  // Cure5 (2026-12-17, Claude cross-family F5): deleting the recovery (or the
  // reason) from the UNKNOWN text left this suite green at d53afa45. Every
  // UNKNOWN class the clerk conditions name, both assets, must show both.
  it('every UNKNOWN class shows its reason and what to fix, BTC and ETH', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [asset, row, other] of [['ETH', ETH, BTC], ['BTC', BTC, ETH]] as any[]) {
      const at = (p: unknown, o: object = {}) => show(p, { asset, ...o });
      assert.equal(at(clone(row)).state, 'fresh');
      bad(at(clone(row), { nowS: NOW + 31 }), 'stale');
      const tw = clone(row); tw.twap_age_s = 1000;
      bad(at(tw, { field: 'twap_15m' }), 'stale');
      const inv = clone(row); inv.computed_price = 0; bad(at(inv), 'invalid');
      const fl = clone(row); fl.components = fl.components.slice(0, 2); bad(at(fl), 'invalid');
      bad(at(clone(row), { nowS: row.t - 1 }), 'invalid');
      bad(at(clone(other)), 'mismatched');
      const ver = clone(row); ver.version = '0.2'; bad(at(ver), 'mismatched');
      const ven = clone(row); ven.source = 'kalshi'; bad(at(ven), 'mismatched');
      const tr = clone(row); tr.breaker.state = 'tripped'; bad(at(tr), 'breaker');
      const ok500 = clone(row); ok500.breaker.divergence_bp = 500; bad(at(ok500), 'breaker');
      bad(at(null), 'missing');
      bad(at({ version: '0.3', assets: {} }), 'missing');
      const nd = clone(row); nd.breaker.state = 'no_data'; bad(at(nd), 'missing');
    }
  });

  // Cure8 no-repeat guard (2026-12-17, Lawyer clerk memo), as a contract:
  // recursively scan test/fixture homes under packages/ (plus top-level
  // test/example homes when present), every text extension, and any
  // house-tape-named file under packages/; normalize key construction
  // (quotes, concatenation, template and escape forms) and count the
  // distinctive payload-shape keys exactly per inventoried file, so a
  // shape-only payload and a later appended payload both fail, one marker
  // never covers a later payload, and a new home defaults to zero until
  // reviewed and inventoried. Provenance is a normalized word-window over
  // house-tape-relevant files, not a phrase dictionary. Named build rules:
  // node_modules, dist, build, generated, coverage and .generated. files
  // are skipped; a same-stem .js beside a .ts is scanned against that
  // sibling's inventory, never skipped. Bounds fail closed, never silently:
  // 30,000 in-scope files, 4 MiB each, 256 MiB total. The one production
  // exemption is inventoried below by exact path. Limit, plainly: a scanner
  // catches declarations, routes and shapes, not numeric provenance — an
  // in-place numeric edit, encoded/base64 data, a key built from runtime
  // values, symlinks, and skipped build trees are beyond it; review checks
  // construction. No earlier values or value-derived fingerprints embedded.
  it('house-tape fixtures are declared synthetic; real provenance language is refused', () => {
    // Keys and marker words assembled so the guard does not trip itself.
    const KEYS = ['ecirp_detupmoc', 'm51_pawt', 'crs_detupmoc', 's_ega_pawt',
                  'pb_ecnegrevid'].map(s => [...s].reverse().join(''));
    const KEY = KEYS[0];
    const W = (s: string) => new Set(s.split('|').map(x => x.replace(/ /g, '')));
    const ADJ = W('re al|ac tual|li ve|pro duction|pr od|gen uine|aut hentic');
    const SRC = W('snap shot|snap shots|cap tured|cop ied|tak en|pul led|fet ched|exp orted|exp ort|dum ped');
    const GIVE = W('pro vided|sup plied');
    const TGT = W('rea der|ro w|ro ws|pay load|pay loads|sec ond|sec onds');
    const canon = (s: string) => s
      .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/['"`+$\\{}\s]/g, '');
    const words = (s: string) => s.replace(/'s\b/g, '')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const provenance = (s: string) => {
      const t = words(s), near = (i: number, a: number, b: number, set: Set<string>) =>
        t.slice(Math.max(0, i + a), i + b + 1).some(x => set.has(x));
      const CODE = new Set(['new', 'set', 'map', 'const', 'let', 'var', 'function',
        'return', 'expect', 'assert', 'import', 'class', 'if', 'for']);
      const adj = (i: number) => [1, 2, 3, 4].some(j =>
        !t.slice(i + 1, i + j).some(x => CODE.has(x)) &&
        (TGT.has(t[i + j]) || (t[i + j] === 'tape' &&
          near(i + j, 1, 2, new Set(['data', 'row', 'rows', 'payload', 'payloads'])))));
      return t.some((w, i) =>
        (ADJ.has(w) && adj(i)) ||
        (SRC.has(w) && near(i, -4, 4, TGT)) ||
        (GIVE.has(w) && (near(i, -4, 4, new Set(['systems'])) ||
          near(i, -2, -1, new Set(['reader'])) ||
          (!['host', 'user'].includes(t[i - 1]) && near(i, 1, 3, new Set(['reader']))))) ||
        (w === 'from' && (t[i + 1] === 'reader' || (t[i + 1] === 'the' && t[i + 2] === 'reader'))));
    };
    const check = (src: string, expected = [0, 0, 0, 0, 0], relevant = true) => {
      const faults: string[] = [], c = canon(src);
      const counts = KEYS.map(k => c.split(k).length - 1);
      if (relevant && provenance(src)) faults.push('real-provenance');
      if (counts.some((n, i) => n !== expected[i])) faults.push('payload-inventory');
      if (counts[0] > 0 && !/SYNTHETIC-FIXTURE/.test(src)) faults.push('undeclared-payload');
      return faults;
    };
    // Plants RED first (marker words starred so this file stays clean).
    const one = [1, 0, 0, 0, 0];
    assert.deepEqual(check(`const x = { ${KEY}: 1 };`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`// SYNTHETIC-FIXTURE\nconst a={${KEY}:1};const b={${KEY}:2};`, one),
      ['payload-inventory']); // marker does not cover a later payload
    assert.deepEqual(check(`// SYNTHETIC-FIXTURE\nconst x = { ${KEY}: 1 };`, one), []);
    for (const p of [`['${KEY.slice(0, 8)}'+'${KEY.slice(8)}']`,
                     `${KEY.slice(0, 8)}\\u005f${KEY.slice(9)}`,
                     '[`' + KEY.slice(0, 9) + "${'" + KEY.slice(9) + "'}`]",
                     `{ ${KEYS[1]}: 1, components: [], breaker: {} }`])
      assert.ok(check(`const p = ${p};`).length, p);
    for (const p of ['re*al BTC rea*der row', 'pro*duction BTC row', 'li*ve BTC payload',
                     "rea*der's re*al row", 'pro*vided by the Systems desk', 'rea*der snap*shot',
                     'pr*od rea*der', 're*alReaderRow', 'gen*uine rea*der row',
                     'aut*hentic rea*der payload', 'pro*duction row', 're*al_rea*der',
                     'li*ve-rea*der row', 'ac*tual rea*der payload', 'cap*tured from the rea*der',
                     're*al  rea*der', 'Systems pro*vided', 'pro*vided by Systems',
                     'rea*der pro*vided', 'ac*tual pro*duction row cop*ied from rea*der',
                     'li*ve_payload', 'pro*duction_row', 'cop*ied from the rea*der',
                     'rea*der_sup*plied', 'exp*orted from rea*der', 'li*ve rea*der second',
                     'snap*shot of the rea*der', 'Systems-sup*plied', 'aut*hentic BTC tape data',
                     'exp*ort of rea*der rows', 'from the rea*der', 're*al on-chain rea*der row',
                     'ac*tual v0.3 BTC row'])
      assert.ok(check('// ' + p.replace(/\*/g, '')).length, p);
    for (const p of ['the host reads only the reader address it supplies',
                     'user-supplied reader URL only, no default',
                     "the user's own reader/node; point it at your reader address",
                     'prove the gate on a real tape composition',
                     'wrapped-BTC or WETH pool data from your reader address',
                     'SYNTHETIC-FIXTURE: invented test data, not a reader row'])
      assert.deepEqual(check('// ' + p), [], p);
    // Exact inventory: [price, twap, source, age, divergence] key counts.
    const inventory: Record<string, number[]> = {
      'packages/core/src/traits/__tests__/HouseTapeEthAmendment.test.ts': [3, 10, 2, 3, 6],
      'packages/core/src/traits/__tests__/HouseTapeTrait.test.ts': [1, 6, 1, 3, 9],
      'packages/core/src/compiler/__tests__/HouseTapeBypass.test.ts': [1, 2, 1, 1, 2],
      'packages/core/src/compiler/__tests__/HouseTapeR3.test.ts': [1, 3, 1, 1, 1],
      'packages/core/src/compiler/__tests__/HouseTapeCompiler.test.ts': [0, 6, 0, 0, 0],
    };
    const exempt = new Set(['packages/core/src/traits/HouseTapeTrait.ts']);
    const root = resolve(import.meta.dirname, '../../../../..');
    const SKIP = new Set(['node_modules', 'dist', 'build', 'generated', 'coverage', '.git']);
    const HOME = new Set(['__tests__', '__fixtures__', '__snapshots__', '__mocks__', 'tests',
      'test', 'fixtures', 'fixture', 'testdata', 'test-data', 'snapshots', 'mocks', 'e2e', 'examples']);
    const TEXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|jsonc|ya?ml|txt|md|csv|holo|hs|hsplus|html|xml|toml)$/i;
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (SKIP.has(e.name)) continue;
        const abs = resolve(dir, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.isFile()) {
          const rel = relative(root, abs).split(/[\\/]/).join('/');
          const seg = rel.split('/');
          if (TEXT.test(e.name) && !/\.generated\./i.test(e.name) &&
              (seg.some(x => HOME.has(x) || /fixture/i.test(x)) ||
               /\.(test|spec)\./i.test(e.name) ||
               (rel.startsWith('packages/') && /house[-_]?tape/i.test(e.name))))
            files.push(rel);
        }
      }
    };
    for (const d of ['packages', 'tests', 'test', 'e2e', 'examples', 'fixtures'])
      if (existsSync(resolve(root, d))) walk(resolve(root, d));
    assert.ok(files.length <= 30000, `in-scope file bound: ${files.length}`);
    let total = 0;
    for (const rel of files.sort()) {
      const size = statSync(resolve(root, rel)).size;
      total += size;
      assert.ok(size <= 4 * 1024 * 1024, `file size bound: ${rel}`);
      const sibling = rel.replace(/\.(js|mjs|cjs)$/, '.ts').replace(/\.jsx$/, '.tsx');
      const base = sibling !== rel && existsSync(resolve(root, sibling)) ? sibling : rel;
      if (exempt.has(base)) continue;
      const src = readFileSync(resolve(root, rel), 'utf8');
      const relevant = /house[-_]?tape/i.test(rel) || /house_tape|HouseTape/.test(src) ||
        KEYS.some(k => canon(src).includes(k));
      assert.deepEqual(check(src, inventory[base] ?? [0, 0, 0, 0, 0], relevant), [], rel);
    }
    assert.ok(total <= 256 * 1024 * 1024, `total size bound: ${total}`);
  });
});
