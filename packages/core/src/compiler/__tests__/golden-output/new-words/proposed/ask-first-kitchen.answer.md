# Right answer for ask-first-kitchen

Agreed by: Gemini (Google), 2026-12-31, in a review of commit f3aca5c2 that Joseph brought to this lane.
Drafted by Claude (Anthropic), HoloScript lane, on 2026-12-31, after Joseph's ruling
that day that "ask first" is to be part of the language.
Agreed with it: the word only ever adds questions, and a change of a kind nobody named gets a question.

## What the word means

A change to a thing is one of these kinds: `look` (colour, material, glow), `size`, `place` (where it is and
how it stands or moves), `contents` (what is in or on it), `remove`, or anything else.

- With no `ask_first` anywhere: `look`, `size` and `place` go ahead, and are said out loud. Every other
  kind gets a question first, and nothing is changed until it is answered. This is what Studio does today.
- `ask_first` adds kinds that get a question. On the scene it holds for every thing. On a thing it adds to
  what the scene says. `"any"` means every kind.
- The word can only add questions. It cannot take one away.

## What this program must give

One answer to "does this change need a question first?", the same wherever it is asked:

| Thing | look | size | place | contents | remove |
| --- | --- | --- | --- | --- | --- |
| Cup | no | no | no | yes | yes |
| Vase | yes | yes | yes | yes | yes |
| Jug | no | yes | no | yes | yes |

Without the marked lines the same scene gives: look, size and place "no", contents and remove "yes", for
all three things.

- The reader keeps each `ask_first` as it is written, on the scene and on the thing.
- The scene Studio draws from carries, for each thing, the full list of kinds that ask.
- The checker refuses a kind there is none of (say `ask_first: ["paint"]`), by name, with the kinds there are.
- An export that cannot keep the word says so: "Ask first is lost: Vase, Jug, and the whole scene".
  None may drop it silently.
- Asking never sends anything anywhere, and no AI decides it. The same words about the same scene give
  the same answer.

## Not in this pair

Working out which thing somebody means ("the middle lamp"). That is Studio's `whichOne`, and it stays
where it is until it has a pair of its own.
