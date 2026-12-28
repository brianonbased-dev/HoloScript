---
'@holoscript/absorb-service': minor
---

HoloAbsorb handles projects above 20,000 files and saved indexes above 2 GiB.

- Without `maxFiles`, a project of up to 40,000 files is scanned whole. Before, the scan stopped at 20,000 and search was refused. A `maxFiles` you pass still counts.
- The embeddings file is written, checked and read in parts. Before, saving failed above 2 GiB and the whole result was lost. Files with more than 50,000 entries use a new layout (version 3), which older versions reject and rebuild; older files still load.
- The graph file is read in slices, so it can hold more before one string gets too long.

A project of HoloScript's size needs a Node heap of about 4 GB: `NODE_OPTIONS=--max-old-space-size=4096`.
