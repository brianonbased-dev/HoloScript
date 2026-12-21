---
'@holoscript/core': minor
'@holoscript/cli': minor
---

The compiler can now write a live 3D window. `emitSceneWindowTsx(windowRoot, { componentName, sourcePath, background })` (from `@holoscript/core/compiler`) turns a compiled window composition into a component whose canvas camera comes from the window's `camera` block, whose background is the `background` colour given, and whose lights are baked as a frame it always draws. The scene is not baked: it is the component's `scene` prop, so a scene sent to the page as text (see `toPlainSceneIR`) can be shown while the page is open. The window imports the renderer from `@holoscript/r3f-renderer/scene`, its web-page entry.

`holoscript compile window.holo --target r3f --format window -o SceneWindow.tsx` writes it, taking the background from the window's `environment { background }`. An `--format` the R3F target does not know is now refused instead of silently writing a baked scene.

The published `@holoscript/core/compiler` types now declare `emitSceneWindowTsx`, `SceneWindowTsxOptions` and `toPlainSceneIR` (the last was exported at runtime but missing from the declarations).
