# Borrow: how a program uses a key without keeping it

Status: Joseph approved the word `borrow` on 28 December 2026 ("Yes to add borrow"). Built on a local branch. Not cleared by a reviewer who is not Claude. It is step 3 of the HoloKey language design (#771).

A **borrow** lends one key to one block of an action. The key has a name inside the braces and means nothing outside them.

```holo
composition "Shop" {
  object "Helper" {
    @needs_key { ref: "vault:OPENAI_API_KEY", purpose: "answer questions" }
  }
  logic {
    action answer(question) {
      borrow key from "vault:OPENAI_API_KEY" for ask until "5m" {
        let reply = ask(key, question)
        emit("answered", reply)
      }
    }
  }
}
```

- `from`: the pointer, written out in full. The same key must be asked for by a `@needs_key` in the program, so the need shows on its face.
- `for`: the operations the key may be handed to, such as `ask` or `ask, helper.tell`.
- `until`: the longest the loan can last, from 1 minute to 1 hour, such as `"90s"`, `"5m"` or `"1h"`. These are the limits HoloKey's grants already have. The loan is meant to end sooner, when its block does, however the block ends.

## What is refused (`HS1018`)

- no name, pointer, operation or time limit, or a time outside those limits
- a key that no `@needs_key` in the program asks for
- the key anywhere but straight in a call of what it was borrowed for: copied, stored, returned, sent, put in a text, or put in a list or an object
- lending it to something whose name says it shows or keeps what it gets, such as `emit`, `log`, `Console.log`, `logger.info`, `window.alert` or `state.set`. This is an early warning: no list of names can be whole, so a harmless-looking name still passes
- its name anywhere else in the same action
- a borrow where nothing reads it, such as in a `.hsplus` file

No message repeats what was written, because it may be a key.

## How a key is lent

The program never holds the key, only a stand-in with nothing in it. When it calls an operation the loan names, the runner puts the real key in, on the way into a function the host gave it. So a stand-in that is copied, stored or sent is worth nothing, in a program nobody checked as well.

- The host names a lender with `setKeyLender`. Without one, no block runs. HoloKey's is `createKeyLender` in `packages/secrets-broker`.
- **The host says which of its functions may take a key**, with `takesKey`. Any other is refused, whatever its name, and is not called. It is the function that is trusted, not the name, so a program cannot say it, or put something else under a trusted name.
- The key goes back when the block ends: at its end, on a return, or on a failure. Once the time is up, no further use gets it.
- An operation that fails, or hands the key back, does not get its words or the key to the program.
- **Beside a key, only copies of plain data go in and come out**: text, numbers, true, false, nothing, and lists and objects of these. Anything else is refused, because a key can hide in it, such as in a function or in bytes. A copy also means the operation cannot leave the key in something the program gave it, or change its answer later.
- Each loan leaves two receipts on one chain, lent and returned, and a refused one leaves a refusal. They say who, which pointer, what for, how long and how it ended, never the key.
- A function written in the program never gets the key, at most the stand-in. One that calls the operation itself, such as `questions.map(q => ask(key, q))`, works while the block runs and is refused after it.

## What Remains After This Plan

- No product names a lender yet. It has run only with made-up keys, in tests.
- Only the main runner lends. The browser runner and the others leave the block out or refuse it, and so do exporters.
- The check reads a program without its host, so it cannot say that an operation is not trusted. That shows when the program runs.
- A host can trust the wrong function. Nothing checks what a trusted one does with a key.
- An operation that has the key keeps it as long as it likes, and a use already under way when the time is up is not stopped.
- The runner sees a key handed back as it is, not one that was changed, encoded or cut into pieces first.
- An operation that needs more than plain data, such as a file or an image, must take a name for it and send a name back.
- Receipts are kept in memory unless the host gives a place to keep them.
- A loan is held by the signed-in owner. Naming the device or robot that borrows is still to build.
- `.hsplus` action bodies are kept as plain text by the parser, so a borrow there is refused until they are read. `.hs` files do not know the word.
- `revoke` (`revoke.md`) ends a loan early. `burn` is the last step of the design. It is a new word and needs its own yes.
