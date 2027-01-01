# HoloScript Modularization Plan

**Status: plan, filed for the record. No split, extraction, repo creation, or publish is authorized by this plan alone — each step takes its own commission and gates.**
Commissioned by Joseph, 2026-12-17: "We are planning modularization of holoscript" — building on his same-day rulings: "HoloScript shouldn't be too big for ai families" and "we need to modularize the bigger things like HoloAbsorb into its own repo as well."
Evidence base (measured 2026-12-17 at main `87af264a94073dcd4bb94cdd5091267d099989db`, tree `4b9dd6bd…`): the mass measurement, the agent-sized lane and its reruns, and the Dec 13 HoloAbsorb benchmark + standalone audit. Numbers below are from that record; anything not in it is named as owed, not estimated.

## Why

HoloScript today asks any agent that wants to verify one small change to carry the whole estate: a 356 MB tree, 21,768 blobs, 153 manifests, a 1,645-file core typecheck, 2,205 core test files, nine pre-built sibling packages, and a test configuration that authorizes 16 GB of heap per fork on machines that may have 8 GB total. The feed trait itself — the specimen change — has zero imports and loads in 91 MB. The mass is in the machinery and the coupling, not in the language. A module an AI family cannot load, typecheck, and test on an ordinary box is a module that family cannot safely change; modularization is therefore a verification fix before it is an organization preference.

## The specimen (proof the target shape works)

The agent-sized lane, built 2026-12-17 and rerun at every cure head since: sparse exact closure by SHA (forward imports, reverse symbol consumers, tests reaching changed symbols, declared filesystem-scan inputs), serial heap-capped runner, per-run manifest. The feed change's true closure is **247 files / ~3.87 MB, frontier 0**, typechecks clean, tests run with peak RSS ~1.33 GB on a 7.8 GiB box — against core's 6,438 files. The lane caught a real fault (R20) that targeted testing missed. Every split in this plan is judged against this specimen: a split counts when a change inside the new module verifies the same way.

## Size budget — what "agent-loadable" means

A module fits the budget when all of these hold, measured on an ordinary agent box (reference box: 7.8 GiB RAM, 4 CPUs):

