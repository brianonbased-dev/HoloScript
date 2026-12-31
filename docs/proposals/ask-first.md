# Look first, ask last

**Ruling, 2026-12-31. This is to be a word of the language, not only something Studio does.** Joseph's words: ""ask first" and "first visit" should be apart of the language in every litteral form including studio and ai features if its in the language it ccan be used in many places". So the line below, "no change to the language", is how it stands today and not where it is going.

## The golden pair

Golden first: the pair came before any code, and another AI family has agreed to it.

- The new word: `ask_first`. A scene, or one thing in it, says which changes need a question before anything is changed. Whoever makes the change keeps to it: Studio, the house AI, an agent, a tool, a running program.
- The small program: `packages/core/src/compiler/__tests__/golden-output/new-words/proposed/ask-first-kitchen.holo`
- Its right answer: `ask-first-kitchen.answer.md` beside it. **Agreed by Gemini (Google), 2026-12-31.** Not built yet.
- Not in the pair: working out which thing somebody means. That stays in Studio until it has a pair of its own.

## As it is today

Status: private trial, 2026-12-25. Studio only, no change to the language. Not reviewed.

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
