---
'@holoscript/snn-webgpu': patch
---

BufferManager now uploads initial buffer data with `queue.writeBuffer` instead of writing it through a mapping created with `mappedAtCreation`. Buffers that receive initial data are created unmapped and with `COPY_DST` added to their usage; a buffer explicitly created with `mappedAtCreation: true` and no initial data is still created mapped. A mock-device test records how uploads are issued and checks that the uploaded bytes are identical; it fails on the previous code and passes with this change. This is not a claim of Electron support: the Electron leg has not been run.
