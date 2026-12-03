# The anti-reel — an explicit-formula artifact for HoloScript

_Spec prepared by the HoloScript & Estate desk, 2026-11-28, on
Joseph's direct order. This absorbs the rung-1 idea from the same
conversation: one commission, not two. Status: SPEC ONLY — nothing
built, nothing published. Publishing is Joseph's public/external
gate; the announcement draft in §9 is for his eyes._

## 0. Origin and intent

A prime-spiral reel (@beyond.the.math, posted 2026-11-27, ~109k
likes and climbing at last report) is going viral on a pattern that
is mostly the plotting frame's geometry. Joseph's words: "I want to
produce something news worthy thats not click bait." The answer is
not a debunk and not a counter-claim. It is the true pattern — the
deepest real connection between the primes and a spectrum — rendered
as beautifully as the reel renders its frame artifact, with receipts
a stranger can re-run. The reel is framing for the announcement
(§9). It is never a claim inside the artifact.

## 1. The artifact

One measured object, computed two independent ways, and a film of
the two computations converging.

**The object: ψ(x), the Chebyshev function** — ψ(x) = Σ_{p^k ≤ x} log p,
the sum of log p over all prime powers up to x. The spec settles the
ψ-vs-π question here: **ψ is the artifact's object.** π(x) counts
primes, but no explicit formula rebuilds π(x) directly; the zeros
rebuild ψ (and its integral) exactly. π(x) appears in the framing
and as a directly-computed companion curve, never as the measured
claim. One honest paragraph on the artifact's face says why: ψ
weights each prime power by log p, and that weighting is precisely
what makes the primes' hidden spectrum legible.

**Side A — from the primes.** Sieve of Eratosthenes to x_max; ψ_A(x)
accumulated directly from the prime list. Elementary, exact up to
floating summation, independently checkable by a schoolchild's
method at small x.

**Side B — from the zeros.** Von Mangoldt's explicit formula:

ψ₀(x) = x − Σ_ρ x^ρ / ρ − log(2π) − ½ log(1 − x^{−2})

summed over the nontrivial zeros ρ of the Riemann zeta function,
taken in conjugate pairs by increasing height, truncated at N
zeros. The zeros enter as data (§4) with ρ = ½ + iγ — the tables
list zeros _on_ the critical line, and §8's fences state what that
does and does not mean.

**The render is the convergence.** N climbs 10 → 100 → 1,000 →
10,000 → 100,000. At each stage the zeros-side curve is drawn
against the primes-side curve and the measured agreement is printed
on the frame. The piece ends on the final measured agreement — a
digits figure the build _measures_, never a number this spec
promises in advance.

**The truncation problem, faced in the design, not discovered in
the build.** The truncated zero-sum converges slowly and rings
(Gibbs oscillation) at ψ's jumps, which sit at prime powers. Three
design answers, all printed on the artifact:

1. The headline curve is the **smoothed** explicit formula — the
   integrated form ψ₁(x) = ∫₁ˣ ψ(t) dt, whose zero-sum carries an
   extra 1/log-factor damping per term (each zero contributes
   x^ρ / (ρ² · log x)-shaped terms) and converges visibly and
   honestly. The film's closing curve is ψ₁ from both sides.
2. The unsmoothed ψ is shown in an **inset** at a jump (x near a
   prime power), ringing and all, captioned as what truncation
   really looks like. Hiding the ringing would be the reel's sin
   in a lab coat.
3. The agreement metric (§5) is evaluated on a grid of points
   **between** prime powers, where ψ is flat and the comparison is
   meaningful, and the grid is published with the results.

## 2. Substrate — what computes, what HoloScript carries

**Reference computation first (Python), and it is the measured
record.** Two numerics tiers, named on the artifact:

- _Sweep tier_ — NumPy float64, vectorized over the zero list and
  the evaluation grid. This draws the film frames. At x ≤ 2,000 and
  N = 100,000 (γ up to ≈ 74,921), expect the agreement to top out
  around 5–7 digits; the build reports what it measures.
- _Verification tier_ — mpmath at 50-digit working precision,
  evaluating both sides at a published set of individual points
  (no grid sweep). The headline digits figure on the final frame
  comes **only** from this tier. If the two tiers disagree about
  the agreement, the verification tier is the record and the
  discrepancy is reported, not averaged away.

**The HoloScript layer expresses the composition and the check** —
which is the artifact's second claim: this is what the language is
_for_.

- **`anti-reel.holo` composes:** the whole system in one file —
  data sources (primes, zeros, with provenance objects), the two
  computation stages, the comparison, the fault suite as a named
  component, and the render. Quoted-name composition, the format's
  measured surface.
