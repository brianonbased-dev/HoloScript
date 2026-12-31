/**
 * BTC/ETH amendment proof (2026-12-17 clerk conditions, docs/house-tape-clerk-conditions-2026-12-17.md; not Lawyer's six).
 * SYNTHETIC-FIXTURE: invented test data below — not a reader row, not spot,
 * not a contract's settlement, no performance claim. Constants come from the
 * floor design alone (round prices, fixed test time, minimal 3-pool
 * floors); only the reader v0.5 shape and closed chain/wrapper/quote
 * classes are preserved. The row builder's pool ids are invented; two pool
 * strings in the compile plants below are public chain ids, not invented
 * and not reader values — the Uniswap V3 factory address, and one public
 * Uniswap V3 pool address in the duplicate-identity plant. Every row value
 * (prices, twaps, ages, divergence) is invented. Earlier branch history
 * still carries the earlier rows disclosed in the PR body; this file
 * does not.
 * Host payload is unauthenticated; no endpoint/fetch/default/demo data ships.
 * HoloScript fetches nothing; the host reads only the reader address it supplies.
 */
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { createHash } from 'node:crypto';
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
  breaker: { state: 'ok', divergence_bp: 10 }, version: '0.5',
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
    const h={version:'0.5',assets:{BTC:{computed:50000,twap_15m:49500,breaker:{state:'ok',divergence_bp:10},pools:3,age_s:1}}};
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
    const h={version:'0.5',assets:{ETH:{computed:2000,twap_15m:1980,breaker:{state:'ok',divergence_bp:500},pools:3,age_s:1}}};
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
      bad(at({ version: '0.5', assets: {} }), 'missing');
      const nd = clone(row); nd.breaker.state = 'no_data'; bad(at(nd), 'missing');
    }
  });

  // Cure11 (2026-12-17, Claude round-2 faults at d53afa45, reproduced at
  // cure10): pool identity is chain + address, and source-like keys match
  // by pattern. Synthetic plants only, from the builder above.
  it('one pool address relabelled never fills the floor; two chains stay distinct', () => {
    const b = clone(BTC); b.components = [
      pool('000000aa', 'ethereum', 'WBTC', 'USDC', 49900),
      pool('000000aa', 'ethereum', 'cbBTC', 'USDC', 50000),
      pool('000000aa', 'ethereum', 'WBTC', 'USDT', 50100)];
    bad(show(b, { asset: 'BTC' }), 'invalid');
    const e = clone(ETH); e.components = [
      pool('000000a1', 'ethereum', 'WETH', 'USDC', 1999),
      pool('000000a1', 'ethereum', 'WETH', 'USDT', 2000),
      pool('000000a3', 'base', 'WETH', 'USDC', 2001)];
    bad(show(e), 'invalid');
    const h = clone(BTC); h.components = [
      pool('000000aa', 'ethereum', 'WBTC', 'USDC', 49900),
      pool('000000AA', 'ethereum', 'cbBTC', 'USDT', 50000),
      pool('000000b3', 'base', 'cbBTC', 'USDC', 50100)];
    bad(show(h, { asset: 'BTC' }), 'invalid'); // relabel plus hex case
    const d = clone(ETH); d.components.push(pool('000000a1', 'ethereum', 'WETH', 'USDT', 2000));
    bad(show(d), 'invalid'); // a duplicate beside three distinct still stops
    const ok = clone(ETH); ok.components = [
      pool('000000a1', 'ethereum', 'WETH', 'USDC', 1999),
      pool('000000a1', 'base', 'WETH', 'USDT', 2000),
      pool('000000a2', 'ethereum', 'WETH', 'USDC', 2001)];
    assert.equal(show(ok).state, 'fresh'); // same address, two chains
    for (const id of ['ethereum:WETH/USDC', 'ethereum:WETH/USDC@0x0000a1',
                      'base:WETH/USDC@0x000000a1', 'ethereum:WETH/USDC@0x000000zz']) {
      const p = clone(ETH); p.components[0].pool = id; bad(show(p), 'invalid');
    }
  });
  it('venue names in source-like keys by pattern, nested and respelled, stop', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['data_source', 'Coinbase'], ['price_source', 'coinbase'],
      ['sources', ['coinbase']], ['source', 'Coin Base'], ['source', 'coin-base'],
      ['source', 'Ｃｏｉｎｂａｓｅ'], ['source', 'kal\u200bshi'], ['vendor', 'okx'],
      ['provider_name', 'kalshi'], ['upstream', { name: 'kalshi' }],
      ['origin_label', 'deribit'], ['source', { name: 'coinbase' }],
      ['sources', [{ x: 'coinbase' }]], ['DATA-SOURCE', 'coinbase'],
      ['priceSource', 'coinbase'], ['exchange_name', 'kalshi'], ['feed_service', 'deribit'],
      ['src', 'coinbase'], ['source', 'deri-bit'], ['source', 'O K X'],
      ['source', 'look x']] as any[]) {
      const p = clone(ETH); p[k] = v; bad(show(p), 'mismatched');
    }
    const n = clone(ETH); n.meta = { upstream: { detail: { name: 'coinbase' } } };
    bad(show(n), 'mismatched');
    const c = clone(ETH); c.components[0].data_source = 'kalshi'; bad(show(c), 'mismatched');
  });
  it('venue labels fragmented under source-like keys, and wider source-like keys, stop', () => {
    // Cure12 (PF cure11): a label split into fragments under one object's
    // source-like keys counts like the plain label — the string leaves
    // under those keys are read joined in key order — and ordinary
    // source-like keys outside the cure11 stems carry the check too:
    // supplier and from forms, sourc/servic/provid gerunds, and the
    // judged-in attribution, channel and platform stems.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const mut of [
      (p: any) => { p.source = ['coin', 'base']; },
      (p: any) => { p.source = { first: 'coin', second: 'base' }; },
      (p: any) => { p.source = 'coin'; p.vendor = 'base'; },
      (p: any) => { p.source = { a: { x: 'coin' }, b: 'base' }; },
      (p: any) => { p.source = ['Coin', 'Base']; },
      (p: any) => { p.sources = ['kal', 'shi']; },
      (p: any) => { p.sources = [['coin'], ['base']]; },
      (p: any) => { p.components[0].source = ['deri', 'bit']; },
    ]) { const p = clone(ETH); mut(p); bad(show(p), 'mismatched'); }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['supplier', 'coinbase'], ['suppliers', 'kalshi'],
      ['supplied_by', 'coinbase'], ['data_from', 'coinbase'], ['derived_from', 'coinbase'],
      ['dataFrom', 'kalshi'], ['price_from', 'okx'], ['sourcing', 'coinbase'],
      ['servicing', 'deribit'], ['attribution', 'coinbase'], ['channel', 'coinbase'],
      ['platform', 'kalshi']] as any[]) {
      const p = clone(ETH); p[k] = v; bad(show(p), 'mismatched');
    }
    // Clean fragments and clean wider keys stay fresh; false stops go
    // only to UNKNOWN.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const mut of [
      (p: any) => { p.source = ['your', 'reader']; },
      (p: any) => { p.source = { first: 'your', second: 'reader' }; },
      (p: any) => { p.source = 'your'; p.vendor = 'reader'; },
      (p: any) => { p.sources = ['on-chain', 'pools']; },
    ]) { const p = clone(ETH); mut(p); assert.equal(show(p).state, 'fresh'); }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['supplier', 'house'], ['data_from', 'your reader'],
      ['derived_from', 'on-chain pools'], ['sourcing', 'house pools'],
      ['servicing', 'self-hosted'], ['attribution', 'house reader'],
      ['channel', 'house'], ['platform', 'house']] as any[]) {
      const p = clone(ETH); p[k] = v; assert.equal(show(p).state, 'fresh', k);
    }
    // Clean house/host controls stay fresh; false stops go only to UNKNOWN.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['data_source', 'your reader'], ['provider', 'host'],
      ['sources', ['on-chain pools']], ['vendor', 'house'], ['upstream', 'your own node'],
      ['label', 'WETH pool price'], ['service', 'self-hosted']] as any[]) {
      const p = clone(ETH); p[k] = v; assert.equal(show(p).state, 'fresh', k);
    }
  });

  it('the provenance key itself carries the source check', () => {
    // Cure13 (PF cure12 observation, judged IN by Estate): the word the
    // proven stem names is the most ordinary label of all for where a
    // payload says its numbers came from, but provid is not prov, so a
    // plain venue value under that key read fresh at cure12. The stem
    // joins the pattern — stem-based like sourc and provid throughout —
    // compounds and fragments under the key stop too, and clean house
    // values under it stay fresh; false stops go only to UNKNOWN.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['provenance', 'coinbase'], ['provenance', 'kalshi'],
      ['provenance', 'deribit'], ['provenance', 'okx'],
      ['data_provenance', 'coinbase'], ['provenance', 'Coin Base']] as any[]) {
      const p = clone(ETH); p[k] = v; bad(show(p), 'mismatched');
    }
    const f = clone(ETH); f.provenance = ['coin', 'base']; bad(show(f), 'mismatched');
    const c = clone(ETH); c.components[0].provenance = 'okx'; bad(show(c), 'mismatched');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['provenance', 'house reader'], ['provenance', 'your own reader'],
      ['data_provenance', 'on-chain pools'], ['provenance', 'reader v0.3 second row']] as any[]) {
      const p = clone(ETH); p[k] = v; assert.equal(show(p).state, 'fresh', k);
    }
  });

  it('venue names under ordinary address, market and settlement keys stop', () => {
    // Cure14 (Claude round 3, Fault A): only source-like keys carried
    // the venue check, so a barred venue named under the ordinary keys
    // an honest host writes the same facts in — address/URL, market,
    // settlement/grading — read fresh at cure13. The cure reads every
    // string leaf for a venue name, whatever its key, and reads the
    // leaves of one field's value together, so fragments inside one
    // field's value under an ordinary key stop too. Clean house/host
    // values under the same keys stay fresh; false stops go only to
    // UNKNOWN.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['url', 'https://api.coinbase.com/v2'],
      ['api_url', 'https://api.kalshi.com/trade-api/v2'],
      ['base_url', 'https://www.deribit.com/api/v2'], ['price_url', 'okx'],
      ['rpc', 'https://rpc.coinbase.com'], ['host', 'api.kalshi.com'],
      ['ws', 'wss://ws-feed.deribit.com/ws/api/v2'],
      ['market', 'COINBASE:ETHUSD'], ['ticker', 'kalshi'],
      ['symbol', 'OKX:BTCUSDT'], ['pair', 'deribit'],
      ['settlement', 'kalshi'], ['settled_by', 'coinbase'],
      ['graded_by', 'deribit'], ['oracle', 'okx'], ['index', 'coinbase'],
      ['benchmark', 'kalshi']] as any[]) {
      const p = clone(ETH); p[k] = v; bad(show(p), 'mismatched');
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const mut of [
      (p: any) => { p.url = ['coin', 'base']; },
      (p: any) => { p.market = { a: 'deri', b: 'bit' }; },
      (p: any) => { p.components[0].url = 'coinbase'; },
      (p: any) => { p.meta = { link: { url: 'okx' } }; },
    ]) { const p = clone(ETH); mut(p); bad(show(p), 'mismatched'); }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const [k, v] of [['url', 'http://127.0.0.1:8080/health'],
      ['api_url', 'http://localhost:9100/tape'], ['host', '127.0.0.1'],
      ['rpc', 'http://127.0.0.1:8545'], ['ws', 'ws://127.0.0.1:8080/feed'],
      ['market', 'WETH/USDC'], ['ticker', 'ETH-USD'], ['symbol', 'WETH'],
      ['pair', 'WETH/USDC'], ['settlement', 'house reader'],
      ['settled_by', 'your own reader'], ['graded_by', 'house'],
      ['oracle', 'house reader'], ['index', 'house'],
      ['benchmark', 'house pools']] as any[]) {
      const p = clone(ETH); p[k] = v; assert.equal(show(p).state, 'fresh', k);
    }
  });

  it('a present depth is floored: positive finite or the read stops', () => {
    // Cure14 (Claude round 3, Fault B; clerk condition 7): the field is
    // floored if present, but at cure13 a component depth of 0, -5 or
    // "x" — or one at the top — read fresh. Reader v0.5 carries no
    // depth field; the floor stands for any payload that carries one,
    // and an absent depth keeps the behaviour it always had (every
    // other group in this file reads without one and stays fresh).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const mut of [
      (p: any) => { p.components[0].depth = 0; },
      (p: any) => { p.components[1].depth = -5; },
      (p: any) => { p.components[2].depth = 'x'; },
      (p: any) => { p.components[0].depth = null; },
      (p: any) => { for (const c of p.components) c.depth = 0; },
      (p: any) => { p.depth = 0; },
      (p: any) => { p.depth = -5; },
      (p: any) => { p.depth = 'x'; },
    ]) { const p = clone(ETH); mut(p); bad(show(p), 'invalid'); }
    const q = clone(ETH); for (const c of q.components) c.depth = 250000.5;
    assert.equal(show(q).state, 'fresh');
    const r = clone(ETH); r.depth = 100; assert.equal(show(r).state, 'fresh');
  });

  // Cure15 (2026-12-17, Joseph ruling A on Claude round 4): the seven
  // lines round 4 named as carried but unproven by this suite. Each pin
  // below is written against the one line it names and was proven red
  // with that line removed or neutered in a scratch copy of the trait,
  // green with the trait restored byte-identical (cure15 report). Since
  // cure14 every string leaf is read for a venue name whatever its key,
  // so the key pattern still gates exactly one thing: the fragment join
  // across sibling keys of one object. The stem pins therefore split a
  // label across two sibling keys, neither fragment stopping alone.
  it('cure15 pin: a label split across a proven-stem key and a sibling key stops', () => {
    const f = clone(ETH); f.provenance = 'coin'; f.vendor = 'base'; bad(show(f), 'mismatched');
    const n = clone(ETH); n.components[0].provenance = 'coin'; n.components[0].vendor = 'base';
    bad(show(n), 'mismatched');
    const c = clone(ETH); c.provenance = 'coin'; c.vendor = 'house';
    assert.equal(show(c).state, 'fresh');
    const d = clone(ETH); d.provenance = 'house'; d.vendor = 'reader';
    assert.equal(show(d).state, 'fresh');
    // Cure16 second spelling (round 5, fault 3): narrowing the stem
    // to the one pinned spelling (proven -> provenance) read this
    // fresh; the stem's claimed compounds are pinned with it.
    const s = clone(ETH); s.proven_by = 'coin'; s.vendor = 'base'; bad(show(s), 'mismatched');
    const t = clone(ETH); t.proven_by = 'coin'; t.vendor = 'house';
    assert.equal(show(t).state, 'fresh');
  });
  it('cure15 pin: a label split across a suppl-stem key and a sibling key stops', () => {
    const f = clone(ETH); f.supplier = 'coin'; f.vendor = 'base'; bad(show(f), 'mismatched');
    const c = clone(ETH); c.supplier = 'coin'; c.vendor = 'house';
    assert.equal(show(c).state, 'fresh');
    const d = clone(ETH); d.supplier = 'your'; d.vendor = 'reader';
    assert.equal(show(d).state, 'fresh');
    // Cure16 second spelling (round 5, fault 3): suppl -> supplier
    // read this fresh.
    const s = clone(ETH); s.supplied_by = 'coin'; s.vendor = 'base'; bad(show(s), 'mismatched');
    const t = clone(ETH); t.supplied_by = 'coin'; t.vendor = 'house';
    assert.equal(show(t).state, 'fresh');
  });
  it('cure15 pin: a label split across a from-stem key and a sibling key stops', () => {
    const f = clone(ETH); f.data_from = 'coin'; f.vendor = 'base'; bad(show(f), 'mismatched');
    const c = clone(ETH); c.data_from = 'coin'; c.vendor = 'house';
    assert.equal(show(c).state, 'fresh');
    const d = clone(ETH); d.data_from = 'your'; d.vendor = 'reader';
    assert.equal(show(d).state, 'fresh');
    // Cure16 second spellings (round 5, fault 3): from -> datafrom
    // read both of these fresh.
    const s = clone(ETH); s.derived_from = 'coin'; s.vendor = 'base'; bad(show(s), 'mismatched');
    const t = clone(ETH); t.price_from = 'kal'; t.vendor = 'shi'; bad(show(t), 'mismatched');
    const u = clone(ETH); u.derived_from = 'coin'; u.vendor = 'house';
    assert.equal(show(u).state, 'fresh');
  });
  it('cure15 pin: a label split across an attribution-stem key and a sibling key stops', () => {
    const f = clone(ETH); f.attribution = 'coin'; f.vendor = 'base'; bad(show(f), 'mismatched');
    const c = clone(ETH); c.attribution = 'house'; c.vendor = 'reader';
    assert.equal(show(c).state, 'fresh');
    // Cure16 second spelling (round 5, fault 3): anchoring the stem
    // to the exact word read this compound fresh.
    const s = clone(ETH); s.attribution_model = 'coin'; s.vendor = 'base'; bad(show(s), 'mismatched');
    const t = clone(ETH); t.attribution_model = 'coin'; t.vendor = 'house';
    assert.equal(show(t).state, 'fresh');
  });
  it('cure15 pin: a label split across a channel-stem key and a sibling key stops', () => {
    const f = clone(ETH); f.channel = 'deri'; f.vendor = 'bit'; bad(show(f), 'mismatched');
    const c = clone(ETH); c.channel = 'house'; c.vendor = 'reader';
    assert.equal(show(c).state, 'fresh');
    // Cure16 second spelling (round 5, fault 3): anchoring the stem
    // to the exact word read this compound fresh.
    const s = clone(ETH); s.data_channel = 'deri'; s.vendor = 'bit'; bad(show(s), 'mismatched');
    const t = clone(ETH); t.data_channel = 'house'; t.vendor = 'reader';
    assert.equal(show(t).state, 'fresh');
  });
  it('cure15 pin: a label split across a platform-stem key and a sibling key stops', () => {
    const f = clone(ETH); f.platform = 'kal'; f.vendor = 'shi'; bad(show(f), 'mismatched');
    const c = clone(ETH); c.platform = 'house'; c.vendor = 'reader';
    assert.equal(show(c).state, 'fresh');
    // Cure16 second spelling (round 5, fault 3): anchoring the stem
    // to the exact word read this plural fresh.
    const s = clone(ETH); s.platforms = 'kal'; s.vendor = 'shi'; bad(show(s), 'mismatched');
    const t = clone(ETH); t.platforms = 'house'; t.vendor = 'reader';
    assert.equal(show(t).state, 'fresh');
  });
  it('cure15 pin: a present depth of Infinity stops (the finite half of the floor)', () => {
    const p = clone(ETH); p.components[0].depth = Infinity; bad(show(p), 'invalid');
    const q = clone(ETH); q.depth = Infinity; bad(show(q), 'invalid');
    const r = clone(ETH); r.depth = 1e308; assert.equal(show(r).state, 'fresh');
  });
  it('cure15 pin: a present depth holding a numeric string stops (the number-type half)', () => {
    const p = clone(ETH); p.depth = '250000'; bad(show(p), 'invalid');
    const q = clone(ETH); q.components[1].depth = '42'; bad(show(q), 'invalid');
  });
  it('cure15 pin: the depth stop carries its own code, reason and recovery line', () => {
    const p = clone(ETH); p.components[0].depth = 0;
    const b = show(p);
    assert.equal(b.state, 'invalid');
    assert.equal(b.reading.reasonCode, 'depth');
    assert.equal(b.reading.reason, 'a present depth is not a positive finite number');
    assert.equal(b.reading.recovery,
      'Check your reader is running, fresh, and supplying the declared v0.5 shape.');
    assert.equal(b.reading.reader_value, null);
  });
  it('cure16 pin: a present depth inside the breaker stops (the breaker placement)', () => {
    // Round 5 (fault 2): the floor's reach into the breaker was
    // claimed at cure14 but unpinned — gating the floor to the top
    // and the components (walk depth d === 0 || d === 2, the old
    // comment's shape) read this fresh. The breaker object is walked
    // like any other object in the payload. No string case here: a
    // string depth beside the breaker's own 'ok' state stops as a
    // venue label through the per-field leaf join (ok + x) before
    // the floor is reached — the named false-stop shape, not the
    // floor — so this pin uses numeric and null cases only.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const v of [0, -5, NaN, null] as any[]) {
      const p = clone(ETH); p.breaker.depth = v; bad(show(p), 'invalid');
    }
    const p = clone(ETH); p.breaker.depth = 0;
    assert.equal(show(p).reading.reasonCode, 'depth');
    const c = clone(ETH); c.breaker.depth = 250000;
    assert.equal(show(c).state, 'fresh');
  });
  it('cure16 pin: a present depth inside a nested object stops (the nested placement)', () => {
    // Round 5 (fault 2): gating the floor to walk depth d <= 2 (top,
    // breaker and components) read these fresh — each placement sits
    // in an object the walk reaches at d >= 3, inside a component or
    // down an ordinary field chain.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const mut of [
      (p: any) => { p.components[0].extra = { depth: 0 }; },
      (p: any) => { p.components[2].extra = { depth: 'x' }; },
      (p: any) => { p.meta = { link: { inner: { depth: -5 } } }; },
    ]) { const p = clone(ETH); mut(p); bad(show(p), 'invalid'); }
    const c = clone(ETH); c.components[0].extra = { depth: 100 };
    assert.equal(show(c).state, 'fresh');
    const d = clone(ETH); d.meta = { link: { inner: { depth: 250000.5 } } };
    assert.equal(show(d).state, 'fresh');
  });
  it('cure15 pin: one field past the per-field collect budget stops the read', () => {
    // The bounded collect gives one field's value 512 nodes of budget;
    // a wider single field fails closed in the walk, beside the total
    // node and size bounds, which this shape stays under.
    const wide = (n: number) => Object.fromEntries(
      Array.from({ length: n }, (_, i) => ['k' + i, 'x']));
    const p = clone(ETH); p.notes = wide(600);
    const b = show(p);
    assert.equal(b.state, 'invalid');
    assert.equal(b.reading.reasonCode, 'payload_bounds');
    const c = clone(ETH); c.notes = wide(100); assert.equal(show(c).state, 'fresh');
  });

  // Cure11 no-repeat guard (2026-12-17, Lawyer clerk memo), as a contract:
  // walk the repo root once and scan every text file — apps, benchmarks,
  // services, docs, scripts, research and .claude are NOT skipped, because
  // each is an ordinary home data could repeat through. Snapshot files,
  // Python, .mts/.cts and extensionless files are text too. Named skips
  // only: node_modules, dist, build, generated, coverage, .git, .generated.
  // files, and the named binary extensions below. A NUL byte never skips a
  // text file. Key construction is normalized in two views (comments kept,
  // so a payload in a comment counts; comments dropped, so a comment
  // between concatenation operands cannot hide one): NFKC, percent, HTML
  // entity (named references fold as a class, decoded and
  // stripped together to a fixpoint — the cure21 paragraph
  // below)
  // and unicode/hex/octal escapes decoded, camelCase split,
  // lowercased, concatenation glue tokens and format placeholders dropped,
  // hyphens read as underscores, all other punctuation and whitespace
  // dropped — and each view is also counted separator-collapsed (underscores
  // dropped with the other punctuation, against the collapsed keys), so
  // parenthesized, join/concat/append, separator joins where the separator
  // is an argument, placeholders-first formats, SQL, PHP, Python, Rust, Go,
  // Java and C# literal constructions, case and separator data headers and
  // entity/URL-encoded keys count like the plain key. The collapsed view can
  // join fragments across statements and prose; that false-positive risk is
  // part of the checkout gate below, not hidden. The distinctive
  // payload-shape keys are counted exactly per inventoried file, zero
  // elsewhere, inventory by exact path only: no sibling extension inherits
  // a row (the named trait .js row is the one sibling listed), so a
  // same-stem .js/.mjs/.cjs copy, shape-only, appended and new-home
  // payloads fail and one marker never covers a later payload. Production
  // and docs get no broad carve-out: the trait is inventoried by exact path
  // and exact counts, the clerk-conditions doc is zero like any other file.
  // Provenance is a normalized word-window on relevant files only —
  // relevant means mechanically a house-tape name, a house tape mention
  // in any spelling, or a shape key — so an ordinary historical document
  // elsewhere is not provenance language. At cure15 (Joseph ruling A on
  // Claude round 4) the mention trigger widens from the two exact
  // spellings to house[\s_-]*tape case-insensitive — space, hyphen,
  // underscore, run together, any case: the spellings a new home for a
  // payload would actually use. The widened trigger was re-checked for
  // false alarms on the tree path list and the lane closure contents
  // before landing here; the full-checkout check stays the named gate
  // it already was. At cure16 (Joseph ruling A on Claude round 5,
  // question Q2) the mention test is lifted out of the walk into the
  // named mention() below and folded onto the guard's own canon
  // views: a file mentions the tape when an underscore-free canon
  // view contains the two words joined, so every separator the canon
  // already collapses counts like the plain joined spelling — dot,
  // slash, the Unicode hyphen and minus forms, zero-width and soft
  // hyphen, and the decoded spellings (percent, entity and escape
  // forms of a space, fullwidth letters, markdown emphasis, an en
  // dash) join the space, hyphen, underscore, run-together and case
  // forms the cure15 widening caught. At cure17 (Problem Finder's
  // cure16 fault) the entity spelling in that sentence is made a
  // class rather than a table: the cure16 header closed the
  // residual set at the two shapes named below while named HTML
  // entities outside the guard's small ENT table still slipped
  // the fold in the same disguise as the advertised nbsp catch —
  // house&Tab;tape, house&NewLine;tape and their kin spelled a
  // third word between the fragments. The decoder now folds the
  // entity FORM: any named reference (a letter, then letters or
  // digits, between & and ;) or numeric reference sitting
  // between the fragments collapses to the separator, so the
  // class is caught, not its current members. At cure18 (Claude
  // round 6, faults 1 and 2; Joseph ruling A on F1) the clean-up
  // behind the views is completed, and this list is re-derived
  // by probing, not carried: flat() decodes to a bounded
  // fixpoint (eight passes), strips markup tags, and runs NFKC
  // once more. Fault 1 was this list's truth: two missed classes
  // were not on it. Composition order — a layer an earlier
  // decode pass handles, revealed by a later one, was never
  // decoded again, beyond the one shielded case named here: an
  // escaped ampersand in front of a reference
  // (house\u0026nbsp;tape, the shape a Go JSON encoder writes
  // for the nbsp spelling), a reference revealing a percent
  // form (house&#37;20tape, house&percnt;20tape), a triple
  // percent (house\u002520tape). And markup — tag letters broke
  // the join, so <em>house</em> tape and house<wbr>tape slipped
  // while their markdown twins were caught. The fixpoint
  // decodes every layer in whatever order the layers reveal
  // each other, so the shielded reference named at cure17 is
  // retired with the class, and the second NFKC retires the
  // styled-letter case Problem Finder observed (&#65352;ouse
  // tape) beside it. Fault 2 was a pin gap, not a catch: no
  // spelling needed either comment view alone, so reading one
  // view only left the suite green; the pin now carries a
  // heading and line-comment spelling (kept view only) and a
  // block-comment split (dropped view only), and each
  // single-view edit (mutants i2, i3) turns this test red.
  // At cure19 (Problem Finder's cure18 verdict: FAULTS
  // narrow, two bound gaps, no claimed catch failing) both
  // gaps close. The entity class rule cure18 stated was one
  // member short: the decoder reads four introducers — %,
  // &, \ and # — and the name for # was not in the table, so
  // a numeric reference shielded by spelling its # as a
  // reference folded the name to the separator and the
  // reference it shielded was never formed; num joins the
  // table on the same rule, each of the four
  // introducer-denoting names pinned. And the clean-up's
  // order was a gap of its own: cure18 decoded to a fixpoint
  // and stripped markup once after, so a reference split by
  // a vocabulary tag was joined by the strip after decoding
  // had finished and never decoded; decode, strip and NFKC
  // now iterate together to one bounded fixpoint (eight
  // joint iterations), the percent arithmetic re-measured
  // under it unchanged — sixteen nested layers caught,
  // seventeen not. The same audit's observation is named as
  // a bound in the list below: the pair inside a vocabulary
  // tag's attribute is dropped with the tag.
  // At cure20 (Problem Finder's cure19 verdict: FAULTS
  // narrow, one bound gap, no claimed catch failing) the
  // introducer class stops being extended and starts being
  // derived. Cure19 stated it complete at four — %, &, \
  // and # — the second straight round a member was missing
  // from a class stated complete: the decoder's own
  // \u{...} form reads its brace delimiters structurally,
  // and their names were not in the table, so
  // house\u&lcub;20}tape and house\u{20&rcub;tape passed,
  // the first of them end-to-end through the whole guard.
  // The class is now stated as the derivation itself, at
  // the ENT table below: exactly the punctuation characters
  // decode() reads structurally — the introducers %, & and
  // \, the numeric marker #, the terminator ;, and the
  // brace delimiters { and } — each denoted by a named
  // reference, each in the table, each pinned. The form
  // letters and digit positions in the same grammar were
  // stated there to have no denoting name; that sentence
  // did not survive cure21, next.
  // At cure21 (Problem Finder's cure20 verdict: FAULTS
  // narrow, one bound fault in the guard, no claimed catch
  // failing) the derivation is carried from characters to
  // names. Cure20's class was complete over the decoder's
  // special CHARACTERS, but the fold keys on NAMES, and
  // denoting names outside the table existed on both
  // flanks: the braces have alias names (&lbrace; and
  // &rbrace; denote the very { and } the class claimed
  // covered), and styled names denote the form letters and
  // digit positions the cure20 text said had no denoting
  // name (&xopf; in the &#x and \x positions, &uopf;,
  // &Uopf;, &aopf;/&bopf;/&fopf; as hex digits, &sup3; as
  // a decimal digit — each denotes a styled variant whose
  // NFKC fold is exactly the position's character). Both
  // shapes were proven missed on extracted code and end to
  // end. The cure does not hand-add the names: the fold
  // map is DERIVED from the closed universe — the WHATWG
  // HTML named-reference table (entities.json from
  // html.spec.whatwg.org, pinned by SHA-256 at the tables
  // below) — by one rule: a semicolon-terminated name in
  // the table folds to a character exactly when the NFKC
  // fold of its denotation is a single character in the
  // decoder's structural-or-position set (the seven
  // punctuation characters of cure20's derivation; the
  // form letters x, X, u and U as the grammar reads them
  // — the &#x form is case-insensitive, the \x form
  // lowercase-only; the hex letters a-f and A-F; the
  // decimal digits). Alias names and styled variants fall
  // out of the rule mechanically, and the derivation's
  // complement is equally mechanical: a name in neither
  // table has, under the pinned table, no denotation the
  // decoder can use. The tables below state the source,
  // the hash, the derived counts and the map digest; the
  // derivation script in the cure record re-derives the
  // map from the pinned table and checks the checked-in
  // tables against it. Two of the names Problem Finder
  // planted are disposed of, not folded: &OpenCurlyBracket;
  // and &CloseCurlyBracket; are not names in the pinned
  // table — nor in the W3C XML entity definitions or
  // their master database, both checked for this cure —
  // so they denote nothing to the modelled pipeline (the
  // table carries the OpenCurlyQuote pair, not a bracket
  // pair); they are asserted still missed in the pin with
  // this reason at the pin site, and if a future standard
  // table carries them the derivation produces them
  // mechanically and the digest forces a restatement here.
  // Entity vocabularies outside the two standard tables
  // are not modelled. The fold is case-faithful: a derived
  // name folds to the character it denotes, in its case —
  // a styled capital X completes the case-insensitive
  // &#x form but not the lowercase-only \x form, exactly
  // as the literal character behaves; that shape is named
  // in the list below and pinned as missed. What still
  // slips is named here, not closed over: a
  // markdown link split (the link target sits between the two
  // words; the reference-style link and the footnote marker
  // are the same class); a possessive; the semicolon-less
  // named forms the limit paragraph below already names; a
  // decode chain needing more than the eight joint
  // iterations (seventeen or more nested percent layers —
  // the bound sits in flat() and is stated as a bound, not a
  // silence); markup the tag strip does not take — an
  // unclosed tag, a > inside a quoted attribute value, an
  // empty element outside the markup vocabulary (a custom or
  // XML element used as the separator; its name stays as
  // text, so a payload key spelled as an element name still
  // counts), and non-HTML markup such as a LaTeX command
  // between the words; and a reference split by
  // a comment — the comment's replacement (a space in the
  // dropped view, its own text in the kept view) stands
  // between the fragments in every view, so the reference
  // is never reassembled; a styled capital letter standing
  // in a lowercase-only form position (a styled X spelled
  // into a \x form: the fold is case-faithful, the denoted
  // capital forms no lowercase escape, exactly as the
  // literal character behaves); a letter of the pair
  // carrying a diacritic the fold cannot decompose —
  // the atomic letters, whose mark is part of the code
  // point rather than a combining mark (the o with
  // stroke is the specimen), where the combining-mark
  // and precomposed forms are cured at cure22 — the
  // class covers a letter of a shape key as it does a
  // letter of the pair (the price key with the o with
  // stroke is pinned below); a
  // lookalike letter from another script standing for a
  // letter of the pair or of a shape key (the Cyrillic,
  // Greek and small-capital lookalikes — the fold's
  // alphabet is Latin, and a lookalike's named
  // reference, &ocy; the specimen, folds to the
  // separator like any name in neither table; the
  // key-side twins — a Cyrillic o in the price key, a
  // Cyrillic a in the twap key — are missed the same
  // way and are pinned below); a percent-encoded multi-byte UTF-8
  // spelling whose lead byte folds to a letter other
  // than the one it stands for, or standing where a
  // separator belongs (the percent form decodes byte
  // by byte: a two-byte sequence's lead byte lands as
  // a marked Latin-1 letter and the mark pass folds it
  // plain — %C3 to a, %C8 to e — and the trailing byte
  // drops, so a UTF-8 spelling of an accented letter
  // is caught when the fold yields the very letter the
  // sequence encodes, as the a-class and e-class
  // spellings pinned below are, for a letter of the
  // pair or of a key alike; what stays missed is
  // %C3%A9, whose fold yields a where the accented
  // e's own letter belongs, and a multi-byte
  // separator — %C2%A0, %E2%80%89, %E3%80%80 —
  // whose lead byte folds to the letter a and inserts
  // it between the halves; the single-byte Latin-1
  // spelling %E9 decodes to the letter itself and is
  // caught); and the
  // escape grammars outside the nine forms (the \x{...}
  // and \N{...} spellings, named here with the
  // quoted-printable form the limit paragraph names;
  // CSS escapes stand on the other side of a line the
  // probes draw: a two- or three-digit form standing
  // for the pair's separator reads as an octal escape
  // and drops, so the spelling is caught, and only
  // the four-digit and longer forms are missed —
  // pinned both ways below). The
  // fold's cost was
  // measured at round 6 on the full checkout under the cure17
  // folds (0 false positives across 21,544 files); the cure18
  // head's own full-checkout walk stays the named Claude/CI
  // gate. Provenance targets also cover data, samples,
  // ticks, figures, readings and observations on house-tape-named or
  // shape-key files (a compiler that merely mentions the tape keeps its
  // ordinary data-binding prose; strong reader/row targets
  // still apply there), transfer verbs near Systems,
  // and a weak-stem copy of the reader or tape. The Systems transfer-verb
  // set and the source-verb set both widened at cure12 on the cure11
  // audit's plants: forwarded, shared, transmitted, relayed and delivered
  // join the transfer set, and the base forms dump and pull join the
  // source set beside their inflected forms. At cure13, on the cure12
  // audit, the plural base forms join the source set too — they already
  // sat in the restricted base set, unreachable — and the base forms'
  // tape window widens by one word, so the plural form with an article
  // between it and the tape still fires. The base forms fetch and
  // capture stay out on purpose: ordinary compiler prose (fetch rows,
  // fetch templates) uses them for unrelated machinery, so the base form
  // cannot carry provenance here; their inflected forms stay in the set.
  // Bounds measured on the exact cure11 tree
  // (21,542 text files, 272.5 MiB, largest 10.4 MiB) and fail closed, never
  // silently: 30,000 files, 16 MiB each, 384 MiB total. The explicit test
  // timeout carries the full checkout walk; contents, false positives and
  // normalization cost across that tree are the real-checkout gate, not
  // proven by a lane closure. Limit, plainly: a scanner catches
  // declarations, routes and shapes, not numeric provenance — an in-place
  // numeric edit, base64 or otherwise encoded data beyond the decodings
  // above (char-code/chr, reverse, replace, CSS-escape, quoted-printable and
  // semicolon-less entity forms included), a key built from runtime values,
  // variables or interleaved literal text, symlinks, binary
  // extensions and skipped build trees are beyond it; review checks
  // construction. No earlier values or value-derived fingerprints embedded.
  // The provenance half catches the listed vocabulary — the word sets
  // spelled out in the test below — and no other words: an unlisted
  // synonym passes, and that bound is stated here rather than widened
  // again (cure14, Claude round 3 note; a word list cannot be completed,
  // and the exact shape inventory above is the strong half).
  // At cure22 (Claude round 7 verdict: FAULTS (6) at the cure21
  // head, every one in this guard; the product code held on
  // every attack, and the round's held results stand — 657/657
  // repo Vitest, the TypeScript set identical at base and main,
  // every earlier undo caught, the 75-name list independently
  // rebuilt identical, the full-checkout walk at 0 false
  // positives across 21,542 files) all six close. F1, the
  // serious one, is key-side: a payload key inside a
  // markup-vocabulary tag's attribute was eaten by the strip
  // in every view, so the inventory read zero and an
  // undeclared payload passed — a regression cure18's strip
  // introduced (cure17's code catches all five attribute
  // shapes) and cure19 named as a bound. It is a fault, not a
  // bound: the strip now keeps a vocabulary tag's attribute
  // VALUES as text, so the pair and the shape keys inside an
  // attribute are checked like any other text; the tag syntax
  // itself still strips, and cure18's two constraints stand —
  // well-formed vocabulary tags only, and a payload key
  // spelled as an element name still counts (an element
  // outside the vocabulary keeps its name and attributes as
  // text, as before). F2 is the derivation's own gap: its
  // position set read the positions off the escape forms but
  // omitted the named form's own name positions — the named
  // form's body reads every ASCII letter and digit
  // structurally, so a styled letter spelling a letter of a
  // separator name (house&&nopf;bsp;tape) slipped while its
  // numeric twin was caught; the third straight round a class
  // stated complete was missing members. The set is now the
  // seven punctuation characters plus every ASCII letter and
  // digit, closed by the grammar rather than by enumeration,
  // and the styled pair letters (h, o, s, t, p and their
  // capitals) retire from the list above with it. F3 is a
  // numeric reference split inside its digits by a vocabulary
  // tag (house&#3<i></i>2;tape, and the hex, octal and
  // semicolon-less forms). The joined reading counts because
  // readers of one real class produce it: strip-then-unescape — a
  // regex tag strip followed by an entity decode, the common
  // extractor pattern — reads the split reference whole
  // (measured at round 8 with Python's re and html.unescape),
  // while a real HTML parser and unescape-then-strip leave
  // it split; counting it errs in the safe direction, toward
  // checking more files. The wording this paragraph carried
  // at cure22 justified the count by this pipeline's own
  // decoder, which also consumes the semicolon-less prefix
  // (&#3) before the strip could join; round 8 named that
  // reasoning circular — the guard models a reader class,
  // not itself — and the class statement above replaces it.
  // The mechanism is unchanged: the joint loop now strips
  // before it decodes in every iteration, so a split is
  // joined before any decode pass can consume a prefix, and
  // a tag a decode reveals is stripped on the next
  // iteration — the header's tag-split claim and the
  // behaviour agree again. F4 is the
  // diacritic: a letter of the pair carrying a combining mark,
  // or spelled precomposed or as a named reference
  // (housé tape, house t&aacute;pe), slipped and was unnamed;
  // the fold now removes combining marks (Unicode category
  // Mn) after canonical decomposition in every joint
  // iteration, and the derivation judges a name's denotation
  // in the same mark-stripped alphabet, so the named forms
  // fall out of the same rule — the atomic letters, whose
  // mark is part of the code point, are the named exception
  // in the list above. F5 is the walk: a real checkout with
  // Rust build output went red at this guard's own size bound
  // (target/debug/deps holds files past 16 MiB, and the tree
  // past the total bound); the walk's named skips gain
  // target — no tracked folder carries that name (the
  // round-7 receipt verified git ls-files, and .gitignore
  // names it), so the skip hides nothing tracked, and content
  // under a target directory is the one named place the walk
  // does not read. F6 is the fingerprint: the derived map's
  // digest was a checked-in claim, not a running proof — 55
  // of the 67 derived entries could be dropped one at a time,
  // and one corrupted, with the suite green; the digest now
  // recomputes inside this test from the checked-in tables
  // and the ENT-carried members and is asserted against the
  // pinned constant, so dropping or altering any single
  // derived entry turns this test red. What the digest proves
  // is map integrity; completeness stays the derivation's
  // claim, re-derived independently by Problem Finder at
  // cure21 and by Claude at round 7. The chain bound is
  // stated with both numbers the round-7 receipt measured:
  // sixteen nested percent layers caught, seventeen not, and
  // seven nested amp; layers caught, eight not — both past
  // the eight joint iterations. Two naming corrections ride
  // along: the ENT note below no longer claims its names
  // denote case-insensitive characters without exception —
  // the lower-cased lookup also folds &Lt;, &Gt; and &Colon;
  // to <, > and : where the table denotes the double
  // signs, an over-catch in the safe direction whose key-side
  // door the F1 cure closes (the attribute is now checked
  // however the tag is spelled); and the underscore sentence
  // names both spellings — &underscore; is not a table name
  // at all (a house over-read, harmless in direction) while
  // &UnderBar;, the table's second name for the underscore,
  // folds to the separator, and a key spelled with it still
  // counts through the collapsed views.
  // At cure23 (Claude round 8 verdict: FAULTS (5) at the
  // cure22 head, every one in this guard; the product code
  // held again — 657/657 repo Vitest, the derivation
  // re-derived at 370 names with the digest identical, the
  // full-checkout walk green with target/ present at 0
  // false positives) five close. Fault 1 is cure22's own
  // attribute cure undoing two catches cure21 had. With
  // values inlined, classed markup between the words —
  // highlight spans, search marks, classed separators —
  // puts the class name between them and splits the pair;
  // and a value holding < followed by a vocabulary name is
  // emitted as text and read again as a tag on the next
  // joint pass, erasing everything to the next >, a shape
  // key in that stretch with it, so the inventory reads
  // zero and an undeclared payload passes. Problem
  // Finder's nested-tag variant is this same mechanism,
  // not the standing quoted-> residual: at cure21 the
  // outer tag's early end was harmless, and what loses
  // the pair at cure22 is the emitted fragment opening a
  // new tag. Fault 2 is F1 incomplete: a key spelled as
  // an attribute name, or inside a JSX expression value
  // with a space in it, was still dropped — cure17, with
  // no tag strip, catches both, and the round-7 packet's
  // own F1 rule makes it a fault, not a bound to name:
  // over half the tracked files are .ts/.tsx, where the
  // whole braced expression is the attribute's value.
  // The cure for both faults is a wider reading, shaped
  // by the cure shape the round-8 receipt measured and
  // adopted here on its numbers (39/39 at the head tree,
  // the same relevant set on the full checkout, no new
  // faults, about one and a half times the guard's time):
  // wherever a vocabulary tag is met,
  // canon reads the text three ways — cure22's reading
  // (values inline), the raw tag text (names, values and
  // JSX expressions as text), and cure21's reading (the
  // tag removed) — each in both comment views, each
  // separator-collapsed, twelve views in all. Where no
  // vocabulary tag is met the readings
  // coincide and the first stands in for the rest, so
  // the gate is exact and the added cost lands only on
  // files carrying a vocabulary tag. No single reading is
  // trusted: each loses a shape one of the others keeps,
  // and the counts and the mention take the strongest
  // reading, as they already took the strongest comment
  // view. Fault 3 is two classes the list above missed,
  // now named in it and pinned as missed below: lookalike
  // letters from other scripts, and percent-encoded
  // UTF-8 accents. Fault 4 is three unpinned parts of
  // the fold, each now pinned by the spelling it alone
  // catches: the mark pass inside the joint passes (a
  // numeric or JSON spelling of an accented letter), the
  // unquoted-value branch of the attribute read (the bare
  // JSX expression value, the commonest JSX form), and
  // the comment-text keep (the pair and the keys inside a
  // comment). Fault 5 is the walk's reach: nothing
  // asserted that the walk read anything, and one word
  // added to the skip set hid every inventoried file
  // with the suite green; the skip and binary sets are
  // pinned verbatim, the walk asserts that every
  // inventoried path but the documented-absent .js
  // sibling was walked, and floors on files and bytes
  // walked stand beside the ceilings. The target skip
  // itself is gated on the condition the round-8 receipt
  // put (its N5): a target directory is skipped only
  // when it carries Cargo's CACHEDIR.TAG with the
  // cache-directory signature — the skip's ground is
  // build output, the tag is how build output says so,
  // the check is a filesystem read that holds without
  // .git, and a folder of sources carrying the name but
  // no valid tag is read like any other. The one
  // residual — a folder of sources carrying a valid tag
  // is skipped unread — is narrower than it first
  // reads: the repo's .gitignore (line 87, target/,
  // verified at the cure24 head) already ignores every
  // folder named target at any depth, so the files and
  // the tag must both be force-added past the ignore
  // before a checkout can carry the case at all; a
  // symlinked tag is followed and is the same residual.
  // The decision is the house's, recorded on the draft;
  // the checker's concurrence came at the cure23 check
  // and the round-9 guest's at its review, the
  // .gitignore sharpening with it. Two notes ride along: the completable
  // &popf; spelling the cure22 record claimed pinned is
  // pinned in fact now (round 8, N7), and round 8's seat
  // records that it did not run round 7 — the round-7
  // receipt this header cites stands as a relayed receipt
  // from another session of the same family, neither
  // confirmed nor disputed by that seat (N8).
  // At cure24 (Problem Finder's cure23 value-blind verdict:
  // FAULTS narrow, the one fault on fault 4's m7 leg) the
  // fault-4 sentence above is corrected where it names the
  // unquoted-value branch. That sentence calls the branch
  // pinned by the spelling it alone catches and names the
  // bare JSX expression value; the bare JSX spelling is not
  // the branch's own catch — the raw tag-text reading and
  // the raw-interior reading carry it, and it stays pinned
  // there. What the branch alone joins is two unquoted
  // values of one vocabulary tag: the pair split across
  // them, and a shape key split across them with the
  // underscore on either fragment. Those spellings were
  // caught at cure23 and pinned nowhere, so the mutant
  // that removes the branch (U23-m7) left the suite green
  // while the catch was lost — the cure23 record stated
  // the survival but claimed the ground covered by the
  // other readings, and that claim does not stand as
  // written: the readings cover the single-value
  // spellings, not the two-value join. The join is pinned
  // now, on both sides and in both fragment placements,
  // so U23-m7 turns red at those pins. The ground as it
  // now stands: mode 0's unquoted branch carries the
  // two-value join alone (pinned below) — and, on the
  // round-9 probes, the mixed quoted-and-unquoted and
  // three-value splits with it. The single unquoted
  // value and the bare JSX expression are carried
  // twice over, by that branch and by the raw tag-text
  // reading together: neither single mutant loses
  // them, the pair of mutants together does (pinned
  // below; the combined mutant is in the chain as
  // U25-m7+mode1-off). The spaced JSX expression is
  // carried by the raw tag-text reading alone
  // (U23-mode1-off loses it), and the raw-interior
  // reading stands behind the non-vocabulary forms
  // (U23-nonvocab-drop loses those). One
  // naming rides along, on the checker's recommendation:
  // the pair or a key split across two values of a
  // NON-vocabulary tag — the shape cure23's first
  // two-value pin was spelled on before its re-spelling —
  // is named here and pinned as missed below; a
  // non-vocabulary element's interior stays raw text, and
  // the attribute syntax between the fragments breaks the
  // join on both sides.
  // At cure25 (Claude round 9, the guest window — the
  // round-7 seat recalled as the deciding test for the
  // standing-seat pick: FAULTS (4), every one in this
  // guard; the product code held on its box, 657/657,
  // the full-checkout walk green at 0 false positives
  // with real build output present, and the corpus
  // check against cure21 found no coverage lost outside
  // the first fault). Fault 1: a letter of the pair or
  // of a shape key spelled as a vocabulary tag name
  // passed alone — the gate asked for attribute text,
  // but the raw tag-text reading emits a bare tag's name
  // where the other readings emit nothing, so the
  // readings part at a bare tag too. All twelve forms
  // are caught at cure17 and were missed here; the
  // sentence above that called the gate exact was false
  // and is corrected where it stands. The gate now
  // opens on any vocabulary tag, the twelve forms are
  // pinned below, and a narrowing mutant
  // (U25-gate-narrow) restores the old condition in the
  // chain. Fault 2: the raw-interior reading's catch
  // was pinned nowhere — the guest's mutant
  // R9-nv-attrdrop, a non-vocabulary tag keeping its
  // name and dropping its attributes, survived every
  // pin; a non-vocabulary attribute key and a JSX
  // component prop are pinned below, on the key side
  // and the pair side, and the mutant joins the chain
  // under its round-9 name. Fault 3: two sentences the
  // probes contradict, both corrected where they stand
  // — the ground sentence in the cure24 paragraph above
  // (the single unquoted value and the bare JSX
  // expression are carried twice, not by the raw
  // tag-text reading alone; the single unquoted value
  // is pinned below at last) and the strip's own
  // comment (a value followed by a bare attribute name
  // is joined in the raw tag-text reading, not unread).
  // The packet that commissioned the round labeled the
  // modes the other way round in its ask 2(c) (its
  // O1): the code's labeling — mode 0 values inline,
  // mode 1 the raw tag text, mode 2 removal — is the
  // correct one, and the correction is carried in the
  // cure record and on the draft. Fault 4: two entries
  // in the list above were drawn wrong, both in the
  // safe direction — the percent-encoded UTF-8 entry
  // (its mechanism is restated above: the lead byte
  // folds to a letter; nine listed spellings are
  // caught and are pinned as caught below, and the
  // multi-byte separator twins are named and pinned as
  // missed) and the CSS entry (the two- and three-digit
  // forms read as octal escapes and are caught; only
  // the four-digit and longer forms are missed, pinned
  // both ways). With them, the entries that named a
  // letter of the pair now name the key-side twins
  // with the class (the round's O7), and the
  // CACHEDIR.TAG residual is narrowed where it stands
  // above. The derivation was reproduced independently
  // by the round at 370 names with the digest
  // identical, the mark pass included, as the rule
  // above already states.
  it('house-tape fixtures are declared synthetic; the listed provenance vocabulary is refused', () => {
    // Keys and marker words assembled so the guard does not trip itself.
    const KEYS = ['ecirp_detupmoc', 'm51_pawt', 'crs_detupmoc', 's_ega_pawt',
                  'pb_ecnegrevid'].map(s => [...s].reverse().join(''));
    const KEY = KEYS[0];
    const W = (s: string) => new Set(s.split('|').map(x => x.replace(/ /g, '')));
    const ADJ = W('re al|ac tual|li ve|pro duction|pr od|gen uine|aut hentic|rec orded|ver batim|his torical|obs erved|arc hive|arc hived|dow nloaded');
    const SRC = W('snap shot|snap shots|cap tured|cop ied|tak en|pul led|fet ched|exp orted|exp ort|dum ped|rec orded|arc hive|arc hived|dow nloaded|ver batim|tra nscribed|du mp|pu ll|dum ps|pul ls');
    const GIVE = W('pro vided|sup plied');
    const TGT = W('rea der|ro w|ro ws|pay load|pay loads|sec ond|sec onds|val ues|num bers|pri ces');
    const GEN = W('da ta|sam ples|ti cks|fig ures|rea dings|obs ervations');
    const WEAK = W('ra w|ori ginal|exa ct|unm odified|tr ue');
    const ROW = W('rea der|ro w|ro ws|pay load|pay loads|sec ond|sec onds');
    const VAL = W('val ues|num bers|pri ces|da ta|sam ples|ti cks|fig ures|rea dings|obs ervations');
    const SYSGIVE = W('han ded|ga ve|se nt|for warded|sha red|trans mitted|rel ayed|del ivered');
    // Base verb forms are ordinary prose far more often than their
    // inflected forms, so they fire only beside a row word or the tape
    // itself, not on the wider value window.
    const BASESRC = new Set(['dump', 'pull', 'dumps', 'pulls', 'dumped', 'pulled']);
    const ENT: Record<string, string> = { lowbar: '_', underscore: '_', hyphen: '-',
      minus: '-', period: '.', quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', nbsp: ' ',
      sol: '/', bsol: '\\', plus: '+', equals: '=', colon: ':', comma: ',', semi: ';',
      percnt: '%', num: '#', lcub: '{', rcub: '}' };
    // Cure18 adds percnt on a class rule, not as a spelling: a
    // named reference denoting a character the decoder itself
    // reads must fold to that character, so the fixpoint in
    // flat() can decode the layer it reveals — &percnt; denotes
    // %, and house&percnt;20tape is the percent spelling of the
    // pair one layer down. The rest of that class already sits
    // in the table (amp, bsol, and the punctuation names); every
    // other unknown name folds to the separator, as at cure17.
    // Cure19 (Problem Finder's cure18 fault 1) completes that
    // class: the decoder reads four introducers — %, &, \ and
    // # — and the name for # was missing, so a numeric
    // reference shielded by spelling its # as a reference
    // (house&&num;32;tape) folded the name to the separator
    // and the reference it shielded was never formed. num
    // joins the table on the same rule, and the four
    // introducer-denoting names (percnt, amp, bsol, num) are
    // each pinned below, so dropping one turns this test red.
    // Cure20 (Problem Finder's cure19 fault) derives the
    // class instead of extending it. The class is exactly the
    // decoder's special-character set, read off decode()
    // below — its nine replace forms (% runs twice in a loop,
    // then &#x, &#decimal, &name;, \u{...}, \U, \u, \x and
    // \octal). The punctuation characters those forms read
    // structurally are seven: the introducers %, & and \,
    // the numeric marker #, the terminator ;, and the brace
    // delimiters { and } of the \u{...} form. A named
    // reference denotes each of the seven — percnt, amp,
    // bsol, num, semi, lcub, rcub — and each is in this table
    // and pinned below, so dropping one turns this test red.
    // Cure19's statement stopped at the four introducers and
    // missed the braces: &lcub; and &rcub; folded to the
    // separator, the \u{...} form they would complete never
    // formed, and house\u&lcub;20}tape passed the whole
    // guard; lcub and rcub join the table on the same rule.
    // Semi was in the table all along but unpinned; its pin
    // (the terminator spelled as a shield's own semicolon)
    // joins below. The remaining specials in the forms are
    // positions, not characters with names: the form letters
    // x, u and U, and the hex, decimal and octal digit
    // positions. No named reference denotes an ASCII letter
    // or digit, so those positions have no member to add;
    // spelled numerically instead they pass through the
    // numeric decode and are caught — the x of \x and the u
    // of \u spelled as numeric references are pinned below.
    // The table's other punctuation names are not members of
    // this class: decode() never reads those characters.
    // (Equals is the probed case — it completes nothing in
    // any reader; the angle brackets and the slash are the
    // strip's delimiters, and their names already fold to
    // the characters, so a shield spelled on one is joined
    // by the strip and caught — probed at cure20.)
    // Cure21 (Problem Finder's cure20 fault) derives the
    // fold's NAME coverage from the closed universe instead
    // of extending the table by hand. Cure20's derivation
    // was complete over characters, but the fold keys on
    // names, and denoting names outside the table existed
    // on both flanks: aliases for covered characters
    // (&lbrace;, &rbrace; for the braces) and styled names
    // for the position characters (&xopf;, &uopf;, &Uopf;,
    // &aopf;/&bopf;/&fopf;, &sup3;), each missed, two of
    // them end to end. The map in FOLD_ALIAS and
    // FOLD_STYLED below is generated by script from the
    // WHATWG HTML named-reference table — entities.json,
    // https://html.spec.whatwg.org/entities.json, SHA-256
    // d741d877ac77c4194c4ad526b5b4a19aef8dfe411ab840a466891cdbb9f362e6
    // (2,231 entries; 2,125 semicolon-terminated, 106
    // legacy semicolon-less) — by one rule: a
    // semicolon-terminated name folds to a character
    // exactly when its denotation, folded the way flat()
    // folds literal text (NFKC, then canonical
    // decomposition with combining marks — Unicode
    // category Mn — removed), is a single character in
    // the structural-or-position set: the seven
    // punctuation characters above plus every ASCII
    // letter and digit. (Cure21 read the position set
    // off the escape forms only — the form letters x, X,
    // u and U, the hex letters a–f and A–F, the decimal
    // digits 0–9 — and omitted the named form's own name
    // positions, which read every letter and digit; that
    // omission is fault F2 in the header, and the mark
    // pass is fault F4's cure, so a name denoting a
    // letter carrying a mark (&aacute;, &ouml;) is
    // judged in the alphabet the fold actually reads.)
    // The rule yields 370 names: 10 direct (the
    // denotation is the character itself) and 360 styled
    // (a styled, compatibility or marked variant folds
    // to it). ENT already carried 8 of them (the seven
    // structural members, amp's capital variant riding
    // the lower-cased lookup); the 362 new names are
    // checked in below — 2 direct in FOLD_ALIAS, 360
    // styled in FOLD_STYLED — and each flank is pinned,
    // so dropping one flank turns this test red at that
    // flank's first spelling. Derived-map digest
    // (sha256): fd89e4c44bf4bb92d4a2862f87b74e721d374604debab515325760c4ef192667
    // — the SHA-256 of the full derived map's sorted
    // name=char lines; the derivation script in the cure
    // record re-derives the map from the pinned table and
    // checks these tables and that digest against it.
    // What the digest proves: the checked-in tables are
    // exactly the map the stated rule derives from the
    // pinned table. What it does not prove: that the rule
    // is the right rule, or the table the right universe —
    // those are the header's stated claims, open to the
    // next checker like any other.
    // The lookup is case-faithful for the derived tables:
    // table names are case-sensitive, and a derived name
    // folds to the character it denotes in its own case,
    // because the grammar itself is case-sensitive in the
    // \x and \u forms and case-insensitive only in &#x —
    // a styled capital X (&Xopf;) completes an &#x form
    // and not a \x form, exactly as the literal character
    // behaves (pinned both ways below). ENT's standing
    // lower-cased lookup is unchanged, and the round-7
    // receipt corrects its standing description: most of
    // its names denote case-insensitive characters (the
    // &AMP; variant denotes the same & as &amp;), but the
    // lookup also folds &Lt;, &Gt; and &Colon; to <, >
    // and : where the table denotes the double signs
    // (U+226A, U+226B, U+2237) — an over-catch in the
    // safe direction for the mention, and on the key
    // side the door it opened is closed by cure22's
    // attribute cure: an attribute is checked however
    // the tag around it is spelled.
    // ENT reconciliation, mechanically checked by the
    // same script: of ENT's 22 entries the derivation
    // reproduces the 7 structural members; the other 15
    // it does not produce, and each is justified outside
    // the rule, by class: lt, gt and sol are the strip's
    // delimiters (fold to the character so the strip sees
    // a tag whole — the tag-split pins); lowbar and
    // underscore fold to the alphabet's own underscore, so
    // a key spelled with one forms in the kept views (the
    // numeric &#95; path is their twin); hyphen and minus
    // fold to the ASCII hyphen flat() reads as an
    // underscore (minus denotes U+2212; the fold to the
    // ASCII character is a stated normalization, and the
    // literal U+2212 in text drops as punctuation, so the
    // named form is read one step further than the literal
    // character — named here so the asymmetry is not
    // silent); nbsp denotes the separator space itself, so
    // its fold and the unknown-name fold coincide; and
    // period, quot, apos, plus, equals, colon and comma
    // are honest-decoder punctuation folds — the denoted
    // characters are dropped by flat()'s alphabet either
    // way, so folding to the character and folding to the
    // separator are outcome-identical for them, and they
    // stay so decode() remains an honest decoder of the
    // names it tables. No ENT entry diverges from the
    // derivation on a character both cover (the script
    // checks the overlap: none conflicts).
    // The underscore pair, named exactly (round-7
    // observation): &underscore; is not a name in the
    // table at all — ENT reads it and a browser does
    // not, a house over-read, harmless in direction —
    // while &UnderBar;, the table's second name for the
    // underscore, is not in ENT and folds to the
    // separator; a key spelled with it still counts
    // through the collapsed views, where underscores
    // drop (probed at round 7).
    // The derivation's boundary, probed against the table
    // for this cure: names whose folded denotation runs
    // longer than one character while containing a set
    // character (31 of them — the ligatures and the
    // fraction names, &frac12; the standing specimen) are
    // outside the rule and fold to the separator like any
    // untabled name: the fold replaces the whole reference
    // with the separator, the denoted string is never
    // emitted, so no decode form can be completed by one.
    // The probe found 20 of the 31 carry at least one
    // character outside the set; the other 11 (the
    // ligatures &fflig; and kin, &IJlig;, &numero;,
    // &trade; and &TRADE;) fold to strings consisting
    // solely of set characters — they stay safe only
    // because the fold never emits denotations, and a
    // form-completion spelling on &fflig; is pinned as
    // missed below, so a future fold that started
    // emitting denotations would trip on it.
    // No name reaches a set character only through case
    // folding beyond NFKC (probed: none — the position
    // letters' case variants are all in the set already).
    // The table's 106 legacy semicolon-less entries are
    // outside the derivation: the decoder's named form
    // requires the semicolon, so they are never read —
    // the standing semicolon-less residual in the header.
    // Two names Problem Finder planted sit outside the
    // universe entirely: &OpenCurlyBracket; and
    // &CloseCurlyBracket; are in neither the pinned table
    // nor the W3C XML entity definitions (their sets and
    // master database were checked for this cure), so
    // they denote nothing to the modelled pipeline; they
    // are pinned as missed below with this reason, and a
    // future table carrying them changes the derived map
    // and its digest, forcing a restatement here.
    const FOLD_ALIAS: Record<string, string> = { lbrace: "{", rbrace: "}" };
    const FOLD_STYLED: Record<string, string> = { Aacute: "A", Abreve: "A", Acirc: "A", Afr: "A", Agrave: "A", Amacr: "A", Aogon: "A", Aopf: "A", Aring: "A", Ascr: "A", Atilde: "A", Auml: "A", Bernoullis: "B", Bfr: "B", Bopf: "B", Bscr: "B", Cacute: "C", CapitalDifferentialD: "D", Cayleys: "C", Ccaron: "C", Ccedil: "C", Ccirc: "C", Cdot: "C", Cfr: "C", Copf: "C", Cscr: "C", DD: "D", Dcaron: "D", Dfr: "D", DifferentialD: "d", Dopf: "D", Dscr: "D", Eacute: "E", Ecaron: "E", Ecirc: "E", Edot: "E", Efr: "E", Egrave: "E", Emacr: "E", Eogon: "E", Eopf: "E", Escr: "E", Euml: "E", ExponentialE: "e", Ffr: "F", Fopf: "F", Fouriertrf: "F", Fscr: "F", Gbreve: "G", Gcedil: "G", Gcirc: "G", Gdot: "G", Gfr: "G", Gopf: "G", Gscr: "G", Hcirc: "H", Hfr: "H", HilbertSpace: "H", Hopf: "H", Hscr: "H", Iacute: "I", Icirc: "I", Idot: "I", Ifr: "I", Igrave: "I", Im: "I", Imacr: "I", ImaginaryI: "i", Iogon: "I", Iopf: "I", Iscr: "I", Itilde: "I", Iuml: "I", Jcirc: "J", Jfr: "J", Jopf: "J", Jscr: "J", Kcedil: "K", Kfr: "K", Kopf: "K", Kscr: "K", Lacute: "L", Laplacetrf: "L", Lcaron: "L", Lcedil: "L", Lfr: "L", Lopf: "L", Lscr: "L", Mellintrf: "M", Mfr: "M", Mopf: "M", Mscr: "M", Nacute: "N", Ncaron: "N", Ncedil: "N", Nfr: "N", Nopf: "N", Nscr: "N", Ntilde: "N", Oacute: "O", Ocirc: "O", Odblac: "O", Ofr: "O", Ograve: "O", Omacr: "O", Oopf: "O", Oscr: "O", Otilde: "O", Ouml: "O", Pfr: "P", Poincareplane: "H", Popf: "P", Pscr: "P", Qfr: "Q", Qopf: "Q", Qscr: "Q", Racute: "R", Rcaron: "R", Rcedil: "R", Re: "R", Rfr: "R", Ropf: "R", Rscr: "R", Sacute: "S", Scaron: "S", Scedil: "S", Scirc: "S", Sfr: "S", Sopf: "S", Sscr: "S", Tcaron: "T", Tcedil: "T", Tfr: "T", Topf: "T", Tscr: "T", Uacute: "U", Ubreve: "U", Ucirc: "U", Udblac: "U", Ufr: "U", Ugrave: "U", Umacr: "U", Uogon: "U", Uopf: "U", Uring: "U", Uscr: "U", Utilde: "U", Uuml: "U", Vfr: "V", Vopf: "V", Vscr: "V", Wcirc: "W", Wfr: "W", Wopf: "W", Wscr: "W", Xfr: "X", Xopf: "X", Xscr: "X", Yacute: "Y", Ycirc: "Y", Yfr: "Y", Yopf: "Y", Yscr: "Y", Yuml: "Y", Zacute: "Z", Zcaron: "Z", Zdot: "Z", Zfr: "Z", Zopf: "Z", Zscr: "Z", aacute: "a", abreve: "a", acirc: "a", afr: "a", agrave: "a", amacr: "a", angst: "A", aogon: "a", aopf: "a", aring: "a", ascr: "a", atilde: "a", auml: "a", bernou: "B", bfr: "b", bopf: "b", bscr: "b", cacute: "c", ccaron: "c", ccedil: "c", ccirc: "c", cdot: "c", cfr: "c", circledS: "S", complexes: "C", copf: "c", cscr: "c", dcaron: "d", dd: "d", dfr: "d", dopf: "d", dscr: "d", eacute: "e", ecaron: "e", ecirc: "e", edot: "e", ee: "e", efr: "e", egrave: "e", ell: "l", emacr: "e", eogon: "e", eopf: "e", escr: "e", euml: "e", expectation: "E", exponentiale: "e", ffr: "f", fopf: "f", fscr: "f", gacute: "g", gbreve: "g", gcirc: "g", gdot: "g", gfr: "g", gopf: "g", gscr: "g", hamilt: "H", hcirc: "h", hfr: "h", hopf: "h", hscr: "h", iacute: "i", icirc: "i", ifr: "i", igrave: "i", ii: "i", imacr: "i", image: "I", imagline: "I", imagpart: "I", integers: "Z", iogon: "i", iopf: "i", iscr: "i", itilde: "i", iuml: "i", jcirc: "j", jfr: "j", jopf: "j", jscr: "j", kcedil: "k", kfr: "k", kopf: "k", kscr: "k", lacute: "l", lagran: "L", lcaron: "l", lcedil: "l", lfr: "l", lopf: "l", lscr: "l", mfr: "m", mopf: "m", mscr: "m", nacute: "n", naturals: "N", ncaron: "n", ncedil: "n", nfr: "n", nopf: "n", nscr: "n", ntilde: "n", oS: "S", oacute: "o", ocirc: "o", odblac: "o", ofr: "o", ograve: "o", omacr: "o", oopf: "o", order: "o", orderof: "o", ordf: "a", ordm: "o", oscr: "o", otilde: "o", ouml: "o", pfr: "p", phmmat: "M", planckh: "h", popf: "p", primes: "P", pscr: "p", qfr: "q", qopf: "q", qscr: "q", quaternions: "H", racute: "r", rationals: "Q", rcaron: "r", rcedil: "r", real: "R", realine: "R", realpart: "R", reals: "R", rfr: "r", ropf: "r", rscr: "r", sacute: "s", scaron: "s", scedil: "s", scirc: "s", sfr: "s", sopf: "s", sscr: "s", sup1: "1", sup2: "2", sup3: "3", tcaron: "t", tcedil: "t", tfr: "t", topf: "t", tscr: "t", uacute: "u", ubreve: "u", ucirc: "u", udblac: "u", ufr: "u", ugrave: "u", umacr: "u", uogon: "u", uopf: "u", uring: "u", uscr: "u", utilde: "u", uuml: "u", vfr: "v", vopf: "v", vscr: "v", wcirc: "w", wfr: "w", wopf: "w", wscr: "w", xfr: "x", xopf: "x", xscr: "x", yacute: "y", ycirc: "y", yfr: "y", yopf: "y", yscr: "y", yuml: "y", zacute: "z", zcaron: "z", zdot: "z", zeetrf: "Z", zfr: "z", zopf: "z", zscr: "z" };
    const DERIVED: Record<string, string> = { ...FOLD_ALIAS, ...FOLD_STYLED };
    // Cure22 (F6): the full derived map, for the digest pin.
    // Eight of its members ride ENT rather than the checked-in
    // tables (the derivation reports them reproduced, not
    // re-checked-in); the pin recomputes over all of them, in
    // the derivation's canonical form (sorted name=char lines,
    // no trailing newline), so dropping or altering any single
    // derived entry — checked-in or ENT-carried — turns this
    // test red. The digest proves map integrity; that the map
    // is complete is the derivation's claim, re-derived
    // independently by Problem Finder (cure21) and Claude
    // (round 7).
    const DERIVED_ENT: Record<string, string> = {
      AMP: ENT.amp, amp: ENT.amp, bsol: ENT.bsol, lcub: ENT.lcub,
      num: ENT.num, percnt: ENT.percnt, rcub: ENT.rcub, semi: ENT.semi,
    };
    const FULL_DERIVED: Record<string, string> = { ...DERIVED_ENT, ...DERIVED };
    const derivedDigest = () => createHash('sha256')
      .update(Object.keys(FULL_DERIVED).sort().map((n) => `${n}=${FULL_DERIVED[n]}`).join('\n'))
      .digest('hex');
    // Cure17 (Problem Finder's cure16 fault): a named reference
    // outside ENT folds to the separator itself, not to its own
    // name's letters — the fold covers the entity FORM (a letter,
    // then letters or digits, between & and ;), not the table's
    // current members. In the collapsed alphabet that is what
    // decoding the reference would do anyway: no named reference
    // denotes a letter, digit or underscore of the alphabet (the
    // underscore names are in the table). Before this,
    // house&Tab;tape collapsed to housetabtape and slipped. (At
    // cure17 the pipeline ran decode once, after the one NFKC
    // pass, so a reference denoting a styled letter landed
    // outside the alphabet and dropped; cure18's fixpoint and
    // second NFKC — at flat() below — fold it back in, and that
    // case is caught and pinned there.)
    // Cure21 corrects one sentence of this note: "no named
    // reference denotes a letter, digit or underscore of the
    // alphabet" held only for plain denotations — styled names
    // denote styled letters and digits whose NFKC folds are
    // alphabet letters and digits, and the position ones fold
    // under the cure21 derivation above; what survives of the
    // sentence is its mechanism for a name in neither table,
    // whose denotation under the pinned table is never a
    // character the decoder can use.
    const cp = (n: number) => n <= 0x10ffff ? String.fromCodePoint(n) : '';
    const decode = (s: string) => {
      for (let i = 0; i < 2; i++)
        s = s.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
      return s
        .replace(/&#x([0-9a-fA-F]+);?/gi, (_, h) => cp(parseInt(h, 16)))
        .replace(/&#(\d+);?/g, (_, d) => cp(+d))
        .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (m, n) => ENT[n.toLowerCase()] ?? DERIVED[n] ?? ' ')
        .replace(/\\u\{([0-9a-fA-F]+)\}/g, (_, h) => cp(parseInt(h, 16)))
        .replace(/\\U([0-9a-fA-F]{8})/g, (_, h) => cp(parseInt(h, 16)))
        .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\([0-7]{1,3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
    };
    // The markup vocabulary for flat()'s tag strip (cure18):
    // the HTML element names, the common obsolete ones, and the
    // common SVG and MathML names. No payload key is among
    // them, which is the invariant the strip relies on.
    const HTML = new Set(('html head title base link meta style script noscript body ' +
      'article section nav aside h1 h2 h3 h4 h5 h6 hgroup header footer address main ' +
      'search p hr pre blockquote ol ul menu li dl dt dd figure figcaption div a em ' +
      'strong small s cite q dfn abbr ruby rt rp data time code var samp kbd sub sup i ' +
      'b u mark bdi bdo span br wbr ins del picture source img iframe embed object ' +
      'video audio track map area table caption colgroup col tbody thead tfoot tr td ' +
      'th form label input button select datalist optgroup option textarea output ' +
      'progress meter fieldset legend details summary dialog template slot canvas ' +
      'param acronym applet basefont bgsound big blink center dir font frame frameset ' +
      'isindex keygen listing marquee menuitem nobr noembed noframes plaintext rb rtc ' +
      'strike tt xmp nextid spacer svg g path circle rect line polyline polygon ' +
      'ellipse defs symbol use text tspan math mrow mi mo mn msup msub').split(' '));
    let sawAttr = false;
    const flat = (s: string, mode = 0) => {
      // Cure18 (Claude round 6, fault 1; Joseph ruling A on F1):
      // decode to a bounded fixpoint — decode() repeated until it
      // stops changing, at most eight passes — then strip markup
      // tags, then NFKC once more. One decode() runs each form
      // once in a fixed order, so a layer an earlier pass would
      // have handled, revealed by a later one (an escaped
      // ampersand in front of a reference, a reference revealing
      // a percent form, a reference shielded by a reference), was
      // never decoded again; the fixpoint decodes every layer
      // the decoder reads, in whatever order the layers reveal
      // each other. Tag letters broke the join outright, so the
      // markup spelling of the pair slipped while its markdown
      // twin was caught; tags now strip like the emphasis marks
      // the punctuation drop already removes. The strip is
      // shaped by two measured collisions. Code is full of
      // comparison spans: a bare <[^>]* strip eats from a <
      // comparison to the next > and swallows the code between
      // them, payload keys included — the inventory counts
      // below caught that on this tree's own trait. And a
      // payload key spelled as an XML element name is an
      // occurrence, not markup: the rows-file plant in the
      // chain below, whose element is the price key, is
      // standing. So a tag
      // strips only in its well-formed shape — <, an optional
      // /, a letter-led name, to the next > — and only when
      // the name is in the markup vocabulary below (HTML, with
      // the common SVG and MathML names): no payload key is a
      // markup element name, so the strip cannot eat one. Any
      // other element keeps its name and attributes as text,
      // and an HTML comment keeps its text the same way. The
      // second NFKC folds a styled letter a reference denotes
      // back into the alphabet (the &#65352;ouse case). The
      // bound is eight passes: a chain needing a ninth is
      // named in the header as a residual, not silently
      // closed over.
      // Cure19 (Problem Finder's cure18 fault 2): decode and
      // the strip now iterate together — decode, strip, NFKC,
      // repeated until stable, at most eight joint iterations.
      // Cure18 ran the decode fixpoint first and the strip
      // once after it, so a reference split by a vocabulary
      // tag was joined by the strip only after decoding had
      // finished and the joined reference was never decoded
      // (house&am<em></em>p;nbsp;tape); under the joint loop
      // the join is decoded on the next iteration, and a join
      // that forms a tag is stripped on the one after. The
      // bound is stated in joint iterations: the percent
      // arithmetic is unchanged (two layers per decode, so
      // sixteen layers are caught and seventeen are not,
      // re-measured under the joint loop), and a chain needing
      // a ninth joint iteration is named in the header as a
      // residual. The strip's two measured constraints stand
      // under the loop — well-formed vocabulary tags only, and
      // no payload key eaten — re-proven below by the trait
      // counts and the rows-file plant in the chain.
      // Cure22 reorders the joint loop and widens the fold.
      // F3: strip runs BEFORE decode in every iteration — a
      // numeric reference split inside its digits by a
      // vocabulary tag (house&#3<i></i>2;tape) was consumed as
      // a prefix by decode's semicolon-less forms before the
      // strip could join it; joined first, the reference
      // decodes whole, and a tag a decode reveals is stripped
      // on the next iteration, so the fixpoint still closes
      // over both. F4: every pass also removes combining marks
      // after canonical decomposition (unmark), so a letter of
      // the pair carrying a mark — combining, precomposed, or
      // spelled as a named reference the derivation now folds
      // — reads as its base letter; the atomic letters, whose
      // mark is part of the code point, stay missed and are
      // named in the header.
      const strip = (u: string) => u.replace(/<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?\/?>/g,
          (m, n) => {
            if (n === undefined) return ' ' + m.slice(4, -3) + ' ';
            if (!HTML.has(n.toLowerCase())) return ' ' + m.slice(1, -1) + ' ';
            // Cure23 (Claude round 8, faults 1 and 2): the strip
            // reads a vocabulary tag three ways. Mode 0 is
            // cure22's reading (the attribute values inline,
            // below). Mode 1 keeps the tag's raw text — its
            // name, attribute names, values and JSX expressions
            // — as text, the reading cure17 had when no tag
            // stripped. Mode 2 removes the tag whole, the
            // cure21 reading. canon() below runs modes 1 and 2
            // only when a vocabulary tag was met (sawAttr):
            // the readings part wherever a tag is met, because
            // mode 1 emits the tag's name and modes 0 and 2 do
            // not — a letter of the pair or of a key spelled
            // as a tag name is the shape that proves it
            // (cure25, round 9 fault 1; until cure25 the gate
            // asked for attribute text and missed that shape
            // entire). Each mode loses a shape one of the
            // others keeps, and the counts and the mention
            // take the strongest reading, as they already took
            // the strongest comment view.
            sawAttr = true;
            if (mode === 1) return ' ' + m.slice(1, -1) + ' ';
            if (mode === 2) return '';
            // Cure22 (F1): a vocabulary tag's attribute VALUES stay
            // as text — checked, not dropped. Cure18 dropped them
            // with the tag, and a payload key or the pair spelled
            // inside an attribute passed unseen (Claude round 7,
            // the serious fault). The tag syntax itself still
            // strips; a tag with no valued attribute reads as
            // before. Well-formedness is unchanged (a > inside a
            // quoted value still defeats the match, as named).
            // Attribute values only, in this reading: an
            // unquoted value ends at its space, as HTML parses
            // it, and mode 0 does not read attribute names, so
            // a pair split across a value and a following bare
            // attribute name is not joined here. It is joined
            // in the raw tag-text reading (mode 1), which reads
            // the tag whole, names included, and the catch is
            // pinned below on both the pair and key sides;
            // U23-mode1-off loses them. Two unquoted VALUES of
            // one tag do join here: mode 0 joins every value
            // it reads, quoted or not, and that join is the
            // unquoted branch's own catch — the pair and the
            // shape keys split across two unquoted values are
            // pinned at cure24, so the mutant that removes the
            // branch turns red there.
            const vals = [...m.matchAll(/\s[a-zA-Z][a-zA-Z0-9-]*=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)]
              .map((a) => a[1] ?? a[2] ?? a[3] ?? '');
            return vals.length ? ' ' + vals.join(' ') + ' ' : '';
          });
      const unmark = (u: string) => u.normalize('NFD').replace(/\p{Mn}/gu, '').normalize('NFC');
      let t = unmark(s.normalize('NFKC'));
      for (let i = 0; i < 8; i++) { const d = unmark(decode(strip(t)).normalize('NFKC')); if (d === t) break; t = d; }
      return t.replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2').replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .toLowerCase()
        .replace(/\b(concat|join|append|format|sprintf|printf|to_owned|to_string|tostring|push_str|writestring)\b/g, '')
        .replace(/%[-+0-9.]*[sdqf]/g, '').replace(/-/g, '_').replace(/[^a-z0-9_]/g, '');
    };
    // Two comment views in each of the strip's three readings
    // (cure23), each also separator-collapsed (see header):
    // six views, twelve with the collapsed copies. Where no
    // vocabulary tag is met the readings
    // coincide, so the mode-0 views stand in the other
    // readings' places and the view count is twelve either
    // way.
    const canon = (s: string) => {
      const s2 = s.replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ').replace(/(^|\s)(\/\/|#|--)[^\n]*/g, '$1');
      sawAttr = false;
      const v0 = [flat(s, 0), flat(s2, 0)];
      const v = sawAttr ? [...v0, flat(s, 1), flat(s2, 1), flat(s, 2), flat(s2, 2)]
        : [...v0, ...v0, ...v0];
      return [...v, ...v.map(x => x.replace(/_/g, ''))];
    };
    const keyFor = (i: number, k: string) => i < 6 ? k : k.replace(/_/g, '');
    // The mention test, named at cure16 (round 5, fault 1 and Q2):
    // a file mentions the tape when an underscore-free canon view
    // contains the two words joined. The walk calls this function,
    // and the pin below asserts it directly, so narrowing it back
    // to the two exact spellings (round 5's undo (h)) turns this
    // test red. Each collapsed view is pinned on its own (round
    // 6, fault 2): a heading or line comment is seen only by the
    // comments-kept view and a block comment split only by the
    // comments-dropped view, so reading either view alone
    // (mutants i2, i3) turns this test red too. The shapes it
    // still misses are named in the header: a markdown link
    // split, a possessive, the semicolon-less named forms, a
    // decode chain past the eight joint iterations, markup
    // the tag strip cannot see whole, the pair inside a
    // reference split by a comment (its replacement stands
    // between the fragments in every view), a styled capital
    // in a lowercase-only form position (the case-faithful
    // fold), the two brace names no standard table carries
    // (cure21's disposition at the tables), a letter of
    // the pair carrying an atomic diacritic (the o with
    // stroke — its mark is part of the code point, not a
    // combining mark), an escape grammar outside the
    // nine forms (the \x{...} and \N{...} spellings), a
    // lookalike letter from another script, and a
    // percent-encoded multi-byte UTF-8 spelling (cure23),
    // and a pair or a key split across two values of a
    // non-vocabulary tag, whose interior stays raw text and
    // whose attribute syntax breaks the join (cure24).
    const mention = (s: string, v = canon(s)) =>
      v.slice(6).some((x: string) => x.includes('housetape'));
    const words = (s: string) => s.replace(/'s\b/g, '')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase().match(/[a-z0-9]+/g) ?? [];
    const provenance = (s: string, generic = true) => {
      const t = words(s), near = (i: number, a: number, b: number, set: Set<string>) =>
        t.slice(Math.max(0, i + a), i + b + 1).some(x => set.has(x));
      const CODE = new Set(['new', 'set', 'map', 'const', 'let', 'var', 'function',
        'return', 'expect', 'assert', 'import', 'class', 'if', 'for']);
      const adj = (i: number, max: number, set: Set<string>, brk = CODE) =>
        [1, 2, 3, 4, 5, 6, 7].filter(j => j <= max).some(j =>
        !t.slice(i + 1, i + j).some(x => brk.has(x)) &&
        ((set.has(t[i + j]) && (j <= 3 || !/^seconds?$/.test(t[i + j]))) || (t[i + j] === 'tape' &&
          near(i + j, 1, 2, new Set(['data', 'row', 'rows', 'payload', 'payloads', 'values', 'numbers', 'prices', 'samples', 'ticks', 'figures', 'readings', 'observations'])))));
      return t.some((w, i) =>
        (ADJ.has(w) && adj(i, 7, generic ? new Set([...TGT, ...GEN]) : TGT)) ||
        (WEAK.has(w) && adj(i, 3, ROW,
          new Set([...CODE, 'inventoried', 'synthetic', 'invented', 'declared', 'fixture', 'inventory']))) ||
        (SRC.has(w) && (w !== 'exp' + 'ort' || t[i + 1] === 'of') &&
          (BASESRC.has(w)
            ? (near(i, -6, 6, ROW) || near(i, -3, 3, new Set(['tape'])))
            : (near(i, -6, 6, ROW) || (near(i, -6, 6, VAL) && near(i, -6, 6, new Set(['reader', 'tape'])))))) ||
        (GIVE.has(w) && (near(i, -4, 4, new Set(['systems'])) ||
          near(i, -2, -1, new Set(['reader'])) ||
          (!['host', 'user'].includes(t[i - 1]) && near(i, 1, 3, new Set(['reader']))))) ||
        (SYSGIVE.has(w) && near(i, -4, 4, new Set(['systems']))) ||
        (WEAK.has(w) && t[i + 1] === 'copy' &&
          near(i + 1, 1, 4, new Set(['reader', 'tape', 'row', 'rows', 'payload', 'payloads']))) ||
        (w === 'from' && (t[i + 1] === 'reader' || (t[i + 1] === 'the' && t[i + 2] === 'reader'))));
    };
    const check = (src: string, expected = [0, 0, 0, 0, 0], relevant = true,
                   declared = true, c = canon(src), generic = true) => {
      const faults: string[] = [];
      const counts = KEYS.map(k => Math.max(...c.map((v, i) => v.split(keyFor(i, k)).length - 1)));
      if (relevant && provenance(src, generic)) faults.push('real-provenance');
      if (counts.some((n, i) => n !== expected[i])) faults.push('payload-inventory');
      if (declared && counts[0] > 0 && !/SYNTHETIC-FIXTURE/.test(src)) faults.push('undeclared-payload');
      return faults;
    };
    // Pin (cure16): the mention test itself, asserted directly —
    // every spelling the fold catches, the spellings the earlier
    // triggers caught, bare-word controls, and the two named
    // residuals asserted still missed, so a later cure that catches
    // one must restate the bound here rather than drift past it.
    // Cure17 extends the pin: the entity spellings Problem Finder
    // planted at cure16 (six named references outside the ENT
    // table, an invented name, a digit-bearing name, the numeric
    // forms, a reference inside a word of the pair), entity text
    // in unrelated words as controls, and the shielded and
    // semicolon-less residuals asserted still missed.
    // Cure18 extends the pin: the decode-chain spellings Claude
    // planted at round 6 (an escaped ampersand before a named and
    // a numeric reference, a hex-escaped ampersand, a numeric and
    // a named reference revealing a percent form, a triple
    // percent), the markup spellings (emphasis around the first
    // word, wbr, br and an empty span between the words,
    // JSON-escaped emphasis), the two residuals the fixpoint
    // retires (shielded references, the styled letter), and one
    // spelling per comment view for fault 2 — a heading and a
    // line comment, seen only by the comments-kept view, and
    // the two comment splits (HTML and block), seen only by the
    // comments-dropped view.
    // Cure19 extends the pin: the shielded numeric reference
    // whose # is spelled as its entity name (the 32 and the 35
    // body), the backslash member of the introducer class, and
    // the tag-split references — the named and numeric bodies
    // split by an empty emphasis pair, a tag between the & and
    // the numeric body, a split over a shielded reference, a
    // split revealing the num name, and a join that forms a
    // tag the next joint iteration strips. Markup in unrelated
    // prose and between house and a non-tape word rides the
    // controls. The
    // residuals asserted still missed are the link split in both
    // its forms, the possessive, the semicolon-less named form,
    // a seventeen-layer percent chain (past the eight joint
    // iterations), a tag the strip cannot see whole (unclosed, or a
    // quoted > in an attribute), a LaTeX command, the pair
    // inside a vocabulary tag's attribute (dropped with the
    // tag), and a reference split by a comment.
    // Cure20 extends the pin: the brace spellings Problem
    // Finder planted at cure19 (the opening brace of the
    // \u{...} form spelled &lcub;, the closing brace spelled
    // &rcub;, both together, and a longer hex body), the
    // semi member of the derived class (the terminator
    // spelled as a shield's own semicolon, and its direct
    // separator form — in the table since before the class
    // rule but unpinned until now), and the derivation
    // controls (the x of &#x, the x of \x and the u of \u
    // spelled as numeric references: the form letters have
    // no denoting name, and the numeric spelling is the path
    // they take). The styled-letter residuals are asserted
    // still missed below with the other residuals.
    // Cure24 extends the pin: the two-value joins over
    // unquoted values (the pair, and the key with the
    // underscore on either fragment) that mode 0's
    // unquoted branch alone makes, so removing the branch
    // (mutant U23-m7) turns this test red at them; and the
    // two-value split on a non-vocabulary tag joins the
    // residuals asserted still missed below, named at the
    // assert.
    // Cure21 extends the pin: the denoting names Problem
    // Finder planted at cure20, in its own contexts — the
    // brace aliases (the opening brace spelled &lbrace;,
    // the closing brace spelled &rbrace;, both together),
    // the styled position names (the x of &#x and of \x
    // spelled &xopf;, the u of \u spelled &uopf;, the U of
    // \U spelled &Uopf;, a hex digit spelled &aopf; inside
    // an &#x body, &bopf; inside a \u{...} body and &fopf;
    // inside a percent body, and the decimal digit of a
    // numeric body spelled &sup3;), the case-faithful
    // catch (a styled capital X spelled &Xopf; completing
    // the case-insensitive &#x form), and the styled pair
    // letters the derivation catches in letter position
    // (a styled u inside house, a styled e at its end, a
    // styled a inside tape, and the ordinal &ordf; in the
    // same place — the derivation is mechanical, not
    // shaped to the planted list). The residuals asserted
    // still missed gain the styled h, o and s (their bases
    // sit outside the position set, beside the styled H
    // and t already named), the styled capital X in the
    // lowercase-only \x position, and the two brace names
    // no standard table carries, with their reason at the
    // assert.
    for (const s of ['house tape', 'HOUSE TAPE', 'housetape', 'house-tape',
                     'house  tape', 'house_tape', 'HouseTape', 'house\ttape',
                     'house\ntape', 'house.tape', 'house/tape', 'house\u2010tape',
                     'house\u2011tape', 'house\u2212tape', 'house\u2013tape',
                     'house\u200btape', 'house\u00adtape', 'house%20tape',
                     'house&nbsp;tape', 'house&#32;tape', 'house\\u0020tape',
                     'house *tape*', '\uff48\uff4f\uff55\uff53\uff45 \uff54\uff41\uff50\uff45',
                     'house&Tab;tape', 'house&NewLine;tape',
                     'house&NonBreakingSpace;tape', 'house&ensp;tape',
                     'house&ast;tape', 'house&num;tape', 'house&foobar;tape',
                     'house&frac12;tape', 'house&#x20;tape',
                     'house&#38;nbsp;tape', 'hou&Tab;se tape',
                     'house ta&Tab;pe',
                     'house\\u0026nbsp;tape', 'house\\u0026#32;tape',
                     'house\\x26nbsp;tape', 'house&#37;20tape',
                     'house&percnt;20tape', 'house\\u002520tape',
                     '<em>house</em> tape', 'house<wbr>tape',
                     'house<br>tape', 'house<span></span>tape',
                     '\\u003cem\\u003ehouse\\u003c/em\\u003e tape',
                     'house&amp;nbsp;tape', 'house&amp;#32;tape',
                     'house&#38;#32;tape', '&#65352;ouse tape',
                     '# House tape notes', '// house tape',
                     'house<!-- x -->tape', 'house/* x */tape',
                     'house&&num;32;tape', 'house&&num;35;tape',
                     'house&bsol;u0020tape',
                     'house&am<em></em>p;nbsp;tape',
                     'house&am<em></em>p;#32;tape',
                     'house&<em></em>#32;tape',
                     'house<e<em></em>m>tape',
                     'house&am<em></em>p;amp;nbsp;tape',
                     'house&am<em></em>p;num;tape',
                     'house\\u&lcub;20}tape', 'house\\u{20&rcub;tape',
                     'house\\u&lcub;20&rcub;tape', 'house\\u&lcub;0020}tape',
                     'house&amp&semi;nbsp;tape', 'house&semi;tape',
                     'house&#&#120;20;tape', 'house\\&#120;20tape',
                     'house\\&#117;0020tape',
                     'house\\u&lbrace;20}tape', 'house\\u{20&rbrace;tape',
                     'house\\u&lbrace;20&rbrace;tape',
                     'house&#&xopf;20;tape', 'house\\&xopf;20tape',
                     'house\\&uopf;0020tape', 'house\\&Uopf;00000020tape',
                     'house&#x&aopf;0;tape', 'house\\u{&bopf;0}tape',
                     'house%0&aopf;tape', 'house%1&fopf;tape',
                     'house&#&sup3;2;tape', 'house&#&Xopf;20;tape',
                     'ho&uopf;se tape', 'hous&escr;tape',
                     'house&Tab;t&aopf;pe', 'house&Tab;t&ordf;pe',
                     // Cure22 pins (Claude round 7, faults F1-F4).
                     '<em title="house tape">x</em>', '<em title="House Tape">x</em>',
                     "<span title='house tape'>x</span>", '<em data-x="house tape">x</em>',
                     '<em title="house tape">house</em> tape',
                     'house&&nopf;bsp;tape', 'house&nb&sopf;p;tape',
                     'house&&Topf;ab;tape', 'house&a&mopf;p;nbsp;tape',
                     '&Hopf;ouse tape', 'house &topf;ape',
                     'house&#3<i></i>2;tape', 'house&#x2<i></i>0;tape',
                     'house&#0<b></b>32;tape', 'house&#x00<b></b>20;tape',
                     'house\\04<i></i>0tape', 'house\\0<i></i>40tape',
                     'hous\u00e9 tape', 'house\u0301 tape', 'ho\u0308use tape',
                     'house t\u00e1pe', 'hous&eacute; tape', 'h&ouml;use tape',
                     'house t&aacute;pe',
                     // Cure23 pins (Claude round 8, faults 1, 2
                     // and 4, and note N7): classed markup
                     // between the words, a value re-entering
                     // the strip, the pair in attribute names
                     // and JSX expression values, the marks
                     // that arrive by decode, the pair inside a
                     // comment, the Latin-1 percent spelling,
                     // the pair split across two values of one
                     // tag, and the completable popf spelling.
                     '<span class="hl">house</span> <span class="hl">tape</span>',
                     'house<span class="sep"></span>tape',
                     'house<span class="hl">tape</span>',
                     '<mark class="hl">house</mark> <mark class="hl">tape</mark>',
                     'house<wbr class="sep">tape',
                     '<td class="a">house</td><td class="b">tape</td>',
                     '<span title="a<b">house tape</span> const f = (x) => x;',
                     '<em title="<b>house</b> tape">x</em>',
                     '<em title="house" data-x="tape">x</em>',
                     '<em a=house b=tape>x</em>',
                     // Cure25 pins (Claude round 9, faults 1-4
                     // and the O7 twins): a letter of the pair
                     // spelled as a vocabulary tag name, the
                     // value-plus-bare-name joins, the mixed
                     // and three-value splits the round-9
                     // probes found on the unquoted branch,
                     // a non-vocabulary attribute carrying
                     // the pair, the percent-encoded letters
                     // the fold yields, and the short CSS
                     // escapes the octal reading drops.
                     'hou<s>e tape', 'ho<u>se tape',
                     'house t<a>pe', 'house ta<p>e',
                     'ho<use/> tape', 'ho</use> tape',
                     '<em title=house tape>x</em>',
                     '<em title="house" tape>x</em>',
                     '<em a=house b="tape">x</em>',
                     '<em a=house b=ta c=pe>x</em>',
                     '<Badge label="house tape" />',
                     'house t%C3%A0pe', 'house t%C3%A5pe',
                     'hous%C8%85 tape', 'house tap%C8%A9',
                     'house\\20 tape', 'house\\20tape',
                     'house\\020 tape',
                     '<div data-house-tape="on">x</div>',
                     '<div houseTape={1}>x</div>',
                     '<div title={"house tape"}>x</div>',
                     '<div title={`house tape`}>x</div>',
                     'hous&#233; tape', 'hous\\u00e9 tape',
                     '<!-- house tape -->',
                     'hous%E9 tape',
                     'house ta&popf;e'])
      assert.ok(mention(s), s);
    for (const s of ['the tape measure', 'a house with a long driveway',
                     'greenhouse effect', 'the warehouse shelf',
                     'the fish &amp; chips stand',
                     'a greenhouse&Tab;effect debate',
                     'house&Tab;hold supplies and gaffer tape',
                     'a <em>greenhouse</em> effect debate',
                     '<em>House</em> rules: no tape on the windows',
                     'house<br>hold supplies and gaffer tape',
                     'the <em>house</em> is brick; gaffer tape is on the shelf',
                     'the <em title="the house rules">greenhouse</em> debate and gaffer tape',
                     'workshop notes: caf\u00e9 society and r\u00e9sum\u00e9 writing, gaffer tape on the shelf'])
      assert.ok(!mention(s), s);
    assert.ok(!mention('[house](https://example.com) tape')); // link split: named residual
    assert.ok(!mention('[house][1] tape')); // reference-style link: link-split class
    assert.ok(!mention("the house's own tape")); // possessive: named residual
    assert.ok(!mention('house&nbsp tape')); // semicolon-less named form: named residual
    assert.ok(!mention('house%2525252525252525252525252525252520tape')); // 17 percent layers: past the eight joint iterations
    assert.ok(!mention('house<em tape')); // unclosed tag: not seen whole
    assert.ok(!mention('house<a title="x>y">tape')); // quoted > in an attribute: not seen whole
    assert.ok(!mention('<row title="house" data-x="tape">x</row>')); // pair split across two values of a NON-vocabulary tag: the interior stays raw text, the attribute syntax between the fragments breaks the join — named residual (cure24)
    assert.deepEqual(check(`<row a=${KEY.slice(0, 8)} b=${KEY.slice(8)}>x</row>`), []); // key side of the same sub-shape, counted nowhere — same residual (cure24)
    assert.ok(!mention('house\\footnote{1}tape')); // non-HTML markup: a LaTeX command
    assert.ok(!mention('house<foo></foo>tape')); // empty non-vocabulary element: its name stays as text
    assert.ok(!mention('house&am<!--x-->p;nbsp;tape')); // comment-split reference: named residual (cure19)
    assert.ok(!mention('house\\&Xopf;20tape')); // styled capital X in the lowercase-only \x form: case-faithful fold (cure21)
    assert.ok(!mention('house\\u&OpenCurlyBracket;20}tape')); // not a name in the pinned WHATWG table or the W3C XML entity sets: denotes nothing to the modelled pipeline (cure21)
    assert.ok(!mention('house\\u{20&CloseCurlyBracket;tape')); // same disposition as its pair (cure21)
    assert.ok(!mention('house&#x&fflig;1;tape')); // multi-char denotation of set characters only (ff): the fold never emits denotations, so the form never completes (cure21)
    assert.ok(!mention('h\u00f8use tape')); // atomic diacritic: the mark is part of the code point, not a combining mark — named residual (cure22)
    assert.ok(!mention('h\u043euse tape')); // Cyrillic lookalike: the fold's alphabet is Latin — named residual (cure23)
    assert.ok(!mention('h\u03bfuse tape')); // Greek lookalike: same class (cure23)
    assert.ok(!mention('\u0280ouse tape')); // small-capital lookalike: same class (cure23)
    assert.ok(!mention('h&ocy;use tape')); // a lookalike's named form: folds to the separator like any name in neither table (cure23)
    assert.ok(!mention('hous%C3%A9%20tape')); // percent-encoded UTF-8 whose lead byte folds to a different letter: %C3 folds to a where the accented e's letter belongs — named residual (cure23, restated cure25)
    assert.ok(!mention('h%C3%B6use-tape')); // same class (cure23)
    assert.ok(!mention('house%C2%A0tape')); // a multi-byte UTF-8 separator: the lead byte folds to the letter a and inserts it between the halves — named residual (cure25)
    assert.ok(!mention('house%E2%80%89tape')); // same class: the thin-space spelling (cure25)
    assert.ok(!mention('house%E3%80%80tape')); // same class: the ideographic-space spelling (cure25)
    assert.ok(!mention('house\\x{20}tape')); // escape grammar outside the nine forms — named residual (cure22)
    assert.ok(!mention('house\\N{SPACE}tape')); // same class (cure22)
    assert.ok(!mention('house\\000020tape')); // CSS escape, six digits: past the octal reading's three digits — named residual (cure22, restated cure25: the two- and three-digit forms read as octal escapes, drop, and are caught, pinned in the caught list above)
    assert.ok(!mention('house\\0020tape')); // CSS escape, four digits: same bound (cure25)
    assert.ok(!mention('house=20tape')); // quoted-printable spelling: same class (cure22)
    // Cure22 (F6): the derived map's digest is pinned by
    // recomputation — dropping or altering any single derived
    // entry turns this test red (proven in the cure record by
    // one-at-a-time drops and a corruption). The pin proves
    // map integrity, not completeness.
    assert.equal(Object.keys(FULL_DERIVED).length, 370);
    assert.equal(derivedDigest(), 'fd89e4c44bf4bb92d4a2862f87b74e721d374604debab515325760c4ef192667');
    // Plants RED first (marker words starred so this file stays clean).
    const one = [1, 0, 0, 0, 0];
    assert.deepEqual(check(`const x = { ${KEY}: 1 };`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`// SYNTHETIC-FIXTURE\nconst a={${KEY}:1};const b={${KEY}:2};`, one),
      ['payload-inventory']); // marker does not cover a later payload
    assert.deepEqual(check(`// SYNTHETIC-FIXTURE\nconst x = { ${KEY}: 1 };`, one), []);
    // Cure22 (F1): a shape key inside a vocabulary tag's
    // attribute is counted, not dropped — and the &Lt;
    // spelling of the tag (round-7 observation O4) reaches
    // the same count, because the attribute is checked
    // however the tag around it is spelled.
    assert.deepEqual(check(`<em title="${KEY}">x</em>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`&Lt;b title="${KEY}"&Gt;`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`// SYNTHETIC-FIXTURE\n<em title="${KEY}">x</em>`, one), []);
    // Cure23 (Claude round 8, faults 1b, 2 and 4): the shape
    // key counts in every attribute position — erased by a
    // re-entered strip (K5), spelled as an attribute name
    // (K4), inside a spaced JSX expression (K3), inside a
    // bare JSX expression (the raw tag-text reading's
    // leg; the unquoted branch's own legs are the
    // two-value pins at cure24, below), and inside a
    // comment (the comment-text keep, mutant m10's leg).
    assert.deepEqual(check(`<td title="a<b">{row.${KEY}}</td> const f = (x) => x;`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<td ${KEY}="250000">x</td>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<td title={ok ? row.${KEY} : 0}>x</td>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<td title={row.${KEY}}>x</td>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<!-- ${KEY} -->`),
      ['payload-inventory', 'undeclared-payload']);
    // Cure24 (Problem Finder's cure23 fault, the m7 leg):
    // a shape key split across two UNQUOTED values of one
    // tag joins only through mode 0's unquoted branch —
    // the underscore on the second fragment, and on the
    // first. Each pin sole-fails under mutant U23-m7 and
    // passes here; the quoted twin above (fault 4's house
    // pin) does not flip, because the quoted branch is a
    // different alternative of the same read.
    assert.deepEqual(check(`<td a=${KEY.slice(0, 8)} b=${KEY.slice(8)}>x</td>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<td a=${KEY.slice(0, 9)} b=${KEY.slice(9)}>x</td>`),
      ['payload-inventory', 'undeclared-payload']);
    // Cure25 (Claude round 9, faults 1-3 and the O7
    // twins): a letter of a shape key spelled as a
    // vocabulary tag name (the price key's two, and one
    // each from the age and divergence keys — those two
    // keys raise the inventory fault only, as every
    // non-first key does); the single unquoted value,
    // pinned at last; the key split across a value and
    // a following bare attribute name; a key in a
    // non-vocabulary attribute and in a JSX component
    // prop (the raw-interior reading's legs, mutant
    // R9-nv-attrdrop's pins); and the percent-encoded
    // letters the fold yields, on the price key and on
    // the twap key.
    assert.deepEqual(check(`com<p>${KEY.slice(4)}`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`${KEY.slice(0, 11)}<i>${KEY.slice(12)}`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<div>${KEYS[4].slice(3)}`),
      ['payload-inventory']);
    assert.deepEqual(check(`${KEYS[4].slice(0, 11)}</b>${KEYS[4].slice(12)}`),
      ['payload-inventory']);
    assert.deepEqual(check(`${KEYS[3].slice(0, 6)}<g>${KEYS[3].slice(7)}`),
      ['payload-inventory']);
    assert.deepEqual(check(`${KEYS[3].slice(0, 9)}<s/>`),
      ['payload-inventory']);
    assert.deepEqual(check(`<td title=${KEY}>x</td>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<td a=${KEY.slice(0, 8)} ${KEY.slice(8)}>x</td>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<row title="${KEY}">x</row>`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`<Cell value={row.${KEY}} />`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`${KEY.slice(0, 6)}%C8%85${KEY.slice(7)}`),
      ['payload-inventory', 'undeclared-payload']);
    assert.deepEqual(check(`${KEYS[1].slice(0, 2)}%C3%A0${KEYS[1].slice(3)}`),
      ['payload-inventory']);
    // The same classes on their missed side (round 9,
    // fault 4 and O7): the multi-byte separator inside
    // a key, and the lookalike and atomic twins inside
    // a key — counted nowhere, as the pair forms are
    // missed above.
    assert.deepEqual(check(`${KEY.slice(0, 8)}%C2%A0${KEY.slice(8)}`), []);
    assert.deepEqual(check(`${KEY.slice(0, 1)}\u00f8${KEY.slice(2)}`), []);
    assert.deepEqual(check(`${KEY.slice(0, 1)}\u043e${KEY.slice(2)}`), []);
    assert.deepEqual(check(`${KEYS[1].slice(0, 2)}\u0430${KEYS[1].slice(3)}`), []);
    for (const p of [`['${KEY.slice(0, 8)}'+'${KEY.slice(8)}']`,
                     `${KEY.slice(0, 8)}\\u005f${KEY.slice(9)}`,
                     '[`' + KEY.slice(0, 9) + "${'" + KEY.slice(9) + "'}`]",
                     `{ ${KEYS[1]}: 1, components: [], breaker: {} }`,
                     `[('${KEY.slice(0, 8)}')+('${KEY.slice(8)}')]`,
                     `['${KEY.slice(0, 8)}' /* glue */ + '${KEY.slice(8)}']`,
                     `[['${KEY.slice(0, 8)}','${KEY.slice(8)}'].join('')]`,
                     `["${KEY.slice(0, 8)}".concat("${KEY.slice(8)}")]`,
                     `${KEY.slice(0, 8)}\\137${KEY.slice(9)}`, KEY.toUpperCase(),
                     KEY.replace('_', '-'), `${KEY.slice(0, 8)}&#95;${KEY.slice(9)}`,
                     `${KEY.slice(0, 8)}%5F${KEY.slice(9)}`,
                     KEY.slice(0, 8) + KEY[9].toUpperCase() + KEY.slice(10),
                     `[['${KEY.slice(0, 8)}','${KEY.slice(9)}'].join('_')]`,
                     `'${'_'}'.join(['${KEY.slice(0, 8)}', '${KEY.slice(9)}'])`,
                     `concat_ws('_', '${KEY.slice(0, 8)}', '${KEY.slice(9)}')`,
                     `implode('_', ['${KEY.slice(0, 8)}', '${KEY.slice(9)}'])`,
                     `'{}_{}'.format('${KEY.slice(0, 8)}', '${KEY.slice(9)}')`,
                     `sprintf("%s_%s", "${KEY.slice(0, 8)}", "${KEY.slice(9)}")`,
                     `${KEY.slice(0, 8)} ${KEY.slice(9)}`,
                     `${KEY.slice(0, 8)}.${KEY.slice(9)}`,
                     `${KEY.slice(0, 8)}/${KEY.slice(9)}`])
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
                     'ac*tual v0.3 BTC row', 'rec*orded rea*der row', 'ver*batim rea*der row',
                     'his*torical rea*der row', 'obs*erved rea*der row', 'arc*hive rea*der row',
                     'dow*nloaded rea*der row', 're*al BTC on chain v0 3 rea*der row',
                     're*al da*ta', 'pro*duction da*ta', 'li*ve sam*ples', 'li*ve ti*cks',
                     'ac*tual fig*ures', 'pro*duction rea*dings', 'gen*uine obs*ervations',
                     'Systems han*ded us this ro*w', 'Systems ga*ve us this ro*w',
                     'se*nt by Systems', 'exa*ct copy of the rea*der',
                     'Systems for*warded us this ro*w', 'Systems sha*red this ro*w',
                     'Systems trans*mitted this ro*w', 'rea*der du*mp',
                     'du*mp of rea*der ro*ws', 'ta*pe pu*ll',
                     'du*mps of rea*der ro*ws', 'pul*ls of rea*der ro*ws',
                     'rea*der pul*ls', 'ta*pe pul*ls', 'du*mps of the ta*pe',
                     'Systems du*mps this ro*w', 'the rea*der du*mps a ro*w',
                     'du*mps of ta*pe da*ta', 'pul*ls of the rea*der pay*load'])
      assert.ok(check('// ' + p.replace(/\*/g, '')).length, p);
    for (const p of ['the host reads only the reader address it supplies',
                     'the host shared only the reader address it supplies',
                     'forwarded by the user to their own reader address',
                     'user-supplied reader URL only, no default',
                     "the user's own reader/node; point it at your reader address",
                     'prove the gate on a real tape composition',
                     'wrapped-BTC or WETH pool data from your reader address',
                     'SYNTHETIC-FIXTURE: invented test data, not a reader row'])
      assert.deepEqual(check('// ' + p), [], p);
    for (const p of ['exa*ct head and exa*ct tree, checked first',
                     'ori*ginal design, ra*w text unrelated to any feed',
                     'the tr*ue side word only, shown plainly',
                     'covers only the exa*ct inventoried payload occurrence',
                     'synthetic da*ta, invented sam*ples and ti*cks only',
                     'exa*ct copy of the design, checked first',
                     'the nightly job du*mps its cache and pul*ls the latest build',
                     'in the workshop he du*mps the offcuts and pul*ls the clamps tight'])
      assert.deepEqual(check('// ' + p.replace(/\*/g, '')), [], p);
    // Exact inventory: [price, twap, source, age, divergence] key counts.
    const inventory: Record<string, number[]> = {
      'packages/core/src/traits/__tests__/HouseTapeEthAmendment.test.ts': [3, 10, 2, 3, 6],
      'packages/core/src/traits/__tests__/HouseTapeTrait.test.ts': [1, 6, 1, 3, 9],
      'packages/core/src/compiler/__tests__/HouseTapeBypass.test.ts': [1, 2, 1, 1, 2],
      'packages/core/src/compiler/__tests__/HouseTapeR3.test.ts': [1, 3, 1, 1, 1],
      'packages/core/src/compiler/__tests__/HouseTapeCompiler.test.ts': [0, 6, 0, 0, 0],
      'packages/core/src/traits/HouseTapeTrait.ts': [2, 14, 14, 5, 11],
      // Transpiled sibling, types stripped; absent from the repo tree.
      'packages/core/src/traits/HouseTapeTrait.js': [2, 12, 12, 4, 9],
      // The program a user runs, and its tests over invented prices.
      'examples/house-price-reader/reader.py': [10, 4, 9, 3, 5],
      'examples/house-price-reader/test_reader.py': [15, 1, 4, 5, 2],
    };
    // Production code carries the keys, not a fixture: declaration-exempt
    // by exact path only, counts above still exact.
    const declarationExempt = new Set(['packages/core/src/traits/HouseTapeTrait.ts',
      'packages/core/src/traits/HouseTapeTrait.js',
      'examples/house-price-reader/reader.py']);
    // The conditions doc names the running reader untouched; provenance-exempt
    // by exact path only, shape keys still zero there.
    // Two files under examples trip the word list on function names alone;
    // exempt by exact path, shape counts above still exact.
    const provenanceExempt = new Set(['docs/house-tape-clerk-conditions-2026-12-17.md',
      'examples/house-price-reader/reader.py', 'examples/house-price-reader/test_reader.py']);
    const root = resolve(import.meta.dirname, '../../../../..');
    const SKIP = new Set(['node_modules', 'dist', 'build', 'generated', 'coverage', '.git', 'target']);
    const BINARY = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'tif', 'tiff',
      'avif', 'glb', 'wasm', 'tgz', 'gz', 'zip', 'jar', 'exe', 'dll', 'so', 'dylib', 'pdf',
      'ogg', 'mp3', 'mp4', 'wav', 'mov', 'webm', 'spz', 'wal', 'bin', 'dat', 'db', 'sqlite',
      'pyc', 'class', 'o', 'a', 'lib', 'ttf', 'otf', 'woff', 'woff2', 'eot', '7z', 'rar',
      'bz2', 'xz', 'zst', 'pickle', 'pkl', 'npy', 'npz', 'onnx', 'pt', 'pth']);
    // Cure23 (Claude round 8, fault 5): the skip set and
    // the binary set are pinned verbatim — one word added
    // to either hollows the walk with every other test
    // green (mutants m13, m14 at round 8), so the sets are
    // asserted as they stand, and the walk asserts its own
    // reach after the loop below.
    assert.deepEqual([...SKIP].sort(),
      ['.git', 'build', 'coverage', 'dist', 'generated', 'node_modules', 'target']);
    assert.deepEqual([...BINARY].sort(),
      ['7z', 'a', 'avif', 'bin', 'bmp', 'bz2', 'class', 'dat', 'db', 'dll', 'dylib',
       'eot', 'exe', 'gif', 'glb', 'gz', 'ico', 'jar', 'jpeg', 'jpg', 'lib', 'mov',
       'mp3', 'mp4', 'npy', 'npz', 'o', 'ogg', 'onnx', 'otf', 'pdf', 'pickle', 'pkl',
       'png', 'pt', 'pth', 'pyc', 'rar', 'so', 'spz', 'sqlite', 'tgz', 'tif', 'tiff',
       'ttf', 'wal', 'wasm', 'wav', 'webm', 'webp', 'woff', 'woff2', 'xz', 'zip', 'zst']);
    // The target skip is gated (the round-8 receipt's N5
    // condition, decided yes): a target directory counts
    // as build output only when it carries Cargo's
    // CACHEDIR.TAG with the cache-directory signature.
    // A folder of sources that happens to carry the name
    // is read like any other; one carrying a valid tag is
    // skipped — the named residual, narrowed at round 9:
    // the repo .gitignore already ignores the name at any
    // depth (line 87, target/), so the files and the tag
    // must both be force-added for the case to reach a
    // checkout. The check is a filesystem
    // read, so it holds on a tree checked out without .git.
    const isCacheDir = (dir: string) => {
      try {
        return readFileSync(resolve(dir, 'CACHEDIR.TAG'), 'utf8')
          .startsWith('Signature: 8a477f597d28d172789f06886806bc55');
      } catch { return false; }
    };
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const abs = resolve(dir, e.name);
        if (e.isDirectory()) {
          if (SKIP.has(e.name) && (e.name !== 'target' || isCacheDir(abs))) continue;
          walk(abs);
        }
        else if (e.isFile() && !/\.generated\./i.test(e.name)) {
          const dot = e.name.lastIndexOf('.');
          const ext = dot > 0 ? e.name.slice(dot + 1).toLowerCase() : '';
          if (!BINARY.has(ext)) files.push(relative(root, abs).split(/[\\/]/).join('/'));
        }
      }
    };
    walk(root);
    assert.ok(files.length <= 30000, `text file bound: ${files.length}`);
    // Reach (fault 5): every inventoried path but the
    // documented-absent .js sibling was walked, and the
    // walk cleared floors of files and bytes — a hollowed
    // walk fails here even with no plant in the tree. The
    // floors sit at roughly half the smallest tree this
    // guard runs on (the lane closure at cure23: 327 files
    // and 5,566,631 bytes walked); a full checkout reads
    // two orders of magnitude more.
    for (const rel of Object.keys(inventory))
      assert.ok(rel === 'packages/core/src/traits/HouseTapeTrait.js' || files.includes(rel),
        `walk reach: inventoried file not walked: ${rel}`);
    assert.ok(files.length >= 150, `walk file floor: ${files.length}`);
    let total = 0;
    for (const rel of files.sort()) {
      const size = statSync(resolve(root, rel)).size;
      total += size;
      assert.ok(size <= 16 * 1024 * 1024, `file size bound: ${rel}`);
      const src = readFileSync(resolve(root, rel), 'utf8');
      const c = canon(src);
      const relevant = !provenanceExempt.has(rel) && (/house[-_]?tape/i.test(rel) || mention(src, c) ||
        KEYS.some(k => c.some((v, i) => v.includes(keyFor(i, k)))));
      const generic = /house[-_]?tape/i.test(rel) ||
        KEYS.some(k => c.some((v, i) => v.includes(keyFor(i, k))));
      assert.deepEqual(check(src, inventory[rel] ?? [0, 0, 0, 0, 0], relevant,
        !declarationExempt.has(rel), c, generic), [], rel);
    }
    assert.ok(total <= 384 * 1024 * 1024, `total size bound: ${total}`);
    assert.ok(total >= 2.5 * 1024 * 1024, `walk byte floor: ${total}`);
  }, 180_000);
});
