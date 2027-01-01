// house_projection.hs — Projection S1 (the dotted step) as a
// HoloScript program: the ride's house_projection.compute
// re-expressed one-to-one (SCOPING.md §2, projection-holoscript-
// dec31). Joseph's commission, 2026-12-31: "our projection work
// should be built in HoloScript language to be fed into 15 min
// ride."
//
// The unit is the computation ONLY. The seal seam (which minutes
// are sealed, which bars form the run) stays with the Python
// house_lenses seam — shared, never forked — and the seam hands
// this program the run's last 21 sealed closes, the wedge record,
// the §1 lens values, and the frame's anchor/now/window_end as
// plain numbers. Era and arrow names cross as integer codes;
// strings stay with the seam. Absence is a returned value
// (present = false), never a trap: the seam refuses non-finite or
// out-of-bound inputs before the call, so no data state can trap.
//
// Constants are one-to-one with the Python module's: MA_NS
// 5/10/20, MA_MIN_BARS 21, REACH_MIN 4, pin thresholds 30/70,
// AIM_TOL 0.011, MIN_LENSES 2. The cone constants (k50/k80) never
// appear here — sigma and the half-width are computed upstream
// and arrive as the wedge record's fields; nothing in this file
// can re-fit them.
//
// The means reproduce the incumbent's arithmetic exactly: the
// window sums are CPython >= 3.12's built-in sum() (Neumaier
// compensated summation, in index order), and round2/round4
// reproduce Python's round() (round-half-even on the double's
// exact binary value) via a Dekker two-product error term and
// the 2^52 magic round — see round_places.
//
// Mutable state lives in slots with load/store, the v39
// machine's discipline (locals are single-assignment; `var` is
// refused at this contract).
//
// The HoloNews slot: `news` rides the input aggregate as an
// Uncertain value (i64 payload — the native carrier admits only
// bool/i32/i64 payloads; an f64 payload panics the v39 compiler,
// proven in the build's probe round). In this commission the
// seam always sends unknown / missing_precondition ("not
// adopted" is the house gloss; the reason set is closed and has
// no such code). The program reads the slot at its border and
// lets it move NOTHING: no output field may depend on it until
// a future commission adopts a source by ruling, with a Lawyer
// terms check and a Measurement-graded lean (the
// no-measured-lean rule binds in full). The slot is an existing
// research line's door, not a new invention: HoloNews — "news
// you can re-run" (research summary prepared by Claude for
// Joseph, Drive 1fk4wkPcEzTa5YgjxAMjqL5LoiJY8FTZJST36VS4dqBs;
// papers April 11 and June 16, 2026) — a claim checkable by
// math or physics carries its own proof, everything else is
// labeled "not proven"; its scan-to-proof link is still unbuilt
// and its own fifth-claim test still stands. The slot ships
// unknown.

struct LensIn {
    rsi14: f64, rsi_present: bool, slope3: f64, slope_present: bool,
    warm: bool, era_code: i64, as_of: i64
}

struct LensesIn {
    one_min: LensIn, three_min: LensIn, five_min: LensIn,
    fifteen_min: LensIn
}

struct WedgeIn {
    tilt: f64, horizon_min: f64, half_width_usd: f64,
    centre_end_usd: f64, lenses_warm: i64, as_of: f64, era_code: i64
}

struct RunIn {
    length: i64, tail_era_code: i64, last_sealed_t: i64,
    last_sealed_t_f: f64,
    c00: f64, c01: f64, c02: f64, c03: f64, c04: f64, c05: f64,
    c06: f64, c07: f64, c08: f64, c09: f64, c10: f64, c11: f64,
    c12: f64, c13: f64, c14: f64, c15: f64, c16: f64, c17: f64,
    c18: f64, c19: f64, c20: f64
}

struct ProjInput {
    lenses: LensesIn, wedge: WedgeIn, run: RunIn,
    anchor: f64, now: f64, window_end: f64,
    @unknown news: i64
}

