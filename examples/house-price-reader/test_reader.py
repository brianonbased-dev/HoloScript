# Copyright 2026 Brian's AI Ride Contributors
# Licensed under the Apache License, Version 2.0. See LICENSE beside this file.
# Ported from fifteen-minute-ride (Apache 2.0); changes made: the
# tests for the removed backup were dropped and comments were reworded.
"""Fault-first tests for the house price reader.

Run: python -m pytest
The construction these pin: factory-resolved Uniswap v3 pools, median
across pool sets, observe() TWAP, second-pool divergence breaker,
wrapper correction, window aggregation. SYNTHETIC-FIXTURE:
every price here is invented; no recorded data.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reader as R
import variants as V


def sqrt_for_price(price_token1_per_token0_whole, dec0, dec1):
    raw = price_token1_per_token0_whole * (10 ** (dec1 - dec0))
    return int(math.sqrt(raw) * (1 << 96))


def test_price_asset_token0():
    # WBTC(8) is token0, USDC(6) token1 in the resolved pool; $48,000
    s = sqrt_for_price(48000.0, 8, 6)
    got = R.price_from_sqrt(s, 8, 6, True)
    assert abs(got - 48000.0) < 1.0


def test_price_asset_token1_inverts():
    # Same economics, asset as token1: quote token0 per asset token1
    s = sqrt_for_price(1 / 48000.0, 6, 8)
    got = R.price_from_sqrt(s, 8, 6, False)
    assert abs(got - 48000.0) < 1.0


def test_price_weth_orientation_18_decimals():
    # ETH $3,000: WETH(18) token0, USDC(6) token1
    s = sqrt_for_price(3000.0, 18, 6)
    got = R.price_from_sqrt(s, 18, 6, True)
    assert abs(got - 3000.0) < 0.5


def test_twap_flat_price():
    # constant tick for $48,000 (WBTC/USDC orientation): tick = log_{1.0001}(raw)
    raw = 48000.0 * (10 ** (6 - 8))
    tick = math.log(raw) / math.log(1.0001)
    cum_then = int(tick * 1000)
    cum_now = int(tick * (1000 + 900))
    got = R.twap_price_from_cumulatives(cum_then, cum_now, 900, 8, 6, True)
    assert abs(got - 48000.0) / 48000.0 < 0.001


def test_twap_negative_tick():
    # a pair whose raw price is < 1 has a negative tick; the mean must
    # survive signed cumulative arithmetic
    raw = 0.02
    tick = math.log(raw) / math.log(1.0001)
    cum_then = int(tick * 500)
    cum_now = int(tick * 1400)
    got = R.twap_price_from_cumulatives(cum_then, cum_now, 900, 6, 6, True)
    assert abs(got - raw) / raw < 0.002


def test_median_and_divergence():
    assert R.median([1, 2, 9]) == 2
    assert R.median([]) is None
    assert abs(R.divergence_bp(48000, 48100) - 20.8) < 0.2
    assert R.divergence_bp(None, 5) is None


def test_breaker_states():
    assert R.breaker_state(48000, 48050, 5)[0] == "ok"
    assert R.breaker_state(48000, 49000, 5)[0] == "tripped"     # ~206 bp
    assert R.breaker_state(48000, None, 5)[0] == "single_set"
    assert R.breaker_state(None, None, 5)[0] == "no_data"
    assert R.breaker_state(48000, 48050, 90)[0] == "stale"


def test_wrapper_correction():
    p, c = R.apply_wrapper_correction(48000.0, "WBTC", 0.9985)
    assert c and abs(p - 47928.0) < 1.0
    p, c = R.apply_wrapper_correction(48000.0, "WBTC", None)
    assert not c and p == 48000.0
    p, c = R.apply_wrapper_correction(48000.0, "cbBTC", 0.9985)
    assert not c and p == 48000.0


def test_window_summary_counts_and_average():
    rows = []
    for i in range(900):
        state = "tripped" if 100 <= i < 103 else "ok"
        rows.append({"asset": "BTC", "computed_price": 48000.0 + i,
                     "breaker": {"state": state}})
    rows[0]["computed_price"] = None            # one missing second
    s = R.window_summary("BTC", 1796400000, rows, {"ethereum": list(range(100, 175))})
    assert s["seconds_present"] == 899
    assert s["breaker_trips"] == 1 and s["seconds_tripped"] == 3
    expect = sum(48000.0 + i for i in range(900) if i != 0) / 899
    assert abs(s["win_avg"] - expect) < 1e-6
    assert s["blocks_missed"]["ethereum"] == 0
    s2 = R.window_summary("BTC", 1796400000, rows, {"ethereum": [100, 101, 104]})
    assert s2["blocks_missed"]["ethereum"] == 2


# ------------------------------------------------------------- accrual counters

def _rows(prices):
    return [{"computed_price": p} for p in prices]


def test_accrual_counts_each_closed_window():
    acc = {"windows": {"BTC": 0, "ETH": 0}, "stress_day": False, "stress_first_ts": None}
    R.note_window_close(acc, "BTC", _rows([100.0, 100.2]), 1000)
    R.note_window_close(acc, "BTC", _rows([100.2, 100.1]), 1900)
    R.note_window_close(acc, "ETH", _rows([50.0, 50.1]), 1000)
    assert acc["windows"] == {"BTC": 2, "ETH": 1}
    assert acc["stress_day"] is False


def test_accrual_stress_window_up_move_sets_flag_once():
    acc = {"windows": {"BTC": 0, "ETH": 0}, "stress_day": False, "stress_first_ts": None}
    R.note_window_close(acc, "BTC", _rows([100.0, 101.5]), 1000)  # +1.5%
    assert acc["stress_day"] is True and acc["stress_first_ts"] == 1000
    R.note_window_close(acc, "BTC", _rows([101.5, 103.5]), 1900)  # again — first ts stands
    assert acc["stress_first_ts"] == 1000


def test_accrual_stress_window_down_move_sets_flag():
    acc = {"windows": {"BTC": 0, "ETH": 0}, "stress_day": False, "stress_first_ts": None}
    R.note_window_close(acc, "ETH", _rows([200.0, 197.6]), 1000)  # -1.2%
    assert acc["stress_day"] is True


def test_accrual_quiet_window_and_thin_window_do_not_set_flag():
    acc = {"windows": {"BTC": 0, "ETH": 0}, "stress_day": False, "stress_first_ts": None}
    R.note_window_close(acc, "BTC", _rows([100.0, 100.9]), 1000)  # +0.9% — under the bar
    R.note_window_close(acc, "BTC", _rows([100.9]), 1900)         # one price — cannot speak
    R.note_window_close(acc, "BTC", _rows([None, None]), 2800)     # no prices
    assert acc["stress_day"] is False
    assert acc["windows"]["BTC"] == 3


def test_dockerfile_copies_variants_module():
    # reader.py imports variants at boot; if the image omits it, the
    # import guard degrades the shadow to "shadow-unavailable" and the
    # variants record silently never writes. Pin the image contract.
    dockerfile = os.path.join(os.path.dirname(os.path.abspath(__file__)), "Dockerfile")
    with open(dockerfile, encoding="utf-8") as f:
        text = f.read()
    copies = [l for l in text.splitlines() if l.strip().startswith("COPY")]
    assert any("variants.py" in l for l in copies), copies


# ------------------------------------------------------------- fee tiers (shadow-2)

class _FactoryRpc:
    """Stub factory + pool reads for one pair at every tier: each tier
    resolves to its own pool address; liquidity is deepest at 500."""
    TOK_A = "0x" + "a" * 40
    TOK_B = "0x" + "b" * 40
    LIQ = {100: 10, 500: 9999, 3000: 500, 10000: 1}

    def batch(self, calls, **_kw):  # 0.4: budget/phase kwargs
        out = []
        for _m, params in calls:
            to, data = params[0]["to"], params[0]["data"]
            if data.startswith("0x1698ee82"):            # getPool
                fee = int(data[-64:], 16)
                out.append("0x" + "0" * 24 + format(fee, "040x"))
            elif data.startswith("0x0dfe1681"):          # token0
                out.append("0x" + "0" * 24 + self.TOK_A[2:])
            elif data.startswith("0xd21220a7"):          # token1
                out.append("0x" + "0" * 24 + self.TOK_B[2:])
            elif data.startswith("0x1a686502"):          # liquidity
                fee = int(to, 16)
                out.append("0x" + format(self.LIQ[fee], "064x"))
            else:
                out.append(None)
        return out


def test_discovery_stamps_the_winning_tiers_fee():
    tokens = {"WBTC": (_FactoryRpc.TOK_A, 8), "USDC": (_FactoryRpc.TOK_B, 6)}
    pools = R.discover_pools("ethereum", _FactoryRpc(), tokens,
                             specs=[("BTC", "WBTC", "USDC")])
    assert len(pools) == 1
    assert pools[0].fee == 500, f"winner carries fee {pools[0].fee}, not the deepest tier's 500"


def test_enrich_carries_the_fee_into_variant_inputs():
    entry = {"components": [{"pool": "ethereum:WBTC/USDC@0x1", "price": 100.0}],
             "_shadow": {"ethereum:WBTC/USDC@0x1": {"depth_usd": 5.0, "twap60": 99.0, "fee": 3000}}}
    out = R._enrich(entry)
    assert out[0]["fee"] == 3000
    assert "fee" not in entry["components"][0], "the live component dict stays unstamped"


# ---------------- the live-value switch (0.2) ----------------
# The live computed is the variants module's wmean arm (depth-weighted
# mean), never the pooled median, whenever the weighted construction
# can compute. These tests are the switch's resurrection guard.

def _comps(prices, depths):
    comps = [{"pool": f"p{i}", "price": p} for i, p in enumerate(prices)]
    shadow = {f"p{i}": {"depth_usd": d, "twap60": None, "fee": 500}
              for i, d in enumerate(depths)}
    return comps, shadow


def test_live_value_is_the_depth_weighted_mean_not_the_median():
    # two deep pools straddle, one thin pool sits at the low print:
    # the median takes the thin pool's price; wmean takes the depth's.
    comps, shadow = _comps([100.0, 104.0, 100.0], [1e6, 1e6, 1e3])
    value, src = R.live_value(comps, shadow, [100.0, 104.0, 100.0])
    assert src == "wmean"
    assert abs(value - 102.0) < 0.05, value
    assert value != 100.0  # the median's answer — the flat one


def test_live_value_moves_when_a_deep_pool_reprints():
    # a still median in miniature: every pool at 100, then the
    # deepest pool prints 103 — the median stays 100 (two pools still
    # sit there); the live value must move the second the print lands.
    comps, shadow = _comps([100.0, 100.0, 100.0], [3e6, 1e6, 1e6])
    v0, _ = R.live_value(comps, shadow, [100.0, 100.0, 100.0])
    comps2, _ = _comps([103.0, 100.0, 100.0], [3e6, 1e6, 1e6])
    v1, src = R.live_value(comps2, shadow, [103.0, 100.0, 100.0])
    assert src == "wmean" and v0 == 100.0
    assert abs(v1 - 101.8) < 0.05, v1  # 0.6 of the depth moved +3


def test_live_value_falls_back_to_the_median_without_depth():
    comps, shadow = _comps([100.0, 104.0, 100.0], [None, None, None])
    value, src = R.live_value(comps, shadow, [100.0, 104.0, 100.0])
    assert src == "median-fallback" and value == 100.0


def test_reader_version_stamps_the_switch():
    # the record splits on the version: 0.1 = pooled median,
    # 0.2 = wmean with the swapped depth decimals,
    # 0.3 = wmean with the decimals in token order
    assert R.READER_VERSION == "0.5"  # 0.5 pace on the 0.4 deadline construction


# ------------------------------------------------- depth decimals
# depth_usd scales its sides by the TOKEN0/TOKEN1 decimals; the
# caller holds asset/quote terms. depth_for_pool flips BOTH the
# decimals and the USD rates into token order when the asset is
# token1. The 0.2 construction flipped only the rates, so every
# token1-asset pool's depth was scaled by the wrong side's
# decimals — cbBTC/WETH's WETH side by 10^8 instead of 10^18.

def test_depth_decimals_follow_token_order():
    # cbBTC/WETH (ethereum): token0 = WETH (18 dec), token1 = cbBTC
    # (8 dec); the asset is token1. Price: cbBTC per WETH, whole.
    liq = 2 * 10**15
    sqrt_p = sqrt_for_price(3300.0 / 47500.0, 18, 8)
    got = R.depth_for_pool(liq, sqrt_p, 8, 18, False, 47500.0, 3300.0)
    want = V.depth_usd(liq, sqrt_p, 18, 8, 3300.0, 47500.0)
    assert got == want
    # the sane band: the swapped form returns ~10^16 for this pool
    assert 0 < got < 10**9
    # a token0-asset pool (WBTC/USDC) passes straight through
    sqrt2 = sqrt_for_price(47500.0, 8, 6)
    got2 = R.depth_for_pool(liq, sqrt2, 8, 6, True, 47500.0, 1.0)
    assert got2 == V.depth_usd(liq, sqrt2, 8, 6, 47500.0, 1.0)


def test_depth_rejects_non_finite():
    # the finite-depth check: a depth that is not a finite
    # number never enters the weights — the pool contributes none
    # (depth None), on either orientation.
    sqrt_p = sqrt_for_price(47500.0, 8, 6)
    # an overflowing side: sqrt_p at the uint256 ceiling drives the
    # token1 side to inf in the unguarded math
    huge = (1 << 256) - 1
    assert R.depth_for_pool(10**300, huge, 8, 6, True, 47500.0, 1.0) is None
    assert R.depth_for_pool(10**300, huge, 6, 8, False, 47500.0, 1.0) is None
    # non-finite inputs are refused, not propagated
    assert R.depth_for_pool(10**16, sqrt_p, 8, 6, True,
                            float("nan"), 1.0) is None
    assert R.depth_for_pool(10**16, sqrt_p, 8, 6, True,
                            47500.0, float("inf")) is None
    # and a finite depth still computes
    assert R.depth_for_pool(10**16, sqrt_p, 8, 6, True,
                            47500.0, 1.0) > 0


def test_no_pool_carries_the_wmean():
    # the six BTC pools at plausible shapes (price token1-per-token0
    # in whole units; L the v3 liquidity): under the corrected
    # decimals no pool's depth — the wmean weight — passes 90%.
    pools = [
        # (asset_dec, quote_dec, asset_is_token0, price, asset_usd, quote_usd, L)
        (8, 6, True, 47500.0, 47500.0, 1.0, 4 * 10**16),          # WBTC/USDC
        (8, 6, True, 47500.0, 47500.0, 1.0, 3 * 10**16),          # WBTC/USDT
        (8, 18, True, 47500.0 / 3300.0, 47500.0, 3300.0, 5 * 10**16),  # WBTC/WETH
        (8, 6, False, 1.0 / 47500.0, 47500.0, 1.0, 2 * 10**15),   # cbBTC/USDC eth
        (8, 18, False, 3300.0 / 47500.0, 47500.0, 3300.0, 10**15),     # cbBTC/WETH
        (8, 6, False, 1.0 / 47500.0, 47500.0, 1.0, 3 * 10**16),   # cbBTC/USDC base
    ]
    depths = []
    for dec_a, dec_q, is_t0, price, a_usd, q_usd, liq in pools:
        # sqrt_for_price takes TOKEN-order decimals and price
        dec0, dec1 = (dec_a, dec_q) if is_t0 else (dec_q, dec_a)
        sqrt_p = sqrt_for_price(price, dec0, dec1)
        depths.append(R.depth_for_pool(liq, sqrt_p, dec_a, dec_q,
                                       is_t0, a_usd, q_usd))
    total = sum(depths)
    assert total > 0
    assert max(d / total for d in depths) <= 0.90


def test_window_row_stamps_strike_and_settle_constructions():
    rows = [{"computed_price": 100.0 + i, "computed_src": "wmean",
             "breaker": {"state": "ok"}, "t": 1000 + i} for i in range(10)]
    w = R.window_summary("BTC", 1000, rows, {}, strike_src="median-fallback")
    assert w["settle_src"] == "wmean"          # this window's own seconds
    assert w["strike_src"] == "median-fallback"  # the pre-window minute
    assert w["version"] == "0.5"
    rows[3]["computed_src"] = "median-fallback"
    w2 = R.window_summary("BTC", 1000, rows, {}, strike_src=None)
    assert w2["settle_src"] == "mixed" and w2["strike_src"] is None


# ---------------- per-chain age gate ----------------

def test_stale_primary_ages_out_of_the_gate():
    # The staged freeze: Ethereum's endpoint dead at the block poll —
    # its samples froze 210s old while Base rode at 3s. The gate ages
    # the primary out and reads stale; the pre-fix gate read the
    # freshest chain's age (3s) and stamped the frozen value fresh.
    ages = {R.ETHEREUM: 210.0, R.BASE: 3.0}
    samples = {R.ETHEREUM: {"p": 1}, R.BASE: {"p": 2}}
    assert set(R.live_samples(samples, ages)) == {R.BASE}
    state, _ = R.breaker_state(48000.0, 47900.0, ages[R.ETHEREUM])
    assert state == "stale"


def test_stale_crosscheck_ages_out_primary_still_contributes():
    ages = {R.ETHEREUM: 4.0, R.BASE: 90.0}
    samples = {R.ETHEREUM: {"p": 1}, R.BASE: {"p": 2}}
    assert set(R.live_samples(samples, ages)) == {R.ETHEREUM}
    state, _ = R.breaker_state(48000.0, None, ages[R.ETHEREUM])
    assert state == "single_set"


def test_chain_ages_read_each_chains_own_clock():
    blocks = {R.ETHEREUM: (100, 900.0), R.BASE: (200, 990.0)}
    assert R.chain_ages(blocks, 1000.0) == {R.ETHEREUM: 100.0, R.BASE: 10.0}


# ---------------- sampling observability ----------------

def test_rpc_chunk_errors_are_logged_rate_limited_without_secrets(
        monkeypatch, capsys):
    import urllib.error
    rpc = R.Rpc(
        "https://user:pass@rpc.example:8443/v2/SECRET?key=SECRET",
        chain="ethereum")
    ticks = iter([0.0, 25.0, 25.0, 50.0,
                  50.0, 51.0, 51.0, 52.0,
                  120.0, 121.0, 121.0, 122.0])
    monkeypatch.setattr(R.time, "monotonic", lambda: next(ticks))
    monkeypatch.setattr(R.time, "sleep", lambda _s: None)
    monkeypatch.setattr(
        rpc, "_batch_once",
        lambda chunk, timeout=5.0: (_ for _ in ()).throw(
            urllib.error.URLError("SECRET transport detail")))
    assert rpc.batch([("eth_blockNumber", [])]) == [None]
    assert rpc.batch([("eth_blockNumber", [])]) == [None]
    out = capsys.readouterr().out
    assert out.count("[rpc]") == 2          # attempt 1 + retry, then limited
    assert "chain=ethereum" in out
    assert "endpoint=https://rpc.example:8443" in out
    assert "chunk=0" in out and "calls=1" in out
    assert "attempt=1" in out and "attempt=2" in out
    assert "error=URLError" in out and "duration_s=25.000" in out
    assert "SECRET" not in out and "pass" not in out and "/v2/" not in out
    assert rpc.batch([("eth_blockNumber", [])]) == [None]
    later = capsys.readouterr().out
    assert later.count("[rpc]") == 2 and "suppressed=1" in later


def test_sampling_diagnostics_keep_current_and_last_attempt():
    state = R.State()
    R.begin_sampling_attempt(state, "ethereum", "ethereum", 100.0)
    R.update_sampling_attempt(
        state, "ethereum", phase="sampling", block=123,
        sample_started_at=102.0)
    assert state.sampling["ethereum"]["current"]["phase"] == "sampling"
    R.finish_sampling_attempt(
        state, "ethereum", status="complete", ended_at=160.5,
        sample_ended_at=160.0, receipt_at=160.5, block_stamp_at=100.0)
    diag = state.sampling["ethereum"]
    assert diag["current"] is None
    assert diag["last"]["sample_duration_s"] == 58.0
    assert diag["last"]["stamp_lag_s"] == 60.5
    assert diag["last"]["attempt_duration_s"] == 60.5
    R.begin_sampling_attempt(state, "ethereum", "ethereum", 200.0)
    R.finish_sampling_attempt(state, "ethereum", status="no_sample",
                              ended_at=201.0, block=123)
    assert state.sampling["ethereum"]["last"]["status"] == "no_sample"
    assert state.sampling["ethereum"]["last_sample"]["receipt_at"] == 160.5


def test_chain_loop_diagnostics_do_not_move_freshness_stamp(monkeypatch):
    # 0.4 fixture: real iteration machinery on a fake clock/RPC (the old
    # monkeypatched discover/sample and 60s receipt are exactly what the
    # 20s publish deadline now discards). Freshness keeps loop-start.
    clock = _Clock(100.0).install(monkeypatch)
    rpc = _FakeRpc(clock); state = R.State()
    monkeypatch.setattr(R.time, "sleep",
                        lambda _s: (_ for _ in ()).throw(KeyboardInterrupt()))
    try:
        R.chain_loop("ethereum", rpc, state, "/tmp", specs=_SPEC1)
    except KeyboardInterrupt:
        pass
    assert state.chain_block["ethereum"] == (123, 100.0)
    last = state.sampling["ethereum"]["last"]
    assert last["status"] == "complete" and last["block"] == 123
    assert last["block_stamp_at"] == 100.0
    body = R.health_body(state, now=101.5)
    assert body["chains"]["ethereum"] == {"block": 123, "age_s": 1.5}
    assert body["version"] == "0.5"


# ================= Reader 0.4 fault-first plants (pins 1-8) =================
# Fake clocks and fake POSTs only: no network, no real sleep.  A scripted
# action is consumed per HTTP POST attempt; unscripted POSTs answer from
# the call shapes (block / factory / validation / slot0 / liquidity /
# observe), so chunk composition is the production code's own.
import copy as _copy
import email.message as _emsg
import hashlib as _hashlib
import urllib.error as _uerr


class _Clock:
    def __init__(self, wall=100000.0):
        self.wall, self.mono, self.sleeps = float(wall), 0.0, []
    def install(self, monkeypatch):
        monkeypatch.setattr(R.time, "time", lambda: self.wall)
        monkeypatch.setattr(R.time, "monotonic", lambda: self.mono)
        monkeypatch.setattr(R.time, "sleep", self.sleep)
        return self
    def advance(self, s):
        self.wall += s; self.mono += s
    def sleep(self, s):
        self.sleeps.append(s); self.advance(s)


class _FakeRpc(R.Rpc):
    def __init__(self, clock, chain="ethereum"):
        super().__init__("https://rpc.example.invalid", chain=chain)
        self.clock, self.script, self.posts, self.timeouts = clock, [], [], []
        self.block = 123
        self.discovery_present = True
        self.liquidity = 10 ** 18
        self.none_slot0, self.zero_slot0 = set(), set()
        self.none_observe, self._tokens = set(), {}
    def _batch_once(self, calls, timeout=5.0):
        a = self.script.pop(0) if self.script else {}
        self.posts.append(list(calls)); self.timeouts.append(timeout)
        if a.get("on_call"): a["on_call"]()
        self.clock.advance(a.get("advance", 0.0))
        if "rate" in a:
            h = _emsg.Message()
            for v in a["rate"]: h["Retry-After"] = v
            raise _uerr.HTTPError(self.url, 429, "rate", h, None)
        if a.get("fail"): raise _uerr.URLError("planted")
        if "results" in a: return a["results"]
        out = []
        for method, params in calls:
            if method == "eth_blockNumber":
                out.append(a.get("block", hex(self.block))); continue
            to, data = params[0]["to"], params[0]["data"]
            sel = data[:10]
            if sel == R.SEL["getPool"]:
                fee = int(data[-64:], 16)
                if not a.get("present", self.discovery_present) or fee != 500:
                    out.append("0x" + "0" * 64); continue
                addr = "0x" + _hashlib.sha1(data[:-64].encode()).hexdigest()[:40]
                t0 = "0x" + data[10:74][-40:]; t1 = "0x" + data[74:138][-40:]
                self._tokens[addr] = (t0, t1)
                out.append("0x" + "0" * 24 + addr[2:])
            elif sel == R.SEL["token0"]:
                out.append("0x" + "0" * 24 + self._tokens[to][0][2:])
            elif sel == R.SEL["token1"]:
                out.append("0x" + "0" * 24 + self._tokens[to][1][2:])
            elif sel == R.SEL["liquidity"]:
                out.append("0x" + format(a.get("liquidity", self.liquidity), "064x"))
            elif sel == R.SEL["slot0"]:
                out.append(None if to in a.get("none_slot0", self.none_slot0)
                           else "0x" + "0" * 128 if to in self.zero_slot0
                           else "0x" + format(1 << 96, "064x") + "0" * 64)
            elif sel == R.SEL["observe"]:
                if to in a.get("none_observe", self.none_observe): out.append(None)
                else:
                    words = [32, 3, 0, 0, 0]
                    out.append("0x" + "".join(format(w, "064x") for w in words))
            else: out.append(None)
        return out


def _p(i, chain="ethereum", asset="BTC", at="WBTC", qt="USDC"):
    p = R.Pool(chain, asset, at, qt, "0x" + format(i + 1, "08x") + "0" * 32)
    p.asset_is_token0, p.active, p.fee, p.liquidity = True, True, 500, 10 ** 18
    return p

def _ctx(clock, chain="ethereum", pools=None, specs=None, key="_samples"):
    c = R.ChainLoopState(chain, specs=specs, samples_key=key)
    if pools is not None:
        c.pools = list(pools); c.known = {p.label(): p for p in pools}
        c.rediscover_at = clock.wall + 10 ** 7
    c.last_twap_attempt_at = clock.wall
    return c

def _run(c, rpc, state, clock=None, advance_sleep=False):
    status, sleep = R.run_chain_iteration(c, rpc, state)
    if clock is not None and advance_sleep: clock.advance(sleep)
    return status, sleep

def _entry(p, spot=100.0, twap=None, stamp=None):
    return {"pool": p, "spot_raw": spot, "sqrt_p": 1 << 96,
            "liquidity": 10 ** 18, "twap_raw": twap, "twap60_raw": twap,
            "twap_at": stamp}

def _diag(state, tag="ethereum"): return state.sampling[tag]


def test_r04_version_socket_cap_and_user_agent(monkeypatch):
    assert R.READER_VERSION == "0.5" and V.VARIANTS_VERSION == "shadow-5"
    assert R.RPC_SOCKET_TIMEOUT_S == 5.0 and R.PUBLISH_DEADLINE_S == 20.0
    seen = {}
    class Resp:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'[{"id":0,"result":"0x1"}]'
    def fake_open(req, timeout=None):
        seen["timeout"] = timeout; seen["ua"] = req.get_header("User-agent")
        return Resp()
    monkeypatch.setattr(R.urllib.request, "urlopen", fake_open)
    assert R.Rpc("https://x.invalid")._batch_once([("eth_blockNumber", [])], 3.25) == ["0x1"]
    assert seen == {"timeout": 3.25, "ua": "own-tape-reader/0.5"}


def test_r04_exact_budget_boundaries_and_terminal_truncation(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    b = R.Budget(clock.wall)
    clock.advance(20.0)  # remaining == 0: nothing starts
    assert rpc.batch([("eth_blockNumber", [])], budget=b, phase="block_poll") == [None]
    assert rpc.posts == [] and b.event["kind"] == "truncation"
    clock2 = _Clock().install(monkeypatch); rpc = _FakeRpc(clock2)
    rpc.script = [{"advance": 20.0}]  # finish == deadline is in
    b = R.Budget(clock2.wall)
    assert rpc.batch([("eth_blockNumber", [])], budget=b, phase="block_poll") == [hex(123)]
    assert b.event is None
    # remaining == retry sleep truncates; no shortened sleep, no next chunk
    clock3 = _Clock().install(monkeypatch); rpc = _FakeRpc(clock3)
    rpc.script = [{"advance": 19.0, "fail": True}, {}]
    b = R.Budget(clock3.wall)
    out = rpc.batch([("eth_blockNumber", [])] * 11, budget=b, phase="sampling")
    assert out == [None] * 11 and len(rpc.posts) == 1 and clock3.sleeps == []
    assert b.event["kind"] == "truncation" and b.event["chunk"] == 0
    # small positive remaining after a skipped retry also starts nothing later
    clock4 = _Clock().install(monkeypatch); rpc = _FakeRpc(clock4)
    rpc.script = [{"advance": 19.5, "fail": True}, {}]
    b = R.Budget(clock4.wall); rpc.batch([("eth_blockNumber", [])] * 11, budget=b, phase="sampling")
    assert len(rpc.posts) == 1
    # any positive remaining may start, timeout exactly remaining (no minimum)
    clock5 = _Clock().install(monkeypatch); rpc = _FakeRpc(clock5); b = R.Budget(clock5.wall)
    clock5.advance(19.999)
    rpc.batch([("eth_blockNumber", [])], budget=b, phase="block_poll")
    assert abs(rpc.timeouts[0] - 0.001) < 1e-9


def test_r04_hang_retry_success_block_timeout_and_drip(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)])
    # old 25s hang is now a 5s socket cap; retry succeeds well inside
    rpc.script = [{"advance": 5.0, "fail": True}, {}, {}]
    status, _ = _run(c, rpc, state)
    assert status == "complete" and rpc.timeouts[:2] == [5.0, 5.0] and clock.sleeps == [1.0]
    # block timeout x2 inside budget = ordinary error/backoff, distinct
    rpc.block = 124; rpc.script = [{"advance": 5.0, "fail": True}, {"advance": 5.0, "fail": True}]
    status, sleep = _run(c, rpc, state)
    assert (status, sleep) == ("error", 2.0) and c.backoff == 4.0
    # slow drip / 20-30s landing: deadline, prior sample and stamp untouched
    prior = state.latest["_samples"]["ethereum"]; stamp = state.chain_block["ethereum"]
    rpc.block = 125; rpc.script = [{}, {"advance": 25.0}]
    status, _ = _run(c, rpc, state)
    assert status == "deadline"
    assert state.latest["_samples"]["ethereum"] is prior and state.chain_block["ethereum"] == stamp
    assert c.last_block == 123 and _diag(state)["last_deadline"]["kind"] == "overrun"


def test_r04_chunk_shapes_tail_and_no_later_chunk(monkeypatch):
    for n, chunks in [(5, [10]), (6, [10, 2]), (9, [10, 8]), (10, [10, 10]), (11, [10, 10, 2]), (21, [10, 10, 10, 10, 2])]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
        c = _ctx(clock, pools=[_p(i) for i in range(n)])
        assert _run(c, rpc, state)[0] == "complete"
        assert [len(x) for x in rpc.posts[1:]] == chunks, n
    for chain, n in [("base", 4), ("base", 6), ("base", 11)]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock, chain); rpc.block = 123
        c = _ctx(clock, chain, pools=[_p(i, chain) for i in range(n)]); c.last_sample_at = 0
        assert _run(c, rpc, R.State())[0] == "complete"
        assert [len(x) for x in rpc.posts[1:]] == [min(10, 2*n-10*i) for i in range((2*n+9)//10)]
    # N=10 liquidity tail truncated: priced partial, stamped median fallback
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(i) for i in range(10)]); rpc.script = [{}, {"advance": 20.0}, {}]
    assert _run(c, rpc, state)[0] == "deadline_partial" and len(rpc.posts) == 2
    samples = state.latest["_samples"]["ethereum"]
    assert len(samples) == 10 and all(s["liquidity"] is None for s in samples.values())
    assert R.convert({"ethereum": samples}, None)["BTC"]["computed_src"] == "median-fallback"
    # N=11 split slot0: chunk 2 carries slot0 remainder, spot itself truncates
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(i) for i in range(11)]); rpc.script = [{}, {"advance": 20.0}]
    assert _run(c, rpc, state)[0] == "deadline_partial"
    assert len(state.latest["_samples"]["ethereum"]) == 10
    # just inside / outside
    for adv, want in [(19.999, "complete"), (20.001, "deadline")]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
        c = _ctx(clock, pools=[_p(0)]); rpc.script = [{}, {"advance": adv}]
        assert _run(c, rpc, R.State())[0] == want


def test_r04_twap_overrun_unstarted_all_none_and_spot_only(monkeypatch):
    # overrun after good spot loses spot and donates no cache/success
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    p = _p(0); c = _ctx(clock, pools=[p]); c.last_twap_attempt_at = 0
    c.twap_cache[p.label()] = (90.0, 91.0, clock.wall - 500)
    rpc.script = [{}, {}, {"advance": 21.0}]
    assert _run(c, rpc, state)[0] == "deadline"
    assert "_samples" not in state.latest and c.twap_cache[p.label()][0] == 90.0
    assert c.last_twap_attempt_at == 100000.0  # started attempt advances
    assert _diag(state)["twap_last_success_at"] is None
    # due but unstarted stays due, repeatedly (repeated starvation)
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(i) for i in range(10)]); c.last_twap_attempt_at = 0
    for blk in (123, 124):
        rpc.block = blk; rpc.script = [{}, {"advance": 20.0}]
        assert _run(c, rpc, state)[0] == "deadline_partial"; clock.advance(3)
        assert c.last_twap_attempt_at == 0
    # all-None started advances attempt only; old cache/age stays honest
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    p = _p(0); c = _ctx(clock, pools=[p]); c.last_twap_attempt_at = 0
    c.twap_cache[p.label()] = (90.0, 91.0, clock.wall - 500); rpc.none_observe = {p.address}
    assert _run(c, rpc, state)[0] == "complete"
    assert c.last_twap_attempt_at == clock.wall and c.twap_cache[p.label()][2] == clock.wall - 500
    assert c.twap_refresh is None
    # observe only spot pools
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    pools = [_p(0), _p(1)]; c = _ctx(clock, pools=pools); c.last_twap_attempt_at = 0
    rpc.none_slot0 = {pools[1].address}; assert _run(c, rpc, state)[0] == "complete"
    assert len(rpc.posts[-1]) == 1 and c.twap_refresh == {"refreshed": 1, "total": 1, "at": clock.wall}
    # TWAP chunking by 10
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    c = _ctx(clock, pools=[_p(i) for i in range(11)]); c.last_twap_attempt_at = 0
    _run(c, rpc, R.State()); assert [len(x) for x in rpc.posts[-2:]] == [10, 1]


def test_r04_floor_rate_only_unconvertible_other_asset(monkeypatch):
    def one(pools, script=None):
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
        c = _ctx(clock, pools=pools); rpc.script = script or []
        return _run(c, rpc, state)[0], state, c, clock
    assert one([_p(0, asset="RATE", at="USDC", qt="USDT")])[0] == "empty"
    assert one([_p(0, qt="WETH")])[0] == "empty"  # no ETH price to convert
    # USDT 1.0 default when RATE absent prices
    assert one([_p(0, qt="USDT")])[0] == "complete"
    # ordinary all-None and truncated empty publish/restamp nothing
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); rpc.none_slot0 = {c.pools[0].address}
    assert _run(c, rpc, state)[0] == "empty" and state.chain_block == {}
    rpc.script = [{}, {"advance": 19.5, "fail": True}]
    assert _run(c, rpc, state)[0] == "deadline" and state.chain_block == {}
    # other-asset primary retained: ETH-only Ethereum + BTC Base = Base-carried
    # BTC single_set, components name Base, never two-set
    clock = _Clock().install(monkeypatch); state = R.State(); now = clock.wall
    ep = _p(0, asset="ETH", at="WETH"); bp = _p(1, "base")
    state.latest["_samples"] = {"ethereum": {ep.label(): _entry(ep, 3000)},
                                "base": {bp.label(): _entry(bp, 50000)}}
    state.chain_block = {"ethereum": (1, now), "base": (2, now)}
    rows = {r["asset"]: r for r in R.emitter_snapshot(state, now)["rows"]}
    assert rows["BTC"]["breaker"]["state"] == "single_set"
    assert {x["chain"] for x in rows["BTC"]["components"]} == {"base"}
    # empty Ethereum cannot carry Base (no primary stamp)
    state.chain_block = {"base": (2, now)}
    rows = {r["asset"]: r for r in R.emitter_snapshot(state, now)["rows"]}
    assert rows["BTC"]["computed_price"] is None


def test_r04_ages_breaker_wall_jumps_and_dark(monkeypatch):
    assert R.age_in(0, 30) and R.age_in(30, 30) and not R.age_in(30.001, 30)
    assert R.age_in(45, 45) and not R.age_in(45.001, 45) and not R.age_in(-0.001, 45)
    assert set(R.live_samples({"a": 1, "b": 2, "c": 3}, {"a": 45, "b": 45.1, "c": -1})) == {"a"}
    assert R.breaker_state(100, 100, 45)[0] == "ok"
    assert R.breaker_state(100, 100, 45.1)[0] == "stale"
    assert R.breaker_state(100, 100, -1)[0] == "stale"  # future never ok
    assert R.breaker_state(100, 102, 1)[0] == "tripped"
    assert R.breaker_state(100, None, 1)[0] == "single_set"
    def snap(eth_age, base_age=None):
        state = R.State(); now = 100000.0; ep = _p(0); bp = _p(1, "base")
        state.latest["_samples"] = {"ethereum": {ep.label(): _entry(ep)}}
        state.chain_block = {"ethereum": (1, now - eth_age)}
        if base_age is not None:
            state.latest["_samples"]["base"] = {bp.label(): _entry(bp)}
            state.chain_block["base"] = (2, now - base_age)
        return {r["asset"]: r for r in R.emitter_snapshot(state, now)["rows"]}["BTC"]
    assert snap(30)["computed_price"] is not None
    assert snap(30.1)["computed_price"] is None       # 31-45 live, not fresh
    assert snap(210, 2)["computed_price"] is None     # Ethereum dead/Base live dark
    assert snap(2, 40)["computed_price"] is None       # aging-through unchanged
    assert snap(2, 46)["computed_price"] is not None  # aged out, primary emits
    assert snap(-5)["computed_price"] is None          # backward jump/future
    assert snap(500)["computed_price"] is None         # forward jump ages out
    # tripped and single-set can emit
    state = R.State(); now = 100000.0; ep, bp = _p(0), _p(1, "base")
    state.latest["_samples"] = {"ethereum": {ep.label(): _entry(ep, 100)},
                                "base": {bp.label(): _entry(bp, 103)}}
    state.chain_block = {"ethereum": (1, now), "base": (2, now)}
    row = R.emitter_snapshot(state, now)["rows"][0]
    assert row["breaker"]["state"] == "tripped" and row["computed_price"] is not None


def test_r04_twap_oldest_unstamped_partial_counts(monkeypatch):
    state = R.State(); now = 100000.0; a, b = _p(0), _p(1)
    state.latest["_samples"] = {"ethereum": {
        a.label(): _entry(a, 100, 99, now - 10), b.label(): _entry(b, 101, 100, now - 500)}}
    state.chain_block = {"ethereum": (1, now)}
    state.latest["_twap_refresh"] = {"ethereum": {"refreshed": 1, "total": 2, "at": now - 10}}
    row = R.emitter_snapshot(state, now)["rows"][0]
    assert row["twap_age_s"] == 500.0  # old, never young/min/attempt
    assert row["twap_refresh"] == {"ethereum": {"refreshed": 1, "total": 2, "at": now - 10}}
    state.latest["_samples"]["ethereum"][b.label()]["twap_at"] = None
    assert R.emitter_snapshot(state, now)["rows"][0]["twap_age_s"] is None
    state.latest["_samples"]["ethereum"][b.label()]["twap_at"] = 0
    assert R.emitter_snapshot(state, now)["rows"][0]["twap_age_s"] is None
    # not fresh / no TWAP: both None
    state.chain_block = {"ethereum": (1, now - 31)}
    row = R.emitter_snapshot(state, now)["rows"][0]
    assert row["twap_age_s"] is None and row["twap_refresh"] is None
    # truncated TWAP: unstarted pools remain in total, old entries kept
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); st = R.State()
    pools = [_p(i) for i in range(11)]; c = _ctx(clock, pools=pools); c.last_twap_attempt_at = 0
    c.twap_cache[pools[10].label()] = (88.0, 88.0, clock.wall - 700)
    rpc.script = [{}, {}, {}, {}, {"advance": 20.0}]  # block,3 spot chunks,TWAP chunk1
    assert _run(c, rpc, st)[0] == "deadline_partial"
    assert c.twap_refresh["refreshed"] == 10 and c.twap_refresh["total"] == 11
    assert c.twap_cache[pools[10].label()][2] == 100000.0 - 700


_SPEC1 = [("BTC", "WBTC", "USDC")]

def _booted(clock, rpc, state):
    c = _ctx(clock, specs=_SPEC1); assert _run(c, rpc, state)[0] == "complete"
    c.rediscover_at = 0; rpc.block += 1; rpc.posts.clear(); rpc.script = []
    c.last_twap_attempt_at = clock.wall
    return c

def test_r04_discovery_empty_inactive_sleeps_and_boot(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); rpc.discovery_present = False
    state = R.State(); c = _ctx(clock, specs=_SPEC1)
    status, _ = _run(c, rpc, state)
    assert status == "empty_pools" and clock.sleeps == [2.0, 2.0, 2.0]  # third included
    assert len(rpc.posts) == 4  # 3 passes, block still polled
    assert c.pools == [] and c.rediscover_at <= clock.wall  # stays due / retries
    rpc.posts.clear(); assert _run(c, rpc, state)[0] == "empty_pools" and len(rpc.posts) == 4
    # clean all-inactive: known union kept, inactive, empty-pass sleeps, retry
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); rpc.liquidity = 0
    c = _ctx(clock, specs=_SPEC1); assert _run(c, rpc, R.State())[0] == "empty_pools"
    assert c.pools == [] and len(c.known) == 1
    assert list(c.known.values())[0].active is False and clock.sleeps == [2.0] * 3
    # boot has no exemption/second budget
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock)  # full Ethereum specs
    rpc.script = [{"advance": 21.0}]
    assert _run(c, rpc, state)[0] == "deadline" and c.pools == [] and state.chain_block == {}
    # empty-pool block deadline is deadline; ordinary None is error
    for script, want in [([{}, {}, {}, {"advance": 21.0}], "deadline"),
                         ([{}, {}, {}, {"fail": True}, {"fail": True}], "error")]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); rpc.discovery_present = False
        rpc.script = script; c = _ctx(clock, specs=_SPEC1)
        assert _run(c, rpc, R.State())[0] == want
    # discovery consuming budget starves block/spot itself
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    rpc.script = [{}, {"advance": 20.0}]; c = _ctx(clock, specs=_SPEC1)
    assert _run(c, rpc, R.State())[0] == "deadline" and len(rpc.posts) == 2
    assert len(c.pools) == 1  # clean pass + later truncation commits


def test_r04_discovery_checkpoints_whole(monkeypatch):
    # clean empty inactive, then later 429 / truncation: prior only, once
    for fault, want in [({"rate": []}, "rate_limited"), ({"advance": 18.0}, "deadline")]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
        c = _booted(clock, rpc, state); old = c.pools[0]; seen = []
        f = dict(fault); f["on_call"] = lambda: seen.append(list(c.pools))
        rpc.script = [{}, {"liquidity": 0}, f]
        assert _run(c, rpc, state)[0] == want
        assert c.pools == [] and list(c.known.values())[0].active is False
        assert seen[0] == [old]  # later pass read staged, live untouched until disposition
        assert c.ladder_counter == 1 and len(rpc.posts) == 3  # no block/sample
    # first-pass fault = pre-iteration
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _booted(clock, rpc, state); old = c.pools[0]; rpc.script = [{"rate": []}]
    assert _run(c, rpc, state)[0] == "rate_limited" and c.pools == [old]
    assert c.rediscover_at == clock.wall + 1800
    # sleep-gate pass 1 and pass 3 commit checkpoint, deadline never empty_pools
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    rpc.script = [{"advance": 18.5}, {"liquidity": 0}]; c = _ctx(clock, specs=_SPEC1)
    assert _run(c, rpc, R.State())[0] == "deadline" and len(c.known) == 1
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); rpc.discovery_present = False
    rpc.script = [{"advance": 5.0}, {"advance": 5.0}, {"advance": 4.5}]
    c = _ctx(clock, specs=_SPEC1)
    assert _run(c, rpc, R.State())[0] == "deadline" and clock.sleeps == [2.0, 2.0]
    # checkpoint then overrun: all staged discarded; non-empty pre +1800
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _booted(clock, rpc, state); old = c.pools[0]; start = clock.wall
    rpc.script = [{}, {"liquidity": 0}, {"advance": 19.0}]
    assert _run(c, rpc, state)[0] == "deadline"
    assert c.pools == [old] and old.active is True and c.rediscover_at == start + 1800
    # empty pre-list overrun stays due
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    rpc.script = [{}, {"liquidity": 0}, {"advance": 19.0}]; c = _ctx(clock, specs=_SPEC1)
    assert _run(c, rpc, R.State())[0] == "deadline" and c.known == {} and c.rediscover_at == 0
    # partial union: second validation 429 discards that whole pass
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    c = _ctx(clock, specs=[("BTC", "WBTC", "USDC"), ("ETH", "WETH", "USDC")])
    rpc.script = [{}, {}, {"rate": []}]
    assert _run(c, rpc, R.State())[0] == "rate_limited" and c.pools == [] and c.known == {}


def test_r04_discovery_commit_by_later_phase_and_late_fold(monkeypatch):
    cases = [
        ([{}, {}, {"fail": True}, {"fail": True}], "error", 1),
        ([{}, {}, {}, {"none_slot0": None}], "complete", 1),  # replaced below
    ]
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); rpc.script = cases[0][0]
    c = _ctx(clock, specs=_SPEC1); assert _run(c, rpc, R.State())[0] == "error" and len(c.pools) == 1
    # empty sample commits clean discovery
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    c = _ctx(clock, specs=_SPEC1)
    orig = rpc._batch_once
    def wrap(calls, timeout=5.0):
        out = orig(calls, timeout)
        return [None if (p and isinstance(p[0], dict) and p[0].get("data", "")[:10] == R.SEL["slot0"]) else o
                for o, (_m, p) in zip(out, calls)]
    rpc._batch_once = wrap
    assert _run(c, rpc, R.State())[0] == "empty" and len(c.pools) == 1
    # no_sample commits
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); c = _ctx(clock, specs=_SPEC1)
    c.last_block = 123; assert _run(c, rpc, R.State())[0] == "no_sample" and len(c.pools) == 1
    # overrun later discards clean discovery whole
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    rpc.script = [{}, {}, {}, {"advance": 21.0}]; c = _ctx(clock, specs=_SPEC1)
    assert _run(c, rpc, R.State())[0] == "deadline" and c.pools == [] and c.known == {}
    # local fold past deadline (convert hook) discards whole, late empty=deadline
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    real = R.convert
    def slow(samples, tokens):
        clock.advance(21.0); return real(samples, tokens)
    monkeypatch.setattr(R, "convert", slow)
    c = _ctx(clock, specs=_SPEC1)
    assert _run(c, rpc, state)[0] == "deadline" and c.pools == []
    assert _diag(state)["last_deadline"]["kind"] == "local_fold_overrun"
    monkeypatch.setattr(R, "convert", real)
    # fold check before floor: empty but late at publish/fold point
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); p = _p(0)
    rpc.none_slot0 = {p.address}; c = _ctx(clock, pools=[p])
    monkeypatch.setattr(R, "convert", slow)
    assert _run(c, rpc, R.State())[0] == "deadline"


def test_r04_ladder_status_counts_backoff(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); sleeps = []
    for i in range(8):
        rpc.block += 1; rpc.script = [{"advance": 21.0}]
        s, sl = _run(c, rpc, state, clock, True); assert s == "deadline"; sleeps.append(sl)
    assert sleeps == [3, 5, 8, 13, 23, 43, 63, 63]  # normal 3 + 0,2,5,10,20,40,60,60
    d = _diag(state); assert d["deadline_miss_loops"] == 8 and d["consecutive_deadline_loops"] == 8
    assert d["ladder_counter"] == 8 and d["ladder_extra_s"] == 60
    rpc.block += 1; assert _run(c, rpc, state)[0] == "complete"
    assert c.ladder_counter == 0 and _diag(state)["consecutive_deadline_loops"] == 0
    # repeated empty to cap (Base normal 2), no_sample neutral, error own sleep
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock, "base"); state = R.State()
    p = _p(0, "base"); c = _ctx(clock, "base", pools=[p]); c.last_sample_at = 0
    rpc.none_slot0 = {p.address}; got = []
    for i in range(7):
        rpc.block = 123 + 3 * i; s, sl = _run(c, rpc, state, clock, True)
        assert s == "empty"; got.append(sl)
    assert got == [2, 4, 7, 12, 22, 42, 62]
    c.last_block = rpc.block
    s, sl = _run(c, rpc, state); assert s == "no_sample" and c.ladder_counter == 7 and sl == 62
    rpc.script = [{"fail": True}, {"fail": True}]
    s, sl = _run(c, rpc, state); assert (s, sl) == ("error", 2.0) and c.ladder_counter == 7
    rpc.script = [{"fail": True}, {"fail": True}]
    assert _run(c, rpc, state)[1] == 4.0  # error doubles, never stacked
    # deadline_partial resets ladder+error backoff, miss once; repeated too
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(i) for i in range(10)]); c.ladder_counter = 6; c.backoff = 32
    for blk in (123, 124):
        rpc.block = blk; rpc.script = [{}, {"advance": 20.0}]
        assert _run(c, rpc, state, clock, True)[0] == "deadline_partial"
        assert c.ladder_counter == 0 and c.backoff == 2.0
    assert _diag(state)["deadline_miss_loops"] == 2  # per loop, not per chunk
    assert _diag(state)["last_sample"]["status"] == "deadline_partial"
    # consecutive resets on empty_pools and rate statuses
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); rpc.script = [{"advance": 21.0}]; _run(c, rpc, state)
    rpc.script = [{"rate": []}]; assert _run(c, rpc, state)[0] == "rate_limited"
    assert _diag(state)["consecutive_deadline_loops"] == 0
    c.pools, c.known, c.specs = [], {}, _SPEC1; rpc.discovery_present = False
    rpc.script = [{"advance": 21.0}]; _run(c, rpc, state)
    assert _run(c, rpc, state)[0] == "empty_pools"
    assert _diag(state)["consecutive_deadline_loops"] == 0
    # error interleaving: counter distinct from consecutive deadline
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)])
    rpc.script = [{"advance": 21.0}]; _run(c, rpc, state)
    rpc.script = [{"fail": True}, {"fail": True}]; _run(c, rpc, state)
    assert c.ladder_counter == 1 and _diag(state)["consecutive_deadline_loops"] == 0
    rpc.script = [{"advance": 21.0}]; _run(c, rpc, state); assert c.ladder_counter == 2
    # not-due status; blocks missed / rediscover state
    assert R.window_summary("BTC", 0, [], {"ethereum": [100, 103]})["blocks_missed"]["ethereum"] == 2


def test_r04_retry_after_parse_whole(monkeypatch):
    wall = 1767225600.0  # 2026-01-01 00:00:00 UTC (Thursday)
    P = R.parse_retry_after
    assert P([" 10 "], wall) == (10, 10) and P(["0"], wall) == (0, 0)
    assert P(["61"], wall) == (61, 60)
    huge = "9" * 5000; v, cap = P([huge], wall)
    assert cap == 60 and v == huge  # exact digit string, never a huge int
    assert P(["Thu, 01 Jan 2026 00:00:30 GMT"], wall) == (30, 30)
    assert P(["Thu, 01 Jan 2026 00:02:00 GMT"], wall) == (120, 60)
    assert P(["Wed, 31 Dec 2025 23:59:00 GMT"], wall) == (0, 0)  # past valid 0
    for bad in [[], [""], ["-1"], ["1.5"], ["+1"], ["10s"], ["10", "20"],
                ["Thursday, 01-Jan-26 00:00:30 GMT"],          # RFC850
                ["Thu Jan  1 00:00:30 2026"],                   # asctime
                ["Thu, 01 Jan 2026 00:00:30 UTC"], ["Fri, 01 Jan 2026 00:00:30 GMT"],
                ["Thu, 32 Jan 2026 00:00:30 GMT"], ["soon"]]:
        assert P(bad, wall) == (None, None), bad


def test_r04_429_phases_gate_scope(monkeypatch):
    # block: no second attempt, gate is maximum never sum
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); rpc.script = [{"rate": ["10"]}, {}]
    s, sl = _run(c, rpc, state); assert (s, sl, len(rpc.posts)) == ("rate_limited", 10.0, 1)
    d = _diag(state); assert d["last_429"]["phase"] == "block_poll"
    assert d["last_429"]["parsed_retry_after_s"] == 10 and d["last_429"]["capped_retry_after_s"] == 10
    assert d["last_429"]["scope"] == "ethereum" and d["last_429"]["gate_until"] == clock.wall + 10
    # invalid/absent falls to ladder; zero valid; >60 capped not whole
    for headers, want in [([], 3), (["junk"], 3), (["0"], 3), (["3600"], 60)]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
        c = _ctx(clock, pools=[_p(0)]); rpc.script = [{"rate": headers}]
        assert _run(c, rpc, R.State())[1] == want, headers
    # spot partial and TWAP partial; rate_partial resets error backoff only
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(i) for i in range(10)]); c.ladder_counter = 2; c.backoff = 16
    rpc.script = [{}, {}, {"rate": []}]
    assert _run(c, rpc, state)[0] == "rate_partial"
    assert c.ladder_counter == 3 and c.backoff == 2.0 and len(rpc.posts) == 3
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    c = _ctx(clock, pools=[_p(0)]); c.last_twap_attempt_at = 0
    rpc.script = [{}, {}, {"rate": []}]
    assert _run(c, rpc, R.State())[0] == "rate_partial" and c.last_twap_attempt_at == clock.wall
    # discovery 429 covered in checkpoints; past-deadline 429 = deadline, gate governs
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); rpc.script = [{"advance": 25.0, "rate": ["60"]}]
    s, sl = _run(c, rpc, state); assert s == "deadline" and sl == 60.0
    assert _diag(state)["last_429"] is not None and c.ladder_counter == 1  # once
    # late 429 gate from receipt; other tag untouched (shared Base host scope)
    clock = _Clock().install(monkeypatch); state = R.State()
    r1, r2 = _FakeRpc(clock, "base"), _FakeRpc(clock, "base/wide")
    c1 = _ctx(clock, "base", pools=[_p(0, "base")]); c1.last_sample_at = 0
    c2 = _ctx(clock, "base", pools=[_p(1, "base")], key="_wide_samples"); c2.last_sample_at = 0
    r1.script = [{"advance": 19.0, "rate": ["60"]}]
    assert _run(c1, r1, state) == ("rate_limited", 60.0)
    assert _run(c2, r2, state)[0] == "complete" and c2.ladder_counter == 0


def test_r04_wide_own_stamp_age_cache_and_health(monkeypatch):
    clock = _Clock().install(monkeypatch); state = R.State(); now = clock.wall
    ep, bp, wp = _p(0), _p(1, "base"), _p(2, "base")
    state.latest["_samples"] = {"ethereum": {ep.label(): _entry(ep)},
                                "base": {bp.label(): _entry(bp)}}
    state.chain_block = {"ethereum": (1, now), "base": (2, now)}
    state.latest["_wide_samples"] = {"base": {wp.label(): _entry(wp, 50)}}
    # no stamp = no contribution, fresh live Base never rescues wide
    assert R.wide_live_samples(state, now) == {}
    state.wide_block = {"base": (2, now - 46)}; assert R.wide_live_samples(state, now) == {}
    state.wide_block = {"base": (2, now + 5)}; assert R.wide_live_samples(state, now) == {}
    state.wide_block = {"base": (2, now - 45)}
    assert set(R.wide_live_samples(state, now)) == {"base"}
    body = R.health_body(state, now=now)
    assert body["wide"]["base"]["age_s"] == 45.0 and body["ok"] is True
    # wide loop publishes own stamp/cache/diagnostics, never live chain_block
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock, "base/wide"); state = R.State()
    c = _ctx(clock, "base", pools=[_p(0, "base")], key="_wide_samples")
    c.last_sample_at = 0; c.last_twap_attempt_at = 0
    assert _run(c, rpc, state)[0] == "complete"
    assert state.chain_block == {} and state.wide_block["base"] == (123, clock.wall)
    assert state.latest["_wide_twap_refresh"]["base"]["total"] == 1
    assert _diag(state, "base/wide")["twap_last_success_at"] == clock.wall
    assert state.blocks_sampled == {}  # live only


def test_r04_health_restart_reset_and_diagnostics(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); rpc.script = [{"advance": 21.0, "rate": ["90"]}]
    _run(c, rpc, state); body = R.health_body(state, now=clock.wall)
    d = body["sampling"]["ethereum"]
    assert d["restart_reset"] is True and d["deadline_miss_loops"] == 1
    assert d["post_attempts_since_boot"] == 1 and d["ladder_counter"] == 1
    assert d["last_429"]["capped_retry_after_s"] == 60 and d["last_deadline"]["phase"] == "block_poll"
    assert "twap_last_attempt_at" in d and "twap_refreshed" in d and body["version"] == "0.5"
    fresh = R.State()  # restart: counters reset, durable rows are not state
    R.begin_sampling_attempt(fresh, "ethereum", "ethereum", clock.wall)
    d2 = R.health_body(fresh, now=clock.wall)["sampling"]["ethereum"]
    assert d2["deadline_miss_loops"] == 0 and d2["post_attempts_since_boot"] == 0
    assert d2["ladder_counter"] == 0 and d2["restart_reset"] is True


def test_r04_stamps_shadow_unavailable_mixed_window_identity(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(i) for i in range(3)])
    assert _run(c, rpc, state)[0] == "complete"
    snap = R.emitter_snapshot(state, clock.wall); row = snap["rows"][0]
    assert row["version"] == "0.5" and row["computed_price"] == 100.0
    assert set(row) >= {"twap_refresh"} and row["twap_refresh"] is None
    vrows = R.variant_rows_for(state, snap, clock.wall)
    assert vrows and all(r["version"] == "shadow-5" for r in vrows)
    w = R.window_summary("BTC", 0, [dict(row, version="0.3"), row], {})
    assert w["version"] == "0.5"  # current constant; seconds may be mixed, no era claim
    # normal fast partial Nones inside deadline = complete, value from priced
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    pools = [_p(i) for i in range(3)]; rpc.none_slot0 = {pools[2].address}
    c = _ctx(clock, pools=pools); assert _run(c, rpc, state)[0] == "complete"
    assert len(state.latest["_samples"]["ethereum"]) == 2
    # shadow-unavailable: 0.4 rows, median fallback, no variant rows
    monkeypatch.setattr(R, "compute_variants", None)
    monkeypatch.setattr(R, "VARIANTS_VERSION", "shadow-unavailable")
    snap = R.emitter_snapshot(state, clock.wall)
    assert snap["rows"][0]["version"] == "0.5"
    assert snap["rows"][0]["computed_src"] == "median-fallback"
    assert R.variant_rows_for(state, snap, clock.wall) == []
    # both-healthy identity apart from named 0.4 fields: same components/value
    monkeypatch.undo(); clock = _Clock().install(monkeypatch)
    state = R.State(); now = clock.wall; ep = _p(0)
    state.latest["_samples"] = {"ethereum": {ep.label(): _entry(ep, 100, 99, now - 5)}}
    state.chain_block = {"ethereum": (1, now)}
    state.latest["_twap_refresh"] = {"ethereum": {"refreshed": 1, "total": 1, "at": now - 5}}
    row = R.emitter_snapshot(state, now)["rows"][0]
    assert row["computed_price"] == 100.0 and row["twap_15m"] == 99.0
    assert row["components"][0]["price"] == 100.0 and row["twap_age_s"] == 5.0


def test_r04_call_ceilings_formula_counted_and_pin_table(monkeypatch):
    import math as _m
    def sample_p(n, s=None):  # POST ceiling: twice 1 block + spot + TWAP chunks
        s = n if s is None else s
        return 2 * (1 + _m.ceil(2 * n / 10) + (_m.ceil(s / 10) if s else 0))
    def disc_chunks(specs, maxcand=True, passes=3):
        # chunks, not POSTs: getPool + (2 validation chunks/spec at max
        # candidates, 12 calls) per pass, plus the block poll
        per = _m.ceil(4 * specs / 10) + (specs * 2 if maxcand else 0)
        return passes * per + 1
    # Counted fake-clock POSTs reach spot AND TWAP and equal the formula:
    # every chunk fails its first attempt and succeeds its second (the
    # old all-fail plant stopped at the block poll, 2 POSTs, vacuous).
    for chain, n in [("ethereum", 10), ("ethereum", 11), ("ethereum", 21),
                     ("base", 4), ("base", 6), ("base", 11)]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock, chain)
        c = _ctx(clock, chain, pools=[_p(i, chain) for i in range(n)])
        c.last_sample_at = 0; c.last_twap_attempt_at = 0
        rpc.script = [{"fail": True}, {}] * 20
        assert _run(c, rpc, R.State())[0] == "complete", (chain, n)
        assert len(rpc.posts) == sample_p(n), (chain, n, len(rpc.posts))
        sels = {p[0]["data"][:10] for post in rpc.posts for _m2, p in post
                if p and isinstance(p[0], dict)}
        assert R.SEL["slot0"] in sels and R.SEL["observe"] in sels, (chain, n)
        assert all(len(x) <= 10 for x in rpc.posts)
    # two-attempt ceiling per chunk, 429 one
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); rpc.script = [{"fail": True}] * 5
    rpc.batch([("eth_blockNumber", [])], budget=R.Budget(clock.wall), phase="block_poll")
    assert len(rpc.posts) == 2
    E = R.LADDER_EXTRA_S; assert list(E) == [0, 2, 5, 10, 20, 40, 60]
    def first_hour(p, base):
        t = n = 0
        while t < 3600:
            n += 1; t += base + E[min(n, 7) - 1]
        return n * p
    # Corrected retry-inclusive specimens .  Each row
    # is an exact repeating shape -- P POSTs and the cycle before the
    # ladder extra are paired and attainable together -- unless marked
    # loose, where the POST maximum and shortest cycle are combined
    # even where unattainable sustained.  Retry sleeps (1s/chunk),
    # discovery sleeps (2s/pass incl. the third) and the 20s deadline
    # bound the retries a clean iteration can carry: sleeps total <=19s
    # (a sleep starts only with remaining > sleep), so a 3-pass empty
    # iteration carries at most 13 retry sleeps beside its 6s of
    # discovery sleeps.  Nominal N/specs: Eth 10/10, Base 4/4, wide 2/2;
    # normal sleep 3s Eth, 2s Base/wide.  Sustained = cap extra 60s;
    # first hour = iterations starting <3600s under the ladder.
    table = [  # shape, P, cycle before extra, sustained/h, first h
        ("deadline-sample Eth loose", 8, 22, 351.2, 384),
        ("deadline-sample Base/wide loose", 6, 21, 266.7, 288),
        ("fast all-None empty Eth", 6, 6, 327.3, 354),
        ("fast all-None empty Base/wide", 4, 4, 225.0, 244),
        ("RATE-only empty Eth (TWAP; 1st h loose)", 8, 7, 429.9, 464),
        ("RATE-only empty Base (TWAP; 1st h loose)", 6, 5, 332.3, 360),
        # wide has no RATE pool, but spot-present priced-nothing
        # (slot0 sqrt=0, asset token0) still reaches TWAP: the
        # all-None row above is exact as labelled, never the bound
        ("priced-nothing empty wide (TWAP; 1st h loose)", 6, 5, 332.3, 360),
        ("empty-pools no-candidates Eth", 26, 22, 1141.5, 1248),
        ("empty-pools no-candidates Base", 14, 15, 672.0, 728),
        ("empty-pools no-candidates wide", 8, 12, 400.0, 432),
        ("empty-pools max-candidates Eth no-retry", 73, 9, 3808.7, 4161),
        ("empty-pools max-candidates Base 13 retries", 44, 21, 1955.6, 2112),
        ("empty-pools max-candidates wide 13 retries", 29, 21, 1288.9, 1392),
        ("late-429 discovery/block Eth no-retry", 73, 9, 3808.7, 4161),
        ("late-429 discovery/block Base 13 retries", 44, 21, 1955.6, 2112),
        ("late-429 discovery/block wide 13 retries", 29, 21, 1288.9, 1392),
        # loose hard: 3 max-candidate passes + block, both attempts
        # every chunk, against the 18s discovery sleep-gate minimum
        ("deadline discovery/block Eth loose", 146, 21, 6488.9, 7008),
        ("deadline discovery/block Base loose", 62, 20, 2790.0, 3038),
        ("deadline discovery/block wide loose", 32, 20, 1440.0, 1568)]
    for shape, p, base, sus, first in table:
        assert abs(3600 * p / (base + 60) - sus) < 0.1, shape
        assert first_hour(p, base) == first, shape
    assert disc_chunks(10) == 73 and disc_chunks(4) == 31 and disc_chunks(2) == 16
    assert disc_chunks(10, False) == 13 and disc_chunks(4, False) == 7
    assert disc_chunks(2, False) == 4
    # the chosen retry count is the repeating-shape maximum, scanned:
    # Eth max-candidates retries only slow it (73 POSTs / 69s at cap),
    # Base/wide rise to the 13-retry deadline bound
    for chunks, base, rmax, best in [(73, 9, 13, 0), (31, 8, 13, 13), (16, 8, 13, 13),
                                     (13, 9, 13, 13), (7, 8, 7, 7), (4, 8, 4, 4)]:
        rates = [(3600 * (chunks + r) / (base + r + 60), first_hour(chunks + r, base + r))
                 for r in range(rmax + 1)]
        assert rates[best][0] == max(x[0] for x in rates), (chunks, best)
        assert rates[best][1] == max(x[1] for x in rates), (chunks, best)
    # host sums (Base endpoint = live + wide), loose partial, alternating
    assert abs(1955.6 + 1288.9 - 3244.5) < 0.2 and 2112 + 1392 == 3504  # max-cand/late-429
    assert abs(672.0 + 400.0 - 1072.0) < 0.1 and 728 + 432 == 1160      # no-candidates
    assert abs(2790.0 + 1440.0 - 4230.0) < 0.1 and 3038 + 1568 == 4606  # deadline-disc loose
    assert abs(2 * 266.7 - 533.3) < 0.2 and abs(2 * 225.0 - 450.0) < 0.1
    # priced-nothing endpoint: Base RATE-only + wide sqrt=0, first h loose
    assert abs(2 * 3600 * 6 / 65 - 664.6) < 0.1 and 2 * 360 == 720
    assert abs(3600 * 8 / 22 - 1309.1) < 0.1 and abs(3600 * 6 / 21 - 1028.6) < 0.1
    assert abs(2 * 3600 * 6 / 21 - 2057.1) < 0.1  # deadline_partial resets, loose
    # alternating deadline_partial (loose, resets) / empty (extra 0):
    # all-None empty, then priced-nothing empty with TWAP (loose: TWAP
    # due ignored) -- the priced-nothing pair bounds all-None on every
    # loop, wide included (sqrt=0 token0, no RATE pool needed)
    assert abs(3600 * (8 + 6) / (22 + 6) - 1800.0) < 0.1
    assert abs(3600 * (6 + 4) / (21 + 4) - 1440.0) < 0.1   # Base/wide all-None only
    assert abs(3600 * (8 + 8) / (22 + 7) - 1986.2) < 0.1   # Eth RATE loose
    assert abs(3600 * (6 + 6) / (21 + 5) - 1661.5) < 0.1   # Base/wide priced-nothing
    assert abs(2 * 3600 * (6 + 6) / (21 + 5) - 3323.1) < 0.1  # endpoint loose
    # block-error/deadline at caps, loose (2-POST block error against
    # its 60s backoff alone; deadline sample loose beside it)
    assert abs(3600 * (2 + 8) / (60 + 82) - 253.5) < 0.1
    assert abs(3600 * (6 + 2) / (81 + 60) - 204.3) < 0.1
    assert abs(3600 * 2 / 71 - 101.4) < 0.1   # block socket hang 5+1+5+60
    assert abs(3600 * 2 / 61 - 118.0) < 0.1   # fast block failure 1+60
    # periodic non-empty discovery, retry-inclusive gross: one pass
    # (Eth 24 chunks + at most 19 retry sleeps inside the deadline =
    # 43 POSTs; Base 10 chunks x2, wide 5 x2), rediscover +1800s
    assert (24 + 19, 10 * 2, 5 * 2) == (43, 20, 10)
    assert (2 * 43, 2 * 20, 2 * 10) == (86, 40, 20)  # POSTs/h gross ceilings
    for chain, specs in [("ethereum", None), ("base", None),
                         ("base", R.EXPANSION_SPECS["base"])]:
        clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock, chain)
        c = _ctx(clock, chain, specs=specs); c.last_sample_at = 0
        _run(c, rpc, R.State())
        assert c.rediscover_at == 100000.0 + 1800
    # persistent timeout + fast-empty counted across live+wide under ladder
    for mode in ("deadline", "empty"):
        total = 0
        for key in ("_samples", "_wide_samples"):
            clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock, "base")
            p = _p(0, "base"); c = _ctx(clock, "base", pools=[p], key=key); c.last_sample_at = 0
            if mode == "empty": rpc.none_slot0 = {p.address}
            t0 = clock.mono
            while clock.mono - t0 < 3600:
                rpc.block += 3
                rpc.script = [{"advance": 21.0}] if mode == "deadline" else []
                _s, sl = _run(c, rpc, R.State()); clock.advance(sl)
            total += len(rpc.posts)
        assert total <= (2 * 288 if mode == "deadline" else 2 * 400)



def test_r04_prior_fresh_discard_and_reentry(monkeypatch):
    # discarding a 20-30s landing may leave a prior stamp briefly fresh
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); assert _run(c, rpc, state)[0] == "complete"
    clock.advance(3); rpc.block += 1; rpc.script = [{}, {"advance": 25.0}]
    assert _run(c, rpc, state)[0] == "deadline"
    assert state.chain_block["ethereum"][1] == 100000.0  # never restamped
    # attempt starting before but publishing after 20 is discarded (fold)
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    c = _ctx(clock, pools=[_p(0)]); rpc.script = [{}, {"advance": 19.0}]
    real = R.convert
    monkeypatch.setattr(R, "convert", lambda s, t: (clock.advance(2.0), real(s, t))[1])
    assert _run(c, rpc, R.State())[0] == "deadline"


def test_r04_alternating_resets_and_exact_finish_publish(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(i) for i in range(10)])
    for i in range(4):
        rpc.block = 123 + 2 * i; rpc.script = [{}, {"advance": 20.0}]
        assert _run(c, rpc, state, clock, True)[0] == "deadline_partial"
        assert c.ladder_counter == 0
        rpc.block += 1; rpc.none_slot0 = {p.address for p in c.pools}
        assert _run(c, rpc, state, clock, True)[0] == "empty" and c.ladder_counter == 1
        rpc.none_slot0 = set()
    # finish == deadline publishes (fold check is <=, lock wait included)
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    c = _ctx(clock, pools=[_p(0)]); rpc.script = [{}, {"advance": 20.0}]
    assert _run(c, rpc, R.State())[0] == "complete"


# ---- deadline edge plants ----

class _SlowLock:
    """Lock proxy whose first contended wait (clock at/after `at`)
    advances the fake clock, simulating a real lock wait."""
    def __init__(self, orig, clock, at, advance):
        self.orig, self.clock, self.at, self.advance, self.done = orig, clock, at, advance, False
    def __enter__(self):
        if not self.done and self.clock.mono >= self.at:
            self.done = True; self.clock.advance(self.advance)
        return self.orig.__enter__()
    def __exit__(self, *a): return self.orig.__exit__(*a)


def test_r04_cure_huge_retry_after_health(monkeypatch):
    import json as _json
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); huge = "9" * 5000
    rpc.script = [{"rate": [huge]}]
    s, sl = _run(c, rpc, state); assert (s, sl) == ("rate_limited", 60.0)
    body = R.health_body(state, now=clock.wall)  # must not raise 4300-digit
    _json.dumps(body)
    d = body["sampling"]["ethereum"]["last_429"]
    # pins require parsed+capped: huge parsed is the exact digit string
    # (bounded serialization, no invented value), capped sleep 60
    assert d["parsed_retry_after_s"] == huge and d["capped_retry_after_s"] == 60
    assert R.parse_retry_after(["000" + huge], clock.wall) == (huge, 60)
    assert R.parse_retry_after(["9" * 18], clock.wall) == (10 ** 18 - 1, 60)
    assert R.parse_retry_after(["9" * 19], clock.wall) == ("9" * 19, 60)


def test_r04_cure_twap_malformed_attempt_stamp(monkeypatch):
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)]); c.last_twap_attempt_at = 0
    rpc.script = [{}, {}, {"results": ["0xzz"]}]  # good spot, started TWAP, malformed
    s, _ = _run(c, rpc, state)
    assert s == "error"
    assert c.last_twap_attempt_at == 100000.0  # started: not due every loop
    assert _diag(state)["twap_last_attempt_at"] == 100000.0


def test_r04_cure_discovery_commit_only_inside_deadline(monkeypatch):
    # clean discovery at 19.9s, lock wait crosses, block poll truncates
    # at 20.1s: staged checkpoint must not commit past the deadline
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    orig = R.update_sampling_attempt
    def contended(st, tag, **f):  # the block-poll lock wait crosses
        if f.get("phase") == "block_poll": clock.advance(0.2)
        return orig(st, tag, **f)
    monkeypatch.setattr(R, "update_sampling_attempt", contended)
    c = _ctx(clock, specs=_SPEC1); rpc.script = [{"advance": 19.9}, {}]
    s, _ = _run(c, rpc, state)
    assert s == "deadline" and c.pools == [] and c.known == {}
    assert c.rediscover_at == 0  # committed list empty: stays due
    # exactly at the deadline the clean checkpoint still commits (<=)
    monkeypatch.setattr(R, "update_sampling_attempt", orig)
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock)
    c = _ctx(clock, specs=_SPEC1); rpc.script = [{}, {"advance": 20.0}]
    assert _run(c, rpc, R.State())[0] == "deadline" and len(c.pools) == 1


def test_r04_cure_note_post_lock_recheck(monkeypatch):
    orig = R.Budget.note_post; waits = []
    def slow(self, rpc):
        orig(self, rpc)
        if waits: self._clock.advance(waits.pop(0))
    monkeypatch.setattr(R.Budget, "note_post", slow)
    # lock wait crosses the deadline: no POST starts, nothing counted/started
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    b = R.Budget(clock.wall, state, "ethereum"); b._clock = clock; waits[:] = [21.0]
    assert rpc.batch([("eth_blockNumber", [])], budget=b, phase="twap") == [None]
    assert rpc.posts == [] and rpc.post_attempts == 0 and b.started == set()
    assert b.event["kind"] == "truncation"
    assert state.sampling["ethereum"]["post_attempts_since_boot"] == 0
    # lock wait leaves 1s: POST starts with the recomputed timeout, not 5s
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    b = R.Budget(clock.wall, state, "ethereum"); b._clock = clock; waits[:] = [19.0]
    rpc.batch([("eth_blockNumber", [])], budget=b, phase="block_poll")
    assert len(rpc.posts) == 1 and rpc.timeouts == [1.0] and rpc.post_attempts == 1


def test_r04_cure_counted_ceiling_shapes(monkeypatch):
    # Instant lawful simulations, retry-inclusive (every chunk that can
    # retry does).  Counted POSTs + iteration time + normal sleep are the
    # P / cycle pairs the ceiling table asserts; spot/TWAP are reached.
    def fresh(chain="ethereum"):
        clock = _Clock().install(monkeypatch)
        return clock, _FakeRpc(clock, chain), R.State()
    # fast all-None empty (no spot, hence no TWAP): block retry included
    clock, rpc, state = fresh(); pools = [_p(i) for i in range(10)]
    rpc.none_slot0 = {p.address for p in pools}; c = _ctx(clock, pools=pools)
    rpc.script = [{"fail": True}, {}] * 3
    s, sl = _run(c, rpc, state)
    assert (s, len(rpc.posts), clock.mono, sl) == ("empty", 6, 3.0, 3.0)  # P6/6s
    for chain, n, key in [("base", 4, "_samples"), ("base", 2, "_wide_samples")]:
        clock, rpc, state = fresh(chain); pools = [_p(i, chain) for i in range(n)]
        rpc.none_slot0 = {p.address for p in pools}
        c = _ctx(clock, chain, pools=pools, key=key); c.last_sample_at = 0
        rpc.script = [{"fail": True}, {}] * 2
        s, sl = _run(c, rpc, state)
        assert (s, len(rpc.posts), clock.mono, sl) == ("empty", 4, 2.0, 2.0)  # P4/4s
    # RATE-only empty reaches TWAP (spot pools price nothing, observe runs)
    clock, rpc, state = fresh()
    pools = [_p(i) for i in range(8)] + [_p(8, asset="RATE", at="USDC", qt="USDT"),
                                         _p(9, asset="RATE", at="WBTC", qt="cbBTC")]
    rpc.none_slot0 = {p.address for p in pools[:8]}
    c = _ctx(clock, pools=pools); c.last_twap_attempt_at = 0
    rpc.script = [{"fail": True}, {}] * 4
    s, sl = _run(c, rpc, state)
    assert (s, len(rpc.posts), clock.mono, sl) == ("empty", 8, 4.0, 3.0)  # P8/7s
    assert any(p[0]["data"][:10] == R.SEL["observe"]
               for post in rpc.posts for _m, p in post if p and isinstance(p[0], dict))
    clock, rpc, state = fresh("base")
    pools = [_p(i, "base") for i in range(3)] + [_p(3, "base", asset="RATE", at="USDC", qt="USDT")]
    rpc.none_slot0 = {p.address for p in pools[:3]}
    c = _ctx(clock, "base", pools=pools); c.last_sample_at = 0; c.last_twap_attempt_at = 0
    rpc.script = [{"fail": True}, {}] * 3
    s, sl = _run(c, rpc, state)
    assert (s, len(rpc.posts), clock.mono, sl) == ("empty", 6, 3.0, 2.0)  # P6/5s
    # wide spot-present priced-nothing: slot0 sqrt=0, asset token0
    # (the Base WBTC orientation; wide has no RATE pool) -- spot is
    # present at 0.0, prices nothing, and observe() still runs, so
    # the all-None P4/4s row is never the wide empty bound
    clock, rpc, state = fresh("base")
    pools = [_p(i, "base") for i in range(2)]
    assert all(p.asset_is_token0 for p in pools)
    rpc.zero_slot0 = {p.address for p in pools}
    c = _ctx(clock, "base", pools=pools, key="_wide_samples")
    c.last_sample_at = 0; c.last_twap_attempt_at = 0
    rpc.script = [{"fail": True}, {}] * 3
    s, sl = _run(c, rpc, state)
    assert (s, len(rpc.posts), clock.mono, sl) == ("empty", 6, 3.0, 2.0)  # P6/5s
    assert any(p[0]["data"][:10] == R.SEL["observe"]
               for post in rpc.posts for _m, p in post if p and isinstance(p[0], dict))
    assert abs(3600 * 6 / 65 - 332.3) < 0.1
    assert abs(3600 * (6 + 6) / (21 + 5) - 1661.5) < 0.1
    # empty pools, no candidates: 3 passes, every chunk both attempts,
    # block fail-then-success
    for chain, specs, key, want in [
            ("ethereum", None, "_samples", (26, 19.0, 3.0)),
            ("base", None, "_samples", (14, 13.0, 2.0)),
            ("base", R.EXPANSION_SPECS["base"], "_wide_samples", (8, 10.0, 2.0))]:
        clock, rpc, state = fresh(chain); rpc.discovery_present = False
        c = _ctx(clock, chain, specs=specs, key=key); c.last_sample_at = 0
        rpc.script = [{"fail": True}] * (want[0] - 1) + [{}]
        s, sl = _run(c, rpc, state)
        assert (s, len(rpc.posts), clock.mono, sl) == ("empty_pools",) + want, (chain, key)


def test_r04_cure_test_gaps(monkeypatch):
    # floor non-finite prices nothing
    p = _p(0)
    for bad in (float("inf"), float("-inf"), float("nan"), 0.0, -1.0):
        assert R._priced_nothing_floor("ethereum", {p.label(): _entry(p, bad)}) is False
    assert R._priced_nothing_floor("ethereum", {p.label(): _entry(p, 100.0)}) is True
    # health twap_total value (not only presence), loop-start stamps
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    pools = [_p(0), _p(1)]; c = _ctx(clock, pools=pools); c.last_twap_attempt_at = 0
    rpc.none_observe = {pools[1].address}
    rpc.script = [{}, {"advance": 4.0}, {"advance": 3.0}]  # receipt at +7s
    assert _run(c, rpc, state)[0] == "complete"
    d = R.health_body(state, now=clock.wall)["sampling"]["ethereum"]
    assert d["twap_refreshed"] == 1 and d["twap_total"] == 2
    assert state.chain_block["ethereum"] == (123, 100000.0)  # loop start, not receipt
    assert c.twap_cache[pools[0].label()][2] == 100000.0 and c.twap_refresh["at"] == 100000.0
    assert c.last_twap_attempt_at == 100000.0 and c.last_sample_at == 100000.0
    # inside-lock fold check: floor in at 19.9s, publish lock wait crosses
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    state.lock = _SlowLock(state.lock, clock, at=19.9, advance=0.2)
    c = _ctx(clock, pools=[_p(0)]); rpc.script = [{}, {"advance": 19.9}]
    assert _run(c, rpc, state)[0] == "deadline" and state.chain_block == {}
    assert _diag(state)["last_deadline"]["kind"] == "local_fold_overrun"
    # exception past the deadline is local_fold_overrun, not error
    clock = _Clock().install(monkeypatch); rpc = _FakeRpc(clock); state = R.State()
    c = _ctx(clock, pools=[_p(0)])
    def boom(*a, **k):
        clock.advance(21.0); raise RuntimeError("planted")
    monkeypatch.setattr(R, "_sample_chain", boom)
    assert _run(c, rpc, state)[0] == "deadline"
    assert _diag(state)["last_deadline"]["kind"] == "local_fold_overrun"
    monkeypatch.undo(); clock = _Clock().install(monkeypatch)
    # wall jump during the iteration: monotonic deadline decides, the
    # loop-start wall stamp is kept (no restamp, no born-stale claim)
    rpc = _FakeRpc(clock); state = R.State(); c = _ctx(clock, pools=[_p(0)])
    rpc.script = [{"on_call": lambda: setattr(clock, "wall", clock.wall + 1000.0)}, {}]
    assert _run(c, rpc, state)[0] == "complete"
    assert state.chain_block["ethereum"] == (123, 100000.0)
