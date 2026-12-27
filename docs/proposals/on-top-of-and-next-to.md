# Proposal: on top of, and next to

Status: approved by Joseph 2026-12-22 (both words) and built. Not yet cleared by a reviewer who is not
Claude. See "What came out differently" below. The language spec's
[no-break policy](../spec/holoscript-spec-v0.1.md#no-break-policy) asks for this page first.

## What changes

Two new settings on an object. Each names another object in the same scene:

```holo
object "Table" { geometry: "box"  position: [2, 0.5, 0]  scale: [2, 1, 1] }

object "Lamp"  { geometry: "sphere"  on_top_of: "Table" }
object "Chair" { geometry: "box"  next_to: "Table" }
object "Dog"   { geometry: "capsule"  next_to: ["Table", "left"] }
```

The scene reader works out the place from the real sizes of the two things. Nobody does sums.

## Why

- Today a place can only be given in numbers. To put a lamp on a table, the AI must add the table's
  middle, half its height and half the lamp's height, and get it right for every thing.
- Measured on 2026-12-22: `on_top_of: "Table"`, `next_to: "Table"` and the same words written as an
  ability are all read without an error. The lamp then sits in the middle of the scene, half under
  the floor. Studio says "can't show this yet".
- If the table is later made taller, a lamp placed by numbers ends up inside it.
- HoloScript already has `@spatial_adjacent`. It checks how far apart two things are. It does not
  put them anywhere, so it is not the same word and stays as it is.

## Rules

- **`on_top_of`** stands the thing on the other's top, in the middle. If it also has a `position`, its
  left/right and forward/back numbers are kept, and only the height is worked out. That is how two
  cups share a table.
- **`next_to`** stands the thing beside the other, on the same ground, with a small gap (0.1). The
  side is right unless it says `left`, `right`, `front` or `behind`, as seen by the viewer facing the
  scene. The place is worked out whole, so a `position` beside it is not used, and Studio says so.
- **Both together** work: `on_top_of: "Table"` with `next_to: "Plate"` is a cup on the table by the
  plate.
- **Chains** work: a book on a box on a table, in whatever order they are written.
- **Size means the outside box** of the thing after its scale and turn. On a ball or a cone, things
  stand at the height of its highest point.
- **When it cannot be done, nothing is guessed.** No such name, two things with that name, two
  things each on top of the other, or a thing with no known size (writing, for one): the thing stays
  where its numbers put it, and Studio names it.
- **Placed once.** If the table is then moved by a click or a movement, the lamp does not follow.

## What existing files would break

None should. Both words are already accepted as settings, so nothing new is asked of the reader.
None of the 1,973 `.holo` files in the repo uses either word. The worked-out place would be used by
the 3D window first; exports to other engines keep getting what they get now until each is tested.

## The test

Written and frozen before the code:

1. **Nothing else moves.** All 1,973 files give the same scene before and after.
2. **Asks in a real browser**, computer and phone size: lamp on a table, taller table, two cups on
   one table, all four sides, a turned table, a three-high stack, a cup by a plate. Each is checked by
   measuring: the two things touch, or have the gap, and do not cut into each other.
3. **Refusals:** each "cannot be done" case above must be named on the page.
4. **Faults planted** in each part must turn a test red.

The reader is shared code, so a reviewer who is not Claude must clear it.

## What came out differently

- **Off the edge is refused.** `on_top_of` with a `position` that is not over the other thing would
  leave it hanging in the air, so it is not done, and Studio names it. The same goes for "on the table,
  next to the plate" when the plate reaches the edge.
- **Parts go along.** Things written inside an object move with it, unless they have a place of their own.
- **A whole group** can be stood on or beside. A light, a group or writing cannot itself be placed this
  way; Studio names the words there.
- **Limits, because a scene can come from a stranger:** written top first, a stack is followed 200 deep
  (bottom first, any height); and one scene gets 200,000 measurements. Past either, the thing stays and
  is named.
- **It is worked out in the compiler**, so whatever draws its tree gets the place. Only new Studio's
  window was looked at; old Studio and compiled pages were not.

## What remains after this plan

- "Inside", "under", "around", "in a row", "against the wall", and "a little to the left".
- Things that follow what they stand on when it moves.
- Things falling off, or knowing that a table is full.
- Exports to other engines and `.hsplus` files. Old Studio, which was not tried.
- Whether the real house AI uses the words well. It has not been tried.
