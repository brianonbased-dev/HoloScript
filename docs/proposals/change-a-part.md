# Say a part again, and it is changed

Status: private trial, 2026-12-25. No new word. Read by the parser, filled in for every target. Not reviewed.

```holo
composition "Three Lamps" {
  template "Lamp" {
    object "Foot" { geometry: "cylinder" radius: 0.45 height: 0.12 position: [0, 0.06, 0] color: "#3a3f4b" }
    object "Post" { geometry: "cylinder" radius: 0.08 height: 2 position: [0, 1.1, 0] color: "#3a3f4b" }
    object "Dish" { geometry: "cylinder" radius: 0.35 height: 0.1 position: [0, 2.12, 0] color: "#3a3f4b" }
    object "Flame" { geometry: "cone" radius: 0.22 height: 0.7 position: [0, 2.5, 0] material: { color: "#ff8a1e" emissive: "#ff8a1e" emissiveIntensity: 0.8 } }
  }
  object "Ground" { geometry: "box" scale: [8, 0.1, 4] position: [0, -0.05, 0] color: "#56705a" }
  object "Left" using "Lamp" { position: [-2, 0, 0] }
  object "Middle" using "Lamp" {
    position: [0, 0, 0]
    object "Flame" { material: { color: "#2f7bff" emissive: "#2f7bff" } }
  }
  object "Right" using "Lamp" { position: [2, 0, 0] }
}
```

Three flames, and only the middle one is blue. Before, "Middle" had a second flame inside the first.

- Inside an object made with a template, a part that has the name of one of the template's parts changes that part. What it does not say stays, and still follows the template.
- It goes as deep as the parts do, and into the copies a `repeat` makes ("Step 2").
- A part with a new name is still one more part, if it says what it is: its `geometry`, a template, a trait or parts of its own.
- One that says none of these is taken for a wrong name. It is named, and is a gap and not a box.
- Two parts of a template with one name are both changed.
- `using` on the change lays the other template over the part; it does not swap the part. A `cut` adds a hole, as it does on a whole object.

Not done: other exporters still make a box of a wrong name, though the reader warns. A text that imports others is not checked for wrong names.
