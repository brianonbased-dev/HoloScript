---
'@holoscript/core': minor
---

Clicks and pointing work in the Unity and Godot exports: what `on_click`, `on_hover_enter` and `on_hover_exit` do in Studio, they do there, with nothing to add in the game (docs/guides/animations.md, "Clicks and pointing there"). A handler that cannot be followed is left out whole and named in a `WARNING` at the top of the script.

Unity: a `zone` with a `size` wrote a line that C# does not accept, so the whole script did not build. It now sizes the zone.
