# Objects

Objects are the fundamental building blocks of HoloScript. Everything in a scene is an object.

## Basic Syntax

### .hs and .hsplus Syntax

```hs
composition objectName {
  property: value
  anotherProperty: value
}
```

### .holo Syntax

```holo
object "Object Name" {
  property: value
}
```

---

## Properties

### Transform Properties

Every object can have position, rotation, and scale:

```hs
composition myObject {
  position: [0, 1.6, -2]     // Vector [x, y, z]
  rotation: [0, 45, 0]       // Euler angles in degrees
  scale: 1.5                 // Uniform scale
  scale: [1, 2, 1]           // Non-uniform [x, y, z]
}
```

A thing is sized first, then turned, then moved. It is turned about its z axis, then about its
y axis, then about its x axis, so `rotation: [90, 45, 0]` turns it 45 degrees about y and then
90 degrees about x. The axes are those of whatever it is in, not its own.

### Parts

A thing written inside another is a part of it. It is placed from the middle of that thing, and moves,
turns and falls with it. Its size is its own:

```holo
object "Tower" {
  geometry: "cube"
  scale: [2, 8, 2]
  object "Clock" { geometry: "sphere"  position: [0, 3, 1]  scale: 0.5 }   // half a unit, 3 up
}
```

With `scale_parts: true` on the tower, its size is that of its parts too, and it stretches where they
are. The clock is then 24 up, and 1 by 4 by 1:

```holo
object "Tower" { geometry: "cube"  scale: [2, 8, 2]  scale_parts: true  ... }
```

- It is said by the thing that has the parts, for those that are right inside it.
- When an animation makes a thing grow, its parts grow as much, with or without it.
- A `scale` that a click sets is of the thing alone, but for `scale_parts`.
- A `spatial_group` always sizes everything in it.

Studio, the browser runtime and the WebGPU, glTF, USDZ, USD, Unity, Godot and Vision Pro exports do this.
In the Unreal and Lens Studio exports a part is still placed from the middle of the scene, and
`scale_parts` is not read.

### Shapes

| Word                                                       | What it is                                       |
| ---------------------------------------------------------- | ------------------------------------------------ |
| `cube`, `box`                                              | a box                                            |
| `sphere`, `orb`                                            | a ball                                           |
| `cylinder`, `tube`                                         | a round post                                     |
| `cone`, `torus`, `capsule`                                 | a cone, a lying doughnut, a post with round ends |
| `plane`                                                    | a floor or a sign, see below                     |
| `circle`, `disc`, `ring`                                   | flat and round. They stand and face +z           |
| `tetrahedron`, `octahedron`, `dodecahedron`, `icosahedron` | solids with 4, 8, 12 and 20 flat faces           |

Each is one unit large before `scale`. A `radius` makes a solid, a circle or a disc that large.

These draw nothing, in every target. What is in them is drawn all the same, but for the last:

- a name for its parts: an object that has parts, and says nothing of how it looks itself
- `type: "empty"`, `"group"`, `"behavior"`, a camera, or an `"audio_emitter"`
- an object made `using` a template that is not in the scene, if it says nothing of how it looks
- `visible: false`. This hides what is in it too, but not yet in the WebGPU export

A shape word a target does not know comes out as a box, or not at all in a glTF file. Studio tells you
when it does that.

### 3D models

A thing can have its shape from a file of its own. All of these name one:

```holo
model: "temple.glb"
src: "temple.glb"
geometry: "temple.glb"
```

`holoscript compile scene.holo --target glb -o scene.glb` puts each model into the exported file, with
its colours, pictures, bones and animations. `--target gltf` does the same, with the data in a second
file. `--target usdz` puts in the shapes, colours and pictures, standing still.

A model is looked for beside the scene, in `models`, `assets` and `assets/models` there, and in the
`public` folder of the project around it. `--assets <folder>` names another place, which comes first.
One that is not found is left out, and the command says so. Only `.glb`, `.gltf` and `.vrm` files can
be put in.

Unity, Godot and Vision Pro load a model themselves, from their own project: Unity from
`Resources/Models`, Godot from `res://models`. Where it is missing, the rest of the scene still opens.

### Planes

A `plane` has no thickness. Its own numbers say whether it lies like a floor or stands like a wall:

```holo
geometry: "plane"

scale: [20, 1, 20]      // a floor, 20 wide and 20 deep
scale: [2, 0.5, 1]      // a sign, 2 wide and half a unit high. It faces +z
width: 2  height: 0.5   // the same sign: one with a height stands
scale: 6                // a floor: one with nothing else said lies flat
```

The number that would be its thickness is written as `1` or as something thin.

A `rotation` turns it from there. When the numbers do not say, a plane that has a `rotation` stands
before it is turned. These two are the same floor:

```holo
scale: [20, 1, 20]
scale: [20, 20, 1]  rotation: [-90, 0, 0]
```

A plane is seen from one side: a floor from above, a sign from the front. A ceiling is a floor that
is turned over, `scale: [20, 1, 20]  rotation: [180, 0, 0]`.

### Visual Properties

```hs
composition myObject {
  color: "#00ffff"           // Hex color
  color: [0, 255, 255]       // RGB array
  opacity: 0.8               // 0.0 - 1.0
  visible: true              // Show/hide

  model: "path/to/model.glb" // 3D model
  material: "metal"          // Material preset
  texture: "wood.jpg"        // Texture map
}
```

### Custom Properties

Add any custom properties:

```hs
composition player {
  health: 100
  maxHealth: 100
  speed: 5
  name: "Player One"
  isAlive: true
  inventory: []
}
```

### Groups and Numbers

Settings can be put together in a group, which can hold groups of its own. A setting can have any
word for its name, also one that the language uses, and a number or a text in quotes:

