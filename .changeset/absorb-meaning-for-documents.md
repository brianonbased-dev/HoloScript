---
'@holoscript/absorb-service': minor
---

The optional language model (`ABSORB_LANGUAGE_MODEL`, off by default, a local folder, never downloaded) now works with folders of documents. Words choose the 30 best sections and the model helps to order them, so an answer in other words than the question is found more often. It no longer replaces the document search with short code-sized pieces, and it never overrules that something is not here. Models of the E5 family, such as `multilingual-e5-small`, get the words in front of questions and texts that they were taught with.
