---
'@holoscript/core': patch
'@holoscript/core-types': patch
'@holoscript/absorb-service': patch
---

A trait on a domain block, such as `data "A" { @needs_key(ref: "...") }` or `sensor "S" @physics(mass: -5) { ... }`, is now judged as it is on an object: a pasted key, a key no vault serves, a number nothing real could have and a face or voice with no claim are refused, a key asked for there can be lent, and an older trait name is changed to the new one. Settings before the block's `{` are read, so ones that cannot be read are refused as on an object. `DomainBlock` has a new `traitNodes`, each trait with its own settings; `traits` is still the list of names.
