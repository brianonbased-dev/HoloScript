---
'@holoscript/absorb-service': minor
---

HoloAbsorb reads Word (`.docx`, `.docm`) and PDF files: search and `holo_ask_codebase` answer from their text and cite the line. The reader is part of the package, with no new dependency. Such files may be up to 20 MB, since pictures make them big.

A document that gives no text, such as a scan, a locked PDF or a spreadsheet, is no longer passed over in silence. When nothing is found, the reply names it, and says "not found" where it used to say "not here".

Saved graphs are rebuilt once on the next absorb.
