---
'@holoscript/core': minor
'@holoscript/core-types': minor
'@holoscript/meaning': minor
'@holoscript/absorb-service': patch
---

The scene reader can read amounts, behind an option that is off: `parseHolo(source, { readAmounts })`, where `readAmounts` is the module `@holoscript/meaning/amounts`.

With it given, `mass` and `temperature` take a number with its unit, how far off it may be and where it came from (`mass: 520 lb ± 5 source "weigh tape"`), and hand on the plain kilograms or degrees they always did. A thing, a template or a shape takes a group of its own, `amounts { flour: 500 g ± 5 }`, kept as written. Whatever stands after a number and would be lost is refused, everywhere in a scene: `width: 5 stone`, `mass: 520, lb`, `[1 2, 3]`. The refusals are `HS1020` to `HS1031`.

With it off, which is what every caller gets until the next release, no scene reads differently.

`generateHoloSource` writes an amount back as its author wrote it. It also cures two old faults of its own: a quote mark or a backslash in a text cut that text short, or doubled its backslashes, when it was read again.

`@holoscript/meaning/amounts` is the table and the reader alone.
