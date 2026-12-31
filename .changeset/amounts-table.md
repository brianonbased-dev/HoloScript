---
'@holoscript/meaning': minor
---

One table of units, and a reader for a number with its unit and how far off it may be.

`readAmount` reads `520 lb`, `45 in ± 0.5` and `4 to 6 kg`. `readAmountFor` reads one for a mass or a temperature and converts it with exact fractions: `5 lb` is 2.26796185 kg, not 2.2679618500000003. A unit word (`pounds`), a sign in other capitals (`KG`), a unit of the wrong kind and an impossible limit are refused, in words that say what to write. `showAmount` and `showAmountFor` give the numbers to show, never narrower than the truth.

No scene reads differently yet: nothing calls these until the scene reader does.
