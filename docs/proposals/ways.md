# Ways: how a world says who you can be in it

Status: approved by Joseph on 24 December 2026, phases 0 and 1 of "HoloScript controls design". Phase 0 (this page) is built; Studio does not draw Ways yet.

A **Way** is one designed way of being in a world: which body you take over, how you see, and what you can do. A world lists its own. Studio will draw every control, hint and view from that list.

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

## Cleaned up on the way

- `@locomotion`'s movement styles now come from `LOCOMOTION_MODES`; `pnpm gen:trait-schemas` writes them. `vr_glide`, which nothing ever ran, is gone; the word is `glide`.
- `@input_mapper` is read as `@input_map`, with a warning (`HS1013`).
- `@character_controller` says what it could already do: crouch and sprint.

## What Remains After This Plan

- Studio reads no Way yet (phase 1: one Way).
- Several Ways, riding, flying in from another body, third person and overview views (phase 2).
- Locked Ways, `locked_until` (phase 2).
- "Add a Way" in Studio, house AI writing Ways, agents reading them (phase 3).
- No other target (Unity, Unreal, WebXR) writes Ways.
- Only `.holo` files can say `way`.