struct ProjOutput {
    present: bool,
    ma5_value: f64, ma5_step: f64,
    ma10_value: f64, ma10_step: f64,
    ma20_value: f64, ma20_step: f64,
    ma_as_of: i64,
    aim0: f64, aim1: f64, aim2: f64, aim3: f64, aim4: f64,
    aim_len: i64,
    arrows_present: bool, arrows_sign: i64, arrows_mask: i64,
    as_of: f64, era_code: i64
}

function is_finite(v: f64): bool {
    // The incumbent's _finite: not NaN (v == v fails) and not
    // either infinity (|v| <= DBL_MAX covers both).
    return (v == v) && (v <= 1.7976931348623157e308)
        && (v >= -1.7976931348623157e308)
}

function abs_f(v: f64): f64 {
    if (v < 0.0) {
        return 0.0 - v
    }
    return v
}

function min_f(a: f64, b: f64): f64 {
    if (a < b) {
        return a
    }
    return b
}

function max_f(a: f64, b: f64): f64 {
    if (a > b) {
        return a
    }
    return b
}

// --- Python round(), reproduced exactly -------------------------
// Python's round(x, n) rounds the double's EXACT binary value to
// n decimal places, ties to even. Equivalently: round the exact
// product x * 10^n to the nearest integer (ties to even), then
// divide by 10^n. The product's rounding error is recovered
// exactly with a Dekker two-product (10^n = 100 or 10000 is a
// short operand, so one Veltkamp split of x suffices), and the
// integer round is the 2^52 magic round, whose IEEE addition
// rounds ties to even on its own. When the product sits exactly
// on a midpoint, the error term's sign decides — the case a
// naive fl(x * 10^n) round gets wrong (2.675 -> 2.67, not 2.68).

function split_hi(v: f64): f64 {
    let c: f64 = 134217729.0 * v
    return c - (c - v)
}

function round_exact_product(p: f64, e: f64): f64 {
    // Round the exact value p + e to the nearest integer, ties
    // to even. p is a double, e its two-product error term
    // (|e| <= ulp(p)/2). Precondition (the seam's bound):
    // |p| < 2^51, deep inside the magic round's range.
    let r: f64 = (p + 4503599627370496.0) - 4503599627370496.0
    let mid: f64 = p - 0.5
    let mid_rounded: f64 = (mid + 4503599627370496.0) - 4503599627370496.0
    if ((e != 0.0) && (mid_rounded == mid)) {
        // p is exactly a midpoint; the exact value p + e decides.
        if (e > 0.0) {
            return mid + 1.0
        }
        return mid
    }
    return r
}

function round_places_nonneg(a: f64, scale: f64): f64 {
    // round_places for a >= 0 (the caller folds the sign).
    let p: f64 = a * scale
    let hi: f64 = split_hi(a)
    let lo: f64 = a - hi
    let e: f64 = ((hi * scale) - p) + (lo * scale)
    let n: f64 = round_exact_product(p, e)
    return n / scale
}

function round_places(x: f64, scale: f64): f64 {
    // Python's round is symmetric AND sign-preserving: a
    // negative input that rounds to zero yields -0.0, so the
    // magnitude's result is negated by multiplication (0.0 * -1
    // is -0.0), never by subtraction (0.0 - 0.0 is +0.0).
    if (x < 0.0) {
        let r: f64 = round_places_nonneg(0.0 - x, scale)
        return r * -1.0
    }
    return round_places_nonneg(x, scale)
}

function round2(x: f64): f64 {
    return round_places(x, 100.0)
}

function round4(x: f64): f64 {
    return round_places(x, 10000.0)
}

// --- the absent field --------------------------------------------

function absent_output(): ProjOutput {
    slot out: ProjOutput = ProjOutput(false,
        0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0,
        0.0, 0.0, 0.0, 0.0, 0.0, 0,
        false, 0, 0, 0.0, 0)
    return move(out)
}

// --- the computation ----------------------------------------------
// The gate walk is the incumbent's, in its order; every refusal
// returns the absent field, so the whole layer stands or the
// whole layer is absent — the one warm rule.

