#!/usr/bin/env python3
# Copyright 2026 Brian's AI Ride Contributors
# Licensed under the Apache License, Version 2.0. See LICENSE beside this file.
# Ported from fifteen-minute-ride (Apache 2.0); changes made: comments
# were reworded. The code is unchanged.
"""Reader-construction variants, in shadow: how much of a
reading is the pools, and how much is the way they are combined.

This module computes alternative constructions from the
SAME per-pool components the live reader already converts, each
stamped with its variant name, so anyone can compare deviation
and stillness per construction on the same windows:

  control  — the plain pooled median of the converted spots,
             FROZEN as the race's control: a construction, not a
             role — it does not follow the live value when the live
             construction switches (reader 0.2 moved live to the
             wmean arm; control stayed here, deliberately).
             Post-switch, its deviation from the live series is
             the race's own subject, not a harness error term.
  wmedian  — depth-weighted median: pools vote with their USD depth
             proxy, so a thin pool's stale print cannot hold the
             value the way it holds a flat median.
  trimmed  — pooled median after dropping pools further than
             TRIM_BP from the pooled median (a dislocated pool is
             evidence about that pool, not about the price).
  wide     — the control construction over the EXPANDED pool set
             (the live set plus the expansion specs the factories
             resolve — Base's bridged-WBTC pairs today).
  twap60   — pooled median of the pools' 60-second TWAPs (a shorter
             protocol average: smoother than spot, faster than 900s).
  wmean    — depth-weighted MEAN of the spots (moves when any deep
             pool moves; no median's half-the-pools wait).

shadow-2: each component also carries its pool's fee
tier (`fee`, the Uniswap v3 tier in hundredths of a bip — 500 is
0.05%, 3000 is 0.30%), stamped at discovery and merged into the
variant inputs by the reader's emitter, so tier-banded arms (the
tiered and clamped-mean constructions) can compute from the component record.

shadow-3: the depth weights' decimals follow token
order (the reader's depth_for_pool flips the decimals
with the rates when the asset is token1). Under shadow-1/shadow-2
the token1-asset pools' depths were scaled by the wrong side's
decimals (cbBTC/WETH ~10^10 inflated), so the wmean and wmedian
arms were effectively one pool; their values split at this stamp
and never pool with shadow-3 values.

shadow-4: reader 0.4's publish deadline, floor, ladder,
honest TWAP stamps, and wide own stamp change which live components
every arm consumes, so all arms re-stamp regardless of the wide budget;
never pooled with shadow-3. Wide contributes only at its own age
0..45s (the reader decides before calling this module).

shadow-5: reader 0.5's pace (every Base block, faster
block checks on the live loops, 0.4 pace held after node trouble)
changes which live components every arm consumes; all arms re-stamp
and never pool with shadow-4. The wide loop keeps the 0.4 pace.

Discipline: a variant derives ONLY from the components it is given.
When the components cannot support a value, the variant's value is
None with a named reason — it NEVER falls back to the live series.
The live computed rides each row as a reference column for the
grader's deviation math; it is data, never an input.

Pure functions; the reader's emitter does the wiring. Stdlib only.
"""

VARIANTS_VERSION = "shadow-5"
TRIM_BP = 75.0          # the breaker's band, reused as the trim fence
MIN_POOLS = 3           # the live construction's own floor (>=3 pools)


def depth_usd(liquidity, sqrt_p, dec0, dec1, price_usd, quote_usd):
    """USD depth proxy for a v3 pool: the two sides' whole-unit
    depths valued in USD. L is sqrt(x*y) in raw units; the token0
    side holds L/sqrt(P) raw, the token1 side L*sqrt(P) raw, with
    P the raw token1-per-token0 ratio. price_usd values the asset
    side, quote_usd the quote side; the caller passes whichever
    side is which via the two rates for (token0, token1)."""
    if not liquidity or not sqrt_p:
        return 0.0
    raw = (sqrt_p / float(1 << 96)) ** 2
    side0 = liquidity / (raw ** 0.5) / (10 ** dec0) if raw > 0 else 0.0
    side1 = liquidity * (raw ** 0.5) / (10 ** dec1) if raw > 0 else 0.0
    return side0 * price_usd + side1 * quote_usd


