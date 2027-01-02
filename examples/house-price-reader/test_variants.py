#!/usr/bin/env python3
# Copyright 2026 Brian's AI Ride Contributors
# Licensed under the Apache License, Version 2.0. See LICENSE beside this file.
# Ported from fifteen-minute-ride (Apache 2.0); changes made: this
# notice was added.
"""Fault-first tests for the shadow reader constructions
(variants.py) and the reader wiring they ride on.

The planted fault these tests exist to catch: a variant that
silently falls back to the live series when its own inputs run
thin. Every thin/absent case must answer None with a named reason.
"""
import sys

sys.path.insert(0, ".")
import reader
import variants


def comp(price, depth=None, twap60=None, pool="p"):
    return {"pool": pool, "chain": "ethereum", "wrapper": "WBTC",
            "quote": "USDC", "price": price, "twap": None,
            "twap60": twap60, "depth_usd": depth, "corrected": False}


def test_control_reproduces_the_pooled_median():
    cs = [comp(100.0), comp(102.0), comp(104.0), comp(200.0)]
    out = variants.compute_variants(cs)
    assert out["control"]["value"] == 103.0  # median of the four
    assert out["control"]["pools"] == 4


def test_thin_components_never_fall_back():
    # two priced pools: under the floor, every variant must be
    # None with a reason — there is no live value anywhere in the
    # inputs to fall back to, and none may be invented
    cs = [comp(100.0), comp(101.0)]
    out = variants.compute_variants(cs)
    for name, row in out.items():
        assert row["value"] is None, name
        assert row["reason"], name


def test_weighted_median_follows_depth_not_count():
    # three thin pools sit low; one deep pool sits high. The flat
    # median follows the count (low); the weighted median follows
    # the depth (the deep pool's price).
    cs = [comp(100.0, depth=1.0), comp(100.0, depth=1.0),
          comp(100.0, depth=1.0), comp(110.0, depth=100.0)]
    out = variants.compute_variants(cs)
    assert out["control"]["value"] == 100.0
    assert out["wmedian"]["value"] == 110.0
    assert out["wmean"]["value"] > 109.0


def test_no_depth_data_is_named_not_faked():
    cs = [comp(100.0), comp(101.0), comp(102.0)]
    out = variants.compute_variants(cs)
    assert out["wmedian"]["value"] is None
    assert out["wmedian"]["reason"] == "no depth data"
    assert out["wmean"]["value"] is None


def test_trimmed_drops_the_dislocated_pool():
    # one pool 300bp above the median: trimmed must exclude it and
    # stamp the drop; control keeps it
    cs = [comp(100.0), comp(100.5), comp(101.0), comp(104.0)]
    out = variants.compute_variants(cs)
    assert out["trimmed"]["dropped"] == 1
    assert out["trimmed"]["value"] == 100.5
    assert out["control"]["value"] == 100.75


def test_trim_never_breaches_the_floor_silently():
    # trimming would leave 2 of 3: the variant keeps the untrimmed
    # median and NAMES the skip — a rule on the row, not a fallback
    cs = [comp(100.0), comp(100.4), comp(110.0)]
    out = variants.compute_variants(cs)
    assert out["trimmed"]["value"] == 100.4
    assert "floor" in out["trimmed"]["reason"]


def test_twap60_needs_its_own_floor():
    cs = [comp(100.0, twap60=99.0), comp(101.0), comp(102.0)]
    out = variants.compute_variants(cs)
    assert out["twap60"]["value"] is None
    assert "thin" in out["twap60"]["reason"]
    cs = [comp(100.0, twap60=99.0), comp(101.0, twap60=100.0),
          comp(102.0, twap60=101.0)]
    out = variants.compute_variants(cs)
    assert out["twap60"]["value"] == 100.0


