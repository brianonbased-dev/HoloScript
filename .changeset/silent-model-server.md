---
'@holoscript/absorb-service': patch
---

`holo_ask_codebase` no longer waits minutes for a HoloLlama server that takes the call and never replies. It asks
the server something quick first; with no reply in 5 seconds it answers from the code and says why. A server that is
there keeps all the time it needs to write.
