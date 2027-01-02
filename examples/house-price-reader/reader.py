#!/usr/bin/env python3
# Copyright 2026 Brian's AI Ride Contributors
# Licensed under the Apache License, Version 2.0. See LICENSE beside this file.
# Ported from fifteen-minute-ride (Apache 2.0); changes made: no node
# address ships and both must be given; Kalshi, Coinbase, Deribit and OKX
# addresses are refused; it answers on this computer only unless told
# otherwise; it writes files only when given a folder; the backup of its files
# was removed; comments were reworded. The price arithmetic is unchanged.
"""House price reader: a Bitcoin and Ethereum price you compute
yourself, from public blockchain state.

What it does: reads Uniswap v3 pool state per block over the two node
addresses you give it (one Ethereum, one Base), resolves the pools
through the v3 factory (no hardcoded pool addresses), and computes per
asset a depth-weighted mean of the pool prices, the protocol's own
15-minute TWAP (observe([900, 0])), a per-window average, and a
divergence breaker. The answer is served as JSON on this computer.

The freeze gate is the divergence between two independent pool sets
(Ethereum mainnet vs Base). Rows carry crosscheck: null and name the
source that stands in its place.

Stdlib only. Never crashes on RPC failure: a chain that cannot be
read degrades to a named breaker state, and seconds without a fresh
computed value carry computed_price null. Absence is recorded, never
papered over.

Not spot, and not any contract's settlement. No node address ships
with this file: choose your own, and read its terms.

Env: OWN_TAPE_ETH_RPC and OWN_TAPE_BASE_RPC (both required),
OWN_TAPE_DATA_DIR (optional; unset keeps no files), OWN_TAPE_HOST
(default 127.0.0.1, this computer only), PORT (default 8080),
OWN_TAPE_VARIANTS=1 (optional alternative constructions; needs
OWN_TAPE_DATA_DIR).
"""
import copy
import datetime
import json
import math
import os
import re
import statistics
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

try:
    from variants import VARIANTS_VERSION, compute_variants, depth_usd
except Exception:  # the live reader never depends on the shadow module
    VARIANTS_VERSION = "shadow-unavailable"
    compute_variants = None
    depth_usd = None

READER_VERSION = "0.5"
# 0.5: pace only. The live loops
# read every Base block (stride 1) and check each chain for a new block
# every 0.5s (Base) / 1.0s (Ethereum) instead of 2s / 3s; any counted
# ladder loop (deadline/empty/empty_pools/429) or error drops that loop
# back to the 0.4 pace for PACE_HOLD_S. The wide shadow loop keeps the
# 0.4 pace. Pools, formulas, breaker and freshness are 0.4's, unchanged.
# Construction, not transport-only: which blocks land changes.
# 0.4: 5s socket cap, one monotonic 20s publish
# deadline per chain-loop iteration, priced-nothing floor, terminal
# ordered truncation, staged discovery/TWAP, honest TWAP age, wide own
# stamp, and the per-tag deadline/empty/429 ladder. Construction, not
# transport-only: landed-sample selection and coverage can change.
# 0.2: the live value switched from the
# pooled median to the variants module's wmean arm — see live_value.
# Every row stamps this version, so the grade splits on the switch.
WINDOW_S = 900
TWAP_S = 900
BREAKER_BP = 75.0
STALE_BLOCK_S = 45           # newest block older than this = stale
FRESH_SAMPLE_S = 30          # a computed value is emittable while this young
RPC_SOCKET_TIMEOUT_S = 5.0   # per socket operation, not a total-read bound
PUBLISH_DEADLINE_S = 20.0    # monotonic publish bound from loop start
LADDER_EXTRA_S = (0, 2, 5, 10, 20, 40, 60)  # 1st..7th+ counted loop
ZERO_ADDR = "0x" + "0" * 40

# ---------------- token / factory registry (addresses are public facts) ----
ETHEREUM = "ethereum"
BASE = "base"
CHAINS = {
    ETHEREUM: {
        "rpc_env": "OWN_TAPE_ETH_RPC",
        "factory": "0x1F98431c8aD98523631AE4a59f267346ea31F984",
        "tokens": {
            "WBTC": ("0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599", 8),
            "cbBTC": ("0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", 8),
            "WETH": ("0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", 18),
            "USDC": ("0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", 6),
            "USDT": ("0xdAC17F958D2ee523a2206206994597C13D831ec7", 6),
        },
    },
    BASE: {
        "rpc_env": "OWN_TAPE_BASE_RPC",
        "factory": "0x33128a8fC17869897dcE68Ed026d694621f6FDfD",
        "tokens": {
            "WBTC": ("0x0555E30da8f98308EdB960aa94C0Db47230d2B9c", 8),
            "cbBTC": ("0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf", 8),
            "WETH": ("0x4200000000000000000000000000000000000006", 18),
            "USDC": ("0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", 6),
            "USDT": ("0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", 6),
        },
    },
}
FEE_TIERS = (100, 500, 3000, 10000)
# (asset_key, asset_token, quote_token) pools per chain; asset_key is the
# output asset the pool prices. Conversion pools ride in the same lists:
# WETH-quoted BTC pools convert through the chain's ETH price, USDT legs
# through the chain's USDC/USDT rate.
POOL_SPECS = {
    ETHEREUM: [
        ("BTC", "WBTC", "USDC"), ("BTC", "WBTC", "USDT"), ("BTC", "WBTC", "WETH"),
        ("BTC", "cbBTC", "USDC"), ("BTC", "cbBTC", "USDT"), ("BTC", "cbBTC", "WETH"),
        ("ETH", "WETH", "USDC"), ("ETH", "WETH", "USDT"),
        ("RATE", "USDC", "USDT"), ("RATE", "WBTC", "cbBTC"),
    ],
    BASE: [
        ("BTC", "cbBTC", "USDC"), ("BTC", "cbBTC", "USDT"),
        ("ETH", "WETH", "USDC"),
        ("RATE", "USDC", "USDT"),
    ],
}
WRAPPER_OF = {"WBTC": "WBTC", "cbBTC": "cbBTC", "WETH": "WETH"}
# Expansion specs for the shadow "wide" variant (variants.py): pairs
# the live construction does not read, resolved through the same
# factories — discovery itself is the verification (a pair that does
# not resolve simply never appears). Base's bridged WBTC resolved
# against USDC and USDT when probed. Inert for the live
# set: no live spec references Base WBTC.
EXPANSION_SPECS = {
    BASE: [("BTC", "WBTC", "USDC"), ("BTC", "WBTC", "USDT")],
}
# Sampling stride per chain, in blocks: Ethereum is the primary
# construction chain (every block); Base is the cross-check set and
# is sampled every 3rd block (~6s) to stay inside public-RPC limits.
CHAIN_STRIDE = {ETHEREUM: 1, BASE: 3}   # the 0.4 ("slow") pace
CHAIN_NORMAL_S = {ETHEREUM: 3.0, BASE: 2.0}
# 0.5 fast pace (live loops only): Base blocks come every ~2s and carry
# about half of BTC's and ETH's house-price moves (Dec 19 rows); reading
# 1 in 3 made each Base move wait ~3s for a read on average.
FAST_STRIDE = {ETHEREUM: 1, BASE: 1}
FAST_NORMAL_S = {ETHEREUM: 1.0, BASE: 0.5}
PACE_HOLD_S = 600.0   # node trouble -> 0.4 pace for this long, then fast again

# ---------------- ABI helpers ------------------------------------------------
SEL = {
    "getPool": "0x1698ee82", "slot0": "0x3850c7bd", "observe": "0x883bdbfd",
    "token0": "0x0dfe1681", "token1": "0xd21220a7", "liquidity": "0x1a686502",
}


def enc_addr(a):
    return a.lower().replace("0x", "").rjust(64, "0")


def enc_uint(n):
    return format(int(n), "064x")


def enc_observe(seconds_ago):
    off = enc_uint(32)
    ln = enc_uint(len(seconds_ago))
    vals = "".join(enc_uint(s) for s in seconds_ago)
    return SEL["observe"] + off + ln + vals


def dec_uint(word):
    return int(word, 16)


def dec_addr(word):
    return "0x" + word[-40:]


def dec_int(word, bits=256):
    v = int(word, 16)
    return v - (1 << bits) if v >= (1 << (bits - 1)) else v


# ---------------- price math (pure; the tests live here) ---------------------