def test_wide_absent_sampler_is_named():
    cs = [comp(100.0), comp(101.0), comp(102.0)]
    out = variants.compute_variants(cs)
    assert out["wide"]["value"] is None
    assert out["wide"]["reason"] == "wide sampler not running"
    wide = cs + [comp(90.0, pool="w1"), comp(91.0, pool="w2")]
    out = variants.compute_variants(cs, wide_components=wide)
    assert out["wide"]["value"] == 100.0  # median of the merged five


# ---- reader wiring: the observe() parse carries both TWAPs ---------

class _StubRpc:
    def __init__(self, observe_words):
        self.observe_words = observe_words

    def batch(self, calls, **_kw):  # 0.4 budget/phase
        out = []
        for _m, params in calls:
            data = params[0]["data"]
            if data.startswith("0x3850c7bd"):      # slot0
                out.append("0x" + format(1 << 96, "064x") + "0" * 64)
            elif data.startswith("0x1a686502"):    # liquidity
                out.append("0x" + format(10 ** 18, "064x"))
            elif data.startswith("0x883bdbfd"):    # observe
                words = [32, len(self.observe_words)] + self.observe_words
                out.append("0x" + "".join(format(w & (1 << 256) - 1, "064x")
                                          for w in words))
            else:
                out.append(None)
        return out


def _one_pool():
    p = reader.Pool("ethereum", "BTC", "WBTC", "USDC", "0x" + "1" * 40)
    p.asset_is_token0 = True
    return p


TOKENS = {"WBTC": ("0x" + "2" * 40, 8), "USDC": ("0x" + "3" * 40, 8)}


def test_observe_three_cumulatives_yield_both_twaps():
    # cumulatives: c900 = 0, c60 = 900*100 - 60*200, c0 = 900*100
    # -> twap900 = 1.0001**100, twap60 = 1.0001**200
    c0 = 900 * 100
    words = [0, c0 - 60 * 200, c0]
    rpc = _StubRpc(words)
    out = reader.sample_chain("ethereum", rpc, [_one_pool()], TOKENS, {}, True)
    s = out[_one_pool().label()]
    assert abs(s["twap_raw"] - 1.0001 ** 100) < 1e-9
    assert abs(s["twap60_raw"] - 1.0001 ** 200) < 1e-9
    assert s["liquidity"] == 10 ** 18
    assert s["sqrt_p"] == 1 << 96


def test_observe_two_cumulatives_keep_the_live_twap():
    c0 = 900 * 100
    rpc = _StubRpc([0, c0])
    out = reader.sample_chain("ethereum", rpc, [_one_pool()], TOKENS, {}, True)
    s = out[_one_pool().label()]
    assert abs(s["twap_raw"] - 1.0001 ** 100) < 1e-9
    assert s["twap60_raw"] is None


def test_convert_keeps_live_components_clean_and_shadow_separate():
    pool = _one_pool()
    samples = {"ethereum": {pool.label(): {
        "pool": pool, "spot_raw": 50000.0, "sqrt_p": 1 << 96,
        "liquidity": 10 ** 18, "twap_raw": 49900.0, "twap60_raw": 49950.0}},
        "base": {}}
    assets = reader.convert(samples, None)
    btc = assets["BTC"]
    assert btc["components"], "the fixture must produce a component"
    c0 = btc["components"][0]
    assert "depth_usd" not in c0 and "twap60" not in c0  # live shape unchanged
    sh = btc["_shadow"][pool.label()]
    assert sh["twap60"] == 49950.0
    assert sh["depth_usd"] and sh["depth_usd"] > 0


def test_r04_shadow4_stamp_and_wide_bound():
    assert variants.VARIANTS_VERSION == "shadow-5"
    assert reader.READER_VERSION == "0.5"
    # wide arm still derives only from given components; reader decides
    # contribution by wide's own 0..45s stamp before calling this.
    cs = [comp(100.0), comp(101.0), comp(102.0)]
    assert variants.compute_variants(cs, wide_components=None)["wide"]["value"] is None
