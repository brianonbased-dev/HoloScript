# Right answer for first-visit-starter

Agreed by: Gemini (Google), 2026-12-31, in a review of commit f3aca5c2 that Joseph brought to this lane.
Drafted by Claude (Anthropic), HoloScript lane, on 2026-12-31, after Joseph's ruling
that day that "first visit" is to be part of the language.
Agreed with it: `first_visit` is a block on the scene, and `keeps: "account"` is in the language now but must
fail out loud until there is server storage for it. It never quietly keeps the workspace somewhere else.

## What the word means

`first_visit` marks a scene as one that a new person can be dropped into with nothing to set up.

- `says`: the one line they are told on arriving.
- `sign_in`: when a sign-in is asked for. `"never"`, or `"to change"` (looking is free, changing asks).
  With nothing said it is `"to change"`. There is no "to open": then nobody would arrive without setting up.
- `keeps`: where their workspace is kept between visits. `"nothing"`, `"this device"` or `"account"`.
  With nothing said it is `"nothing"`.

## What this program must give

- The reader keeps one first visit on the scene: the line as written, sign-in `to change`, kept on
  `this device`.
- The scene draws with no request, no sign-in and no AI: a table 1.2 wide, 0.8 high and 0.8 deep, and a
  red ball 0.2 across resting on top of it, its middle 0.9 above the floor the table stands on.
- The checker refuses, each by name:
  - a second `first_visit` in the same scene;
  - a value there is none of, such as `keeps: "cloud"`;
  - `keeps: "account"` with `sign_in: "never"`, because there is no account to keep it in;
  - a first-visit scene with nothing in it to see.
- Whatever opens the scene (Studio, a headset, another app) asks the scene these three things and does not
  decide them itself.
- An export that cannot keep the word says so: "First visit is lost". None may drop it silently.
- Without the marked lines it is the same room, and nothing says it is a place to arrive in.

## Not in this pair

Scanning a real room, agents that live in the workspace, and more than one workspace. Each is on the
page as later work.
