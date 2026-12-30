---
'@holoscript/core': minor
---

The Unity and Godot exports play what moves: `animation`, `animate` and `@animated`, on objects, parts, groups and what a template gives (docs/guides/animations.md, "In Unity and Godot"). What moves by itself has begun when the scene has, each thing in its own time. An animation that waits is started with `PlayAnimation("Door.open")` in Unity and `play_animation("Door.open")` in Godot.

Godot: a thing with `@collidable` was not in the scene, because it was given two parents. Its body is now inside it and goes where it goes.
