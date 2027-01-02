---
'@holoscript/absorb-service': patch
---

`npm install @holoscript/cli` works again with npm 9 and 10. They crashed ("Cannot read properties of null
(reading 'edgesOut')") while placing Vitest's optional companions, and `vitest@^4.1.5` alone sets it
off. Naming `vite` and `@vitest/mocker`, which Vitest already brings in, avoids the crash. No package
is added to an install.
