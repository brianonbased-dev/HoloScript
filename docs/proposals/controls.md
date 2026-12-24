# Proposal: controls

Status: asked for by Joseph on 2026-12-24 ("the language should provide different control display
options", then "Add controls") and built on a draft branch. He has not yet read the exact words
below. Not cleared by a reviewer who is not Claude. The language spec's
[no-break policy](../spec/holoscript-spec-v0.1.md#no-break-policy) asks for this page.

## What changes

One new block in a scene. It says what visitors may do besides walk, and how that is shown to them:

```holo
controls {
  moves: ["jump", "crouch", "prone", "fly"]
  show: "both"
  until: "used"
  jump: { geometry: "star" color: "#ffd166" }
}
```

## Why

- A person tried the beach and its door. They got there and back, but the controls were not clear.
- Until now the window had one way to show controls, a strip of words, and one way to move, walking.
- Measured the same day: `controls { }` was read without an error and then dropped.

## Rules

- **`moves`** is any of `jump`, `crouch`, `prone` and `fly`. Walking is always there. A jump is 1 metre,
  a stair is 0.35. Crouching needs 1.1 metres of room, lying down 0.5. Nobody can stand up where there
  is no room to. Flying goes up to 30 metres above the ground and does not go through things.
- **`show`** is `words`, `shapes`, `both` or `none`. Shapes are drawn in front of the eyes, not on the
  page around the window. For a finger they are the buttons; for a keyboard they show the key.
- **`until`** is `always`, `used` (each goes once it has been done) or a number of seconds. For a
  finger, whatever has to be pressed stays and only its words go.
- **One line for each control** gives it another shape, colour, turn or size: `walk`, `jump`, `crouch`,
  `prone`, `fly`, `up`, `down`. The shapes are the language's own.
- **What is left out** stays as it is without the block: walking only, words, always.
- **A second world** without the block uses the first one's.
- **What cannot be followed is named**, and the rest still counts.

In Studio the same choices are buttons under the window while walking. They write this block.

## What existing files would break

None found. No `.holo` or `.hsplus` file in the repo has a `controls { }` block of its own. Fourteen
lines use `controls:` as a setting inside something else, and that is read as before.

## The test

`scene-control-words.test.ts` in core, `walkAndFall.test.ts` and `controls.test.ts` in r3f-renderer, and
`controls.test.ts` in studio-fresh. Each rule was broken on purpose, 33 ways, to see a test fail.

## What Remains After This Plan

- Headsets: the shapes are real shapes in the scene, but nothing has been tried in one.
- Running, swimming, climbing, sitting and gliding. The language has words for them; the window does not do them.
- The visitor sees no body of their own, so crouching and lying down only lower the view.
- Sizes and places of the shapes are fixed. Left-handed people cannot swap the sides.
- Studio's buttons do not choose the shape or colour of a control. The text does.
- A screen reader is not told about the shapes or the strip.
- Exports to other engines ignore the block.
