---
'@holoscript/snn-webgpu': patch
---

BufferManager.readBuffer now destroys its MAP_READ staging buffer after the readback is copied out, including when the readback fails, instead of keeping every staging buffer until destroyAll(). destroyAll() no longer destroys a staging buffer whose mapAsync is still pending; that readback destroys it once the map settles. A mock-device test counts staging buffers created and destroyed across repeated readbacks.
