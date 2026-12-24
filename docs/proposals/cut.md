# `cut`: take one shape out of another

Status: private trial, 2026-12-24. Read by the parser, drawn by Studio's window, felt by falling things. Not reviewed.

```holo
object "Jar" {
  geometry: "cylinder" radiusTop: 0.0519 radiusBottom: 0.0416 height: 0.147
  cut { geometry: "cylinder" radiusTop: 0.0492 radiusBottom: 0.039 height: 0.142 position: [0, 0.0025, 0] }
}
```

- A cut is placed from the middle of the thing, turns with it, and is in metres whatever the thing's `scale`.
- One that ends exactly at the surface opens it. No extra overlap is needed, unlike OpenSCAD's `difference()`.
- A thing may have up to 24 cuts, and a cut may have a name: `cut "door" { ... }`.
- The thing and the cut can each be a cube, sphere, cylinder, cone, pyramid or capsule. Anything else is drawn whole and named
  by Studio, and so is a cut of no size, one that leaves nothing, and a cut in a `@hollow` thing.
- It is one thing to draw, however many cuts it has.
- Every `cut` is one more hole, so a thing made from a template has the template's cuts and its own.

## Why this way
- The word names what a person would do. Godot and OpenSCAD both write it as shapes inside a shape.
- A cutting library for any mesh (three-bvh-csg) calls itself experimental and is 667 kB unpacked. Shapes without a dent need none of it.
- `@hollow` stays: walls of one thickness on a box is a shorter way to say that.

## Falling, in Studio
- Studio's falling code bumps with the pieces of a cut thing, so a marble goes into a jar.
- A thing that falls takes the solid parts written inside it along, and they bump too. That is a change for scenes that have such parts.
- `contactSlop` on the physics world says how far things may rest in each other. It stays 10 mm unless a world says less; Studio's falling says 0.5 mm.

## Not done
- Other exporters do not know `cut` yet: they give the thing whole.
- A scene of small things opens with them small: the opening view steps back to fit a scene in, and never closer.
- Glass is not drawn together, so every glass thing in a `repeat` is a drawing step of its own.
- No rounded edges, no cut that is itself cut, no picture on a cut surface.
