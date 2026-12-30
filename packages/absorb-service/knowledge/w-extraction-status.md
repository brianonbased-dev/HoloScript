---
id: HABS.W.02
class: DATE
provenance:
  type: document
  ref: 'docs/MODULARIZATION-PLAN.md on PR #740 (32dbc45e), step 4; PRs #745 and #667; this package read at a932b78d'
  date: 2026-12-28
trigger:
  kind: date
  detail: '2027-01-07'
confidence:
  score: 0.8
  importance: 7
  level: experimental
status: active
---

**HABS.W.02**: What stands between HoloAbsorb and its own repository.

- **Fact:** the plan puts the cures and a sealed rerun before the move. The move has not started.
- **On main since 2026-12-26:** keys masked before indexing; no default remote server; no built-in
  HoloScript folder layout; a "not here" answer; search without a downloaded model.
- **With this change:** local tools split from networked ones (HABS.G.15).
- **Weight (2026-12-27):** a change to the local door reaches 250 files, 2.7 MB, down from 2,249
  files, 27.4 MB. The plan's limit is 250 files and 5 MB, so there is no room left; 144 of them are
  core's trait lists. `src/local-weight.test.ts` holds it.
- **Tests alone:** with no other package built, two test files still need one: the HoloScript scan
  worker (core) and the self-improvement integration test (framework).
- **Copies and changes (2026-12-27):** copied code takes one place in search (HABS.G.17). The stale
  gate already refused after an edit, but said nothing had been read; it now names the files. Limit:
  an edit that keeps a file's size and date is not seen, because git does not report it.
- **In open PRs, not on main:** end-to-end seam test and cache fingerprint (#745); install crash (#667).
- **Not started:** one contract module; field-drift test; the compatibility package.
- **Sealed runs, plan step 5 (bar then: 40% less context _or_ 30% less time):** pytest 9.2.0 failed on
  "lighter". Scrapy passed on time alone; its replies were 1.98 times as long as plain search's.
  Harbor graded both. Both projects are open now and cannot be a sealed test again.
- **Third sealed run (FastAPI 0.128.0, 2026-12-28, under the bar below): failed** on one part. Right
  answers 13 to plain search's 8, citations 98.6%, all plants caught, 0.30 times the text, 0.15 times
  the time; but the needed file was named in 37% of the questions, plain search 67%. HABS.G.20 is the
  cure, not yet tested blind. FastAPI is open now.
- **Bar for later sealed runs (Joseph, 2026-12-28: "Lighter and faster but also leave heavy if
  needed."):** accuracy no worse than plain search, citations at least 95% right, every planted fault
  caught, and 40% less context _and_ 30% less time. Time is the median of three asks; the first ask is
  reported beside it. The grader may excuse a long reply whose answer needs the length, one reply at
  a time and with a reason, never all of them. Earlier results keep the bar they were run under.
  `scripts/embed-scoreboard.mjs` checks this; `--heavy` takes the excused replies.
- **Joseph's call:** the owner, name and visibility of the new repository.
- **Apply:** read the PRs again before trusting this list.