def price_from_sqrt(sqrt_p, dec_asset_side, dec_other_side, asset_is_token0):
    """USD-style price of the asset token in the other token's units.

    raw = (sqrt_p / 2**96)**2 is token1-per-token0 in raw units; the
    decimal adjustment converts raw units to whole units. Orientation
    decides which side inverts."""
    raw = (sqrt_p / float(1 << 96)) ** 2
    if asset_is_token0:
        # price of token0 in token1 units
        return raw * (10 ** (dec_asset_side - dec_other_side))
    # price of token1 in token0 units
    return (1.0 / raw) * (10 ** (dec_asset_side - dec_other_side))


def twap_price_from_cumulatives(cum_then, cum_now, seconds, dec_asset, dec_other,
                                asset_is_token0):
    """Geometric-mean TWAP price over the observe() window."""
    delta = cum_now - cum_then
    mean_tick = delta // seconds if delta >= 0 else -((-delta) // seconds)
    raw = 1.0001 ** mean_tick            # token1 per token0, whole units ratio
    if asset_is_token0:
        return raw * (10 ** (dec_asset - dec_other))
    return (1.0 / raw) * (10 ** (dec_asset - dec_other))


def depth_for_pool(liquidity, sqrt_p, asset_dec, quote_dec,
                   asset_is_token0, asset_usd, quote_usd):
    """USD depth for one pool, from the terms the caller holds.

    depth_usd scales its two sides by the TOKEN0/TOKEN1 decimals and
    values them at the token0/token1 USD rates — token order. The
    caller holds asset/quote terms, so BOTH pairs are flipped into
    token order here when the asset is token1. (An early version: the rates
    were flipped and the decimals were not, so every token1-asset
    pool's depth was scaled by the wrong side's decimals — the
    cbBTC/WETH pool's WETH side by 10^8 instead of 10^18, a ~10^10
    inflation that handed it ~100% of the wmean weight.)"""
    if depth_usd is None:
        return None
    if not all(math.isfinite(x) for x in
               (liquidity, sqrt_p, asset_usd, quote_usd)):
        return None
    if asset_is_token0:
        depth = depth_usd(liquidity, sqrt_p, asset_dec, quote_dec,
                          asset_usd, quote_usd)
    else:
        depth = depth_usd(liquidity, sqrt_p, quote_dec, asset_dec,
                          quote_usd, asset_usd)
    # A non-finite depth (overflow in the side math, a poisoned
    # rate) must never enter the weights: the pool contributes no
    # weight — its component stamps depth null — instead of
    # silently poisoning the blend (the finite-depth check).
    return depth if math.isfinite(depth) else None


def median(xs):
    return statistics.median(xs) if xs else None


def divergence_bp(a, b):
    if not a or not b:
        return None
    return abs(a - b) / ((a + b) / 2.0) * 10000.0


def live_value(components, shadow, all_spots):
    """The live computed value (since READER 0.2): the
    variants module's wmean arm — the DEPTH-WEIGHTED MEAN of the
    converted pool spots. Pools vote with their USD depth, and
    there is no median's half-the-pools wait: a deep pool's fresh
    print moves the value the second it lands, which is the
    recency the flat median lacked (it could sit still for whole
    minutes while the market moved). Falls back
    to the pooled median only when the weighted construction has
    nothing to weight (no depth data, or under the variants
    module's pool floor) — and says so: the row stamps which
    construction produced the second (computed_src), so the grade
    never has to guess. Returns (value, src)."""
    if compute_variants:
        enriched = []
        for c in components:
            x = dict(c)
            ex = shadow.get(c["pool"]) or {}
            x["depth_usd"] = ex.get("depth_usd")
            x["twap60"] = ex.get("twap60")
            x["fee"] = ex.get("fee")
            enriched.append(x)
        wv = (compute_variants(enriched).get("wmean") or {}).get("value")
        if wv is not None:
            return wv, "wmean"
    return median(all_spots), "median-fallback"


def chain_ages(blocks, now):
    """Per-chain age (seconds) of each chain's newest sampled block.

    The freshness gates read THESE — never the freshest chain's age:
    one chain's liveness must not stamp the other chain's samples
    fresh (with Ethereum's endpoint dead at the block poll, its
    samples would freeze in place while the value kept publishing on
    the surviving chain's clock)."""
    return {c: (now - ts) for c, (_, ts) in blocks.items()}


def age_in(age, bound):
    """0 <= age <= bound. A negative/future age (wall jump) is never
    fresh, live, or breaker-ok; no clock correction or restamp."""
    return age is not None and 0 <= age <= bound


def live_samples(samples, ages, bound=STALE_BLOCK_S):
    """The samples whose chain is inside the stale bound. A chain
    past the bound contributes nothing — its pools age out of the
    conversion instead of riding frozen into the value."""
    return {c: s for c, s in samples.items() if age_in(ages.get(c), bound)}


def breaker_state(eth_med, base_med, primary_age_s):
    """(state, divergence_bp). States: ok / tripped / single_set / stale /
    no_data. The freeze gate, second-pool form. The stale gate
    reads the PRIMARY chain's age: the Ethereum set is the
    construction and Base is its cross-check — a live cross-check
    must not keep a frozen primary reading ok."""
    if primary_age_s is not None and not age_in(primary_age_s, STALE_BLOCK_S):
        return "stale", divergence_bp(eth_med, base_med)
    if eth_med is None and base_med is None:
        return "no_data", None
    if eth_med is None or base_med is None:
        return "single_set", None
    d = divergence_bp(eth_med, base_med)
    return ("tripped" if d > BREAKER_BP else "ok"), d


def apply_wrapper_correction(price, wrapper, wbtc_per_cbbtc):
    """WBTC legs are corrected by the on-chain WBTC/cbBTC rate when it
    exists (dig section 3.2: WBTC carries a systematic discount, cbBTC
    ~0). Returns (price, corrected?)."""
    if wrapper == "WBTC" and wbtc_per_cbbtc:
        return price * wbtc_per_cbbtc, True
    return price, False


