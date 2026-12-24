# Ways: how a world says who you can be in it

Status: approved by Joseph on 24 December 2026, phases 0 and 1 of "HoloScript controls design". Both are built on a draft branch; nobody has yet tried phase 1 with their own hands. Not cleared by a reviewer who is not Claude.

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
  start_way: "Baker"
}
```

- `@body { of, of_any, control }`: `of` names a thing; without it, it is the visitor's own body. `control` is `"drive"` (default) or `"ride"`, which only sees from it.
- `@view { kind, also }`: `first_person`, `third_person`, `overview`, `inside`, `free`.
- `@moves { ... }`: `walk run jump crouch prone fly swim interact`, or the world's own, which must give a label and an icon.
- The scene never says which key or button does a move. That belongs to the person playing.

The words live in one list, `packages/core/src/traits/ways/ViewsAndMoves.ts`.

## What is refused (`HS1012`)

A move with no label or icon; the same move twice; a view that is not one; a first or third person view with no body; a ride into a thing with no `@viewable` point; a body that is not in the scene; two Ways of one name; a `start_way` that is not there. Each error says what is wrong and what to write.

## What the window makes of it (phase 1)

- People arrive in the start Way. A world without one is `Walk around`: walk, run, jump.
- **Phone:** the left thumb walks on a stick that is wherever it lands, and pushed right out it runs. Dragging elsewhere looks. The other moves are buttons on the right, 96 px for the main one and 72 for the rest.
- **Keys:** W A S D or the arrows, Shift, Space, C, F, E, H for help, Esc to stop. One click and the mouse looks. Arrows turn, so the mouse is never needed.
- **Gamepad:** works when plugged in, with its own marks on the buttons.
- One hint at a time: walking, looking, then each other move when it is of use. Help lists everything.
- Keys belong to the player (`r3f-renderer/src/utils/bindings.ts`): kept on their device, and named as they are now in every hint, keycap and the help. `key: "k"` on a world's own move is a wish.
- What of a Way the window cannot do, Studio names on the page.

## Cleaned up on the way

- `@locomotion`'s movement styles now come from `LOCOMOTION_MODES`; `pnpm gen:trait-schemas` writes them. `vr_glide`, which nothing ever ran, is gone; the word is `glide`.
- `@input_mapper` is read as `@input_map`, with a warning (`HS1013`).
- `@character_controller` says what it could already do: crouch and sprint.

## What Remains After This Plan

- Nobody has walked it cold: three people, phone and computer, is the test that counts. A gamepad and a mouse that was taken were only tried by a program.
- A world's own move has its button, key and hint, and tells the page it was pressed (`scene-move`). Nothing in a scene can answer it yet.
- No page yet to change keys, sizes or sides (phase 3); `rebind` is there for it.
- Swimming.
- Several Ways, riding, flying in from another body, third person and overview views (phase 2).
- Locked Ways, `locked_until` (phase 2).
- "Add a Way" in Studio, house AI writing Ways, agents reading them (phase 3).
- No other target (Unity, Unreal, WebXR) writes Ways.
- Only `.holo` files can say `way`.
