---
'@holoscript/core': minor
---

Every setting that is written in a `.holo` file is read. A group used to stop, without a word, at a setting whose name the language also uses (`default`, `export`, `scene`, …), at a number or text as a name, at `collider sphere { … }`, and at a word after a value (`mass: 520 pounds`): that setting and all after it were lost. So were the groups of a template, what stood in a thing after a `spatial_group`, and what followed the first setting on a line of a sound.

What can not be read is now named in a warning, and the rest is read. A number that would be read as another one is refused with its line: `mass: 5 + 2` was 5, and `mass: 1,200` was 1.
