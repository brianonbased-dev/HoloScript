# Studio, started over (`@holoscript/studio-fresh`)

**This package is the Studio.** It succeeds the legacy `@holoscript/studio` (archived at tag `archive/legacy-studio-2026-12`), which is kept in git history for the record and receives no further work.

One job first: **describe it, see it, share it.** Joseph picked this start-over on
2026-12-20 (option A: a new small Studio inside the HoloScript repo, written in HoloScript).
Old Studio (`packages/studio`) is untouched and keeps running until this one passes the
Job 1 test.

## What is here

| File | What it is |
| --- | --- |
| `holo/build.holo` | The build screen, written in HoloScript. The only place the screen is authored. |
| `pages/index.tsx` | **Generated** from `holo/build.holo` by the Native2D compiler. Do not edit; run `pnpm run holo`. |
| `lib/screenTokens.ts` | The screen rulebook: every gap, text size, corner and colour a screen may use. Screens name them (`var(--space-12)`) and never type a number or a colour. |
| `test/screen-rulebook.test.ts` | Checks that, and that whatever is pressed is tall enough (48 px under a finger, 44 under a mouse) and every edge and word stands out enough. Each check is also shown a planted fault. |
| `lib/keepWorkspace.ts` | The visitor's scene, kept between visits in their own browser. Nothing in it can send. |
| `lib/askMe.ts`, `test/ask-me.test.ts` | "Ask me before anything is taken away", a switch the visitor sets (Joseph's yes, 2027-01-01). Off until they say so. Going back to before a change that took something away offers it, the first time, until it is answered. On, a request to take something away is asked about before it is sent, and an AI's answer that takes away anything else is held back and named. A request that does something else as well ("make the cup red and take away the jug") is asked about once the answer is in, by the names of what goes. "Take away the big cup" does nothing else, and is asked about before. What goes is named with what it is a part of and the world it is in, and every world that goes is named. The worlds behind a door are looked at too. It only adds questions: what a scene asks for with `ask_first` is asked either way. One word is kept in their browser, and nothing about it is sent or put in the scene. It is for changes asked for in words: a new build, opening a scene, "Start over", going back and a yes to a helper's idea are not asked about again. "Start over" leaves the switch as it was. |
| `lib/helpers.ts` | Who works here: the visitor's named AI helpers, the ideas they left, and the last 20 changes with the scene from before each. Same browser, nowhere else; nothing in it can send. Also the card a visitor gives their AI. |
| `lib/whatChanged.ts` | What an idea adds, changes and removes, worked out from the two scenes and never from the helper's words. |
| `lib/useHelpers.ts` | The buttons and lists for the two above, on the build screen. |
| `test/helpers.test.ts` | Eight rules: nothing changes before yes; no changes nothing; back is exact; the list of differences hides nothing; an older idea is named as one; a broken idea is refused with its line; notes are plain text; a full browser never costs the scene. |
| `lib/useBuild.ts` | The screen's one piece of logic: send the words, show the answer, and on any failure show **no** scene. |
| `lib/useWalk.ts` | The switch between looking at the scene and walking in it. Changes nothing in the scene and sends nothing. |
| `lib/controls.ts`, `test/controls.test.ts` | The choices under the window while walking: what people can do, how the controls are shown, when their words go away. Each is written in the scene's own text, in its [Way](../../docs/proposals/ways.md) or its [`controls` block](../../docs/proposals/controls.md). The test holds text and data together. |
| `lib/beach.ts`, `test/beach.test.ts` | The beach to walk on and the forest behind its door, ready-made. The test keeps them whole: everything in them shows, the sand leads down into the water, the door leads there and back, and it opens with no request. |
| `test/worlds.test.ts` | Worlds and doors: which worlds a text holds, and what is said of a door that leads nowhere. |
| `test/fence.test.ts` | The fence, part 1 (`pnpm test`): the package's only server routes are Build, sign-in, the two share routes and the Google Drive route, and no code here may reach files, run programs, use git or GitHub clients, or import old Studio. Imports come from an exact list of entry points (nothing deep inside a package; next for its types only), from the house AI client only `resolveSovereignProvider` and types may be taken (its main entry also hands out a file reader and the outside-AI connections), and no import may pass through a folder the scan skips (test, node_modules, .next, holo or any name starting with a dot, at any depth). The TypeScript settings may not re-point imports (no paths, baseUrl or extends, no jsconfig.json): Next follows them, and a measured build swapped the house AI client for a hidden file that way. It reads each file as code (TypeScript parser): process only as process.env, no eval, Function, globalThis, module, require, Object, Proxy, arguments, with or the bundler's own names, no constructor, mainModule, require or process as a property in any spelling (after a dot, in brackets, by destructuring or as an object key), and every property name spelled out in the source. It plants each kind of opening in a copy, including 13 hidden-require forms, 13 destructuring forms, 12 more from a later sweep, 6 skipped-folder imports, 6 settings tricks and 12 house-AI-name and bundler-name forms, and checks it is caught. Adding a route means changing its list on purpose. |
| `test/old-studio-gate.test.ts` | The fence, part 2: reads every old Studio route file and sends an outside GitHub account through old Studio's own gate on each route that is not public by old Studio's declared rule. Every try must be refused as "not on the invite list"; no workspace route may be public. Two controls make sure the check can fail. Old Studio's code is only read, never changed. |
| `lib/session.ts` | The fence, part 3: the settings any future sign-in must use. Its own cookie name (`studio-fresh.session`) and its own secret (`STUDIO_FRESH_AUTH_SECRET`); refuses to start if the secret is missing, short, or the same as old Studio's. |
| `test/lock.test.ts`, `test/lock.live.test.ts`, `next.config.mjs` | The fence, part 4: the server lock (Joseph's ruling, 2026-12-21). `pnpm build` makes Studio one self-contained folder (`.next/standalone`), and `pnpm start` runs it with Node's permission model on: it may read that folder and nothing else, and may not write files, run programs, start worker threads or load native add-ons, whatever the code says. `pnpm test` checks the start command, build command and build settings are exactly the proven ones. `pnpm test:lock` (a few minutes, two builds) proves it live: Studio serves its pages, sign-in and Build under the lock; a copy with a planted read of old Studio's files, a planted program run and a planted write reaches all three without the lock and is refused all three with it; and the locked folder, as built, holds nothing from old Studio and no link pointing out of it. That is checked at build time only: a link planted in the folder after the build is read straight through by the locked server, so the lock holds only while nobody else can write to that folder. Not covered: network access, settings from the environment, and `pnpm dev` (a creator's own computer, unlocked by design). |
| `test/session-separation.test.ts` | Proves old Studio refuses a session signed with the new Studio's settings, even for the founder, under any cookie name. A control shows the same session signed with old Studio's secret gets in. |
| `pages/api/build.ts` | The server side: asks the house AI chooser (`@holoscript/llm-provider`) for a scene. House AI only (HoloLlama / HoloServe): Anthropic or any other outside AI is refused before any call (Joseph's ruling, 2026-12-20). Plain-words answers only. In production it is switched off while sign-in is off, and once sign-in is on it asks for the new Studio's own session (old Studio's cookies and secret are refused). On your own computer (development) it needs no sign-in, so running Studio yourself stays free. |
| `holo/signin.holo` | The sign-in screen, written in HoloScript, generated to `pages/signin.tsx`. One "Sign in with GitHub" button, shown only when sign-in is on, and a plain note of what Studio keeps. |
| `lib/auth.ts` | GitHub sign-in settings. Off unless `STUDIO_FRESH_SIGNIN=on` and the new Studio's own GitHub app keys and secret are set. Asks GitHub for the public profile only (empty scope, no email lookup) and keeps only the username and account number, for 7 days, in the new Studio's own cookies. |
| `lib/useSignIn.ts` | The sign-in screen's logic: asks the server whether sign-in is on, and starts the GitHub sign-in when the button is pressed. |
| `pages/api/auth/[...nextauth].ts` | The sign-in route. Answers "Sign-in is switched off on this server." (404) on every sign-in path while sign-in is off. |
| `test/signin.test.ts` | Six rules for sign-in: off unless switched on; public profile only; keep only username and account number; new Studio's own cookies; Build refuses old Studio's cookies and secret in production; the privacy note on the screen matches what the code keeps. |
| `holo/share.holo` | The share page, written in HoloScript, generated to `pages/s.tsx`. Shows one scene, look-only, with no sign-in. Search engines are told not to list it, by a tag in the page (`lib/NoIndex.ts`) and by the server's answer (`next.config.mjs`). |
| `lib/useShared.ts` | The share page's logic: asks `/api/shared` for the scene and shows it. A link is `/s#<code>`: browsers never send the part after `#`, and the page sends the code in the request's body, so it is in no web address, no Referer and no visit log, and the first answer is a page with no scene in it. A second link opened in the same tab is noticed and replaces the first. Says "Scene not found" only when that is true, and something else when the server is broken or unreachable. With no share database set up, every link says not found. |
| `lib/shareStore.ts` | Where shared scenes are kept: a small Postgres database of the new Studio's own (Joseph's ruling A, 2026-12-22). Off unless `STUDIO_FRESH_SHARE=on` and `STUDIO_FRESH_SHARE_DATABASE_URL` names a database that is not old Studio's, and `STUDIO_FRESH_SHARE_BACKUP_DAYS` gives how many days that database's real backups are kept (the screens tell people that number). A link record keeps the link's secret code hashed, which scene it points to, the time and the sharer's GitHub account number. The scene's text is a copy in a table of its own, because Studio saves scenes nowhere else; it is locked with a key made from the link's code, so a leaked backup holds no working links and no readable scenes, and the house can open a shared scene only with its link (Joseph's ruling A, 2026-12-22). Not covered: the server sees a scene while it is being shared or opened, and a link's code still shows in the visitor's own address bar and history. Delete removes the link and its scene. At most 200 links a person. |
| `pages/api/share.ts`, `lib/visitor.ts` | A signed-in creator's own links: make, list, delete. On your own computer no sign-in is needed. |
| `pages/api/shared.ts` | The public read of one shared scene. Sends the scene data only, read again with `readScene` each time. |
| `lib/useShare.ts` | The Share button and "Your shared links" on the build screen. Hidden while sharing is off. Share asks first. A new link's address shows once, because only its hash is kept; the list has dates and Delete. Delete takes two presses. The wording about deleting is in `lib/shareNote.ts`. |
| `test/share-route.test.ts`, `test/share-store.live.test.ts` | Sharing's server rules (`pnpm test`), and the store on a real database (`pnpm test:share`, which needs `STUDIO_FRESH_TEST_DATABASE_URL` naming an empty throwaway Postgres database and fails without it). |
| `test/share.test.ts` | What the share page says for each kind of answer, that a crafted link sends nothing, and that the page has nothing to edit. |
| `lib/gatherParts.ts`, `test/open.test.ts` | Opening a scene the visitor already has, written by them or by their own AI agent, by pasting it in. Studio can be used with no house AI (Joseph's ruling, 2026-12-22): people come in through their own agent, in a window like this page, and no API is plugged in. It goes to the same Build route (`open`), behind the same sign-in, with the same refusals, and no AI is asked. Files and web addresses in it are never sent to the browser: the rest of the scene shows, a wire box stands where a model or picture goes, and the page names each (`withoutFiles` in `lib/sceneFromCode.ts`; Joseph's pick, 2026-12-23). Sharing and Google Drive still refuse such a scene, and so does an AI answer that brings files into one that had none. When it cannot be read, the page names the line; what was on screen stays. Text of the files its parts come from may follow it: the templates and materials it imports by name are put into the scene, and nothing else of those files. A name that is missing, or means two things, is named on the page, not guessed. |
| `lib/whatStudioShows.ts`, `test/what-studio-shows.test.ts` | The one list of what the 3D window can draw. The page uses it to name what a scene asks for that will not show ("Your scene is ready. Studio can't show this yet: rain; reacting to a click."), and the house AI is sent the same list before it writes. A word is named unless the list says it is drawn, so misspelled words and words the parser leaves out are named too. The test freezes the 33 asks measured on 2026-12-22 (10 right that day; 26 right and 7 named now; the click written as `on_click { color: ... }` is still named, because the reaction needs `this.color = ...`) and holds the list to the renderer's own shapes, movements, lights and skies: teach the renderer a shape and this goes red until the list says so. Not covered: whether the real house AI follows the list or says what it left out; stone and marble replace a colour the scene gives them. |
| `HOUSE-BUILD-LIST.md` | Everything the window cannot show yet, in the order suggested for building it. The test keeps it the same as the list above, so nothing Studio apologises for is missing from the queue. It does not reach the house board by itself: the coordinator copies rows there. |
| `lib/drive.ts`, `pages/api/drive.ts` | Sharing from the creator's own Google Drive (Joseph's ruling C, 2026-12-22), the server's half. Off unless `STUDIO_FRESH_DRIVE=on` and the house's own Google app is set (`STUDIO_FRESH_GOOGLE_CLIENT_ID`, `STUDIO_FRESH_GOOGLE_API_KEY`). It only opens links: it reads one file that anyone with the link may read, from Google's Drive address and no other. The house keeps no copy, no record of the link, no account number and no permission to anyone's Drive. The file's id sits after a `#` in the link, so it is in no address the server or its host's visit log sees. |
| `lib/useDrive.ts` | The creator's half, on the build screen: asks Google for one permission (`drive.file`, only the files Studio itself makes), saves the scene as a plain readable file in the creator's Drive, lets anyone with the link read it, lists those files and deletes them for good. The permission lasts about an hour, stays in the open page and is never sent to Studio's server. |
| `holo/drive-scene.holo`, `lib/useDriveScene.ts` | The page a Drive link opens (`/d#<file id>`), look-only, no sign-in. It asks Studio's server, never Google. |
| `holo/drive-connected.holo`, `lib/useDriveConnected.ts` | The small page Google sends the creator back to (`/drive`). It hands the answer to the Studio page that asked and closes. |
| `test/drive.test.ts` | The rules for all of the above, with a stand-in for Google. |

There are no hand-written screen files. The render-surface gate
(`scripts/holo-ci/check-render-surface-native.mjs`) checks this whole package by default.

The first visit opens in a ready-made starter workspace (`lib/starterWorkspace.ts`), with no sign-in and
no AI. It says it is a starter. What the visitor makes is kept in their own browser and nowhere else
(`lib/keepWorkspace.ts`), and is there when they come back; "Start over" asks, then removes it. The plan,
and what works against it, is in
[first-visit-workspace.md](../../docs/proposals/first-visit-workspace.md).

### Helpers

A visitor's own AI agents work here by opening this page in the visitor's browser. There is no key, no
address to connect to and no outside AI in Studio (Joseph's rulings, 2026-12-22). Adding a helper gives it
a name and shows a card to hand to the AI. A helper leaves an idea: the whole changed scene and one line on
why. It goes through `/api/build` like any pasted scene, is drawn beside the scene as it is, and goes in
only when the visitor says yes, and only if the scene from before it could be kept.

This is a house rule and not a lock, and the page says so: Studio cannot tell who presses a button.

What remains after this step: helpers cannot work while the visitor's browser is closed, or talk except by
notes; nothing follows the visitor to another device; a yes puts in the idea's whole scene and does not
mix it with later changes; helpers do not stand in the room; there is no real lock on who may say yes; the
house AI is not in the list; two people cannot share one workspace; one AI family has tried it.

## Run it

```bash
corepack pnpm --workspace-concurrency=1 --filter "@holoscript/cli..." run build   # once, for the compiler
corepack pnpm --workspace-concurrency=1 --filter "@holoscript/r3f-renderer..." run build   # once, for the 3D window
corepack pnpm --filter @holoscript/studio-fresh dev                              # http://localhost:3200
```

### On your own computer, with sharing on, free

```bash
corepack pnpm --filter @holoscript/studio-fresh run home        # this computer only: http://localhost:3200
corepack pnpm --filter @holoscript/studio-fresh run home:wifi   # phones on the same wifi too: open the "Network" address it prints
```

One command starts Studio and a small Postgres database (PGlite) that lives in the folder `.home`
here and answers this computer only. The first run downloads it, at an exact version. Settings are
in `home.env`. Set `HOLOLLAMA_URL` first if the house AI is not at its usual address. Stop with
Ctrl+C; shared scenes are still there next time, and links open only while it is running. Do not
copy a `localhost` link to a phone: open Studio at the Network address and share from there. With
`home:wifi` there is no sign-in, so anyone on the same wifi can build, share and delete. Use it at
home, not on public wifi.

On a server, build and start it locked (Node 22 or later; set `PORT`, default 3000):

```bash
corepack pnpm --filter @holoscript/studio-fresh build
PORT=3200 corepack pnpm --filter @holoscript/studio-fresh start
```

Anything the server must read at run time has to sit inside `.next/standalone`. A setting that
points at a file elsewhere (for example `HOLOSERVE_PARITY_REGISTRY`) is refused by the lock.

With no AI configured, pressing Build says: "Studio can't build right now: no AI is connected.
Nothing was made." That is the intended answer, not a fault.

## After a database backup is restored

After any backup restore, deleted links are re-deleted before sharing re-opens. Keep
`STUDIO_FRESH_SHARE` off until that is done. Studio keeps no list of deleted links, so when it is
not known which ones were deleted after the backup was made, delete every restored link.

## Looking around by hand

Every scene in the window can be turned: drag, or the arrow keys. Come closer with a pinch, or `+` and
`-`; `0` starts again. The page keeps its own scrolling, so one finger up or down and the mouse wheel
still move the page; two fingers tilt the view on a phone, and so does a sideways drag once begun. A
drag is not a click. A scene can set limits in its `camera` block (`min_distance_m`, `max_distance_m`,
`min_pitch_deg`, `max_pitch_deg`, `min_yaw_deg`, `max_yaw_deg`). It moves the camera for that visitor
only and changes nothing in the scene. The code is r3f-renderer's `utils/lookAround.ts`.

## Walking in it, and things that fall

"Walk around in it" puts the visitor in the scene, eyes 1.6 metres up, on every page that shows one scene.
What they can do there is the scene's [Way](../../docs/proposals/ways.md): walk, run and jump unless it says
otherwise. "Stop walking" or Escape gives the view from outside back. While it is on, the window is bigger
and takes the finger, so the page scrolls only from outside it.

The window makes every control itself, from the Way: a stick and buttons for a finger, keycaps for keys,
its own marks for a gamepad, one hint at a time, a help list and what a screen reader says. Do not write
instructions on a page. The words are r3f-renderer's `utils/controls.ts`, the places `utils/controlShapes.ts`,
the keys `utils/bindings.ts`, and `utils/controlsOverlay.ts` puts them on the page as ordinary buttons.
Whatever a Way asks for that the window cannot do is named under it. What remains is in the two proposals.

Everything drawn is solid without being told, except writing. `physics: false` or `@collidable(false)` on a
thing lets people and falling things through it: water, say. A step up to 35 cm is climbed; at the edge of
the ground they stop. `@physics` on a shape makes it fall when the scene opens; `mass`, `friction` and
`restitution` count, and walking into it pushes it along. Where things end up is not kept: a scene opens
the way it is written. The page says so when a scene asks for more than this.

"Open a beach to walk on" opens a ready-made world (`lib/beach.ts`) as the visitor's own scene, with no
sign-in and no request. The walk switch is `lib/useWalk.ts`; the rest is r3f-renderer's `utils/walker.ts`,
`utils/walkAround.ts`, `utils/falling.ts` (on the house physics, `@holoscript/engine/physics`) and
`utils/sceneBodies.ts`.

### Doors to other worlds

A text can hold more than one world. Each is a `composition` of its own, one after the other, and a
`portal` in one leads to another by its name:

```
portal "ToForest" { position: [2, 1.2, -2.5] destination: "Forest" label: "To the forest" }
```

It is drawn as a doorway 2.4 high with its `position` in the middle, so 1.2 up stands it on the ground.
Walk through and you come out in front of the door that leads back (on its +z side), or, when none does,
where that world is looked at from. The world left behind stays as it was left, clicks and rolled balls
included, until the page is reloaded or another scene is opened; then each is as it is written. Up to 20
worlds are read (`readWorlds` in `lib/sceneFromCode.ts`). A door to a world that is not in the text, and a
composition no door leads to, are named on the page. The doorway is core's `SceneDoors.ts`; going through
it is r3f-renderer's `utils/doors.ts` and `HoloSceneIRRenderer.ts`.

What remains of doors: they work only while walking, not from the view outside; every world is in the one
text, so a door cannot yet lead to somebody else's; a door cannot be locked, or opened by a click; what
was moved is not kept for the next visit; you cannot see the other world through the doorway.

What remains: only balls roll, so a box lands and slides but never tips over; a shape with a hole in it
counts as filled in for things that fall on it, though not for people; no sitting or
picking up; nobody else is there; no headset. What people can do and be is in
`docs/proposals/ways.md`.

## Not done yet

- Found by an outside agent using the page (2026-12-23), still open: a scene over 20,000 characters
  can be opened but not sent to the AI to change (the house AI's own answers stop near 8,000); an
  agent that reads the page as an outline sees the scene on one line, so a `//` note in it hides the
  rest when pasted back (the starter uses `/* */` for that reason); a camera distance set for an
  upright phone looks small in a wide window until the visitor comes closer.
- The 2D screen compiler does not escape quote marks in a `placeholder`; the page's own avoids them.
- Reactions beyond clicking and pointing, and beyond changing how things look and move
  (`docs/proposals/when-this-then-that.md`). The full list of what Studio cannot show is in
  `HOUSE-BUILD-LIST.md`.
- Opening Google Drive sharing. It is built, switched off, and has never spoken to the real Google.
  It needs a Google app that is Joseph's to create (web client with `<address>/drive` as its
  redirect address, an API key limited to the Drive API, the `drive.file` permission only), one
  try with a real Google account, a law-clerk read of its wording, and Joseph's yes. The house
  cannot take down a scene that sits in someone's Drive; it can only switch the whole feature off.
- Opening Share. It is built and switched off. Turning it on needs its own database (which costs
  money), the real number of days its backups are kept, sign-in, a law-clerk read of the public wording and of what database backups keep
  after a delete, and Joseph's yes.
- Any front page beyond these screens.
- Opening sign-in. The sign-in screen is built and switched off. Turning it on for everyone
  is a new public act: it waits for Joseph's yes at that moment, the house's own GitHub
  sign-in app, and a law-clerk read of the "What Studio keeps" note.
- Signing out, and a first-time welcome. Not built.
