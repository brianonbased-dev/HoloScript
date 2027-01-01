---
'@holoscript/core': minor
'@holoscript/cli': minor
'@holoscript/mcp-server': minor
'@holoscript/engine': patch
'@holoscript/linter': patch
'@holoscript/absorb-service': patch
---

`holoscript validate` and the `validate_holoscript` tool say what each number with a unit in a scene was read as, how far off it may be and where it came from, when the scene is read with amounts (`readAmounts`, still off by default). `validateCanonicalSource` takes the same option and returns the list as `amounts`; `parseHoloStrict` takes it too.

A new warning, `HS1032`: a weight in `@physics` or a temperature that the 3D window can not use as it is, such as `@physics(mass: 300000)`, which it draws as 100000 kg.

`readAmounts: false` keeps amounts off whatever the default is, and every path that knows it holds `.hsplus` text now says so. A source with more after it on its line (`mass: 5 lb source "scale" @grabbable { }`) is no longer lost.

The linter's spacing rule leaves quoted text alone.
