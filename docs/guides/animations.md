# Animations

An animation on an object says what changes, from where to where, and how fast. The browser runner and Studio play it.

```holo
composition "Lantern" {
  object "Lamp" {
    geometry: "sphere"
    position: [0, 1, 0]
    emissive: "#ffcc66"

    animation "bob" {
      property: "position.y"
      from: 1
      to: 1.4
      duration: 2000
      loop: infinite
      easing: "easeInOut"
    }
  }
}
```

For a plain spin, bounce or pulse, one word is enough: see [`animate`](../language/reference-hs-basic.md#animations).

## Ways to write one

These say the same thing:

- `animation "bob" { … }` or `animation bob { … }`, on an object or a template
- `animation: { … }`, on an object or a group
- `@animated(property: "position.y", from: 1, to: 1.4, …)`

`@animated(animation: "pulse", speed: 2)` is `animate: "pulse"` with `animSpeed: 2`.

## What can change

| Property                                             | Value                                                            |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| `position`, `rotation`, `scale`                      | Three numbers. Turns are in degrees                              |
| `position.x`, `rotation.y`, `scale.z` and the others | One number                                                       |
| `scale`                                              | One number too, the same on every side                           |
| `opacity`, `emissiveIntensity`                       | One number                                                       |
| `color`, `emissive`                                  | `"#ff8800"`. A colour by its name changes at the end of its step |

Values are places in the scene, not distances from where the object is. `from` may be left out: the animation then begins where the object is. `"${this.position[1] + 0.5}"` is a place counted from the object's own.

## Words

| Word       | Meaning                                                                                                                                                   |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duration` | How long one run takes. A number under 50 is seconds, and from 50 on it is milliseconds. `"2s"` and `"500ms"` say which. One second when left out         |
| `loop`     | `infinite` or `true` for ever, or a number of runs                                                                                                        |
| `yoyo`     | `true` comes back the way it went, `false` jumps to the start. When left out, `from` and `to` come back, except for whole turns, which go round and round |
| `delay`    | How long it waits first                                                                                                                                   |
| `easing`   | `linear`, or `ease-in`, `ease-out` and `ease-in-out`, alone or with `-sine`, `-quad`, `-cubic`, `-back`, `-bounce` or `-elastic`                          |
| `speed`    | 2 is twice as fast                                                                                                                                        |

## Steps on the way

```holo
animation "glow" {
  duration: 3
  loop: true
  keyframes: {
    0%:   { scale: [1, 1, 1], color: "#ff0000" }
    50%:  { scale: [1.3, 1.3, 1.3], color: "#ffff00" }
    100%: { scale: [1, 1, 1], color: "#ff0000" }
  }
}
```

Or for one property, a list: `keyframes: [{ time: 0, value: 1 }, { time: 500, value: 2 }]`.

## When it plays

An animation that loops, or has no name, starts with the scene. One with a name that plays once waits until a step starts it:

```holo
object "Door" {
  animation "open" { property: "position.y" from: 0 to: 3 duration: 1000 }

  on_click() {
    animate "Door" { animation: "open" }
  }
}
```

`autoplay: true` starts it with the scene, and `autoplay: false` makes any animation wait. `auto_play: "idle"` on the object starts only that one.

A step can also say the whole movement. It begins where the object is at that moment:

```holo
animate "Door" { property: "position.y" to: 3 duration: 1000 }
```

When it is over the object stays where it is, and steps can move it again.

## For everyone's comfort

An object marked `@motion_reduced` does not move by itself, and a step's animation goes straight to its end. Colours, glow and opacity never flash more than three times a second, whatever the scene says, because faster flashing can bring on seizures.

## In Studio

Studio names what it cannot play, and an animation that nothing starts. A sign can change its place, turn, size, colour and opacity, and a group its place, turn and size. In Studio a step starts an animation from `on_click`, `on_hover_enter` or `on_hover_exit`. A thing whose animation moves it does not also fall with `@physics`.

## In a file

A glTF or USDZ file holds the movement too, so it plays in Blender, on a phone or on any page that opens the file.

- Everything that moves by itself is one clip with the name of the scene, and the end of it joins its start. When things take different times the clip is as long as they need to fit, up to a minute or four times the longest. Where nothing fits exactly, some go a little faster or slower.
- An animation that waits is a clip of its own in a glTF file, called `Door.open` for the animation `open` of `Door`. A program that opens the file can start it. The file does not hear clicks. A USDZ file has one clip, so there it is left out.
- Not every program that opens these files shows changes of colour, glow and opacity. In glTF they are written the standard way, as `KHR_animation_pointer`, and a program that does not know it shows how the thing looks at rest.

## In Unity and Godot

The scripts we write for Unity and Godot move things too.

- What moves by itself has begun when the scene has. Each thing keeps its own time, and what happens once does not come back. Where one thing does both in the same place, the two are one round, as in a file.
- An animation that waits is started by its name, by a line of your own: `PlayAnimation("Door.open")` in Unity and `play_animation("Door.open")` in Godot. It takes over what it changes. A click of the scene starts it too, with nothing to add: `on_click() { animate "Door" { animation: "open" } }`.
- The colour, glow and opacity of shapes change, and the colour and opacity of writing. A 3D model moves, but its own colours stay.
- In Unity our script moves things itself, and in Godot each clip is an `AnimationPlayer` in the thing.
- A thing whose animation places, turns or sizes it does not also fall with `@physics`.

### What a click remembers

A thing can remember something from one click to the next. Say what it is at first in its `state`, change it, and ask about it with `if`:

```holo
object "Switch" {
  geometry: "cube"
  state { on: false }
  on_click() {
    state.on = !state.on
    if (state.on) {
      this.color = "#ffd166"
      Lamp.visible = true
    } else {
      this.color = "#555555"
      Lamp.visible = false
    }
  }
}
```

- It holds words, numbers, and `true` or `false`, and stays of that kind.
- `state.on` is the thing's own, or the scene's when the thing has none by that name. `Lamp.state.on` is another thing's.
- `if` can ask with `==`, `!=`, `!`, `&&` and `||`, about a memory or a look, against a plain value.
- Each thing made with a template remembers for itself.
- Counting (`state.n + 1`) and sums work in the browser runtime. Studio, Unity and Godot leave such a handler out whole, and name it.

### Clicks and pointing there

What `on_click`, `on_hover_enter` and `on_hover_exit` do in Studio, they do in the scripts for Unity and Godot too: put a thing somewhere, turn, size, hide or show it, change its colour, glow or opacity, begin an `animate` word or start an animation, choose by how a thing is now (`this.color = this.color == "#cc3333" ? "#2255cc" : "#cc3333"`), and remember.

- The game needs a camera that is in use, in Unity the one tagged `MainCamera`. The mouse and a finger both work.
- A thing is clicked where it is seen. What stands before it hides it. A click on a part counts for the thing it is in, unless the part has its own.
- In Unity such a scene gives each shape a collider of its exact form, in place of Unity's rounder ones, except things that fall and have one already.
- A handler with a step that cannot be done there is left out whole, and a `WARNING` at the top of the script names the thing. So are `animSpeed`, a step that says all of a move itself (`animate "Door" { property: … }`), and a change to a place or look that an animation of the same thing already moves.
- On writing, the colour can change, but not its glow or opacity. On a 3D model, only where it is, its turn, its size and whether it is seen.

## Not yet

The exports to Unreal, Vision Pro and WebGPU, and the USD file for robots, do not play these yet. `bone.` and `morph.` properties of characters, `events` inside an animation, and animations that follow a `driver` or a `trigger` do not play.