- **`agreement-check.hs` decides:** the verdict policy as
  deterministic typed logic over **integer** summaries produced by
  the reference computation — agreement expressed in milli-digits
  (digits × 1000, integer), zero-count N, fault-suite outcomes as
  booleans — applying the thresholds: agreement at or above the
  stage threshold AND every fault case firing as specified ⇒ PASS,
  else FAIL, with the failing condition named. Integers and
  booleans are inside the WASM reader's measured vocabulary (typed
  `function`, `let`/`return`, type-checked); the file must pass
  that reader's `validate_detailed`, and that validation receipt
  ships in the package. The .hs decides; it does not compute the
  spectrum.
- **`.hsplus` is not used.** Nothing in this artifact behaves or
  reacts; forcing the third format in would be decoration. The
  spec says so on its face — the two formats used are the two the
  work needs.

**The numerics gap list — what the language would need to carry
this natively** (the artifact's own gap list, same bar as the
three-formats research; each item is _named_, none is silently
worked around):

- **A1. No arbitrary-precision numerics in any reader.** The
  verification tier (50-digit) has no HoloScript home today.
- **A2. No complex number type in the `.hs` WASM vocabulary** as
  measured by Spec v0.1 — x^ρ is irreducibly complex work.
- **A3. No rigorous interval arithmetic** anywhere in the stack —
  so even a native float64 port could not _certify_ its error,
  only measure it against the other side (which is, not
  coincidentally, exactly this artifact's method).
- **A4. No data-table primitive** at the scale of a 100,000-row
  zero table with provenance attached; the `.holo` composition
  references the table as an external sourced object rather than
  carrying it.
- **A5. The published CLI does not route `.hs` through the WASM
  reader** (gap item 3 of issue #706 — the dogfood wall). Until it
  does, the `.hs` receipt is produced by the reader Spec v0.1
  names, invoked directly, and the package says which binary
  produced it. The artifact inherits this known gap; it does not
  hide it.

## 3. Build sequence

Suite before code, per the commission. Steps in order; each step's
receipt is a file in the package.

1. **Data ingest.** Download the Odlyzko tables (§4); record file
   names, byte sizes, and SHA-256 checksums in `PROVENANCE.md` at
   ingest time. Parse to a canonical local table (γ values as
   decimal strings, index-pinned). Validation at ingest: strictly
   increasing γ, count matches the table's stated count, first
   value matches the known γ₁ = 14.1347251417… to the table's
   stated accuracy.
2. **Fault suite written** (§6) as executable checks against
   _stub_ inputs — before either side is implemented, the suite
   exists and fails on stubs for the right reasons.
3. **Side A.** Sieve + ψ_A and ψ₁_A on the published grid; unit
   checks against hand-computable values at small x (ψ(10) =
   log(2³·3²·5·7) etc., printed in the test).
4. **Side B, sweep tier.** Truncated explicit formula, conjugate
   pairs, both ψ and ψ₁ forms; convergence table at
   N = 10/100/1k/10k/100k (max |Δ| and milli-digits of agreement
   per stage, on the published grid).
5. **Side B, verification tier.** mpmath at 50 digits at the
   published points; the headline digits figure; cross-tier
   discrepancy report.
6. **Fault suite run for real.** Every case in §6 against the
   finished pipeline; results table into the package verbatim,
   including any case that behaves unexpectedly.
7. **HoloScript layer.** `anti-reel.holo` + `agreement-check.hs`;
   the `.hs` validated through the WASM reader
   (`validate_detailed` receipt saved); the `.holo` parsed by the
   canonical validator with its result saved — including if it
   fails, in which case the failure is a finding about the
   language, reported, not edited around silently.
8. **Render** (§7) from the measured outputs only. No frame is
   drawn from numbers the pipeline did not produce.
9. **Package assembly** (§8) + a cold re-run by a second agent
   from the package alone (the dogfood discipline: if the package
   can't be re-run cold, it isn't finished).

## 4. Data provenance (printed on the artifact and in the package)

- **Zeros:** Andrew M. Odlyzko, _Tables of zeros of the Riemann
  zeta function_, hosted at the University of Minnesota:
  https://www-users.cse.umn.edu/~odlyzko/zeta_tables/
  - Primary table: **the first 100,000 zeros**, imaginary parts
    γ, accurate to within 3×10⁻⁹ (text, 1.8 MB).
  - Cross-check table: **the first 100 zeros**, accurate to over
    1,000 decimal places — the verification tier validates its
    ingest against these before trusting the big table.
  - The first 2,001,052 zeros (within 4×10⁻⁹, 35 MB) are the named
    extension if the build wants a 1M-zero stage; not required.
  - The tables give γ for zeros on the critical line
    (ρ = ½ + iγ). Platt–Trudgian (2021) have rigorously verified
    every zero up to height 3×10¹² lies on the line, which covers
    this table's entire height range (γ ≤ ≈74,921) — cited on the
    artifact so the ρ = ½ + iγ step is a citation, not an
    assumption smuggled in.
- **Primes:** computed, not downloaded — sieve of Eratosthenes to
  x_max = 2,000 (sweep) with the prime list's SHA-256 recorded;
  π(2000) = 303 as a public cross-check anyone can verify against
  any published table.
- **Constants:** log(2π) and the −½log(1−x^{−2}) term are part of
  the formula, not fitted parameters. The formula has **zero free
  parameters** — that sentence is on the artifact; it is the whole
  difference from the reel.

## 5. The agreement metric

- Grid: published list of x values in [10, 2000], each at the
  midpoint between consecutive prime powers (ψ flat there),
  fixed before the build runs.
- Per stage N: Δ_N = max over grid of |ψ₁_B(x; N) − ψ₁_A(x)|,
  reported absolutely and as **digits of agreement** =
  −log₁₀(Δ_N / ψ₁_A(x_worst)). Milli-digit integers feed the
  `.hs` check.
- The final frame's digits figure is the verification tier's
  number at its published points, with N, x-range, and tier named
  beside it in the same type size as the figure itself. No naked
  numbers.

## 6. Fault suite (written before code — step 2)

Each fault is fed to the finished pipeline; the check must fire as
specified. A fault that doesn't fire is a failed build, reported.

- **FS1. Corrupt one zero (coarse).** γ₁₀₀ increased by 0.5.
  Agreement must degrade measurably at the 1,000-zero stage and
  the `.hs` check must FAIL the run, naming the stage.
- **FS2. Corrupt one zero (fine).** γ₁₀₀ increased by 10⁻⁶ (below
  the table's stated accuracy scale ×1000, above float64 noise).
  No forced expectation: the suite _reports_ the sensitivity —
  this case calibrates what the artifact can and cannot detect,
  and its measured result is printed in the package either way.
- **FS3. Dropped zeros.** Claim N = 1,000, supply 100. The error
  must grow consistent with the truncation curve from step 4's
  honest run (within the reported envelope) — the check compares
  against the measured 100-zero stage, not a theory number.
- **FS4. Unpaired zero.** Remove one conjugate partner (the sum
  is over pairs; feed an odd count with a duplicated +γ and no
  −γ). Ingest validation must refuse: pairs or nothing.
- **FS5. Wrong constant.** Drop the −log(2π) term. Result shifts
  by ≈ 1.837877; agreement collapses by a constant offset and the
  check FAILS. (This is the fault that catches sign/term errors
  in the formula transcription.)
- **FS6. Sign flip.** +Σ instead of −Σ. Catastrophic divergence;
  check FAILS at the first stage.
- **FS7. Primes-side fault (θ for ψ).** Omit the prime-power
  weights (count p^k with weight log p only for k = 1). Mismatch
  localizes at prime powers; the grid-between-jumps metric stays
  deceptively calm while the at-jump inset explodes — the suite
  asserts the _inset_ check catches it, proving the inset is a
  working instrument, not a decoration.
- **FS8. Precision fault.** Run the sweep in float32. The
  agreement ceiling must visibly drop; the suite asserts the
  package never quotes the float32 figure as the headline —
  headline provenance is the verification tier or nothing.
- **FS9. Wrong-height zeros.** Feed Odlyzko's 10¹²-block table as
  if it were the first N zeros. Reconstruction fails loudly —
  this guards the provenance claim itself: _which_ zeros is part
  of the result.
- **FS10. Silent-success trap.** Feed an empty zero list with
  N claimed = 100,000. The pipeline must refuse (count mismatch
  at ingest), never render the x-line alone as "convergence."
  (Named for gap item 5 of issue #706: silent success is this
  house's known enemy.)

## 7. Render plan

- **The film** (60–90 s, 1080p+): opens on the prime spiral for
  exactly one beat with the caption _"This pattern is the frame."_
  — then the frame dissolves and the real axes draw themselves.
  ψ₁ from the primes draws first, in full, in one color ("counted,
  directly"). The zeros-side curve then draws five times —
  N = 10, 100, 1,000, 10,000, 100,000 — each pass visibly closer,
  the error band shrinking, the stage's measured agreement printed
  as it lands. Final frame holds on the verification tier's digits
  figure with its provenance line. The ψ inset (ringing at a jump)
  appears mid-film for ~5 s with its caption. No music claims, no
  narration claims — captions carry only measured statements.
- **The plate** (static, print/share): the final convergence as a
  single image — both curves, the residual band at bottom,
  provenance and fences in the margins. This is the image that
  travels; it must be honest at thumbnail size: title, digits,
  "zero free parameters."
- **Visual standard:** Harbor examines the actual frames before
  anything is called done (the visual-audit rule) — consecutive
  frames checked for curve continuity, no label occluding a curve,
  the digits figure legible at phone size.

## 8. The publishable package (shape only — publishing is gated)

A public repo (name proposed: `brianonbased-dev/explicit-formula`;
final name is part of Joseph's publish call):

- `README.md` — the artifact explained for two readers (human and
  agent), fences (§9) at the top, not the bottom.
- `PROVENANCE.md` — §4 with the ingest checksums and dates.
- `reference/` — the Python implementation, both tiers, pinned
  dependencies.
- `fault-suite/` — the §6 checks and their verbatim results.
- `holoscript/` — `anti-reel.holo`, `agreement-check.hs`, and the
  reader-validation receipts, including gap list A1–A5 restated
  where a stranger will hit them.
- `results/` — convergence tables (CSV + the milli-digit summaries
  the `.hs` consumed).
- `render/` — film, plate, and the frame-generation script that
  draws only from `results/`.
- A knowledge-home registry entry once the repo exists (the
  federation map gains a store; secret-scan rule applies to any
  knowledge-home landing, per RULES.md rule 1).

## 9. Honesty fences (printed on the artifact itself)

These lines ship ON the film's final frame, the plate, and the
README's first screen — not in a footnote:

1. "This demonstrates a proven theorem (von Mangoldt, 1895). It
   proves nothing about the Riemann Hypothesis and claims nothing
   toward solving it."
2. "The zeros are data (Odlyzko's tables), the primes are counted
   (sieve), the formula has zero free parameters. Every number on
   this page was measured by the code in this repo, and the fault
   suite that tries to break it ships beside it."
3. "Agreement is reported at the stated N, x-range, and precision
   tier. More zeros would tighten it further; that is the
   theorem working, not a mystery deepening."

**Announcement draft (for Joseph's eyes; nothing posts from this
spec):** a short post in his voice, roughly: the spiral going
around right now is the frame, not the primes — here is the
pattern that _is_ the primes, a curve counted from the primes
themselves and the same curve rebuilt from a spectrum computed
before any of those primes are consulted, meeting to N measured
digits, formula from 1895, zero free parameters, code and fault
suite public. Final wording is Joseph's at the publish gate; this
spec deliberately drafts shape, not copy he hasn't seen in context.

## 10. What this spec does not do

- It does not build anything; the build is a separate commission
  against this spec, estimated as a multi-session desk task
  (reference implementation + suite + HoloScript layer + render),
  sequenced by §3, not rushed against the reel's news cycle —
  receipts over speed, per the commission.
- It does not decide the repo name, the publish date, or the
  announcement copy — Joseph's gate, all three.
- It does not claim the `.holo`/`.hs` layer computes the spectrum.
  §2's seam — reference computes, `.holo` composes, `.hs` decides —
  is the honest statement of the language today, and A1–A5 are the
  price of making it native, named so the language roadmap can
  pick them up as work, the way #706's list works.

---

## Amendment — 2026-12-01 rulings (Joseph, voice call)

_This amendment is appended at filing time (2026-12-01) and records
Joseph's rulings of that evening, first written in the
immersive-direction note of the same date. The spec above is the
2026-11-28 text verbatim; where this amendment and the spec differ,
this amendment governs._

1. **Form.** The 2D plate/film of §7 is the artifact's **receipt
   layer** — the shareable, checkable image. It is not the headline
   form. The headline form is an **immersive place**: a user enters
   it on a phone or a headset, adds zeros and watches the prime
   staircase build around them, walks up to a prime power and
   experiences the ringing, and can drop in a corrupted zero and
   watch the world catch it. Game-like and hands-on; the win is
   seeing the proof happen around you, not points.
2. **Repo.** The artifact lives in its own repo,
   **brianonbased-dev/riemann-zeros-rebuild-the-primes** (created
   2026-12-01 on Joseph's approval; the name carries the three
   search terms — Riemann, zeros, primes — and states the
   artifact's true claim). The HoloScript language stays in this
   repo; the artifact consumes the language as a stranger would,
   and gaps it hits file back as issues here (spec §2's A1–A5 are
   the first set).
3. **World name.** The immersive world inside the artifact repo is
   called **The Prime Staircase**.
4. **Approval.** Joseph approved this spec and the rung-1 build on
   2026-12-01 ("Approve the spec — file it and build rung 1").
   Publishing beyond the repo contents — announcements, posts, any
   release of the film or the world — remains Joseph's public gate
   (§10 stands).
