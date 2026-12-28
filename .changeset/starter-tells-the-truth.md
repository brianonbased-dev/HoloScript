---
'create-holoscript': minor
---

The three Three.js starters (hello-world, physics-playground, interactive-gallery) now do what their scenes say, and refuse what they can't do.

Before: the hello-world scene said "grab it, throw it" and "click to toggle", but its renderer drew every interaction trait inert, the parser skipped every `on_click { }` written inside an object (its body became `[]`), and `npm run validate` passed a misspelled `@grabbbable` and `@physics(mass: -5)`.

Now:

- One shared starter (`templates/_starter-three`) replaces three identical copies of the renderer, Vite plugin and validate script.
- The renderer implements every trait the starter lists: hover highlight, click, grab, throw, glow, and simple physics (gravity, mass-weighted collisions, restitution, friction). Physics is tested against textbook results: fall distance, rest height, bounce height (restitution² × drop), momentum and energy in a collision, a settled stack, and friction.
- Click handlers live in the scene's `logic` block, which the parser keeps: `on_click(event) { if (event.target == "GlowOrb") { toggle_trait(event.target, "glowing") } }`.
- `npm run validate`, the dev server and `npm run build` share one checker. It uses @holoscript/core's parser and its value checks, then refuses anything the starter would not run: unknown or misspelled traits (with "did you mean"), real traits the starter doesn't run, out-of-range values, unknown properties and shapes, `on_click` inside an object, and handler code it cannot execute. The dev page lists the problems instead of drawing a half-working scene, and the build stops.
- Scaffolded projects pin `@holoscript/core@^8.9.0`, the oldest core the checker is proven against.
- Template descriptions no longer promise particle effects, portals or ambient audio.