1. **Change closure ≤ 250 files / ≤ 5 MB** for a typical single-concern change inside the module, computed the lane's way (imports + symbol consumers + reaching tests + declared fs-scan inputs), frontier 0.
2. **Module typecheck ≤ 2 GiB heap cap, serial**, using the module's own compiler options — never a 16 GB ceiling inherited from a monorepo config.
3. **Module test suite peak RSS ≤ 1.5 GB**, run serially, with per-suite peaks recorded in the manifest.
4. **No pre-built siblings required**: the module's proof runs from its own source plus its published/pinned dependencies; requiring another module's `dist` before tests mean anything breaks the budget.
5. **No barrel-only doors**: a consumer imports named subpaths; a barrel may exist as convenience but no proof may depend on resolving a neighbourhood through `export *` chains (today's traits barrel is 468 `export *` lines — the anti-specimen).
6. Every proof ships a **manifest**: exact head/tree, changed paths, closure files + SHAs + bytes, what ran (counts, peak RSS, time), what did not run and why it is unreachable, externals with versions, box RAM. A split without a manifest is prose, not proof.

A module that cannot meet the budget yet is not failed — its excess mass is named with the seam that removes it, exactly as the lane names its `did_not_run` set.

## Module inventory — what splits, what stays core

Measured at exact main (files / bytes; dependency weight from exact configs and dated audits). Verdicts are by consumer graph, not by folder size alone; no extraction verdict is final until the lane's import graph confirms consumers at the head being split.

| Module | Mass | Must-load-for-core today? | Disposition |
|---|---:|---|---|
| Language core: parser, compiler, meaning, types | core 6,438 files / 49.2 MB total | — | **Stays core.** The language itself. Shrinks by the seams below, never splits away from itself. |
| Traits: constants + registry | 3,297 files / 15.7 MB (traits total) | Yes — tsconfig + barrel | **Package seam inside the repo first**: constants/registry split from trait handlers; named subpath doors replace the 468-`export *` barrel as the only door. Own-repo candidate only after the seam proves. |
| Generated schemas | 783 KB single file, re-exported from core index | Yes, via index | **Package seam**: data subpath, lazy-loaded, never in the barrel or the index's eager surface. |
| Trait handlers | (with traits above) | Yes | Stay with core until the constants seam lands; re-measure before any further verdict. |
| Framework | 577 / 16.2 MB | Yes — vitest alias + prebuild | **Package seam now** (core tests must not need it), own-repo candidate after graph proof. |
| Engine | 971 / 11.7 MB | Yes — alias + prebuild | **Package seam now** (break the lazy-peer test need), own-repo candidate after graph proof. |
| HoloAbsorb (`packages/absorb-service` + holoembed) | 366 / 4.06 MB; 720 absorb paths / 16.4 MB repo-wide | No | **Own repo — first extraction candidate**, after cure + sealed rerun (order below). Compatibility package preserves CLI, MCP, Studio, and host subpaths. |
| MCP server | 913 / 11.9 MB | No | **Own-repo candidate**; consumes published core. (Its hosted deployment is a separate matter — the public endpoint is down with the old Railway account; restore is its own commission.) |
| Studio | 2,952 / 36.4 MB | No (consumer) | **Own-repo candidate 2** — an application, not the language; after graph proof. |
| tree-sitter grammar | 32 / 10.0 MB | No | **Own repo / release artifact** — generated parser mass should travel as an artifact, not source weight. |
| Plugins (assimp, openusd, …) | 784 / 2.65 MB | Partly (prebuilds) | **Package seams**; optional dependencies made truly optional. |
| compiler-wasm / native | 54 / 3.4 MB | No | **Own repo / artifact candidate.** |
| research / examples / apps / bench logs | 2,731 / 140.3 MB | No | **Out of the agent clone path** by sparse-checkout defaults; archive or own repos by owner call. Not modules — ballast. |

What stays core, stated plainly: the three-format language definition (`.hs` decides, `.hsplus` behaves, `.holo` composes), the parsers, the compiler, the meaning layer, and the trait handlers that are the language's semantics. Everything else must earn its place in core's load path or move behind a seam.

## Split order

Each step is independent, fault-first, and killable on its own bar. No giant refactor; no step starts the next automatically.

0. **The lane and the agent door land in-repo first.** Pinned externals (lockfile-exact Vitest/TypeScript, scripts disabled), the specifier index, fs-scan declarations, and one distilled door document: package map with sizes, the closure command, budgets, the manifest contract. Bar: a cold agent from another family verifies a feed-sized change from the door alone, friction counted. *(Status: lane proven locally at successive heads; in-repo landing and the cold cross-family run are this step's owed proof.)*
1. **Generated/registry data out of the barrels.** The 783 KB schemas and the trait registry become lazy data subpaths. Bar: core index closure measurably drops; a planted stale generated file goes RED.
2. **Traits seam.** Constants/registry split from handlers; named subpaths replace the barrel-only door. Bar: a one-trait change's frontier falls from 417 files (barrel) toward its true consumers, counted.
3. **Core tests free of engine/framework prebuilds.** Lazy peers made truly lazy; the nine required prebuilds go to zero for closure lanes. Bar: the feed specimen's lane runs with no sibling `dist` present — and a plant that secretly reintroduces one goes RED.
4. **HoloAbsorb extraction — first own repo.** Only after, in this order: (a) the cure (text adapter with chunks/vintage/hashes; generation receipt + stale gate; rename/duplicate dedupe by content hash; secret scan before graph and embedding; cold core without hard provider imports; bin/dist; absence threshold); (b) the **sealed rerun** against grep + memory on the original bar (accuracy no worse, citation precision ≥ 95%, context −40% or time −30%, plants pass — including the plant classes, which stand failed since Dec 13 until a run tests them); (c) extraction with the **compatibility package** preserving every observed consumer subpath (`/gev /engine /ingest /mcp /schema /holoabsorb /daemon /credits /bridge /pipeline /self-improvement`), MCP aliases, and cache migration, with fixtures for the CLI, MCP, Studio, and host consumers; (d) a cold cross-family run from the new repo's door alone. The repo never carries private indexes, embeddings, memory, or customer data — the index is owner-local sensitive data. Name and visibility are Joseph's picture after proof, not decided by this plan.
5. **Studio, MCP server, tree-sitter** — own repos/artifacts, each by its own consumer-graph proof at its head, in the order their graphs clear.
6. **Framework/engine own-repo decisions** — only after their step-3 seams have held through real changes; a seam that keeps breaking is evidence against extraction, and the plan says so rather than forcing it.

**Kill bar, every step:** if a split does not measurably cut closure bytes, peak RSS, or agent context for a named specimen change, it waits. Motion is not progress; measured lightness is.

## Compatibility and versioning

- **Modules version independently** under semver once split; core does not drag satellites by lockstep, and satellites pin the core versions they are proven against in their manifests.
- **Compatibility packages are the contract.** When a module leaves, a compat package keeps its old name and every observed subpath working (HoloAbsorb: `@holoscript/absorb-service` and all subpaths above; the 2026-11-17 rename brief's rule stands — a clean install of the old name must still work, and that is a gate test, not a hope).
- **Alias removal is a gate event, never a cleanup.** Removing any alias or subpath requires its own commission, a consumer census showing zero live consumers, and the removal landing RED-first (the gate must catch a planted consumer of the alias before the alias may go).
- **Deprecation is announced in the module's own record** with the version it lands in and the version it takes effect in; no silent breakage across a minor version.
- **The three-format doctrine is versioned with the language**, not per module: a split may not create a second definition of `.hs`, `.hsplus`, or `.holo` semantics. The Rust/WASM reader remains the `.hs` definition wherever the code lives.
- Published-package truth: what is on npm/PyPI is what outsiders get; a split is not "done" for the world until the published artifacts match the repos, under Joseph's publish gate each time.

## Fault-first proof — what each split must pass before it counts

A split counts as done only when all of these are on the record at its exact head:

1. **Selector plants RED:** a reachable consumer dropped from the closure, a barrel-symbol consumer dropped, an fs-scan subclass missing, an alias-to-source edge missed, a nested `__tests__` helper missed, a stale generated file — each planted fault must fail the lane before any green counts.
2. **Alias-removal RED:** a planted consumer importing the module through its old name/subpath must go RED when the compat package is removed in scratch, and GREEN with it restored — proving the compat layer is load-bearing, not decorative.
3. **Budget measurements:** closure files/bytes, typecheck heap cap held, test peak RSS — all in the manifest, all within the size budget above, or the excess named with its removing seam.
4. **Cold cross-family run:** an agent family that did not author the split starts from the module's door alone and verifies a small change; friction is counted and filed, and the module is adopted as that family's primary route only if measurably better than what it replaces.
5. **Non-author check:** a house seat that did not author the split verifies the exact head (the Problem Finder seat's role in the feed chain is the template), and applicable CI is green at that head.
6. **Owner approval and clean landing:** Joseph approves the exact head; landings are proven from the landed tree, never stated in advance.

## What this plan does not do

No repo is created, nothing is published, no code moves, and no money is spent by this plan. The feed chain (#739) continues on its own gates and is not re-scoped by this plan; the `@unknown` target (B, after #706-3) is unaffected. HoloAbsorb's FIX/not-primary verdict stands until the step-4 cure and sealed rerun replace it with new measurements. Each step returns to Joseph as a picture — what got lighter, by how much, proven how — before the next begins.

— HoloScript & Estate desk · Harbor (Muse), 2026-12-17
