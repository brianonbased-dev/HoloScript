# Ways: how a world says who you can be in it

Status: approved by Joseph on 24 December 2026, phases 0, 1 and 2 of "HoloScript controls design". They are built on a draft branch; nobody has yet tried phases 1 and 2 with their own hands. Not cleared by a reviewer who is not Claude.

A **Way** is one designed way of being in a world: which body you take over, how you see, and what you can do. A world lists its own. The window draws every control, hint and the help from that list, so none is written by hand.

```holo
composition "Joe's Bread" {
  object "Joe"        { @character_controller {} }
  object "StarterJar" { @viewable { inside: [0, 0.12, 0] } }

  way "Baker" {
    icon: "chef"
    @body  { of: "Joe" }
    @view  { kind: "first_person", also: ["third_person"] }
    @moves { walk, run, crouch, interact, knead: { label: "Knead", icon: "hands" } }
  }
  way "Starter jar" {
    icon: "jar"
    @body { of: "StarterJar", control: "ride" }
    @view { kind: "inside" }
  }
  way "Look over it" {
    icon: "over"
    locked_until: "reach:StarterJar"
    @view { kind: "overview", also: ["free"] }
  }
  start_way: "Baker"
}
```

- `@body { of, of_any, control }`: `of` names a thing; without it, it is the visitor's own body. `control` is `"drive"` (default) or `"ride"`, which only sees from it.
- `@view { kind, also }`: `first_person`, `third_person`, `overview`, `inside`, `free`.
- `@moves { ... }`: `walk run jump crouch prone fly swim interact`, or the world's own, which must give a label and an icon.
- `locked_until`: `"reach:Thing"` (get to it), `"use:Thing"` (click it) or `"move:jump"` (do that move). Until then the Way is shown, greyed, with why. Without it a Way is open from the start.
- The scene never says which key or button does a move. That belongs to the person playing.

The words live in one list, `packages/core/src/traits/ways/ViewsAndMoves.ts`.

## What is refused (`HS1012`)

A move with no label or icon; the same move twice; a view that is not one; a first or third person view with no body; a ride into a thing with no `@viewable` point; a body that is not in the scene; two Ways of one name; a `start_way` that is not there; a start Way that is locked; a lock that can never open (no such thing, a thing that cannot be used, a move no open Way has). Each error says what is wrong and what to write.

## What the window makes of it (phase 1)

- People arrive in the start Way. A world without one is `Walk around`: walk, run, jump.
- **Phone:** the left thumb walks on a stick that is wherever it lands, and pushed right out it runs. Dragging elsewhere looks. The other moves are buttons on the right, 96 px for the main one and 72 for the rest.
- **Keys:** W A S D or the arrows, Shift, Space, C, F, E, H for help, Esc to stop. One click and the mouse looks. Arrows turn, so the mouse is never needed.
- **Gamepad:** works when plugged in, with its own marks on the buttons.
- One hint at a time: walking, looking, then each other move when it is of use. Help lists everything.
- Keys belong to the player (`r3f-renderer/src/utils/bindings.ts`): kept on their device, and named as they are now in every hint, keycap and the help. `key: "k"` on a world's own move is a wish.
- What of a Way the window cannot do, Studio names on the page.

## Several Ways (phase 2)

- **The Ways square**, top left, is there when a world has more than one Way, and has the world's Ways and no other. Up to four are in a ring round it; with more, `More` opens the list.
- **One press steps into a Way.** For a thing or a spot of one's own choosing: drag the Way there, or press `Pick a place`, the Way, and the place. Both end the same. Only what the Way fits lights up. A finger resting on a thing shows the Ways that fit it.
- **Back** is beside the square whenever people are anybody else: one press, Backspace, Esc or a gamepad's right shoulder button, and they are themselves where they stood.
- **Views.** The view goes over in 0.4 s, or at once for people who asked their device for less motion. From behind, no wall comes between. `overview` looks from as near as shows every thing; `free` flies anywhere. A button, V, or a gamepad's left shoulder button goes to the next view of the Way.
- **Steering a thing** walks it at its own size. It stays where it is left until the scene is opened again. **Riding** one sees from it, wherever it falls or rolls.
- The visitor has a plain figure, seen by themselves from behind or from another body.
- A Way asking for what the window cannot do is greyed with why, and named on Studio's page.
- A world behind a door has its own Ways, or else those of the first world that need no thing in it.
- Keys: Q opens the square, numbers pick. Gamepad: the top face button opens it.

The parts, in `r3f-renderer/src/utils`: `being.ts` (who they are, and what they see from), `waysMenu.ts` (the square), `lighting.ts` (what lights up), `figure.ts`.

## Cleaned up on the way

- `@locomotion`'s movement styles now come from `LOCOMOTION_MODES`; `pnpm gen:trait-schemas` writes them. `vr_glide`, which nothing ever ran, is gone; the word is `glide`.
- `@input_mapper` is read as `@input_map`, with a warning (`HS1013`).
- `@character_controller` says what it could already do: crouch and sprint.

## What Remains After This Plan

- Nobody has walked it cold: three people, phone and computer, is the test that counts. A gamepad and a mouse that was taken were only tried by a program.
- A world's own move has its button, key and hint, and tells the page it was pressed (`scene-move`). Nothing in a scene can answer it yet.
- No page yet to change keys, sizes or sides (phase 3); `rebind` is there for it.
- Swimming.
- What was earned is forgotten when the page is reloaded.
- A thing that is steered slides; it has no steps or wings of its own. The visitor's figure walks with straight arms and legs that swing, and cannot be chosen.
- Things that are animated and steered at once were only tried by a program.
- "Add a Way" in Studio, house AI writing Ways, agents reading them (phase 3).
- No other target (Unity, Unreal, WebXR) writes Ways.
- Only `.holo` files can say `way`.
