---
'@holoscript/core': minor
---

New entry `@holoscript/core/compiler/scene-ir` with the scene compiler alone: `SceneIRCompiler`, `toPlainSceneIR` and the `R3FNode` type. A web server that compiles scene text (for example Studio's build route) could only take `SceneIRCompiler` from `@holoscript/core/compiler`, which loads every compiler in core; that entry reaches `@holoscript/framework`'s agents and references Python scripts by relative path, so Next refused to bundle the route. The new entry bundles for Node with core source and zod only, and uses no Node built-in but crypto, path and util (and the TypeScript-parser loader in HouseTapeTrait, which runs only for `@house_tape` pages); a bundle test pins that list.