def _median(xs):
    xs = sorted(xs)
    n = len(xs)
    if n == 0:
        return None
    m = n // 2
    return xs[m] if n % 2 else (xs[m - 1] + xs[m]) / 2.0


def weighted_median(pairs):
    """pairs: [(value, weight)]. The value at which cumulative
    weight first reaches half the total."""
    pairs = sorted((v, w) for v, w in pairs if w and w > 0)
    if not pairs:
        return None
    total = sum(w for _, w in pairs)
    acc = 0.0
    for v, w in pairs:
        acc += w
        if acc >= total / 2.0:
            return v
    return pairs[-1][0]


def weighted_mean(pairs):
    pairs = [(v, w) for v, w in pairs if w and w > 0]
    total = sum(w for _, w in pairs)
    if not pairs or total <= 0:
        return None
    return sum(v * w for v, w in pairs) / total


def _row(variant, value, pools, dropped=0, reason=None):
    return {"variant": variant, "value": value, "pools": pools,
            "dropped": dropped, "reason": reason}


def compute_variants(components, wide_components=None):
    """components: the live set's converted component dicts for one
    asset (price, twap, twap60, depth_usd, fee per pool). wide_components:
    the expanded set's, when the wide sampler is running.
    Returns {variant_name: row} — every variant always present, its
    value None with a reason when the inputs cannot support it."""
    out = {}
    priced = [c for c in components if c.get("price")]
    if len(priced) < MIN_POOLS:
        for name in ("control", "wmedian", "trimmed", "twap60", "wmean"):
            out[name] = _row(name, None, len(priced),
                             reason=f"thin: {len(priced)} priced pools < {MIN_POOLS}")
        out["wide"] = _row("wide", None, 0, reason="thin: live set under floor")
        return out
    prices = [c["price"] for c in priced]
    med = _median(prices)
    out["control"] = _row("control", med, len(priced))
    weighted = [(c["price"], c.get("depth_usd") or 0.0) for c in priced]
    if any(w > 0 for _, w in weighted):
        out["wmedian"] = _row("wmedian", weighted_median(weighted), len(priced))
        out["wmean"] = _row("wmean", weighted_mean(weighted), len(priced))
    else:
        out["wmedian"] = _row("wmedian", None, len(priced), reason="no depth data")
        out["wmean"] = _row("wmean", None, len(priced), reason="no depth data")
    kept = [p for p in prices
            if med and abs(p - med) / med * 10000.0 <= TRIM_BP]
    dropped = len(prices) - len(kept)
    if dropped and len(kept) >= MIN_POOLS:
        out["trimmed"] = _row("trimmed", _median(kept), len(priced), dropped=dropped)
    elif dropped:
        out["trimmed"] = _row("trimmed", med, len(priced), dropped=0,
                              reason="trim would breach the pool floor; untrimmed")
    else:
        out["trimmed"] = _row("trimmed", med, len(priced), dropped=0)
    twaps = [c["twap60"] for c in priced if c.get("twap60")]
    if len(twaps) >= MIN_POOLS:
        out["twap60"] = _row("twap60", _median(twaps), len(twaps))
    else:
        out["twap60"] = _row("twap60", None, len(twaps),
                             reason=f"thin: {len(twaps)} pools carry a 60s TWAP")
    if wide_components is None:
        out["wide"] = _row("wide", None, 0, reason="wide sampler not running")
    else:
        wpriced = [c for c in wide_components if c.get("price")]
        if len(wpriced) >= MIN_POOLS:
            out["wide"] = _row("wide", _median([c["price"] for c in wpriced]),
                               len(wpriced))
        else:
            out["wide"] = _row("wide", None, len(wpriced),
                               reason=f"thin: {len(wpriced)} priced pools < {MIN_POOLS}")
    return out
