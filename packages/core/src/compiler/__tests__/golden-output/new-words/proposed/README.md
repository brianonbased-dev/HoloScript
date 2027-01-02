# Golden pairs that are agreed but not built yet

Golden first: a new word begins as a small program and its right answer. Another AI family agrees to the
pair. Only then is the word built, until the program gives that answer.

While the word is not built, its pair waits here:

- `<name>.holo`: the small program. Its first lines say which page it is for, as the scenes do:
  `// For docs/proposals/<page>.md: <the new words, with commas>`
- `<name>.answer.md`: the right answer in plain words and numbers, and who agreed to it.

When the word is built, move the program to `../scenes`, save what it becomes with `HOLO_GOLDEN_WRITE=1`,
read the saved answer against the agreed one, and delete the pair from here.
