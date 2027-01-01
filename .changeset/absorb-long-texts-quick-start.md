---
'@holoscript/absorb-service': minor
---

Texts of up to 5 MB (Markdown, plain text and the like) are now read, to their last paragraph. They were skipped from 1 MB on, without a word about it: long laws and manuals were not in the index. Code and data files keep the 1 MB limit, and a lower `maxFileSize` holds for every file.

The first search after a start is quicker in a big collection: 380,000 passages took about a minute before and take about half of that now. What is found is the same.
