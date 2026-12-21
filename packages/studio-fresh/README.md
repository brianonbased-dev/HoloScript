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
| `test/fence.test.ts` | The fence, part 1 (`pnpm test`): the package's only server route is `pages/api/build.ts`, and no code here may reach files, run programs, use git or GitHub clients, or import old Studio. It reads each file as code (TypeScript parser): process only as process.env, no eval, Function, globalThis, module or require, no constructor or mainModule, and every property spelled out in the source. It plants each kind of opening in a copy, including 13 hidden-require forms, and checks it is caught. Adding a route means changing its list on purpose. |
| `test/old-studio-gate.test.ts` | The fence, part 2: reads every old Studio route file and sends an outside GitHub account through old Studio's own gate on each route that is not public by old Studio's declared rule. Every try must be refused as "not on the invite list"; no workspace route may be public. Two controls make sure the check can fail. Old Studio's code is only read, never changed. |
| `lib/session.ts` | The fence, part 3: the settings any future sign-in must use. Its own cookie name (`studio-fresh.session`) and its own secret (`STUDIO_FRESH_AUTH_SECRET`); refuses to start if the secret is missing, short, or the same as old Studio's. Sign-in itself is not built yet. |
| `test/session-separation.test.ts` | Proves old Studio refuses a session signed with the new Studio's settings, even for the founder, under any cookie name. A control shows the same session signed with old Studio's secret gets in. |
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
- GitHub sign-in itself. The fence's three parts are in place (tests above). Opening sign-in
  to everyone is a new public act and waits for Joseph's yes at that moment.
