---
'@holoscript/absorb-service': minor
---

`holo_semantic_search` answers questions about what code does.

- Code files are found by the words inside them, not only by names, signatures and comments. A result can now be a whole code file, with type `file`.
- A code result carries the best matching lines in `text`, starting at `line`, and other places in `moreLines`. They are read from the file when you ask, with keys masked.
- A text result can carry `moreLines` too, when another part of the file matches.
- Saved graphs from older versions are rebuilt once at the next absorb.
- Optional: with `ABSORB_LANGUAGE_MODEL` set to a local model folder, results are ordered by meaning as well as by words. It is off by default, never downloads anything and falls back to words, with a note in `languageModel`, when the model cannot be used.
- With that model, lines that give a setting its value, such as `POOL_SIZE = 10`, or raise an error are also compared one by one, and up to eight are added to a reply.
- Results after the fifth show one block of lines each, which makes replies about a sixth shorter.
- Without a model, a question of three words or more is now answered by a house search: it compares setting and error lines one by one, follows words the project uses together, and says it found nothing when the project does not speak of the subject. It needs no download. `includeWeak: true` shows weak matches.
- Questions of three words or more first pick 40 files by how much of the subject each one holds, rare words counting most. On a project of 6,800 files this finds the right file far more often and answers sooner.
