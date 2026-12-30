# Object-Template Pattern Reference (`.holo`)

Alternative `.holo` syntax using `object` and `template` keywords for reusability.

## Overview

The `.holo` format supports **two patterns**:

1. **Entity-Trait Pattern** - Each entity unique ([reference](./reference-holo-entity))
2. **Object-Template Pattern** - Reusable templates (THIS PAGE)

## Basic Template

```holoscript
composition Scene {
  template GrabbableBall {
    mesh: {
      type: "sphere",
      radius: 0.3
    }

    grabbable: {
      enabled: true,
      grab_type: "physics"
    }

    rigidbody: {
      mass: 1.0,
      gravity_enabled: true
    }
  }

  object RedBall using GrabbableBall {
    advanced_pbr: {
      base_color: [1.0, 0.0, 0.0]
    }

    transform: {
      position: [-1.0, 1.0, 0.0]
    }
  }

  object BlueBall using GrabbableBall {
    advanced_pbr: {
      base_color: [0.0, 0.0, 1.0]
    }

    transform: {
      position: [1.0, 1.0, 0.0]
    }
  }
}
```

## Clicking and Pointing

The scene window follows three moments: `on_click`, `on_hover_enter` and `on_hover_exit`. Each line
inside sets one look of `this`, or of another object by its name, to a plain value or to one of two.

```holo
object "Ball" {
  geometry: "sphere"
  color: "#cc3333"
  on_click() { this.color = this.color == "#cc3333" ? "#2255cc" : "#cc3333" }
  on_hover_enter() { this.scale = 1.3 }
  on_hover_exit() { this.scale = 1 }
}
```

The looks are `color`, `scale`, `position`, `rotation`, `opacity`, `emissive`, `emissiveIntensity`,
`animate`, `animSpeed` and `visible`. Nothing here runs code: a reaction with any other kind of line
is left out whole, and new Studio says so. See the [proposal](../proposals/when-this-then-that.md)
for the rules.

The browser runtime runs the steps of `on_click` in full, and also tells the rest of the scene. A click
or a tap on a thing is the event `click` of that thing, and then of each thing it is inside.
`event.target` is the name of the one that was clicked and `event.point` is where:

```holo
object "Panel" {
  geometry: "box"
  object "Yes" { geometry: "box"  position: [0, 0, 1] }
}
on(Panel, "click") {
  if (event.target === "Yes") { log("yes") }
}
```

A press that moves is a drag and no click. The browser runtime does not follow pointing yet.


## On top of, and next to

Name another object and HoloScript works out the place from the real sizes of the two:

```holo
object "Table" { geometry: "box"  position: [2, 0.5, 0]  scale: [2, 1, 1] }
object "Lamp"  { geometry: "sphere"  on_top_of: "Table" }
object "Chair" { geometry: "box"  next_to: "Table" }
object "Dog"   { geometry: "capsule"  next_to: ["Table", "left"] }
```

- `on_top_of` stands it on the middle of the other's top. With a `position` as well, its left/right and
  forward/back numbers are kept, and they must be over the other thing.
- `next_to` stands it on the same ground, 0.1 away, on the `right` unless you say `left`, `front` or
  `behind`. A `position` beside it is not used.
- Both together: on the one, beside the other.
- When it cannot be done (no such name, the name used twice, a circle, off the edge, a thing with no
  known size), it stays where its numbers put it.
- It is worked out once. If the table moves later, the lamp does not follow.
- When a thing's height follows a scene's state (`height: bind(state.fill)`), its foot stays where it is and
  it grows upward. Where its position follows the state as well, that says where its middle is.

The Scene IR compiler does this, for `.holo` files. Exports to other engines do not have it yet.

## Template with Event Handlers

