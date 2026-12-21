# Studio, started over (`@holoscript/studio-fresh`)

One job first: **describe it, see it, share it.** Joseph picked this start-over on
2026-12-20 (option A: a new small Studio inside the HoloScript repo, written in HoloScript).
Old Studio (`packages/studio`) is untouched and keeps running until this one passes the
Job 1 test.

## What is here

| File | What it is |
| --- | --- |
| `holo/build.holo` | The build screen, written in HoloScript. The only place the screen is authored. |
| `pages/index.tsx` | **Generated** from `holo/build.holo` by the Native2D compiler. Do not edit; run `pnpm run holo`. |
| `lib/useBuild.ts` | The screen's one piece of logic: send the words, show the answer, and on any failure show **no** scene. |
| `test/fence.test.ts` | The fence, part 1 (`pnpm test`): the package's only server route is `pages/api/build.ts`, and no code here may reach files, run programs, use git or GitHub clients, or import old Studio. It plants each kind of opening in a copy and checks it is caught. Adding a route means changing its list on purpose. |
| `test/old-studio-gate.test.ts` | The fence, part 2: reads every old Studio route file and sends an outside GitHub account through old Studio's own gate on each route that is not public by old Studio's declared rule. Every try must be refused as "not on the invite list"; no workspace route may be public. Two controls make sure the check can fail. Old Studio's code is only read, never changed. |
| `pages/api/build.ts` | The server side: asks the house AI chooser (`@holoscript/llm-provider`) for a scene. House AI only (HoloLlama / HoloServe): Anthropic or any other outside AI is refused before any call (Joseph's ruling, 2026-12-20). Plain-words answers only. Switched off in production until sign-in opens behind its fence. |

There are no hand-written screen files. The render-surface gate
(`scripts/holo-ci/check-render-surface-native.mjs`) checks this whole package by default.

## Run it

```bash
corepack pnpm --workspace-concurrency=1 --filter "@holoscript/cli..." run build   # once, for the compiler
corepack pnpm --filter @holoscript/studio-fresh dev                              # http://localhost:3200
```

With no AI configured, pressing Build says: "Studio can't build right now: no AI is connected.
Nothing was made." That is the intended answer, not a fault.

## Not done yet

- The 3D view. A successful build shows the scene text for now. The only viewer that takes
  HoloScript text (`packages/studio/src/embed/SceneViewer.tsx`) pulls in old Studio's VR editor,
  so reusing it needs a decision (see the start-over plan).
- Share (Job 1 steps 3 and 4), sign-in, and any front page beyond this screen.
- The rest of the fence before sign-in opens (Joseph's ruling, 2026-12-20): the new Studio's
  sign-in must use its own secret and cookie so old Studio refuses its sessions.
