---
'@holoscript/core': minor
---

Shapes have the same size in the Godot export as in the WebGPU export: one unit wide, high and deep, and a torus 1.3 wide and 0.3 high. Godot's own cylinder and capsule are two units high, and its plane and torus two units wide, so those came out up to twice as large. `cone` is a cone in Godot, no cylinder, and `metallic` and `baseColor` in a material are read.

The WebGPU export draws a `capsule` with round ends; it drew a cylinder. Light on a thing that is scaled unevenly now falls the way its surface faces.
