---
'@holoscript/absorb-service': patch
---

Two faults that show when the package runs outside this repo.

- Parse workers start when a launch setting only has "tsx" in a folder name. Before, they were started without the loader and no files were read.
- A background read finds its own code when the program that started it cannot see this package. Before, it fell back to reading in the main process, and large projects were refused.
