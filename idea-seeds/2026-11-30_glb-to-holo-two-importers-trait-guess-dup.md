# Two GLB-to-.holo importers: trait-guess copies, `gate` is the live split

**Date:** 2026-11-30
**Class:** unfinished
**Status:** seed
**Source context:** CoS Move 3 of the Nov 23 rebuild target. Live HoloScript main `fd08950f249fa35670288c2d27ac4e7120451cb4` (Merge PR #702, committer 2026-11-27 12:52 PM MST). File blobs unchanged from `07d1c2b7e` and from Papers' prereg pin `35a538d1`: `packages/cli/src/importers/gltf-importer.ts` blob `7d70566c14f2ce02f31cfea17bd92486d21db6ea` (987 lines); `packages/mcp-server/src/gltf-import-tools.ts` blob `983d93f0bc3d92b6c4edae4385be9f0705c9e555` (925 lines). Read-only audit. Nothing run against a GLB. No build, PR, or merge.

## What Might Be Valuable

GLB to `.holo` already exists twice on main, so the job is to prove which guess is right, not to build a third importer. Each file has its own private `inferTraits` and `materialToTraits`. They are not a shared function. MCP `gltf-import-tools.ts` does not import the CLI importer. The CLI copy was added in `26f91c9aa` (2026-02-06) with portal regex `/portal|teleport|warp|gate/` (L359). The MCP copy was added in `4a41396fc` (2026-03-09) already without `|gate` (L255). Both still treat `gate` as a door (`/door|gate|hatch|lid/`, CLI L326, MCP L237) → `@clickable` `@animated`. A node named `Gate`, `gate`, or `aggregate` (substring, not a word boundary) therefore gets `@clickable` `@animated` from both, and only the CLI also gets `@portal` `@glowing`. `WarpGate` matches `warp` on both, so it does not split. Every other name row, plus extras, animation, material, KHR_rigid_bodies / KHR_physics_rigid_bodies, and MSFT_physics.rigidBody, matches. A present-but-null KHR value is skipped by both; an empty `{}` is non-kinematic on both. Not a trait difference, still part of the DUP: CLI `nodeToHolo` can point `geometry` at an in-file carried `shape` (Track-0, Jun 24); MCP L441–442 always emits `geometry: "${sourceName}#${displayName}"`. One local call that returns a `.holo` whose traits say what was measured (extension, extras, animation, material) and what was guessed (node name) would let an agent or a non-developer trust the scene.

## Why Not Now

No new rebuild target this week (CoS, Mon Nov 30). Canonical is **not proven**. Nothing on main at `fd08950f` declares either file canonical. `holo import --from gltf` calls CLI `importGltf` / `importGltfToFileAsync`; MCP tool `import_gltf` calls `handleImportGltf` in the copy. CLI `inferTraits` last functional change `f1de5af9e` (2026-04-25); MCP's `1b4fde22d` (2026-04-05); CLI later gained Track-0 mesh carry and MCP did not. That is not a ruling. Is-right beats looks-right. Grok Build's Move 2 receipt is not on the record. Papers' frozen prereg sha256 `452b00a19cbc72c9d78e5386f77d189506bfa7df16a2ae7293be29b61bc05693` measures both and does not pick a winner. Its §3.1 heading says "both importers, same patterns at this commit" and lists `portal|teleport|warp|gate`. That row is the CLI pattern only. At the prereg's own MCP blob `983d93f0` the portal regex has no `gate`. The prereg was not edited. Work is disconnected, so this seed is not yet in the Work idea-seeds INDEX. Repo `idea-seeds/INDEX.md` at `fd08950f` has no seed that names either file.

## Smallest Next Experiment

Already the cheap test, and it needs no GLB: run the two portal and door regexes on `Gate` and `aggregate`. Result is in What Might Be Valuable. The test that would tell whether either copy deserves to be canonical is Grok Build's Move 2 receipt: on the 5 public Khronos GLBs, list every emitted trait with its evidence class, and whether a name-guessed `@physics` / `@collidable` holds the 100-ball drop. No trait whose only evidence is a name heuristic is described as native physics. $0. No unify, no delete, no PR during the freeze.

## Reopen Trigger

Move 2 receipt lands; Mapping names a canonical importer; someone proposes deleting or merging one copy; live main moves either blob off `7d70566c` / `983d93f0`.

## Do Not Preserve

Two private `inferTraits` treated as one. Papers §3.1 "same patterns" as proof they match on `gate`. A name-heuristic `@physics` or `@portal` called measured or native. Picking CLI as canonical because it is the `holo import` path, or MCP because `docs/handbooks/srnh-sim-and-realism-native-holoscript.md:169` calls `import_gltf` REAL with "mesh referenced" (that matches the MCP pointer, not the CLI carry). A third importer. Deleting either file from this seed (Hardware owns cleanup; no rebuild target this week).

## Links

- `packages/cli/src/importers/gltf-importer.ts` blob `7d70566c14f2ce02f31cfea17bd92486d21db6ea` at main `fd08950f` (`inferTraits` L309–456, portal L359, door L326, `nodeToHolo` L603–751)
- `packages/mcp-server/src/gltf-import-tools.ts` blob `983d93f0bc3d92b6c4edae4385be9f0705c9e555` at main `fd08950f` (`inferTraits` L227–319, portal L255, door L237, `nodeToHolo` L405–491, geometry L441–442)
- `26f91c9aa` (CLI file added, portal includes `gate`); `4a41396fc` (MCP file added, portal omits `gate`)
- Papers' frozen GLB-importer prereg (`PLAN-gltf-importers-prereg.md`, not in this repo) sha256 `452b00a19cbc72c9d78e5386f77d189506bfa7df16a2ae7293be29b61bc05693` §3.1 L121–139, §3.2 L145–146
- Idea inbox `IDEAS.md` (not in this repo) 2026-11-23 Move 3; 2026-11-30 carry-forward
- Repo `idea-seeds/INDEX.md` at `fd08950f`: no row for these two files. Work idea-seeds INDEX not readable (Work disconnected).
