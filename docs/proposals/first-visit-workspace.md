# Plan: the first visit opens in a workspace

Joseph's ruling, 2026-12-22: Studio works like VS Code, where a workspace is where your agents live.
Every new person starts in a ready-made workspace with nothing to set up. Scanning their real room is
an optional upgrade at any time, never a step that blocks. If a phone cannot scan well, a few photos
and the 2D-to-3D slicer fill in.

## The flow

1. **Arrive.** The starter workspace is already open, with things in it to try. No sign-in, no
   questions, no AI needed.
2. **Change it by talking.** The same boxes as always. On a server this is where sign-in is asked.
3. **Come back to it.** Your workspace is as you left it.
4. **Meet your agents.** They live in the workspace. The house AI is the first.
5. **Make it your room, if you like.** A "Use my real room" button sits quietly in the workspace. Scan
   if the phone can, photos if it cannot, and "not now" changes nothing.

## Built now, on the draft branch and switched off

Step 1. The page opens in a small room with a table, a ball and a lamp that lights when pressed. It
says it is a starter and that it is not saved. After a failed build the page still shows no scene, as
its rule says, with a button back to the starter.

There is no scan button. Nothing behind one works yet (below), and a button that does nothing, or
makes something up, would be worse than none.

## What already built works against the ruling

| What | Why it works against it | What to do |
| --- | --- | --- |
| **Old Studio's room scan makes the room up.** | From an uploaded video, only its size and fingerprint are sent, never the video. The page waits 1.2 seconds, says "Mesh captured", and shows random dots in a fixed box. Measured: two different videos and no video at all gave the same box and the same mix of floor, wall and middle dots. With the live camera, pictures do reach the server, but only a dot count and an outer size come out; the dots shown are still random. | Do not carry it over. Old Studio should stop saying "Mesh captured"; that needs its own yes. |
| **The room reader has no trained model.** | Its own guide says no trained model is in the repo. The iPhone room scan is code for an iPhone app, not something a web page can use. | Needs a real reader before any scan button. |
| **The 2D-to-3D slicer was not found by that name.** | In these three repos the nearest is the hologram maker. It gives one photo depth, like a relief picture, and does not join several photos into a room. Without its model it guesses depth from brightness. The other "slicer" here is for 3D printers. | Joseph to say if he means the hologram maker or something kept elsewhere. |
| **New Studio refuses files.** | A scene may not name pictures or models, on purpose, so a scanned room could not be shown. | Allow only the visitor's own scan, kept by Studio, never an address. |
| **Nothing is saved.** | Leaving the page loses the workspace. | Next step below. |
| **No agents live in new Studio.** | There is only the house AI behind the text boxes, so "workspace" is still just a scene. | After saving. |
| **Old Studio's workspace is a copy of a GitHub project.** | Its recommended quick start is GitHub, pick, deploy, live. | Do not carry it over. Bringing in a project can be an extra later. |
| **Sign-in wording.** | A first-time visitor who presses Change is told "Please sign in again." | Change to "Please sign in", with the sign-in work. |

## A home scan is private

A scan shows the inside of someone's home. Before any scan button: it stays on the person's own device
unless they choose otherwise, it can be deleted, it is never put in a share link without asking, and
the law clerk reads the wording first.

## Order

1. Keep the workspace between visits, in the visitor's own browser. Nothing goes to the server.
2. A place for agents in the workspace, starting with the house AI.
3. A real photo or scan reader, tested against rooms with known sizes before anyone sees a button.

## What remains after this plan

- Workspaces that follow a person from phone to computer. That needs storage on the server.
- More than one workspace, naming them, and choosing a different starter.
- Opening the workspace in a headset.
- Whether real first-time visitors understand the page. Nobody has been watched using it.
