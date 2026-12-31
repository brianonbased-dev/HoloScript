# Cross-Format Comparison: Simple VR Scene

One VR room in all three HoloScript formats: `.holo` composes it, `.hsplus` says how it behaves, `.hs` decides.

## Scene Description

- Floor (20×20 plane)
- 3 grabbable balls (red, green, blue)
- Point light
- VR camera

## `.hs` - The Decision

`.hs` has no scene in it. It decides, and gives the same answer every time.

```holoscript
// Cross-Format Comparison: Simple Scene (.hs)
// The room and its three balls are in the `.holo`, what they do when touched in the `.hsplus`.
// `.hs` has no scene. It decides: here, whether a ball can be grabbed.

// Squared, so that no root is needed.
function distanceSquared(x: f64, y: f64, z: f64): f64 {
  return x * x + y * y + z * z
}

function canGrab(x: f64, y: f64, z: f64, reach: f64, alreadyHeld: bool): bool {
  if (alreadyHeld) { return false }
  return distanceSquared(x, y, z) <= reach * reach
}

// 0.6 to the side and 0.8 ahead is 1.0 away, and the arm reaches 1.2: 1.
function main(): i32 {
  if (canGrab(0.6, 0.0, 0.8, 1.2, false)) { return 1 }
  return 0
}
```

## `.hsplus` - Extended Format

```holoscript
// Template reusability + VR decorators

composition "InteractiveVRRoom" {
  environment {
    backgroundColor: "#1a1a2e"
    ambient: 0.6
    shadows: true
  }

  // Reusable template
  template "GrabbableBall" {
    @grabbable {
      hand: "both"
      haptic: true
    }
    @throwable {
      velocity: 5.0
    }
    @physics {
      mass: 1.0
      friction: 0.5
      restitution: 0.7
    }
    @collidable

    geometry: "sphere"
    radius: 0.3
  }

  object "Floor" {
    geometry: "plane"
    color: "#2a2a3a"
    width: 20
    height: 20
    position: { x: 0, y: 0, z: 0 }
  }

  // Use template 3 times
  object "RedBall" using "GrabbableBall" {
    color: "#ff4444"
    position: { x: -1, y: 1, z: -2 }
  }

  object "GreenBall" using "GrabbableBall" {
    color: "#44ff44"
    position: { x: 0, y: 1, z: -2 }
  }

  object "BlueBall" using "GrabbableBall" {
    color: "#4444ff"
    position: { x: 1, y: 1, z: -2 }
  }

  object "Light" {
    type: "light"
    lightType: "point"
    color: "#ffffff"
    intensity: 1.0
    position: { x: 0, y: 3, z: 0 }
  }
}
```

**Advantages**:

- ✅ VR interaction works (`@grabbable`, `@throwable`)
- ✅ Template reusability (less code duplication)
- ✅ Decorator parameters for fine control
- ✅ Proper physics configuration

## `.holo` - Advanced Format

```holoscript
// Fine-grained trait control + event handlers

composition InteractiveVRRoom {
  entity Floor {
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

  entity RedBall {
    mesh: {
      type: "sphere",
      radius: 0.3
    }

    advanced_pbr: {
      base_color: [1.0, 0.27, 0.27],
      metallic: 0.2,
      roughness: 0.6
    }

    transform: {
      position: [-1.0, 1.0, -2.0]
    }

    rigidbody: {
      mass: 1.0,
      gravity_enabled: true,
      linear_drag: 0.05,
      angular_drag: 0.05
    }

    collider: {
      type: "sphere",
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
      console.log("Red ball grabbed");
    }

    on_release(event) {
      console.log("Red ball released");
    }
  }

  // GreenBall and BlueBall similar...

  entity Light {
    light: {
      type: "point",
      color: [1.0, 1.0, 1.0],
      intensity: 1.0,
      range: 20.0,
      cast_shadows: true
    }

    transform: {
      position: [0.0, 3.0, 0.0]
    }
  }
}
```

**Advantages**:

- ✅ Fine-grained trait control
- ✅ Event handlers (`on_grab`, `on_release`)
- ✅ Advanced PBR materials
- ✅ Explicit physics configuration
- ✅ Full control over all properties

**Disadvantages**:

- ❌ More verbose (no templates in entity pattern)
- ❌ Code duplication (3 similar ball entities)

::: tip
The `.holo` format also supports the [object+template pattern](./reference-holo-object) for reusability!
:::

## Key Differences Summary

| Feature        | `.hs` | `.hsplus` | `.holo`            |
| -------------- | ----- | --------- | ------------------ |
| VR interaction | ✗     | ✓         | ✓                  |
| Templates      | ✗     | ✓         | ✓ (object pattern) |
| Event handlers | ✗     | ✓         | ✓                  |
| Trait configs  | ✗     | ✗         | ✓                  |
| PBR materials  | ✗     | ✗         | ✓                  |
| Typed decision | ✓     | ✗         | ✗                  |
| Lines of code  | ~20   | ~80       | ~220               |

## When to Use Each Format

- **Use `.hs`** - Rules, limits and scores that must come out the same every time
- **Use `.hsplus`** - Interactive apps, games, state-driven experiences
- **Use `.holo`** - Advanced VR/AR, fine-grained control, complex spatial computing

## Next Steps

- [Interactive Game Comparison](./comparison-interactive-game)
- [Format-Specific References](./reference)
- [Examples Gallery](/examples/)