def window_summary(asset, w_start, second_rows, blocks_sampled,
                   strike_src=None, strides=None):
    """Aggregate one window's per-second rows into the window row the
    grade joins on. blocks_sampled: {chain: sorted [block numbers]}.
    strike_src: the construction that produced the seconds this
    window's line was struck from (the trailing minute at its open),
    computed by the emitter from the previous window's tail — the
    settle's construction (settle_src, from this window's own
    seconds) is stamped separately, so the one mixed seam window
    at a construction switch is identifiable on its face."""
    present = [r for r in second_rows if r.get("computed_price")]
    win_avg = (sum(r["computed_price"] for r in present) / len(present)
               if present else None)
    trips = 0
    prev = None
    seconds_tripped = 0
    for r in second_rows:
        st = (r.get("breaker") or {}).get("state")
        if st == "tripped":
            seconds_tripped += 1
            if prev != "tripped":
                trips += 1
        prev = st
    missed, pace_strides = {}, {}
    for chain, blocks in (blocks_sampled or {}).items():
        chain_strides = (strides or {}).get(chain)
        if chain_strides and len(chain_strides) == len(blocks):
            # 0.5: a gap is judged by the stride in force when it closed,
            # so a window that changes pace counts only real misses
            pairs = sorted(zip(blocks, chain_strides))
            missed[chain] = sum(max(0, (b2 - b1) // s - 1)
                                for (b1, _s), (b2, s) in zip(pairs, pairs[1:]))
            pace_strides[chain] = sorted(set(chain_strides))
            continue
        stride = CHAIN_STRIDE.get(chain, 1)
        if len(blocks) >= 2:
            expected = (max(blocks) - min(blocks)) // stride + 1
            missed[chain] = expected - len(set(blocks))
        else:
            missed[chain] = 0
    srcs = {r.get("computed_src") for r in present}
    settle_src = (srcs.pop() if len(srcs) == 1 else
                  ("mixed" if srcs else None))
    return {
        "type": "window", "asset": asset,
        "window_start": w_start, "window_end": w_start + WINDOW_S,
        "win_avg": win_avg,
        "seconds_present": len(present), "seconds_total": WINDOW_S,
        "blocks_missed": missed,
        "pace_strides": pace_strides,
        "breaker_trips": trips, "seconds_tripped": seconds_tripped,
        "version": READER_VERSION,
        "strike_src": strike_src,
        "settle_src": settle_src,
    }


# ---------------- RPC ---------------------------------------------------------

def endpoint_label(url):
    """Scheme/host/port only. RPC URLs may carry a key in userinfo,
    path, or query; none of those belong in a log line."""
    try:
        u = urllib.parse.urlsplit(url)
        if not u.scheme or not u.hostname:
            return "unknown-endpoint"
        host = f"[{u.hostname}]" if ":" in u.hostname else u.hostname
        return f"{u.scheme}://{host}" + (f":{u.port}" if u.port else "")
    except Exception:
        return "unknown-endpoint"


class Budget:
    """One chain-loop iteration's monotonic publish deadline (0.4 pin 1).

    Shared by discovery, block poll, spot/liquidity, TWAP, the local
    fold/publish, and every sleep inside the iteration. Exact bounds:
    an attempt starts only with remaining > 0, finishing <= deadline
    is in, a sleep is taken only if remaining > sleep (never shortened).
    The first unstartable attempt, any overrun, or an HTTP 429 is
    terminal for the iteration's RPC: no later chunk, pass, or phase.
    It is a publish bound, never a wall-clock loop bound — a slow drip
    or fold can occupy the loop past 20s. Wall stamps stay wall time."""

    def __init__(self, wall_now, state=None, tag=None):
        self.wall_now = wall_now
        self.origin = time.monotonic()
        self.deadline = self.origin + PUBLISH_DEADLINE_S
        self.state, self.tag = state, tag
        self.event = None       # {kind, phase, chunk, time}
        self.rate = None        # 429 receipt/Retry-After, even past deadline
        self.started = set()    # phases whose first POST actually started

    def remaining(self):
        return self.deadline - time.monotonic()

    def set_event(self, kind, phase, chunk=None):
        if self.event is None:
            self.event = {"kind": kind, "phase": phase, "chunk": chunk,
                          "time": round(time.time(), 3)}
        return self.event

    def sleep_gate(self, seconds, phase, chunk=None):
        if self.remaining() > seconds:
            time.sleep(seconds)
            return True
        self.set_event("truncation", phase, chunk)
        return False

    def fold_late(self, phase):
        """Local fold/publish check: past deadline is whole discard."""
        if time.monotonic() > self.deadline:
            self.event = {"kind": "local_fold_overrun", "phase": phase,
                          "chunk": (self.event or {}).get("chunk"),
                          "time": round(time.time(), 3)}
            return True
        return False

    def note_post(self, rpc):
        if self.state is not None and self.tag:
            with self.state.lock:
                _sampling_slot(self.state, self.tag)["post_attempts_since_boot"] = rpc.post_attempts


def parse_retry_after(values, wall_now):
    """Retry-After, pin 7 exact. Returns (parsed_s, capped_s) or
    (None, None). Delta-seconds integer (surrounding whitespace ok,
    huge without overflow) or IMF-fixdate GMT clamped at 0; zero/past
    valid 0. Negative/fractional/signed/unit/RFC850/asctime/duplicate/
    malformed/absent are invalid. Valid >60 is capped 60, not honoured
    whole. A delta past 18 significant digits returns its exact digit
    string as parsed (pins require parsed+capped in health; a huge int
    would crash JSON at the 4300-digit limit, and no value is invented).
    Bound: IMF-fixdates below year 1000 and leap seconds are rejected
    to the ladder."""
    if not values or len(values) != 1 or values[0] is None:
        return None, None
    v = str(values[0]).strip()
    if re.fullmatch(r"[0-9]+", v):
        digits = v.lstrip("0") or "0"
        if len(digits) > 18:
            return digits, 60             # exact string, safely serializable
        n = int(digits)
        return n, min(n, 60)
    if re.fullmatch(r"(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [0-9]{2} "
                    r"(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) "
                    r"[0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT", v):
        try:
            dt = datetime.datetime.strptime(v, "%a, %d %b %Y %H:%M:%S GMT")
        except ValueError:
            return None, None
        if dt.strftime("%a, %d %b %Y %H:%M:%S GMT") != v:
            return None, None             # weekday must match the date
        n = max(0, dt.replace(tzinfo=datetime.timezone.utc).timestamp() - wall_now)
        return n, min(n, 60)
    return None, None


class Rpc:
    ERROR_LOG_INTERVAL_S = 60.0

    def __init__(self, url, chain="unknown"):
        self.url = url
        self.chain = chain
        self._id = 0
        self.failures = 0
        self.post_attempts = 0
        self._error_log_state = {}

    def _log_chunk_error(self, chunk_index, calls, attempt, error,
                         duration_s, now):
        """Name a swallowed chunk failure without its message.

        Chunk exceptions become Nones here, so a stall would leave no
        loop error. Error messages can carry
        the full RPC URL, so only the class (and HTTP status) is
        logged. Repeats of the same chunk/attempt/class are limited
        to one line a minute, with the suppressed count carried."""
        error_class = type(error).__name__
        key = (chunk_index, attempt, error_class)
        last_at, suppressed = self._error_log_state.get(key, (None, 0))
        if last_at is not None and now - last_at < self.ERROR_LOG_INTERVAL_S:
            self._error_log_state[key] = (last_at, suppressed + 1)
            return
        self._error_log_state[key] = (now, 0)
        status = (f" http_status={error.code}"
                  if isinstance(error, urllib.error.HTTPError) else "")
        print(f"[rpc] chain={self.chain} endpoint={endpoint_label(self.url)} "
              f"chunk={chunk_index} calls={calls} attempt={attempt} "
              f"error={error_class}{status} duration_s={duration_s:.3f} "
              f"suppressed={suppressed}", flush=True)

    CHUNK = 10

    def _batch_once(self, calls, timeout=RPC_SOCKET_TIMEOUT_S):
        self._id += len(calls)
        base = self._id - len(calls)
        payload = [{"jsonrpc": "2.0", "id": base + i,
                    "method": m, "params": p} for i, (m, p) in enumerate(calls)]
        req = urllib.request.Request(
            self.url, data=json.dumps(payload).encode(), method="POST",
            headers={"Content-Type": "application/json",
                     "User-Agent": f"own-tape-reader/{READER_VERSION}"})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            out = json.loads(r.read())
        by_id = {o.get("id"): o for o in out}
        return [(by_id.get(base + i) or {}).get("result") for i in range(len(calls))]

    def batch(self, calls, budget=None, phase="rpc"):
        """calls: [(method, params)] -> list of results (None per failed
        or unstarted call). Chunked by 10, at most two attempts per
        chunk, 1s retry sleep gated by the budget. Ordinary failed
        chunks yield Nones and later chunks still run; a deadline
        event or HTTP 429 is terminal ordered truncation — no second
        429 attempt, no later chunk/pass/phase. Never raises for RPC
        failure, and deadline is never an exception."""
        results = []
        for i in range(0, len(calls), self.CHUNK):
            chunk = calls[i:i + self.CHUNK]
            chunk_no = i // self.CHUNK
            if budget is not None and budget.event is not None:
                results.extend([None] * (len(calls) - i)); break
            done = False
            for attempt in (1, 2):
                if budget is not None:
                    remaining = budget.remaining()
                    if remaining <= 0:
                        budget.set_event("truncation", phase, chunk_no); break
                    timeout = min(RPC_SOCKET_TIMEOUT_S, remaining)
                else:
                    timeout = RPC_SOCKET_TIMEOUT_S
                started = time.monotonic()
                self.post_attempts += 1
                if budget is not None:
                    was_started = phase in budget.started
                    budget.started.add(phase); budget.note_post(self)
                    # the note_post lock wait is inside the deadline:
                    # recheck after it, recompute the timeout, and never
                    # start (or count) a POST past the deadline
                    remaining = budget.remaining()
                    if remaining <= 0:
                        self.post_attempts -= 1
                        if not was_started:
                            budget.started.discard(phase)
                        budget.note_post(self)
                        budget.set_event("truncation", phase, chunk_no); break
                    timeout = min(RPC_SOCKET_TIMEOUT_S, remaining)
                    started = time.monotonic()
                try:
                    got = self._batch_once(chunk, timeout)
                except Exception as e:
                    ended = time.monotonic()
                    self.failures += 1
                    self._log_chunk_error(chunk_no, len(chunk), attempt, e,
                                          ended - started, ended)
                    if isinstance(e, urllib.error.HTTPError) and e.code == 429:
                        hdrs = e.headers
                        values = (hdrs.get_all("Retry-After") if hdrs is not None
                                  and hasattr(hdrs, "get_all") else
                                  ([hdrs.get("Retry-After")] if hdrs is not None
                                   and hdrs.get("Retry-After") is not None else []))
                        receipt_wall = time.time()
                        parsed, capped = parse_retry_after(values, receipt_wall)
                        if budget is not None:
                            budget.rate = {"phase": phase, "chunk": chunk_no,
                                           "time": round(receipt_wall, 3),
                                           "receipt_mono": ended,
                                           "parsed_retry_after_s": parsed,
                                           "capped_retry_after_s": capped}
                            budget.set_event(
                                "overrun" if ended > budget.deadline else "rate_limited",
                                phase, chunk_no)
                        break
                    if budget is not None and ended > budget.deadline:
                        budget.set_event("overrun", phase, chunk_no); break
                    if attempt == 1:
                        if budget is not None:
                            if not budget.sleep_gate(1.0, phase, chunk_no):
                                break
                        else:
                            time.sleep(1.0)
                        continue
                    results.extend([None] * len(chunk)); done = True; break
                ended = time.monotonic()
                if budget is not None and ended > budget.deadline:
                    budget.set_event("overrun", phase, chunk_no); break
                results.extend(got); done = True; break
            if not done:
                results.extend([None] * (len(calls) - i)); break
        return results

    def call(self, method, params, budget=None, phase="rpc"):
        return self.batch([(method, params)], budget=budget, phase=phase)[0]

def eth_call(to, data):
    return ("eth_call", [{"to": to, "data": data}, "latest"])


# ---------------- pool discovery ----------------------------------------------

class Pool:
    def __init__(self, chain, asset_key, asset_tok, quote_tok, address):
        self.chain = chain
        self.asset_key = asset_key
        self.asset_tok = asset_tok
        self.quote_tok = quote_tok
        self.address = address
        self.asset_is_token0 = None
        self.liquidity = 0
        self.fee = None

    def label(self):
        return f"{self.chain}:{self.asset_tok}/{self.quote_tok}@{self.address[:10]}"


def _discover_pass(chain, rpc, tokens, existing=None, specs=None, budget=None):
    """Resolve every spec pool through the factory; keep the deepest
    fee tier per pair. Validates token0/token1 against the spec pair —
    a pool that does not match its spec is skipped, never trusted.
    Unions with `existing` (label -> Pool): a pool found by any pass
    stays; a pass that reads its liquidity as 0 marks it inactive.
    `specs` overrides the live POOL_SPECS (the wide variant's
    expansion set rides the same machinery)."""
    factory = CHAINS[chain]["factory"]
    calls, meta = [], []
    for asset_key, at, qt in (specs if specs is not None else POOL_SPECS[chain]):
        for fee in FEE_TIERS:
            data = SEL["getPool"] + enc_addr(tokens[at][0]) + enc_addr(tokens[qt][0]) + enc_uint(fee)
            calls.append(eth_call(factory, data))
            meta.append((asset_key, at, qt, fee))
    results = rpc.batch(calls, budget=budget, phase="discovery")
    if budget is not None and budget.event is not None:
        return [], dict(existing or {})   # faulted pass: caller rolls it back
    candidates = {}
    for (asset_key, at, qt, fee), res in zip(meta, results):
        if not res or res == "0x":
            continue
        addr = dec_addr(res[2:66] if len(res) >= 66 else res)
        if addr.lower() == ZERO_ADDR:
            continue
        candidates.setdefault((asset_key, at, qt), []).append((fee, addr))
    pools = list((existing or {}).values())
    known = {p.label(): p for p in pools}
    for (asset_key, at, qt), opts in candidates.items():
        # validate + read liquidity for each candidate, keep the deepest
        calls, owners = [], []
        for fee, addr in opts:
            calls += [eth_call(addr, SEL["token0"]), eth_call(addr, SEL["token1"]),
                      eth_call(addr, SEL["liquidity"])]
            owners.append((fee, addr))
        res = rpc.batch(calls, budget=budget, phase="discovery")
        if budget is not None and budget.event is not None:
            return [], dict(existing or {})
        best = None
        for i, (fee, addr) in enumerate(owners):
            t0r, t1r, liqr = res[3 * i], res[3 * i + 1], res[3 * i + 2]
            if not t0r or not t1r or liqr is None:
                continue
            t0 = dec_addr(t0r[2:66] if len(t0r) >= 66 else t0r).lower()
            t1 = dec_addr(t1r[2:66] if len(t1r) >= 66 else t1r).lower()
            want = {tokens[at][0].lower(), tokens[qt][0].lower()}
            if {t0, t1} != want:
                continue
            liq = dec_uint(liqr[2:66] if len(liqr) >= 66 else liqr)
            p = Pool(chain, asset_key, at, qt, addr)
            p.fee = fee
            p.asset_is_token0 = (t0 == tokens[at][0].lower())
            p.liquidity = liq
            if best is None or liq > best.liquidity:
                best = p
        if best is not None:
            old = known.get(best.label())
            if old is not None:
                old.liquidity = best.liquidity
                old.fee = best.fee
                old.active = best.liquidity > 0
            else:
                best.active = best.liquidity > 0
                pools.append(best)
                known[best.label()] = best
    return [p for p in pools if getattr(p, "active", True)], known


def discover_pools(chain, rpc, tokens, existing=None, specs=None):
    """One staged discovery pass over clones; live pools only. The
    chain loop uses _discover_pass directly for checkpoint disposition."""
    staged = {k: copy.copy(v) for k, v in (existing or {}).items()}
    return _discover_pass(chain, rpc, tokens, staged, specs=specs)[0]


# ---------------- per-block sampling -------------------------------------------

def _sample_chain(chain, rpc, pools, tokens, twap_cache, want_twap, budget=None, now=None):
    """Spot every sampled block (slot0 batch); the observe() TWAP only
    when want_twap (its payloads are the heavy ones — a 60s refresh
    carried forward is honest for a 15-minute average, and the row
    stamps twap_age_s). Returns {pool_label: {spot_raw, twap_raw}} in
    quote-token whole units per asset-token whole unit, unconverted."""
    calls = [eth_call(p.address, SEL["slot0"]) for p in pools]
    calls += [eth_call(p.address, SEL["liquidity"]) for p in pools]
    results = rpc.batch(calls, budget=budget, phase="sampling")
    out = {}
    for i, p in enumerate(pools):
        s0 = results[i]
        if not s0 or s0 == "0x":
            continue
        sqrt_p = dec_uint(s0[2:66])
        dec_a = tokens[p.asset_tok][1]
        dec_q = tokens[p.quote_tok][1]
        spot = price_from_sqrt(sqrt_p, dec_a, dec_q, p.asset_is_token0)
        liqr = results[len(pools) + i]
        liq = dec_uint(liqr[2:66] if len(liqr) >= 66 else liqr) \
            if liqr and liqr != "0x" else None
        tw = twap_cache.get(p.label(), (None, None, 0))
        out[p.label()] = {"pool": p, "spot_raw": spot, "sqrt_p": sqrt_p,
                          "liquidity": liq,
                          "twap_raw": tw[0], "twap60_raw": tw[1],
                          "twap_at": tw[2] if len(tw) > 2 and tw[2] else None}
    staged_cache, refresh, twap_started = {}, None, False
    spot_pools = [p for p in pools if p.label() in out]
    if want_twap and spot_pools and (budget is None or budget.event is None):
        # observe() only for pools with spot in this sample (pin 4)
        calls = [eth_call(p.address, enc_observe([TWAP_S, 60, 0])) for p in spot_pools]
        results = rpc.batch(calls, budget=budget, phase="twap")
        twap_started = budget is None or "twap" in budget.started
        stamp = time.time() if now is None else now  # loop-start, row-consistent
        for p, ob in zip(spot_pools, results):
            if not ob or ob == "0x":
                continue
            body = ob[2:]
            off = dec_uint(body[0:64])
            arr = body[off * 2:]
            ln = dec_uint(arr[0:64]) if len(arr) >= 64 else 0
            if ln >= 3:
                c_900 = dec_int(arr[64:128])
                c_60 = dec_int(arr[128:192])
                c_0 = dec_int(arr[192:256])
                twap = twap_price_from_cumulatives(
                    c_900, c_0, TWAP_S, tokens[p.asset_tok][1],
                    tokens[p.quote_tok][1], p.asset_is_token0)
                twap60 = twap_price_from_cumulatives(
                    c_60, c_0, 60, tokens[p.asset_tok][1],
                    tokens[p.quote_tok][1], p.asset_is_token0)
                staged_cache[p.label()] = (twap, twap60, stamp)
                out[p.label()]["twap_raw"] = twap
                out[p.label()]["twap60_raw"] = twap60
                out[p.label()]["twap_at"] = stamp
            elif ln == 2:
                c_then = dec_int(arr[64:128])
                c_now = dec_int(arr[128:192])
                twap = twap_price_from_cumulatives(
                    c_then, c_now, TWAP_S, tokens[p.asset_tok][1],
                    tokens[p.quote_tok][1], p.asset_is_token0)
                staged_cache[p.label()] = (twap, None, stamp)
                out[p.label()]["twap_raw"] = twap
                out[p.label()]["twap_at"] = stamp
        if staged_cache:
            refresh = {"refreshed": len(staged_cache),
                       "total": len(spot_pools), "at": stamp}
    return out, staged_cache, refresh, twap_started


def sample_chain(chain, rpc, pools, tokens, twap_cache, want_twap):
    """Unbudgeted wrapper (tests/tools): commits its staged cache, as
    the pre-0.4 call did. The chain loop never uses this path."""
    out, staged, _refresh, _started = _sample_chain(
        chain, rpc, pools, tokens, twap_cache, want_twap)
    twap_cache.update(staged)
    return out


def convert(samples, tokens):
    """Turn raw per-pool prices into USD prices + per-asset aggregates.

    Returns {asset: {components, eth_median, base_median, computed,
    twap, chain_medians}} plus the chain conversion rates used."""
    # conversion rates per chain, from RATE + ETH pools' raw prices
    usd_per = {}   # chain -> {USDT: usd per USDT, WETH: usd per ETH}
    wbtc_rate = {} # chain -> cbBTC per WBTC (correction factor source)
    for chain in CHAINS:
        cs = {k: v for k, v in samples.get(chain, {}).items()}
        usdt_usd = None
        for lbl, s in cs.items():
            if s["pool"].asset_key == "RATE" and s["pool"].asset_tok == "USDC":
                # spot_raw = USDT per USDC -> USD per USDT = 1/that (USDC ~ USD anchor)
                if s["spot_raw"]:
                    usdt_usd = 1.0 / s["spot_raw"]
            if s["pool"].asset_key == "RATE" and s["pool"].asset_tok == "WBTC":
                # spot_raw = cbBTC per WBTC
                wbtc_rate[chain] = s["spot_raw"]
        eth_prices = []
        for lbl, s in cs.items():
            p = s["pool"]
            if p.asset_key == "ETH" and p.quote_tok in ("USDC", "USDT") and s["spot_raw"]:
                eth_prices.append(s["spot_raw"] if p.quote_tok == "USDC"
                                  else s["spot_raw"] * (usdt_usd or 1.0))
        usd_per[chain] = {"USDT": usdt_usd or 1.0,
                          "WETH": median(eth_prices)}
    assets = {}
    for asset in ("BTC", "ETH"):
        components = []
        shadow = {}
        per_chain = {c: [] for c in CHAINS}
        per_chain_twap = {c: [] for c in CHAINS}
        twap_used = {c: [] for c in CHAINS}
        for chain in CHAINS:
            for lbl, s in samples.get(chain, {}).items():
                p = s["pool"]
                if p.asset_key != asset:
                    continue
                def to_usd(raw):
                    if raw is None:
                        return None
                    if p.quote_tok == "USDC":
                        return raw
                    if p.quote_tok == "USDT":
                        return raw * usd_per[chain]["USDT"]
                    if p.quote_tok == "WETH":
                        e = usd_per[chain]["WETH"]
                        return raw * e if e else None
                    return None
                spot = to_usd(s["spot_raw"])
                twap = to_usd(s["twap_raw"])
                twap60 = to_usd(s.get("twap60_raw"))
                corrected = False
                if spot is not None:
                    spot, corrected = apply_wrapper_correction(
                        spot, WRAPPER_OF.get(p.asset_tok), wbtc_rate.get(chain))
                if twap is not None:
                    twap, _ = apply_wrapper_correction(
                        twap, WRAPPER_OF.get(p.asset_tok), wbtc_rate.get(chain))
                if twap60 is not None:
                    twap60, _ = apply_wrapper_correction(
                        twap60, WRAPPER_OF.get(p.asset_tok), wbtc_rate.get(chain))
                if spot is None:
                    continue
                components.append({
                    "pool": lbl, "chain": chain,
                    "wrapper": WRAPPER_OF.get(p.asset_tok),
                    "quote": p.quote_tok, "price": spot, "twap": twap,
                    "corrected": corrected,
                })
                # shadow extras (variants.py): depth proxy + the 60s
                # TWAP, keyed by pool label. Kept OUT of the live
                # component dicts — the live rows' shape is unchanged;
                # the emitter merges these only into variant inputs.
                q_usd = {"USDC": 1.0,
                         "USDT": usd_per[chain]["USDT"],
                         "WETH": usd_per[chain]["WETH"]}.get(p.quote_tok)
                depth = None
                if depth_usd and s.get("liquidity") and s.get("sqrt_p") and spot and q_usd:
                    depth = depth_for_pool(
                        s["liquidity"], s["sqrt_p"],
                        CHAINS[chain]["tokens"][p.asset_tok][1],
                        CHAINS[chain]["tokens"][p.quote_tok][1],
                        p.asset_is_token0, spot, q_usd)
                shadow[lbl] = {"depth_usd": depth, "twap60": twap60,
                               "fee": p.fee}
                per_chain[chain].append(spot)
                if twap is not None:
                    per_chain_twap[chain].append(twap)
                    twap_used[chain].append(s.get("twap_at") or None)
        eth_med = median(per_chain[ETHEREUM])
        base_med = median(per_chain[BASE])
        all_spots = per_chain[ETHEREUM] + per_chain[BASE]
        all_twaps = per_chain_twap[ETHEREUM] + per_chain_twap[BASE]
        computed, computed_src = live_value(components, shadow, all_spots)
        assets[asset] = {
            "components": components,
            "chain_medians": {ETHEREUM: eth_med, BASE: base_med},
            "computed": computed,
            "computed_src": computed_src,
            "twap": median(all_twaps),
            "_shadow": shadow,
            "_twap_used": {c: v for c, v in twap_used.items() if v},
        }
    return assets


# ---------------- the service ---------------------------------------------------

class State:
    def __init__(self):
        self.lock = threading.Lock()
        self.latest = {}          # asset -> {computed, twap, components, breaker, ts}
        self.chain_block = {}     # chain -> (block_number, ts)
        self.wide_block = {}      # wide own (block_number, ts), never live
        self.blocks_sampled = {}  # chain -> [block numbers in current window]
        self.strides_sampled = {}  # chain -> [stride in force per sampled block]
        self.sampling = {}        # loop tag -> {current, last} diagnostics
        self.started = time.time()
        # Shadow-accrual accounting for the span grade (spec section 1):
        # closed windows per asset, and whether a stress window (>=1%
        # computed-price move inside one window) has been seen. The
        # accrual watch reads these off /health daily; the grade itself
        # recomputes from the rows, never from these counters.
        self.accrual = {"windows": {"BTC": 0, "ETH": 0},
                        "stress_day": False, "stress_first_ts": None}




def _sampling_slot(state, tag):
    return state.sampling.setdefault(tag, {
        "current": None, "last": None, "last_sample": None,
        "restart_reset": True,   # counters below reset on restart; rows durable
        "deadline_miss_loops": 0, "consecutive_deadline_loops": 0,
        "last_deadline": None, "twap_last_attempt_at": None,
        "twap_last_success_at": None, "twap_refreshed": None,
        "twap_total": None, "post_attempts_since_boot": 0,
        "ladder_counter": 0, "ladder_extra_s": 0, "last_429": None})


def begin_sampling_attempt(state, tag, chain, started_at):
    with state.lock:
        slot = _sampling_slot(state, tag)
        slot["current"] = {"chain": chain, "phase": "starting",
                           "loop_started_at": round(started_at, 3)}
    return slot["current"]


def update_sampling_attempt(state, tag, **fields):
    with state.lock:
        slot = _sampling_slot(state, tag)
        if slot["current"] is None:
            slot["current"] = {}
        slot["current"].update(
            {k: (round(v, 3) if k.endswith("_at") and isinstance(v, (int, float))
                 else v) for k, v in fields.items()})


def finish_sampling_attempt(state, tag, status, ended_at, **fields):
    """Close the diagnostic attempt. These stamps never feed the
    computed value, breaker, or freshness gates: chain_block keeps
    its existing loop-start stamp, and stamp_lag_s only makes a long
    sampling/receipt visible beside it."""
    update_sampling_attempt(state, tag, status=status,
                            ended_at=ended_at, **fields)
    with state.lock:
        slot = state.sampling[tag]
        last = dict(slot["current"] or {})
        if last.get("loop_started_at") is not None:
            last["attempt_duration_s"] = round(
                ended_at - last["loop_started_at"], 3)
        if (last.get("sample_started_at") is not None
                and last.get("sample_ended_at") is not None):
            last["sample_duration_s"] = round(
                last["sample_ended_at"] - last["sample_started_at"], 3)
        if (last.get("receipt_at") is not None
                and last.get("block_stamp_at") is not None):
            last["stamp_lag_s"] = round(
                last["receipt_at"] - last["block_stamp_at"], 3)
        slot["current"], slot["last"] = None, last
        if status in ("complete", "deadline_partial", "rate_partial"):
            slot["last_sample"] = last
    return last


STRESS_MOVE_BP = 100.0  # >=1% inside one window = a stress window


def window_move_bp(rows):
    """|last - first| computed price over a window's present second
    rows, in bp; None when the window cannot speak (too few prices)."""
    vals = [r["computed_price"] for r in rows if r.get("computed_price")]
    if len(vals) < 2 or not vals[0]:
        return None
    return abs(vals[-1] - vals[0]) / vals[0] * 10000.0


def note_window_close(accrual, asset, rows, w_start):
    """Fold one closed window into the accrual counters."""
    accrual["windows"][asset] = accrual["windows"].get(asset, 0) + 1
    mv = window_move_bp(rows)
    if mv is not None and mv >= STRESS_MOVE_BP and not accrual.get("stress_day"):
        accrual["stress_day"] = True
        accrual["stress_first_ts"] = w_start
    return accrual


def save_accrual(state, data_dir):
    if not data_dir:
        return
    try:
        with open(os.path.join(data_dir, "accrual-state.json"), "w", encoding="utf-8") as f:
            json.dump(state.accrual, f)
    except Exception as e:
        print(f"[accrual] save failed: {e}", flush=True)


def load_accrual(state, data_dir):
    """Restore the counters at boot: the state file when it exists;
    otherwise rebuild the window counts from the day files (the stress
    flag cannot be rebuilt cheaply and restarts unset, named in the
    boot log — the grade recomputes stress from the rows regardless)."""
    if not data_dir:
        return
    path = os.path.join(data_dir, "accrual-state.json")
    if os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as f:
                saved = json.load(f)
            state.accrual["windows"] = {a: int(n) for a, n in saved.get("windows", {}).items()}
            state.accrual["stress_day"] = bool(saved.get("stress_day"))
            state.accrual["stress_first_ts"] = saved.get("stress_first_ts")
            print(f"[accrual] restored {state.accrual}", flush=True)
            return
        except Exception as e:
            print(f"[accrual] state file unreadable ({e}); rebuilding counts", flush=True)
    counts = {"BTC": 0, "ETH": 0}
    for name in sorted(os.listdir(data_dir)):
        if name.startswith("rows-") and name.endswith(".jsonl"):
            with open(os.path.join(data_dir, name), encoding="utf-8") as f:
                for line in f:
                    if '"type":"window"' in line:
                        try:
                            a = json.loads(line).get("asset")
                        except Exception:
                            continue
                        if a in counts:
                            counts[a] += 1
    state.accrual["windows"] = counts
    print(f"[accrual] rebuilt counts from day files: {counts} (stress flag unset)", flush=True)
    save_accrual(state, data_dir)

class ChainLoopState:
    """Persistent per-tag loop state (live or wide; never shared)."""
    def __init__(self, chain, specs=None, samples_key="_samples"):
        self.chain, self.specs, self.samples_key = chain, specs, samples_key
        self.tag = chain if samples_key == "_samples" else f"{chain}/wide"
        self.pools, self.known, self.twap_cache = [], {}, {}
        self.twap_refresh = None
        self.last_block = None
        self.last_sample_at = 0.0
        self.last_twap_attempt_at = 0.0
        self.backoff = 2.0
        self.rediscover_at = 0.0
        self.ladder_counter = 0
        self.slow_until = 0.0     # wall time; fast pace only at/after this


def loop_pace(ctx, now):
    """(pace, stride, normal_s) for this iteration: the live loops run
    fast unless node trouble set a hold; the wide shadow loop always
    keeps the 0.4 pace (its calls ride the same public endpoint)."""
    if ctx.samples_key == "_samples" and now >= ctx.slow_until:
        return "fast", FAST_STRIDE.get(ctx.chain, 1), FAST_NORMAL_S[ctx.chain]
    return "slow", CHAIN_STRIDE.get(ctx.chain, 1), CHAIN_NORMAL_S[ctx.chain]


def _priced_nothing_floor(chain, samples):
    """At least one pool yields a finite positive USD BTC/ETH spot via
    today's convert (USDT 1.0 default); RATE-only and unconvertible
    WETH-quoted price nothing."""
    assets = convert({chain: samples}, None)
    return any(math.isfinite(c["price"]) and c["price"] > 0
               for a in assets.values() for c in a["components"])


def run_chain_iteration(ctx, rpc, state):
    """One 0.4 iteration; returns (status, sleep_s). Exactly one status:
    complete / deadline_partial / deadline / empty / empty_pools /
    no_sample / rate_partial / rate_limited / error. Overrun or late
    fold anywhere discards the whole iteration (samples, stamps, TWAP
    cache, staged discovery); truncation/429 may publish a partial
    only through the floor with every started attempt and the fold
    inside the deadline. Named discard exceptions only: TWAP attempt
    stamp, rediscover_at, diagnostics/counters, backoff/ladder."""
    chain, tag = ctx.chain, ctx.tag
    tokens = CHAINS[chain]["tokens"]
    now = time.time()
    pace, stride, normal = loop_pace(ctx, now)
    budget = Budget(now, state, tag)
    begin_sampling_attempt(state, tag, chain, now)
    status = phase = None
    block_no, error, pending, candidate = None, None, None, None
    discovery_ran = False
    pools = ctx.pools
    fields = {}
    try:
        if not pools or now >= ctx.rediscover_at:
            discovery_ran, phase = True, "discovery"
            update_sampling_attempt(state, tag, phase=phase)
            checkpoint = None
            for _pass in range(3):
                base = checkpoint[1] if checkpoint else ctx.known
                staged = {k: copy.copy(v) for k, v in base.items()}
                live, known = _discover_pass(chain, rpc, tokens, staged,
                                             specs=ctx.specs, budget=budget)
                if budget.event is not None:
                    # 429/truncation: roll back this pass, prior clean only.
                    # Overrun: disposition discards all staged checkpoints.
                    pending = checkpoint
                    status = ("rate_limited" if budget.event["kind"] == "rate_limited"
                              else "deadline")
                    break
                if budget.fold_late("discovery"):
                    pending, status = None, "deadline"; break
                checkpoint = pending = (live, known)
                if live:
                    break
                if not budget.sleep_gate(2.0, "discovery"):
                    status = "deadline"; break   # checkpoint commits, never empty_pools
            if status is None and checkpoint is not None:
                pools = checkpoint[0]
        if status is None:
            phase = "block_poll"
            update_sampling_attempt(state, tag, phase=phase)
            blk = rpc.call("eth_blockNumber", [], budget=budget, phase=phase)
            if budget.event is not None:
                status = ("rate_limited" if budget.event["kind"] == "rate_limited"
                          else "deadline")
            elif blk is None:
                raise RuntimeError("no block")
            else:
                block_no = int(blk, 16)
                if budget.fold_late(phase):
                    status = "deadline"
                elif not pools:
                    status = "empty_pools"
                elif not (block_no != ctx.last_block and
                          (stride == 1 or block_no % stride == 0
                           or now - ctx.last_sample_at >= 6.0)):
                    status = "no_sample"
                else:
                    phase = "sampling"
                    want_twap = now - ctx.last_twap_attempt_at >= 60.0
                    fields["sample_started_at"] = time.time()
                    update_sampling_attempt(state, tag, phase=phase, block=block_no,
                                            sample_started_at=fields["sample_started_at"])
                    samples, staged_cache, refresh, twap_started = _sample_chain(
                        chain, rpc, pools, tokens, ctx.twap_cache, want_twap,
                        budget=budget, now=now)
                    fields["sample_ended_at"] = time.time()
                    if twap_started:
                        ctx.last_twap_attempt_at = now
                    kind = (budget.event or {}).get("kind")
                    if kind == "overrun" or budget.fold_late(phase):
                        status = "deadline"      # deadline check before the floor
                    else:
                        priced = _priced_nothing_floor(chain, samples)
                        if budget.fold_late(phase):
                            status = "deadline"
                        elif not priced:
                            status = {"truncation": "deadline",
                                      "rate_limited": "rate_limited"}.get(kind, "empty")
                        else:
                            with state.lock:     # lock wait inside the deadline
                                if budget.fold_late(phase):
                                    status = "deadline"
                                else:
                                    if ctx.samples_key == "_samples":
                                        state.chain_block[chain] = (block_no, now)
                                        state.blocks_sampled.setdefault(chain, []).append(block_no)
                                        state.strides_sampled.setdefault(chain, []).append(stride)
                                        if refresh:
                                            state.latest.setdefault("_twap_refresh", {})[chain] = refresh
                                    else:
                                        state.wide_block[chain] = (block_no, now)
                                        if refresh:
                                            state.latest.setdefault("_wide_twap_refresh", {})[chain] = refresh
                                    state.latest.setdefault(ctx.samples_key, {})[chain] = samples
                                    fields["receipt_at"] = time.time()
                                    fields["block_stamp_at"] = now
                                    status = {"truncation": "deadline_partial",
                                              "rate_limited": "rate_partial"}.get(kind, "complete")
                                    candidate = (staged_cache, refresh)
    except Exception as e:                       # ordinary error path
        error = e
        if "twap" in budget.started:
            ctx.last_twap_attempt_at = now  # started TWAP, malformed parse included
        if budget.event is not None and budget.event["kind"] != "rate_limited":
            status = "deadline"
        elif budget.event is not None:
            status = "rate_limited"
        elif budget.fold_late(phase or "local_fold"):
            status = "deadline"
        else:
            status = "error"
    # Discovery disposition: overrun/late fold discards all staged;
    # every other status commits the clean checkpoint it followed --
    # staged commits only <= deadline, lock waits included (a clean
    # checkpoint whose block poll truncates past the deadline is
    # discarded whole; the deadline event/status stand as recorded).
    if discovery_ran:
        if ((budget.event or {}).get("kind") in ("overrun", "local_fold_overrun")
                or time.monotonic() > budget.deadline):
            pending = None
        if pending is not None:
            ctx.pools, ctx.known = pending
            print(f"[{tag}] pools live: {[p.label() for p in ctx.pools]}", flush=True)
        if ctx.pools:
            ctx.rediscover_at = now + 1800       # committed list only; empty due
    published = status in ("complete", "deadline_partial", "rate_partial")
    if published and candidate is not None:
        ctx.twap_cache.update(candidate[0])
        if candidate[1]:
            ctx.twap_refresh = candidate[1]
        ctx.last_block, ctx.last_sample_at = block_no, now
        ctx.backoff = 2.0                        # publish only (rate_partial too)
    # Ladder (pin 7): counts deadline/empty/empty_pools/any 429, resets
    # complete/deadline_partial only, no_sample/error neutral.
    if status in ("complete", "deadline_partial"):
        ctx.ladder_counter = 0
    elif status in ("deadline", "empty", "empty_pools", "rate_limited", "rate_partial"):
        ctx.ladder_counter += 1
    extra = LADDER_EXTRA_S[min(ctx.ladder_counter, 7) - 1] if ctx.ladder_counter else 0
    if status in ("deadline", "empty", "empty_pools", "rate_limited",
                  "rate_partial", "error"):
        # node trouble: this loop drops to the 0.4 pace for the hold,
        # starting now, and this iteration's sleep is already the slow one
        ctx.slow_until = now + PACE_HOLD_S
        pace, normal = "slow", CHAIN_NORMAL_S[chain]
    gate_until = None
    if status == "error":
        sleep_s = ctx.backoff                    # ordinary backoff only, no stacking
        ctx.backoff = min(ctx.backoff * 2, 60.0)
        print(f"[{tag}] loop error: {error} (backoff {sleep_s:.0f}s)", flush=True)
    else:
        end_mono, end_wall = time.monotonic(), time.time()
        gate = end_mono + normal + extra
        if budget.rate and budget.rate["capped_retry_after_s"] is not None:
            gate = max(gate, budget.rate["receipt_mono"]
                       + budget.rate["capped_retry_after_s"])  # maximum, never sum
        sleep_s = max(0.0, gate - end_mono)
        gate_until = round(end_wall + sleep_s, 3)
    with state.lock:
        d = _sampling_slot(state, tag)
        if status in ("deadline", "deadline_partial"):
            d["deadline_miss_loops"] += 1        # per loop, never per chunk
            d["consecutive_deadline_loops"] += 1
            d["last_deadline"] = budget.event
        else:
            d["consecutive_deadline_loops"] = 0  # literal
        d["twap_last_attempt_at"] = ctx.last_twap_attempt_at or None
        if ctx.twap_refresh:
            d["twap_last_success_at"] = ctx.twap_refresh["at"]
            d["twap_refreshed"] = ctx.twap_refresh["refreshed"]
            d["twap_total"] = ctx.twap_refresh["total"]
        d["post_attempts_since_boot"] = rpc.post_attempts
        d["ladder_counter"], d["ladder_extra_s"] = ctx.ladder_counter, extra
        d["pace"], d["pace_stride"] = pace, stride
        d["slow_until"] = round(ctx.slow_until, 3) if ctx.slow_until > now else None
        if budget.rate:
            d["last_429"] = {"phase": budget.rate["phase"],
                             "time": budget.rate["time"],
                             "parsed_retry_after_s": budget.rate["parsed_retry_after_s"],
                             "capped_retry_after_s": budget.rate["capped_retry_after_s"],
                             "gate_until": gate_until, "scope": tag}
    if error is not None and status == "error":
        fields["error"] = type(error).__name__
    if budget.event is not None:
        fields["deadline_kind"] = budget.event["kind"]
        fields["deadline_phase"] = budget.event["phase"]
        fields["deadline_chunk"] = budget.event["chunk"]
    finish_sampling_attempt(state, tag, status=status, ended_at=time.time(),
                            phase=(budget.event or {}).get("phase", phase),
                            block=block_no, **fields)
    return status, sleep_s


def chain_loop(chain, rpc, state, data_dir, specs=None, samples_key="_samples"):
    """The live loops run with defaults. The wide variant's sampler
    runs the same machinery with the expansion specs into its own
    samples key and stamp — live state is never written by it."""
    ctx = ChainLoopState(chain, specs=specs, samples_key=samples_key)
    while True:
        _status, sleep_s = run_chain_iteration(ctx, rpc, state)
        time.sleep(sleep_s)                      # exactly one sleep per loop

def wide_live_samples(state, now):
    """Wide samples aged only by wide's own stamp: 0..45s, no stamp no
    contribution, a fresh live stamp never rescues an old wide sample."""
    with state.lock:
        samples = dict(state.latest.get("_wide_samples", {}))
        blocks = dict(state.wide_block)
    return live_samples(samples, chain_ages(blocks, now))


def emitter_snapshot(state, now):
    """Per-second rows from current state (0.4 honest TWAP fields).
    twap_age_s is the oldest cache entry actually used in that asset's
    twap_15m — None if any used entry is unstamped, none used, or not
    fresh; never min age or the attempt stamp. twap_refresh carries
    each used chain's last committed {refreshed,total,at}."""
    t = int(now)
    with state.lock:
        samples = dict(state.latest.get("_samples", {}))
        blocks = dict(state.chain_block)
        refresh = dict(state.latest.get("_twap_refresh", {}))
    ages = chain_ages(blocks, now)
    live = live_samples(samples, ages)
    assets = convert(live, None) if live else {}
    primary_age = ages.get(ETHEREUM)
    rows = []
    for asset in ("BTC", "ETH"):
        a = assets.get(asset) or {}
        eth_med = (a.get("chain_medians") or {}).get(ETHEREUM)
        base_med = (a.get("chain_medians") or {}).get(BASE)
        bstate, bdiv = breaker_state(eth_med, base_med, primary_age)
        computed = a.get("computed")
        fresh = (computed is not None and age_in(primary_age, FRESH_SAMPLE_S)
                 and all(age_in(ages[c], FRESH_SAMPLE_S) for c in live))
        used = a.get("_twap_used") or {}
        stamps = [x for v in used.values() for x in v]
        twap_age = (round(now - min(stamps), 1)
                    if fresh and stamps and all(stamps) else None)
        twap_refresh = ({c: refresh[c] for c in used if c in refresh}
                        if fresh and used and all(c in refresh for c in used) else None)
        row = {
            "type": "second", "t": t, "asset": asset,
            "computed_price": computed if fresh else None,
            "computed_src": (a.get("computed_src") if fresh else None),
            "twap_15m": a.get("twap") if fresh else None,
            "twap_age_s": twap_age,
            "twap_refresh": twap_refresh,
            "components": a.get("components") or [],
            "crosscheck": None,
            "crosscheck_source": "second-pool-divergence",
            "breaker": {"state": bstate if fresh else (bstate if bstate in ("stale", "no_data") else "stale"),
                        "divergence_bp": bdiv},
            "version": READER_VERSION,
        }
        rows.append(row)
        with state.lock:
            state.latest[asset] = {"computed": row["computed_price"],
                                   "twap": row["twap_15m"],
                                   "breaker": row["breaker"], "ts": t,
                                   "pools": len(row["components"])}
    return {"rows": rows, "assets": assets, "live": live, "ages": ages}


def variant_rows_for(state, snap, now):
    """Shadow rows, or [] when shadow-unavailable (live rows still 0.4,
    median fallback). Wide enters only through its own stamp."""
    if not compute_variants:
        return []
    wide_live = wide_live_samples(state, now)
    merged = {}
    for chain in CHAINS:
        m = dict(snap["live"].get(chain, {})); m.update(wide_live.get(chain, {}))
        merged[chain] = m
    wide_assets = convert(merged, None) if wide_live else {}
    out = []
    for asset in ("BTC", "ETH"):
        comps = _enrich(snap["assets"].get(asset) or {})
        wcomps = _enrich(wide_assets.get(asset) or {}) if wide_live else None
        live_val = next((r["computed_price"] for r in snap["rows"]
                         if r["asset"] == asset), None)
        for _name, vrow in compute_variants(comps, wcomps).items():
            out.append({"type": "variant", "t": int(now), "asset": asset,
                        "live": live_val, "version": VARIANTS_VERSION, **vrow})
    return out


def emitter_loop(state, data_dir):
    """1 Hz: fold the newest samples into per-second rows; at each
    window close, fold the window's rows into its window row."""
    current_window = None
    window_rows = []
    pending_strike_src = {}
    while True:
        now = time.time()
        t = int(now)
        w_start = (t // WINDOW_S) * WINDOW_S
        if current_window is None:
            current_window = w_start
        if w_start != current_window:
            with state.lock:
                sampled = {c: list(b) for c, b in state.blocks_sampled.items()}
                strides = {c: list(s) for c, s in state.strides_sampled.items()}
                state.blocks_sampled = {}
                state.strides_sampled = {}
            for asset in ("BTC", "ETH"):
                rows = [r for r in window_rows if r["asset"] == asset]
                append_row(data_dir, window_summary(
                    asset, current_window, rows, sampled,
                    strike_src=pending_strike_src.get(asset),
                    strides=strides))
                tail = [r.get("computed_src") for r in rows
                        if r["t"] >= current_window + WINDOW_S - 60
                        and r.get("computed_src")]
                pending_strike_src[asset] = (
                    tail[0] if tail and len(set(tail)) == 1 else
                    ("mixed" if tail else None))
                with state.lock:
                    note_window_close(state.accrual, asset, rows, current_window)
            save_accrual(state, data_dir)
            window_rows = []
            current_window = w_start
        snap = emitter_snapshot(state, now)
        rows = snap["rows"]
        for r in rows:
            append_row(data_dir, r)
            window_rows.append(r)
        if VARIANTS_ON and compute_variants:
            try:
                for vrow in variant_rows_for(state, snap, now):
                    append_variant_row(data_dir, vrow)
            except Exception as e:
                print(f"[variants] fold failed: {e}", flush=True)
        time.sleep(max(0.05, 1.0 - (time.time() - now)))


def append_row(data_dir, row):
    if not data_dir:
        return
    day = time.strftime("%Y-%m-%d", time.gmtime(row.get("t") or row["window_start"]))
    path = os.path.join(data_dir, f"rows-{day}.jsonl")
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(row, separators=(",", ":")) + "\n")


VARIANTS_ON = (os.environ.get("OWN_TAPE_VARIANTS") == "1"
               and bool(os.environ.get("OWN_TAPE_DATA_DIR")))


def _enrich(asset_entry):
    """Merge an asset's live components with their shadow extras
    (depth proxy + 60s TWAP by pool label) into variant inputs."""
    shadow = asset_entry.get("_shadow") or {}
    out = []
    for c in asset_entry.get("components") or []:
        x = dict(c)
        ex = shadow.get(c["pool"]) or {}
        x["depth_usd"] = ex.get("depth_usd")
        x["twap60"] = ex.get("twap60")
        x["fee"] = ex.get("fee")
        out.append(x)
    return out


def append_variant_row(data_dir, row):
    day = time.strftime("%Y-%m-%d", time.gmtime(row["t"]))
    path = os.path.join(data_dir, f"rows-variants-{day}.jsonl")
    with open(path, "a", encoding="utf-8") as f:
        f.write(json.dumps(row, separators=(",", ":")) + "\n")


# ---------------- health ---------------------------------------------------------

def health_body(state, now=None):
    now = time.time() if now is None else now
    with state.lock:
        latest = {k: v for k, v in state.latest.items() if not k.startswith("_")}
        blocks = dict(state.chain_block)
        wide = dict(state.wide_block)
        sampling = json.loads(json.dumps(state.sampling))
        accrual = {"windows": dict(state.accrual["windows"]),
                   "stress_day": state.accrual["stress_day"],
                   "stress_first_ts": state.accrual["stress_first_ts"]}
    return {
        "ok": True, "service": "own-tape-reader", "version": READER_VERSION,
        "uptime_s": round(now - state.started, 1),
        "assets": {a: {"computed": v.get("computed"), "twap_15m": v.get("twap"),
                       "breaker": v.get("breaker"), "pools": v.get("pools"),
                       "age_s": round(now - v["ts"], 1) if v.get("ts") else None}
                   for a, v in latest.items()},
        "chains": {c: {"block": b, "age_s": round(now - ts, 1)}
                   for c, (b, ts) in blocks.items()},
        "wide": {c: {"block": b, "stamp": ts, "age_s": round(now - ts, 1)}
                 for c, (b, ts) in wide.items()},
        "sampling": sampling,
        "accrual": accrual,
    }


def make_handler(state):
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            data = json.dumps(health_body(state)).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *a):
            pass
    return H

