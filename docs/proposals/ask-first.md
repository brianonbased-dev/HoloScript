# Look first, ask last

Status: private trial, 2026-12-25. Studio only, no change to the language. Not reviewed.

When somebody says what to change, Studio works out which thing they mean before the house AI is asked. It stops at the first of these that settles it.

1. The words: "the middle lamp", "all the cups", "the second rose", "the cup by the kettle".
2. What was just tapped or changed: "it", "this one", "the others too", "bigger".
3. The scene: there is only one bench.
4. A guess, said out loud, with the others one tap away. Another pick starts from the scene before the guess.
5. A question, only when something would be lost and the choices do not look the same. Nothing is changed until it is answered. Lost means removed or replaced, saved or painted over, marked for good (carved, burned, engraved), broken, or merged into something else.

- A thing that is not in the scene is said, and the AI may still be told to try.
- A request for something new, or about the whole scene, goes to the AI as before.
- The AI is told which things to change, by names the scene has. If its answer changes anything else that was there, Studio says so.
- No AI decides any of this, and nothing more is sent anywhere. The same words about the same scene give the same answer.
- A tap means the whole thing. Its parts are reached by name.

`lib/whichOne.ts` finds the things, `lib/askFirst.ts` says and offers, and the 3D window's `utils/tapped.ts` reports a tap.

These are known by their words. A way of saying it that is not on the list gets a guess that is said, or goes to the AI, and not a question.

Not done: only English, only the first world of a scene. "Left" and "right" are the scene's own and not the view's, so they are the other way round from behind. Shapes with no name in the scene cannot be meant. The real house AI was not tried.
