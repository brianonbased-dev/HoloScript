---
'@holoscript/absorb-service': minor
'@holoscript/core': patch
---

`absorb_typescript` no longer leaves code out in silence. It used to cut a route off at its first inner `}`, skip routes with a check before the handler, drop classes, functions and Prisma attributes, and still answer `success: true`. Whatever has no HoloScript form is now carried over word for word in `@imperative` and listed in `keptAsCode`; `fullyConverted` says whether anything was. The result is read back before it is called a success. The code of a route is now its whole statement.

`generateHoloSource` writes quotation marks and backslashes so that they read back unchanged.
