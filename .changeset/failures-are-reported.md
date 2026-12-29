---
'@holoscript/core': patch
---

A step of a `.holo` action that fails now says so. A call that broke, or that called something that is not there, was reported as a success, and so was any failure inside an `if` or a loop. The steps after it still run. An agent now remembers such an action as a failure.
