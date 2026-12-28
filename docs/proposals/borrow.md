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

## What Remains After This Plan

- It is checked, not lent. Nothing at run time lends a key yet. Until something does, the main runner refuses the block and does not run it. Exporters leave the block out or refuse it.
- Giving the key back at the end of the block, and the receipt for it, are run-time work still to build.
- The check cannot see what an operation does with the key it is given, or whether a call is still running when the block ends.
- What an operation gives back is not checked. An operation that returns its key would let it out.
- `.hsplus` action bodies are kept as plain text by the parser, so a borrow there is refused until they are read. `.hs` files do not know the word.
- `revoke` and `burn` are the next steps of the design. Each is a new word and needs its own yes.
