# Proposal: controls

Status: asked for by Joseph on 2026-12-24 ("the language should provide different control display
options", then "Add controls") and built on a draft branch. The same day he approved
[Ways](ways.md), and what people can do moved there; this block kept how it is shown. He has not yet
read the exact words below. Not cleared by a reviewer who is not Claude. The language spec's
[no-break policy](../spec/holoscript-spec-v0.1.md#no-break-policy) asks for this page.

## What changes

One new block in a scene. It says how what people can do is shown to them:

```holo
controls {
  show: "shapes"
  until: "used"
  jump: { geometry: "star" color: "#ffd166" }
}
```

## Why

- A person tried the beach and its door. They got there and back, but the controls were not clear.
- Joseph asked for more than basic text, for shapes, and for words that go away after use.

## Rules

- **`show`** is `icons` or `shapes`. Shapes are real shapes in the scene, each behind the button it belongs to.
  There is no way to show nothing: whoever comes for the first time has to see what they can do.
- **`until`** is when the words go: `always`, `used` (each once it has been done) or a number of seconds.
  For a finger the button stays. A keycap goes whole. Help brings everything back.
- **One line for each control** gives it another shape, colour, turn or size: `walk`, `run`, `jump`, `crouch`,
  `prone`, `stand`, `fly`, `interact`, `up`, `down`. The shapes are the language's own.
- **What is left out** stays as it is without the block: icons, and words that go once used.
- **A second world** without the block uses the first one's.
- **What cannot be followed is named**, and the rest still counts.

In Studio the same choices are buttons under the window while walking. They write this block, and the
`@moves` of the Way people start in.

## What existing files would break

None found. No `.holo` or `.hsplus` file in the repo has a `controls { }` block of its own. Fourteen
lines use `controls:` as a setting inside something else, and that is read as before. A block with
`moves` in it, as this page first had, is read, and `moves` is named as not followed.

## The test

`scene-control-words.test.ts` in core, `ways.test.ts` and `controls.test.ts` in r3f-renderer, and
`controls.test.ts` in studio-fresh.

## What Remains After This Plan

- Headsets: the shapes are real shapes in the scene, but nothing has been tried in one.
- Sizes and sides cannot be changed yet, so left-handed people cannot swap them.
- Studio's buttons do not choose the shape or colour of a control. The text does.
- The controls are in English only.
- Exports to other engines ignore the block.
