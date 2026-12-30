---
'@holoscript/core': minor
---

The glTF, USD and Unity exports hold what the scene says, as the browser runtime and the WebGPU and Godot exports do (docs/guides/objects.md).

glTF: a scene no longer gets the joints of a winged creature; `new GLTFPipeline({ creatureJoints: true })` adds them. Balls and hulls are no longer inside out. A `material { }` block's `metallic`, `roughness`, colours and glow are read, and so are `size` and a single number for `scale`. A capsule and a torus are drawn. What is in a thing is sized with it.

USD for robots and Isaac Sim (`usd`): boxes, balls, cylinders and cones were twice as large as written. Things inside things, nested groups and colours were left out.

USD for Apple (`usdz`): a `geometry` word is read, which until now made a cube. A `size` of three numbers, `metallic`, `baseColor`, a capsule and a torus are read.

Unity: a colour written on a thing is read. A plane was ten times too large, and a cylinder and capsule twice too high. A shape Unity does not have is said to be a placeholder.

All: a plane lies or stands, and is as wide and high as it says; a turn is about z, then y, then x; a group turns and sizes what is in it, not only moves it.

glTF and USD hold a colour as an amount of light. The colours of a screen were written there as they were, so everything but the brightest looked washed out.