```holoscript
template InteractiveButton {
  mesh: {
    type: "box",
    width: 0.3,
    height: 0.1,
    depth: 0.3
  }

  pokeable: {
    enabled: true,
    press_depth: 0.02
  }

  on_poke_start(event) {
    this.onButtonPress();
  }

  onButtonPress() {
    // Override this in object instances
    console.log("Button pressed");
  }
}

object StartButton using InteractiveButton {
  transform: {
    position: [-1.0, 1.5, -3.0]
  }

  onButtonPress() {
    console.log("START button pressed!");
    // Custom logic for start button
  }
}
```

## Property Overrides

Objects can override any template property:

```holoscript
template BaseBall {
  mesh: {
    type: "sphere",
    radius: 0.5
  }

  advanced_pbr: {
    base_color: [1.0, 1.0, 1.0],
    metallic: 0.2,
    roughness: 0.6
  }
}

object LargeRedBall using BaseBall {
  // Override mesh radius
  mesh: {
    type: "sphere",
    radius: 1.0  // Override
  }

  // Override color
  advanced_pbr: {
    base_color: [1.0, 0.0, 0.0]  // Override
  }
}
```

## Complete Example

```holoscript
composition VRPlayground {
  template GrabbableBall {
    mesh: {
      type: "sphere",
      radius: 0.3
    }

    advanced_pbr: {
      base_color: [1.0, 1.0, 1.0],
      metallic: 0.2,
      roughness: 0.6
    }

    rigidbody: {
      mass: 1.0,
      gravity_enabled: true,
      linear_drag: 0.05,
      angular_drag: 0.05
    }

    collider: {
      type: "sphere",
      is_trigger: false,
      material: {
        friction: 0.5,
        bounciness: 0.7
      }
    }

    grabbable: {
      enabled: true,
      grab_type: "physics",
      haptic_on_grab: true,
      release_velocity_scale: 5.0
    }

    on_grab(event) {
      console.log("Ball grabbed");
    }

    on_release(event) {
      console.log("Ball released");
    }
  }

  object Floor {
    mesh: {
      type: "plane",
      width: 20.0,
      height: 20.0
    }

    advanced_pbr: {
      base_color: [0.16, 0.16, 0.23],
      metallic: 0.0,
      roughness: 0.9
    }

    transform: {
      position: [0.0, 0.0, 0.0]
    }

    collider: {
      type: "box",
      size: [20.0, 0.1, 20.0]
    }
  }

  object RedBall using GrabbableBall {
    advanced_pbr: {
      base_color: [1.0, 0.27, 0.27]
    }

    transform: {
      position: [-1.0, 1.0, -2.0]
    }
  }

  object GreenBall using GrabbableBall {
    advanced_pbr: {
      base_color: [0.27, 1.0, 0.27]
    }

    transform: {
      position: [0.0, 1.0, -2.0]
    }
  }

  object BlueBall using GrabbableBall {
    advanced_pbr: {
      base_color: [0.27, 0.27, 1.0]
    }

    transform: {
      position: [1.0, 1.0, -2.0]
    }
  }

  object MainLight {
    light: {
      type: "point",
      color: [1.0, 1.0, 1.0],
      intensity: 1.0,
      range: 20.0,
      cast_shadows: true
    }

    transform: {
      position: [0.0, 4.0, 0.0]
    }
  }
}
```

## Entity vs Object Pattern

| Aspect      | Entity Pattern | Object Pattern  |
| ----------- | -------------- | --------------- |
| Reusability | Low            | High            |
| Clarity     | High           | Medium          |
| Best for    | Unique objects | Similar objects |
| Templates   | No             | Yes             |
| Verbosity   | Higher         | Lower           |

## When to Use Object Pattern

Use object+template pattern when:

- Many similar objects exist
- Template reusability is needed
- Migrating from `.hsplus` format
- Hybrid approach required (some templated, some unique)

## Next Steps

- [Entity-Trait Pattern](./reference-holo-entity)
- [Cross-Format Comparison](./comparison-simple-scene)
- [Templates & Decorators (`.hsplus`)](./reference-hsplus-templates)
