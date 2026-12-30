---
'@holoscript/core': patch
---

Numbers in `.hs` and `.hsplus` programs are read whole or refused, as in `.holo` scenes. In `.hs`, `1e9` was read as 1 and `5kg` as 5; now the first is right and the second is an error with its line. In `.hsplus`, a unit that touches its number is kept as before (`30s`), and what was lost (`5 kg`, `195°F`, `86_400_000`) is an error; `0xFF` is one too. A colour like `#8b5cf6` was cut to `#8b` there and is whole now. The `pipeline` reader and its `timeout: 30s` are not changed.