# Never a source for this price, whatever the address serves.
DENIED_DOMAINS = ("kalshi.com", "coinbase.com", "deribit.com", "okx.com")


def node_addresses(env):
    """({chain: url}, None), or (None, what to fix). None ships here, so
    both must be given. The message names the setting, never the
    address: an address can carry a key."""
    urls = {}
    for chain, cfg in CHAINS.items():
        name, url = cfg["rpc_env"], (env.get(cfg["rpc_env"]) or "").strip()
        if not url:
            return None, (f"{name} is not set. Give this reader the address of "
                          f"a node for {chain.capitalize()} you may use. None ships with it.")
        try:
            u = urllib.parse.urlsplit(url)
            host = (u.hostname or "").rstrip(".").lower()
        except ValueError:
            host = ""
        if not host or u.scheme not in ("http", "https"):
            return None, f"{name} must be a full http or https address."
        if any(host == d or host.endswith("." + d) for d in DENIED_DOMAINS):
            return None, (f"{name} points at a source this price never uses "
                          "(Kalshi, Coinbase, Deribit or OKX). Use another node.")
        urls[chain] = url
    return urls, None


def main():
    urls, problem = node_addresses(os.environ)
    if problem:
        print(f"[setup] {problem}", file=sys.stderr, flush=True)
        return 2
    data_dir = os.environ.get("OWN_TAPE_DATA_DIR") or None
    if data_dir:
        os.makedirs(data_dir, exist_ok=True)
    state = State()
    load_accrual(state, data_dir)
    for chain in CHAINS:
        rpc = Rpc(urls[chain], chain=chain)
        threading.Thread(target=chain_loop, args=(chain, rpc, state, data_dir),
                         daemon=True).start()
    if VARIANTS_ON:
        for chain, specs in EXPANSION_SPECS.items():
            rpc = Rpc(urls[chain], chain=f"{chain}/wide")
            threading.Thread(
                target=chain_loop,
                args=(chain, rpc, state, data_dir),
                kwargs={"specs": specs, "samples_key": "_wide_samples"},
                daemon=True).start()
        print(f"[variants] shadow constructions ON ({VARIANTS_VERSION}); "
              f"wide set: {list(EXPANSION_SPECS)}", flush=True)
    threading.Thread(target=emitter_loop, args=(state, data_dir), daemon=True).start()
    host = os.environ.get("OWN_TAPE_HOST") or "127.0.0.1"
    port = int(os.environ.get("PORT", "8080"))
    print(f"[live] computed = wmean (depth-weighted mean, variants arm); "
          f"median only as the stamped fallback", flush=True)
    print(f"own-tape reader {READER_VERSION} up; files {data_dir or 'off'}; http://{host}:{port}", flush=True)
    ThreadingHTTPServer((host, port), make_handler(state)).serve_forever()


if __name__ == "__main__":
    sys.exit(main())