```holo
physics {
  collider sphere { radius: 0.75 }
  friction: 0.7
}
sounds: { default: "soft.ogg", 0: "first.ogg" }
```

Every setting is read. What can not be read is named in a warning, with its line, and the rest is
read all the same.

- A number is written out: `mass: 7` and `mass: 1200`. `mass: 5 + 2` and `mass: 1,200` are refused,
  because only the 5 and the 1 would be read.
- `mass: 520 pounds` is 520. "pounds" is named as not read.

---

## Position Formats

HoloScript supports multiple position formats:

```hs
// Array format (recommended)
position: [0, 1.6, -2]

// Object format
position: { x: 0, y: 1.6, z: -2 }

// Named positions
position: spawn_point
position: player.position
```

---

## VR Traits

Add interactivity with traits (`.hsplus` and `.holo` only):

```hsplus
composition ball {
  @grabbable           // Can be picked up
  @throwable           // Can be thrown
  @physics             // Has physics
  @collidable          // Detects collisions
  @glowing             // Emits light

  position: [0, 1, -2]
}
```

### Traits with Parameters

```hsplus
composition ball {
  @grabbable(snap_to_hand: true, haptic_on_grab: 0.5)
  @throwable(velocity_multiplier: 1.5)
  @glowing(color: "#00ffff", intensity: 2.0, range: 5)

  position: [0, 1, -2]
}
```

See [VR Traits Reference](/api/traits) for all traits.

---

## Object State

### Local State

For object-specific reactive state:

```hsplus
composition enemy {
  @destructible

  position: [10, 0, 10]

  state {
    health: 100
    isAlive: true
    attackDamage: 10
  }
}
```

Access state: `enemy.state.health`

### Global State

Shared state for the entire scene (`.hsplus`):

```hsplus
@state {
  score: 0
  wave: 1
  gameActive: false
}

composition scoreDisplay {
  text: "Score: ${@state.score}"
}
```

---

## Event Handlers

Objects respond to events:

```hsplus
composition button {
  @clickable
  @hoverable

  position: [0, 1, -2]
  color: "#ffffff"

  on_click: {
    play_sound("click.wav")
    toggle_door()
  }

  on_hover_enter: {
    this.color = "#00ffff"
    this.scale = 1.1
  }

  on_hover_exit: {
    this.color = "#ffffff"
    this.scale = 1.0
  }
}
```

### Common Events

| Event                     | Trigger          |
| ------------------------- | ---------------- |
| `on_click`                | Clicked/selected |
| `on_hover_enter`          | Cursor enters    |
| `on_hover_exit`           | Cursor exits     |
| `on_grab`                 | Picked up        |
| `on_release`              | Let go           |
| `on_throw`                | Thrown           |
| `on_collision(other)`     | Hit something    |
| `on_trigger_enter(other)` | Entered trigger  |
| `on_trigger_exit(other)`  | Exited trigger   |
| `on_spawn`                | Object created   |
| `on_destroy`              | Object removed   |

---

## Object References

### By Name

```hs
composition door {
  position: [5, 0, 0]
}

function open_door() {
  door.rotation = [0, 90, 0]
}
```

### Using `this`

Inside an object, `this` refers to itself:

```hsplus
composition self_destruct_box {
  @clickable

  on_click: {
    destroy this
  }
}
```

### Finding Objects

```hs
// By name
let enemy = find("EnemyBoss")

// By tag/type
let enemies = find_all_with_tag("enemy")

// Nearest
let nearest = find_nearest("powerup", player.position)
```

---

## Object Lifecycle

### Creating Objects

```hs
// Static (defined in file)
composition staticBall {
  position: [0, 1, 0]
}

// Dynamic (spawned at runtime)
spawn "Enemy" at [10, 0, 10]
spawn "Coin" at random_position()
```

### Destroying Objects

```hs
// Immediate
destroy enemy

// With delay
destroy bullet with { delay: 100ms }

// Conditional
if (enemy.state.health <= 0) {
  destroy enemy
}
```

### Cloning Objects

```hs
let clone = clone(original)
clone.position = [0, 0, 5]
```

---

## Collision and Triggers

### Physical Collisions

Objects bounce off each other:

```hsplus
composition ball {
  @physics
  @collidable

  on_collision(other) {
    if (other.name == "goal") {
      score += 1
    }
  }
}
```

### Trigger Zones

Objects pass through but detect entry:

```hsplus
composition checkpoint {
  @trigger
  visible: false

  on_trigger_enter(player) {
    save_progress()
    play_sound("checkpoint.wav")
  }
}
```

---

## Networked Objects

For multiplayer (`.hsplus`):

```hsplus
networked_object player {
  sync_rate: 20hz

  // Synced properties
  position: synced
  rotation: synced

  // Local + synced state
  state {
    displayName: "Player"
    score: 0
    team: "blue"
  }
}
```

---

## Templates and Using

In `.holo`, define templates and create instances:

```holo
template "Coin" {
  @grabbable
  @glowing

  model: "coin.glb"
  color: "#ffcc00"

  on_grab: {
    Player.score += 10
    destroy this
  }
}

object "Coin_1" using "Coin" {
  position: [5, 1, 0]
}

object "Coin_2" using "Coin" {
  position: [10, 1, 0]
  color: "#ff0000"  // Override color
}
```

---

## Best Practices

### Naming

- Use `PascalCase` for templates: `"EnemyBoss"`
- Use `snake_case` for instances: `enemy_boss_1`
- Be descriptive: `door_to_basement` not `d1`

### Organization

- Group related objects in `spatial_group`
- Use templates for repeated objects
- Keep state minimal

### Performance

- Limit physics objects to ~100
- Use simple collision shapes
- Disable distant objects: `visible: false`
