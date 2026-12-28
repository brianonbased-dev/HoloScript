---
'@holoscript/core': patch
---

`@holoscript/core/compiler/scene-ir` also hands out `parseHolo`, and its parser works after a bundler has packed it. Core's built files set many classes up lazily; the call that sets up the scene parser sits in a shared chunk, and package.json's `sideEffects` list says such chunks do nothing when loaded, so a bundler that trusts the list (Next's webpack, esbuild) drops it. A server bundle that took `parseHolo` from `@holoscript/core/parser` alone then failed with "HoloCompositionParser is not a constructor" on every call (found by Studio's live build test). The scene entry re-exports `parseHolo` from the parser's own module, so its built file carries that call itself. A new test bundles a small consumer the way a server bundler does, runs it, and expects a parsed cube. `@holoscript/core/parser` on its own still has the fault and is not changed here.
