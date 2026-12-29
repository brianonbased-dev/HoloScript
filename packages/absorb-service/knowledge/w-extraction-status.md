---
id: HABS.W.02
class: DATE
provenance:
  type: document
  ref: 'docs/MODULARIZATION-PLAN.md on PR #740 (32dbc45e), step 4; PRs #745 and #667; this package read at a932b78d'
  date: 2026-12-26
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
- **Not started:** one contract module; field-drift test;
  the before-measurement; the sealed rerun; the compatibility package.
- **Bar for the rerun:** accuracy no worse, citations at least 95% right, and 40% less context or 30%
  less time, with every planted fault caught.
- **Joseph's call:** the owner, name and visibility of the new repository.
- **Apply:** read the PRs again before trusting this list.
