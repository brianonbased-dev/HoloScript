# Copyright 2026 Brian's AI Ride Contributors
# Licensed under the Apache License, Version 2.0. See LICENSE beside this file.
# Ported from fifteen-minute-ride (Apache 2.0); changes made: comments
# were reworded.
"""Reader pace (stacked on 0.4): the live loops read every Base block and check Ethereum for a
new block about once a second, falling back to the 0.4 pace (Base every
3rd block, 2s/3s checks) for PACE_HOLD_S after any counted ladder loop
or error. The wide shadow loop keeps the 0.4 pace.

Fault-first: the fast-pace pins are RED on reader 0.4 (Base 33%
of blocks, Ethereum ~1.8s block->sample) and GREEN here; the fallback
pin is RED when the hold is removed (a 429 keeps the fast pace).

Driven through the real run_chain_iteration on the 0.4 fake clock and
fake RPC (test_reader helpers); blocks advance with the clock."""
import os
import sys
import email.message as _emsg
import urllib.error as _uerr

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import reader as R
from test_reader import _Clock, _FakeRpc, _p, _ctx

RPC_COST_S = 0.15


class _ChainRpc(_FakeRpc):
    """Blocks every block_s of wall time; every POST costs RPC_COST_S;
    rate_at = wall offsets at which one POST answers HTTP 429."""
    def __init__(self, clock, chain, block_s, rate_at=()):
        super().__init__(clock, chain=chain)
        self.block_s, self.t0 = block_s, clock.wall
        self.rate_at = sorted(rate_at)

    def _batch_once(self, calls, timeout=5.0):
        self.block = int(self.clock.wall // self.block_s)
        self.clock.advance(RPC_COST_S)
        if self.rate_at and self.clock.wall - self.t0 >= self.rate_at[0]:
            self.rate_at.pop(0)
            h = _emsg.Message(); h["Retry-After"] = "2"
            raise _uerr.HTTPError(self.url, 429, "rate", h, None)
        return super()._batch_once(calls, timeout)


def _pools(chain):
    if chain == "base":
        return [_p(0, "base", "BTC", "cbBTC", "USDC"), _p(1, "base", "ETH", "WETH", "USDC")]
    return [_p(0), _p(1, asset="ETH", at="WETH", qt="USDC")]


def _drive(monkeypatch, chain, block_s, span=1800.0, rate_at=(), key="_samples"):
    clock = _Clock(wall=1_797_638_400.0).install(monkeypatch)
    rpc = _ChainRpc(clock, chain, block_s, rate_at)
    c = _ctx(clock, chain=chain, pools=_pools(chain), key=key)
    state = R.State()
    t0, landed = clock.wall, []           # (wall offset, block, block->landed s)
    while clock.wall - t0 < span:
        before = rpc.block
        n = len(state.blocks_sampled.get(chain, [])) if key == "_samples" else \
            state.wide_block.get(chain)
        _status, sleep = R.run_chain_iteration(c, rpc, state)
        now_n = len(state.blocks_sampled.get(chain, [])) if key == "_samples" else \
            state.wide_block.get(chain)
        if now_n != n:
            b = state.blocks_sampled[chain][-1] if key == "_samples" else state.wide_block[chain][0]
            landed.append((clock.wall - t0, b, clock.wall - b * block_s))
        clock.sleep(sleep)
    return landed, t0, state


def _share(landed, block_s, lo, hi):
    blocks = {b for t, b, _ in landed if lo <= t < hi}
    return len(blocks) / ((hi - lo) / block_s)


def _p90(xs):
    xs = sorted(xs); return xs[int(0.9 * (len(xs) - 1))]


def test_base_is_read_every_block_within_a_second(monkeypatch):
    landed, _t0, _s = _drive(monkeypatch, "base", 2.0)
    assert _share(landed, 2.0, 60, 1800) >= 0.95, _share(landed, 2.0, 60, 1800)
    assert _p90([d for *_x, d in landed]) <= 1.0, _p90([d for *_x, d in landed])


def test_ethereum_block_lands_within_one_and_a_half_seconds(monkeypatch):
    landed, _t0, _s = _drive(monkeypatch, "ethereum", 12.0)
    assert _share(landed, 12.0, 60, 1800) >= 0.95
    assert _p90([d for *_x, d in landed]) <= 1.5, _p90([d for *_x, d in landed])


def test_node_trouble_falls_back_to_04_pace_then_returns(monkeypatch):
    # one 429 at ~300s: the 0.4 pace (every 3rd Base block) holds for
    # PACE_HOLD_S, then the fast pace returns by itself.
    landed, _t0, state = _drive(monkeypatch, "base", 2.0, span=2400.0, rate_at=(300.0,))
    slow = _share(landed, 2.0, 320, 280 + R.PACE_HOLD_S)
    fast_again = _share(landed, 2.0, 340 + R.PACE_HOLD_S, 2400)
    assert slow <= 0.40, slow
    assert fast_again >= 0.95, fast_again
    assert state.sampling["base"]["pace"] == "fast"


def test_fallback_hold_is_pinned_at_exactly_ten_minutes():
    # Fixed pin : the
    # fallback duration is a promised number, not a tunable. The drive
    # test above derives its windows from PACE_HOLD_S and would follow
    # a changed constant silently; this test pins the value itself --
    # exactly 10 minutes, in the code's own unit (seconds).
    assert R.PACE_HOLD_S == 600.0
    assert R.PACE_HOLD_S == 10 * 60


def test_wide_shadow_loop_keeps_04_pace(monkeypatch):
    clock_specs = R.EXPANSION_SPECS["base"]
    landed, _t0, _s = _drive(monkeypatch, "base", 2.0, key="_wide_samples")
    assert _share(landed, 2.0, 60, 1800) <= 0.40, _share(landed, 2.0, 60, 1800)


def test_window_row_counts_missed_blocks_against_the_pace_in_force():
    # fast run 100..110 every block, then 0.4 pace every 3rd to 119
    blocks = list(range(100, 111)) + [113, 116, 119]
    strides = [1] * 11 + [3, 3, 3]
    w = R.window_summary("BTC", 0, [], {"base": blocks}, strides={"base": strides})
    assert w["blocks_missed"]["base"] == 0
    w = R.window_summary("BTC", 0, [], {"base": [100, 101, 104, 105]},
                         strides={"base": [1, 1, 1, 1]})
    assert w["blocks_missed"]["base"] == 2
    assert w["pace_strides"]["base"] == [1]
