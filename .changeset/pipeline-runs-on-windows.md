---
'@holoscript/core': patch
---

A pipeline compiled to a Node program now runs when started on Windows. The program checked whether it was the file being run by comparing web-style and Windows-style paths, which never matched there, so it quit without doing anything and without an error.
