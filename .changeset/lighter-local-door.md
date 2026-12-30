---
'@holoscript/absorb-service': patch
'@holoscript/core': patch
---

HoloAbsorb's local door reaches 249 files, not 269, and the check that holds it to 250 now sees every one.

- The absorb tools load the ten engine parts they use, not the whole engine.
- Taking in a web page no longer loads the knowledge tool, or builds a second index to answer one yes or no.
- The background worker that makes search vectors has no online encoders in local use. The online engine starts
  `embedding-worker-online` instead.
- Reading a scene no longer loads the generated trait schemas (0.8 MB): the hand-written ones, which hold the
  ranges, are in a file of their own.