function house_projection_compute(input: ProjInput): ProjOutput {
    // The HoloNews slot: read at the border, moves nothing.
    let news_known: bool = isKnown(input.news)
    let news_value: i64 = load(input.news) ?? 0

    // The wedge record.
    let tilt: f64 = load(input.wedge.tilt)
    if (!is_finite(tilt) || (tilt < -1.0) || (tilt > 1.0)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    let horizon: f64 = load(input.wedge.horizon_min)
    if (!is_finite(horizon) || (horizon <= 0.0) || (horizon > 3.0)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    let hw: f64 = load(input.wedge.half_width_usd)
    if (!is_finite(hw) || (hw < 0.0)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    let centre: f64 = load(input.wedge.centre_end_usd)
    if (!is_finite(centre) || (centre <= 0.0)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    let wedge_era: i64 = load(input.wedge.era_code)
    if (wedge_era == 0) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    let wedge_as_of: f64 = load(input.wedge.as_of)
    if (!is_finite(wedge_as_of) || (wedge_as_of <= 0.0)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }

    // The frame scalars.
    let anchor: f64 = load(input.anchor)
    let now: f64 = load(input.now)
    let window_end: f64 = load(input.window_end)
    if (!is_finite(anchor) || (anchor <= 0.0)
        || !is_finite(now) || (now <= 0.0)
        || !is_finite(window_end) || (window_end <= 0.0)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }

    // The aim rides the wedge's admitted travel: the centre must
    // cohere with anchor + tilt x half-width within AIM_TOL.
    let aim_centre: f64 = anchor + (tilt * hw)
    let aim_diff: f64 = centre - aim_centre
    if ((aim_diff > 0.011) || (aim_diff < -0.011)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }

    // The warm lenses: a warm lens with an unusable RSI refuses
    // the whole layer; eras must match the wedge's.
    slot warm_count: i64 = 0
    if (load(input.lenses.one_min.warm)) {
        let r: f64 = load(input.lenses.one_min.rsi14)
        if (!load(input.lenses.one_min.rsi_present) || !is_finite(r)
            || (r < 0.0) || (r > 100.0)) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        if (load(input.lenses.one_min.era_code) != wedge_era) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        store(warm_count, load(warm_count) + 1)
    }
    if (load(input.lenses.three_min.warm)) {
        let r: f64 = load(input.lenses.three_min.rsi14)
        if (!load(input.lenses.three_min.rsi_present) || !is_finite(r)
            || (r < 0.0) || (r > 100.0)) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        if (load(input.lenses.three_min.era_code) != wedge_era) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        store(warm_count, load(warm_count) + 1)
    }
    if (load(input.lenses.five_min.warm)) {
        let r: f64 = load(input.lenses.five_min.rsi14)
        if (!load(input.lenses.five_min.rsi_present) || !is_finite(r)
            || (r < 0.0) || (r > 100.0)) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        if (load(input.lenses.five_min.era_code) != wedge_era) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        store(warm_count, load(warm_count) + 1)
    }
    if (load(input.lenses.fifteen_min.warm)) {
        let r: f64 = load(input.lenses.fifteen_min.rsi14)
        if (!load(input.lenses.fifteen_min.rsi_present) || !is_finite(r)
            || (r < 0.0) || (r > 100.0)) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        if (load(input.lenses.fifteen_min.era_code) != wedge_era) {
            slot out: ProjOutput = absent_output()
            return move(out)
        }
        store(warm_count, load(warm_count) + 1)
    }
    if (load(warm_count) < 2) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    if (load(input.wedge.lenses_warm) != load(warm_count)) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }

    // At least one full minute of reach must remain.
    if ((now + 60.0) > window_end) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }

    // The sealed run: >= 21 bars of the wedge's era.
    if (load(input.run.length) < 21) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    if (load(input.run.tail_era_code) != wedge_era) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }
    let ma_as_of: i64 = load(input.run.last_sealed_t) + 60

    // The dotted MAs: one pass over the tail, six Neumaier
    // accumulators — the incumbent's sum() over each window, in
    // index order. Window coverage by tail index i (0 = the
    // oldest of the last 21 closes):
    //   MA20 prev 0..19, MA20 value 1..20, MA10 prev 10..19,
    //   MA10 value 11..20, MA5 prev 15..19, MA5 value 16..20.
    slot tail: [f64; 21] = [
        load(input.run.c00), load(input.run.c01), load(input.run.c02),
        load(input.run.c03), load(input.run.c04), load(input.run.c05),
        load(input.run.c06), load(input.run.c07), load(input.run.c08),
        load(input.run.c09), load(input.run.c10), load(input.run.c11),
        load(input.run.c12), load(input.run.c13), load(input.run.c14),
        load(input.run.c15), load(input.run.c16), load(input.run.c17),
        load(input.run.c18), load(input.run.c19), load(input.run.c20)
    ]
    slot s5v: f64 = 0.0
    slot c5v: f64 = 0.0
    slot s5p: f64 = 0.0
    slot c5p: f64 = 0.0
    slot s10v: f64 = 0.0
    slot c10v: f64 = 0.0
    slot s10p: f64 = 0.0
    slot c10p: f64 = 0.0
    slot s20v: f64 = 0.0
    slot c20v: f64 = 0.0
    slot s20p: f64 = 0.0
    slot c20p: f64 = 0.0
    slot i: i32 = 0
    while (load(i) < 21) {
        let x: f64 = load(tail[load(i)])
        if (load(i) <= 19) {
            let t: f64 = load(s20p) + x
            if (abs_f(load(s20p)) >= abs_f(x)) {
                store(c20p, load(c20p) + ((load(s20p) - t) + x))
            } else {
                store(c20p, load(c20p) + ((x - t) + load(s20p)))
            }
            store(s20p, t)
        }
        if (load(i) >= 1) {
            let t: f64 = load(s20v) + x
            if (abs_f(load(s20v)) >= abs_f(x)) {
                store(c20v, load(c20v) + ((load(s20v) - t) + x))
            } else {
                store(c20v, load(c20v) + ((x - t) + load(s20v)))
            }
            store(s20v, t)
        }
        if ((load(i) >= 10) && (load(i) <= 19)) {
            let t: f64 = load(s10p) + x
            if (abs_f(load(s10p)) >= abs_f(x)) {
                store(c10p, load(c10p) + ((load(s10p) - t) + x))
            } else {
                store(c10p, load(c10p) + ((x - t) + load(s10p)))
            }
            store(s10p, t)
        }
        if (load(i) >= 11) {
            let t: f64 = load(s10v) + x
            if (abs_f(load(s10v)) >= abs_f(x)) {
                store(c10v, load(c10v) + ((load(s10v) - t) + x))
            } else {
                store(c10v, load(c10v) + ((x - t) + load(s10v)))
            }
            store(s10v, t)
        }
        if ((load(i) >= 15) && (load(i) <= 19)) {
            let t: f64 = load(s5p) + x
            if (abs_f(load(s5p)) >= abs_f(x)) {
                store(c5p, load(c5p) + ((load(s5p) - t) + x))
            } else {
                store(c5p, load(c5p) + ((x - t) + load(s5p)))
            }
            store(s5p, t)
        }
        if (load(i) >= 16) {
            let t: f64 = load(s5v) + x
            if (abs_f(load(s5v)) >= abs_f(x)) {
                store(c5v, load(c5v) + ((load(s5v) - t) + x))
            } else {
                store(c5v, load(c5v) + ((x - t) + load(s5v)))
            }
            store(s5v, t)
        }
        store(i, load(i) + 1)
    }
    let mean5v: f64 = (load(s5v) + load(c5v)) / 5.0
    let mean5p: f64 = (load(s5p) + load(c5p)) / 5.0
    let mean10v: f64 = (load(s10v) + load(c10v)) / 10.0
    let mean10p: f64 = (load(s10p) + load(c10p)) / 10.0
    let mean20v: f64 = (load(s20v) + load(c20v)) / 20.0
    let mean20p: f64 = (load(s20p) + load(c20p)) / 20.0
    let ma5_value: f64 = round2(mean5v)
    let ma5_step: f64 = round4(mean5v - mean5p)
    let ma10_value: f64 = round2(mean10v)
    let ma10_step: f64 = round4(mean10v - mean10p)
    let ma20_value: f64 = round2(mean20v)
    let ma20_step: f64 = round4(mean20v - mean20p)

    // The aim: the wedge centre's unbent travel from the anchor,
    // sampled at minute marks, level past the horizon, never
    // past the close.
    slot aim1: f64 = 0.0
    slot aim2: f64 = 0.0
    slot aim3: f64 = 0.0
    slot aim4: f64 = 0.0
    slot aim_len: i64 = 1
    if ((now + 60.0) <= window_end) {
        let frac: f64 = min_f(1.0, horizon) / horizon
        store(aim1, round2(anchor + ((centre - anchor) * frac)))
        store(aim_len, 2)
    }
    if ((load(aim_len) == 2) && ((now + 120.0) <= window_end)) {
        let frac: f64 = min_f(2.0, horizon) / horizon
        store(aim2, round2(anchor + ((centre - anchor) * frac)))
        store(aim_len, 3)
    }
    if ((load(aim_len) == 3) && ((now + 180.0) <= window_end)) {
        let frac: f64 = min_f(3.0, horizon) / horizon
        store(aim3, round2(anchor + ((centre - anchor) * frac)))
        store(aim_len, 4)
    }
    if ((load(aim_len) == 4) && ((now + 240.0) <= window_end)) {
        let frac: f64 = min_f(4.0, horizon) / horizon
        store(aim4, round2(anchor + ((centre - anchor) * frac)))
        store(aim_len, 5)
    }
    if (load(aim_len) < 2) {
        slot out: ProjOutput = absent_output()
        return move(out)
    }

    // The arrow stack: null at tilt zero; otherwise the tilt's
    // sign plus whichever named states hold, in canonical order
    // (the mask's bit order IS the canonical order: bit 0
    // "lenses aligned", bit 1 "tilt sign", bit 2 "pin low",
    // bit 3 "pin high" — the seam expands it back to names).
    slot arrows_present: bool = false
    slot arrows_sign: i64 = 0
    slot arrows_mask: i64 = 0
    if (tilt != 0.0) {
        store(arrows_present, true)
        if (tilt > 0.0) {
            store(arrows_sign, 1)
        } else {
            store(arrows_sign, -1)
        }
        store(arrows_mask, load(arrows_mask) + 2)
        slot above: i64 = 0
        slot on: i64 = 0
        if (load(input.lenses.one_min.warm)) {
            let r: f64 = load(input.lenses.one_min.rsi14)
            if (r > 50.0) {
                store(above, load(above) + 1)
            }
            if (r == 50.0) {
                store(on, load(on) + 1)
            }
        }
        if (load(input.lenses.three_min.warm)) {
            let r: f64 = load(input.lenses.three_min.rsi14)
            if (r > 50.0) {
                store(above, load(above) + 1)
            }
            if (r == 50.0) {
                store(on, load(on) + 1)
            }
        }
        if (load(input.lenses.five_min.warm)) {
            let r: f64 = load(input.lenses.five_min.rsi14)
            if (r > 50.0) {
                store(above, load(above) + 1)
            }
            if (r == 50.0) {
                store(on, load(on) + 1)
            }
        }
        if (load(input.lenses.fifteen_min.warm)) {
            let r: f64 = load(input.lenses.fifteen_min.rsi14)
            if (r > 50.0) {
                store(above, load(above) + 1)
            }
            if (r == 50.0) {
                store(on, load(on) + 1)
            }
        }
        if ((load(on) == 0)
            && ((load(above) == 0) || (load(above) == load(warm_count)))) {
            store(arrows_mask, load(arrows_mask) + 1)
        }
        slot pin_low: bool = false
        slot pin_high: bool = false
        if (load(input.lenses.one_min.warm)) {
            let r: f64 = load(input.lenses.one_min.rsi14)
            if (r <= 30.0) {
                store(pin_low, true)
            }
            if (r >= 70.0) {
                store(pin_high, true)
            }
        }
        if (load(input.lenses.three_min.warm)) {
            let r: f64 = load(input.lenses.three_min.rsi14)
            if (r <= 30.0) {
                store(pin_low, true)
            }
            if (r >= 70.0) {
                store(pin_high, true)
            }
        }
        if (load(input.lenses.five_min.warm)) {
            let r: f64 = load(input.lenses.five_min.rsi14)
            if (r <= 30.0) {
                store(pin_low, true)
            }
            if (r >= 70.0) {
                store(pin_high, true)
            }
        }
        if (load(pin_low) && !load(pin_high)) {
            store(arrows_mask, load(arrows_mask) + 4)
        }
        if (load(pin_high) && !load(pin_low)) {
            store(arrows_mask, load(arrows_mask) + 8)
        }
    }

    let ma_as_of_f: f64 = load(input.run.last_sealed_t_f) + 60.0
    let as_of: f64 = max_f(ma_as_of_f, wedge_as_of)

    slot out: ProjOutput = ProjOutput(true,
        ma5_value, ma5_step, ma10_value, ma10_step,
        ma20_value, ma20_step, ma_as_of,
        anchor, load(aim1), load(aim2), load(aim3), load(aim4),
        load(aim_len),
        load(arrows_present), load(arrows_sign), load(arrows_mask),
        as_of, wedge_era)
    return move(out)
}

// --- self-check ----------------------------------------------------
// The typed machine requires a main in every unit; this one is a
// genuine self-check, in the house's exit-five idiom: it runs the
// vision specimen (feature-restoration-dec15's construction
// specimen, closes as decimal literals) through the export and
// returns 5 only when every output matches the incumbent's
// hand-verified field. Distinct codes name the failing part:
// 11 absent, 12 MAs, 13 aim, 14 arrows, 15 as_of/era. The feed
// calls only hs_house_projection_compute; main is the build's
// own proof, run by the build script, never by the ride.

function main(): i32 {
    slot input: ProjInput = ProjInput(
        LensesIn(
            LensIn(31.5, true, 7.5, true, true, 1, 1796001900),
            LensIn(27.2, true, 6.1, true, true, 1, 1796001900),
            LensIn(26.7, true, 1.7, true, true, 1, 1796001900),
            LensIn(41.1, true, -9.0, true, true, 1, 1796001900)),
        WedgeIn(-0.3072, 3.0, 1.05, 99.88, 4, 1796001900.0, 1),
        RunIn(25, 1, 1796001840, 1796001840.0,
            100.4, 100.5, 100.6, 100.7, 100.8, 100.9, 101.0,
            101.1, 101.2, 101.3, 101.4, 101.5, 101.6, 101.7,
            101.8, 101.9, 102.0, 102.1, 102.2, 102.3, 102.4),
        100.2, 1796001930.0, 1796002200.0,
        unknown("missing_precondition"))
    slot out: ProjOutput = house_projection_compute(move(input))
    if (!load(out.present)) {
        return 11
    }
    if ((load(out.ma5_value) != 102.2) || (load(out.ma5_step) != 0.1)
        || (load(out.ma10_value) != 101.95) || (load(out.ma10_step) != 0.1)
        || (load(out.ma20_value) != 101.45) || (load(out.ma20_step) != 0.1)
        || (load(out.ma_as_of) != 1796001900)) {
        return 12
    }
    if ((load(out.aim_len) != 5) || (load(out.aim0) != 100.2)
        || (load(out.aim1) != 100.09) || (load(out.aim2) != 99.99)
        || (load(out.aim3) != 99.88) || (load(out.aim4) != 99.88)) {
        return 13
    }
    if (!load(out.arrows_present) || (load(out.arrows_sign) != -1)
        || (load(out.arrows_mask) != 7)) {
        return 14
    }
    if ((load(out.as_of) != 1796001900.0) || (load(out.era_code) != 1)) {
        return 15
    }
    return 5
}
