---
'@holoscript/core': patch
---

A number in a `.holo` scene is read whole or refused. `1e9` was read as 1 and is now 1000000000. What stood after a number and was dropped without a word (`5kg`, `5 kg`, `195°F`, `5 ± 0.1`, `4..6`, `50%`, `0xFF`, `86_400_000`, `2^19`) is an error now, with its line and what to write instead. Lines after a text of several lines are counted right.
