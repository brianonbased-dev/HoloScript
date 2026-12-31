# Proposal: repeat

Status: a private trial by Claude (Anthropic), 2026-12-24. Not pushed, not approved, not reviewed by anyone who is not Claude.
The language spec's [no-break policy](../spec/holoscript-spec-v0.1.md#no-break-policy) asks for this page first.
It is row 20 of Studio's house build list, "repeating things by rule".

## What changes

One new block. Say a thing once, how many there are, and how each next one differs:

```holo
repeat 15 {
  turn: 30              // each one 30 degrees further round the middle
  move: [0, 0.2064, 0]  // and this much further along, in the scene's own measure
  object "Tread" { ... }
}
```

`turn` alone makes a ring, `move` alone a row, both together a spiral, and one repeat inside another a grid.

## Why

- Today `for i in 4 { ... }` is read without an error at the top of a scene, but the 4 is lost and one copy is drawn. Inside an object the
  word becomes a setting and one copy is drawn. Studio does name it.
- Scene values cannot hold sums, so a loop alone would not help: `position: [0, i * 0.2, 0]` is refused.
- The same staircase typed out takes 19,279 characters. With `repeat` it takes 1,892.

## Why not `for` with sums

It would need sums in every value, and every exporter would have to work them out. `on_top_of` was built so that nobody does sums; this
follows it. CAD programs do the same: Onshape's circular pattern asks for a count, the first one included, and the angle between them.
`for` stays free for lists, if they are wanted later.

## Rules

- It means exactly what typing every copy out would mean. The reader puts ordinary objects where the block stands, so Studio and the
  exporters need to know nothing about it.
- The first copy is where the text puts it. "The middle" is the middle of whatever the block is written in.
- Each copy's name ends in its number: "Tread 1", "Tread 2". In a repeat inside a repeat, the inner number comes first.
- `on_top_of` and `next_to` inside the block follow their own copy.
- A part of a template that is changed inside the block keeps its name, so it is changed in every copy: the "Trunk" of "Cow 2" is "Trunk".
  What is added gets the number. When the template is in another file, the reader cannot tell, and all get the number.
- It holds objects and more repeats. Anything else is a mistake, named with its line.
- A whole number from 1 to 1,000, and at most 5,000 things made by repeats in one text, because a text can come from a stranger.
- A place or a turn that only the thing's template says is a mistake, named with its line: the thing says its own.
- Things placed on top of, or next to, something that is not repeated would all stand in one place, so that is a mistake too.
- It works in a template: a stair is said once, and used wherever one is wanted.
- `repeat` is only this word in front of a number and a bracket. As a setting's name it stays as it was.

## What existing files would break

None found. All 1,977 `.holo` files in the repo read the same before and after. (One carries the clock in a name the reader makes up, so it
never reads the same twice, with or without this.)

## What it cannot do yet

- **Lights** cannot be repeated.
- **Copies that differ** in more than place and turn, such as each a little longer.
- An exporter that reads `on_top_of` gets it as it does today, which is not at all.

## Before it could be merged

The `.hsplus` reader, the
grammar list the house AI is held to, a line in Studio's guide for the house AI, and a reviewer who is not Claude.
