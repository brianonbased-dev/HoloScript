# Revoke: taking a borrowed key back

Status: Joseph approved the word `revoke` on 28 December 2026 ("Yes to add revoke"). Built on a local branch. Not cleared by a reviewer who is not Claude. It is step 4 of the HoloKey language design (#771), on top of `borrow` (`borrow.md`).

A loan already ends by itself, when its block does or when its time is up. A **revoke** ends it sooner.

```holo
composition "Shop" {
  object "Helper" {
    @needs_key { ref: "vault:OPENAI_API_KEY", purpose: "answer questions" }
  }
  logic {
    action answer(question) {
      borrow key from "vault:OPENAI_API_KEY" for ask until "5m" {
        let reply = ask(key, question)
        revoke key
        emit("answered", reply)
      }
    }
    action stop() {
      revoke "vault:OPENAI_API_KEY"
    }
  }
}
```

- `revoke key`, in the block the key is lent to, gives it back now. The rest of the block runs without it.
- `revoke "vault:KEY_NAME"`, in any action, takes that key back from every loan of it. This is the one for a stop button.

## What is refused (`HS1019`)

- a name that is not a key borrowed around it, or anything that is not a pointer written out in full
- a key that no `@needs_key` in the program asks for
- a use of the key after the revoke, in the same steps
- a revoke where nothing reads it, such as in a `.hsplus` file, because the key would stay lent

A revoke inside an `if` may or may not have run, so a use after that `if` passes the check. If the revoke did run, that use is refused when it happens.

## When it runs

- The next use of a key that was taken back is refused, and its block fails.
- One key can be spelled three ways (`vault:X`, `infra://X`, `infra://mcp/X`). A revoke takes back all of them.
- A loan that is still being made when its key is taken back is not made.
- Each loan it ends leaves a receipt that says it was revoked, and the revoke leaves one of its own, also when nothing was lent. All are on the same chain as the loans.
- If the lender cannot say it took the key back, the step fails. It never fails quietly.
- It ends loans. It does not stop the key itself: a later `borrow` is a new loan. To stop a key for good, replace it where it was made.

## What Remains After This Plan

- **It reaches only the loans of one lender, in one running program.** A loan in another process or on another device is not ended. That needs the HoloKey service every device asks, which is not built. Until then a revoke must not be shown to anyone as reaching their other devices.
- An operation that already has the key keeps it, and a call under way is not stopped.
- Any program the host runs can take back a key its own signed-in owner lent. The check asks for a `@needs_key`, but a program nobody checked can skip that. The worst it can do is end a loan early.
- No product names a lender yet, so nothing is lent or taken back in one. It has run only with made-up keys, in tests.
- Only the main runner knows the word. The browser runner and the others, and the exporters, leave it out or refuse it.
- `burn` is the last step of the design. It is a new word and needs its own yes.
