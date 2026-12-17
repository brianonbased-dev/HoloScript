/**
 * BTC/ETH amendment proof (2026-12-17 clerk conditions; not Lawyer's six).
 * Real reader v0.3 second rows, 2026-12-16T23:59:59Z, Systems-supplied.
 * Host payload is unauthenticated; no endpoint/fetch/default/demo data ships.
 */
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import * as HT from '../HouseTapeTrait';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const m = HT as any;
const ETH = {
  "type": "second",
  "t": 1797465599,
  "asset": "ETH",
  "computed_price": 1355.647961777876,
  "computed_src": "wmean",
  "twap_15m": 1355.115633254492,
  "twap_age_s": 58.1,
  "components": [
    {
      "pool": "ethereum:WETH/USDC@0x8ad599c3",
      "chain": "ethereum",
      "wrapper": "WETH",
      "quote": "USDC",
      "price": 1355.2366441500649,
      "twap": 1354.980135240968,
      "corrected": false
    },
    {
      "pool": "ethereum:WETH/USDT@0x11b815ef",
      "chain": "ethereum",
      "wrapper": "WETH",
      "quote": "USDT",
      "price": 1358.4732102159217,
      "twap": 1355.5291060197837,
      "corrected": false
    },
    {
      "pool": "base:WETH/USDC@0x6c561b44",
      "chain": "base",
      "wrapper": "WETH",
      "quote": "USDC",
      "price": 1355.494881062793,
      "twap": 1355.115633254492,
      "corrected": false
    }
  ],
  "crosscheck": null,
  "crosscheck_source": "second-pool-divergence",
  "breaker": {
    "state": "ok",
    "divergence_bp": 10.028545109231565
  },
  "version": "0.3"
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const BTC: any = {
  "type": "second",
  "t": 1797465599,
  "asset": "BTC",
  "computed_price": 44029.254123984276,
  "computed_src": "wmean",
  "twap_15m": 44042.72109919808,
  "twap_age_s": 58.1,
  "components": [
    {
      "pool": "ethereum:WBTC/USDC@0x99ac8ca7",
      "chain": "ethereum",
      "wrapper": "WBTC",
      "quote": "USDC",
      "price": 44035.801826082825,
      "twap": 44031.59891675512,
      "corrected": true
    },
    {
      "pool": "ethereum:WBTC/USDT@0x9db9e0e5",
      "chain": "ethereum",
      "wrapper": "WBTC",
      "quote": "USDT",
      "price": 44055.541478692336,
      "twap": 44053.843281641035,
      "corrected": true
    },
    {
      "pool": "ethereum:WBTC/WETH@0x4585fe77",
      "chain": "ethereum",
      "wrapper": "WBTC",
      "quote": "WETH",
      "price": 44019.6463116261,
      "twap": 44074.88978264737,
      "corrected": true
    },
    {
      "pool": "ethereum:cbBTC/USDC@0x54e58c98",
      "chain": "ethereum",
      "wrapper": "cbBTC",
      "quote": "USDC",
      "price": 43983.137300012226,
      "twap": 43996.521646017325,
      "corrected": false
    },
    {
      "pool": "ethereum:cbBTC/WETH@0x15aa0158",
      "chain": "ethereum",
      "wrapper": "cbBTC",
      "quote": "WETH",
      "price": 44050.04393478116,
      "twap": 44123.52895369437,
      "corrected": false
    },
    {
      "pool": "base:cbBTC/USDC@0xfbb6eed8",
      "chain": "base",
      "wrapper": "cbBTC",
      "quote": "USDC",
      "price": 43999.431174491154,
      "twap": 43952.549312782125,
      "corrected": false
    }
  ],
  "crosscheck": null,
  "crosscheck_source": "second-pool-divergence",
  "breaker": {
    "state": "ok",
    "divergence_bp": 8.262748981747777
  },
  "version": "0.3"
};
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
  assert.match(b.text, /UNKNOWN/);
  assert.ok(b.reading.reason && b.reading.recovery);
  assert.equal(b.reading.reader_value, null);
  assert.equal(b.reading.twap_15m, null);
};

describe('house tape BTC/ETH display consumer', () => {
  it('clean real ETH and BTC rows, WETH label, age and computed_src, no pool median claim', () => {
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
    for (const v of [0,-1,NaN,'1355',null]) { const p=clone(ETH); p.computed_price=v; bad(show(p),'invalid'); }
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
    const h={version:'0.3',assets:{BTC:{computed:44029.25,twap_15m:44042.72,breaker:{state:'ok',divergence_bp:8.3},pools:6,age_s:1}}};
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
    assert.doesNotMatch(b.text,/1355\.64/);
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
});
