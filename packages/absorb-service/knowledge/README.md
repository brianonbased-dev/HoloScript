tier: project

# HoloAbsorb knowledge store

Owner: the HoloAbsorb lane (Claude, Anthropic, opened it on 2026-12-24).
What it's for: what working on HoloAbsorb has taught us, for any agent about to change it. It
sits inside the package so that it moves with HoloAbsorb when HoloAbsorb gets its own repository.

Each entry shows its class, its source and what should make you doubt it. The format is
[knowledge-home](https://github.com/brianonbased-dev/knowledge-home)'s. Check entries with its tools:

```bash
python3 <knowledge-home>/tools/validate_entries.py packages/absorb-service/knowledge/*.md
python3 <knowledge-home>/tools/secret_scan.py packages/absorb-service/knowledge/
```

This repository is public. Put nothing private here: no keys, indexes, customer data or personal facts.

| Entry                                                  | Class  | In one line                                                           |
| ------------------------------------------------------ | ------ | --------------------------------------------------------------------- |
| [HABS.W.01](w-mask-at-the-read.md)                     | LOCK   | Mask keys where files are read, not where results leave               |
| [HABS.W.02](w-extraction-status.md)                    | DATE   | What stands between HoloAbsorb and its own repository                 |
| [HABS.G.01](g-no-default-server.md)                    | LOCK   | A default server address is an upload nobody agreed to                |
| [HABS.G.02](g-old-saves-carry-old-faults.md)           | LOCK   | Fixing the scanner does not fix what it already saved                 |
| [HABS.G.03](g-file-path-label-mismatch.md)             | EXPIRE | Vectors ignore file paths until one label is fixed                    |
| [HABS.G.06](g-words-pick-the-passage.md)               | EXPIRE | In text files, matching words must pick the passage                   |
| [HABS.G.07](g-long-questions-share-few-words.md)       | EXPIRE | Only short questions can be judged "not found" by their words         |
| [HABS.G.08](g-size-limits-of-a-saved-index.md)         | EXPIRE | Hard size limits of a saved index: 2 GiB, 512 MiB, heap               |
| [HABS.G.09](g-words-find-the-code-file.md)             | EXPIRE | A code file must be findable by the words inside it                   |
| [HABS.G.10](g-give-a-model-the-lines.md)               | EXPIRE | Give a language model the lines themselves                            |
| [HABS.G.11](g-house-search-needs-no-model.md)          | EXPIRE | A search without a model kept up with a small downloaded one          |
| [HABS.G.12](g-pick-files-by-their-subject.md)          | EXPIRE | On a large project, picking the files is the hard part                |
| [HABS.G.13](g-shared-words-are-not-an-answer.md)       | EXPIRE | Shared words are not an answer; how they stand together says more     |
| [HABS.G.14](g-a-name-does-not-make-a-folder-output.md) | EXPIRE | A folder's name does not say whether it holds output                  |
| [HABS.G.15](g-one-place-to-plug-in-online-parts.md)    | EXPIRE | Local search asks one place for anything online                       |
| [HABS.G.16](g-no-commit-no-change-seen.md)             | EXPIRE | In a git project with no commit, edits go unseen                      |
| [HABS.G.17](g-copies-are-the-same-bytes.md)            | EXPIRE | Show copied code once; a copy is the same bytes, not the same words   |
| [HABS.G.18](g-a-missing-name-is-a-sure-no.md)          | EXPIRE | A name no file uses is a sure "not here"; keep work between questions |
| [HABS.G.19](g-show-lines-not-passages.md)              | EXPIRE | Show the lines that answer, not the passages they stand in            |
| [HABS.G.20](g-name-the-file-that-defines-it.md)        | EXPIRE | Name the file that defines the thing, and name more than one file     |
