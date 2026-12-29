---
'@holoscript/core': patch
---

The WebGPU export drew spheres, cylinders, cones, tori and planes inside out: the near side was hidden and the far side was seen from within, and a floor could not be seen from above at all. Every shape now faces outward, and a plane faces up.
