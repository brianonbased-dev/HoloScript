# Look first, ask last

**Ruling, 2026-12-31. This is to be a word of the language, not only something Studio does.** Joseph's words: ""ask first" and "first visit" should be apart of the language in every litteral form including studio and ai features if its in the language it ccan be used in many places".

Status of the word: built on a draft branch, 2026-12-31. Gemini (Google) reviewed commit aa567522 that day and asked for changes, and cleared the changes with notes at c9548fb2.

Consumer: Bridge (Both). People write it and answer the questions; programs and AI agents read the same line and keep to it. Today only Studio does.

## The word: `ask_first`

```holo
composition "Kitchen" {
  ask_first: ["remove"]
  object "Cup" { geometry: "cylinder" }
  object "Vase" {
    geometry: "cylinder"
    ask_first: "any"
  }
}
```

A change to a thing is one of these kinds: `look` (colour, material, glow), `size`, `place` (where it is and how it stands or moves), `contents` (what is in or on it), `remove`, or anything else.

- `ask_first` names the kinds that get a question before anything is changed. `"any"` means every kind.
- What may lose something is always asked about: `contents`, `remove`, and any kind nobody named.
- It only ever adds. A thing adds to what the scene says, a part to what it is a part of, a thing in a group to what the group says, and a thing made from a template to what the template says. Said twice, both hold. Nothing takes a question away.
- A kind there is none of is refused by the checker (`HS1020`), by name. If it is not checked and used anyway, that thing asks about every change.
- The scene Studio draws from carries each thing's full list. An export that cannot keep the word says "Ask first is lost: ..." with the names.
- Nothing is sent anywhere and no AI decides.

`packages/core/src/compiler/SceneAskFirst.ts` holds the one answer to "does this change need a question first?", for any program to use.

**In Studio.** In a scene that says the word, a change of a kind that asks gets a question however clear the request is, and nothing is sent to the house AI until it is answered. If the AI's answer also changes something that asks first, or takes an `ask_first` line out, that is held back and asked about too. A request that names a second thing ("make the cup red; shrink the jug") is asked about when either of them asks. What a thing is only measured against or stands by ("next to the vase"), and what is to be left alone, is not asked about.

## The golden pair

- The program is `packages/core/src/compiler/__tests__/golden-output/new-words/scenes/ask-first-kitchen.holo`, and what it becomes is saved beside it.
- **Agreed by Gemini (Google), 2026-12-31**, before any of it was built, in a review of commit f3aca5c2. The agreed answer:

| Thing | look | size | place | contents | remove |
| --- | --- | --- | --- | --- | --- |
| Cup | no | no | no | yes | yes |
| Vase | yes | yes | yes | yes | yes |
| Jug | no | yes | no | yes | yes |

- **One line of the agreed answer was wrong.** It said that asking about every `contents` and `remove` change, in a scene without the word, "is what Studio does today". It is not: Studio takes away the kettle without a question when it is clear which kettle is meant, and a test has held it to that since 2026-12-25 ("look first, ask last"). So a scene that never says `ask_first` is left as it was in Studio, and Gemini agrees to the pair with that put right. A scene that says it gets the table. What Studio does in every other scene is under "Scenes that never say it".
- Not in the pair: working out which thing somebody means. That stays in Studio until it has a pair of its own.

## Scenes that never say it

Joseph was asked on 2026-12-31 what Studio should do in a scene that never says `ask_first`: A, do a clear request as it does today; or B, always ask before removing something or changing what is in it. His words: "A and B to an extent. the solve maybe the studio gets smarter for each user when you tie in holoabsorb, holoci, and knowledge-home everything kind of answers the questions of what the studio should do, cant do, or envisioned to do." He added: "we can grow the base standard thats global as well so user arent having to train it from scratch".

How this lane reads that, which is not his wording: Studio starts from A, and later learns for each person when to ask, on top of a base everyone shares, so nobody starts from nothing. This draft does A. Nothing learns yet; that is a piece of work of its own, with its own plan, score and golden pair. Whatever it learns must never take away a question that a scene asks for with `ask_first`.

## What Remains After This Plan

- Studio learns nothing about the person using it. See "Scenes that never say it".

- Reading the kind of a change from plain words is Studio's (`lib/kindOfChange.ts`), in English, by a list of words. It errs towards asking: "make the red jug bigger" is taken for a look as well as a size. Wording that gets past it is still caught when the AI answers, before anything changes.
- "Put the cup on the table" counts as moving the cup. That it also changes what is on the table is not asked about.
- Only Studio keeps to the word. Other tools and agents that change a scene's text can ask the same function, and none of them does yet. A running program that changes a thing does not ask either.
- Studio does not say that a kind is mistyped; it asks about everything on that thing.
- The house AI is a stand-in in every test. The real one was not tried.
- Only the first world of a scene is looked at, as with the rest of what Studio works out about things.
- A door (`portal`) cannot say the word. Studio says so.
- `.hsplus` scenes carry the word and are checked. The export warning is for `.holo`.

## How Studio works out which thing

Status: private trial, 2026-12-25. Studio only. Not reviewed.

When somebody says what to change, Studio works out which thing they mean before the house AI is asked. It stops at the first of these that settles it.

1. The words: "the middle lamp", "all the cups", "the second rose", "the cup by the kettle". With no window in the scene, "the stool by the window" is the one called "Window Stool". When two are just as near, just as far left or just as big, the words have not settled it, and steps 4 and 5 follow.
2. What was just tapped or changed: "it", "this one", "the others too", "bigger".
3. The scene: there is only one bench.
4. A guess, said out loud, with the others one tap away. Another pick starts from the scene before the guess.
5. A question, only when something might be lost and the choices do not look the same. Nothing is changed until it is answered.

What is known to be safe is listed: how a thing looks, its size, and where and how it stands or moves. Any other change might lose something, so a way of saying it that nobody thought of gets a question and not a guess. A mark put on a thing for good, and a thing that something is poured into, count as changed too.

- A thing that is not in the scene is said, and the AI may still be told to try.
- A request for something new, or about the whole scene, goes to the AI as before.
- The AI is told which things to change, by names the scene has. If its answer changes anything else that was there, Studio says so.
- No AI decides any of this, and nothing more is sent anywhere. The same words about the same scene give the same answer.
- A tap means the whole thing. Its parts are reached by name.

`lib/whichOne.ts` finds the things, `lib/askFirst.ts` says and offers, and the 3D window's `utils/tapped.ts` reports a tap.

This errs towards asking: "wipe the cup" gets a question. A safe word used for something that cannot be undone still gets a guess that is said ("make the cup a bowl"), and something new put on a thing goes to the AI ("add a handle to the cup").

Not done: only English, only the first world of a scene. "Left" and "right" are the scene's own and not the view's, so they are the other way round from behind. Shapes with no name in the scene cannot be meant. The real house AI was not tried. One more known limit: "all but the left one" — when two things are equally far left, both are left out, and nothing says so.
