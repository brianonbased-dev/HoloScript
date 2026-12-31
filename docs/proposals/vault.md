# Vault: how a program says which keys it uses, and where they are kept

Status: Joseph approved the word `vault` on 28 December 2026 ("Add vault"). Built on a local branch. Not cleared by a reviewer who is not Claude. It is step 2 of the HoloKey language design (#771).

A **vault** names a place in HoloKey where keys are kept, and the keys this program expects to find there. It holds none of them.

```holo
composition "Shop" {
  vault "House" {
    tier: "device"
    owner: "infra"
    serves: ["vault:OPENAI_API_KEY", "infra://mcp/GITHUB_TOKEN"]
  }
  object "Helper" {
    @needs_key { ref: "vault:OPENAI_API_KEY", purpose: "answer questions" }
  }
}
```

- `tier`: `"device"` is sealed in the machine's own chip. `"store"` is the encrypted house store.
- `owner`: the owner name HoloKey uses, such as `infra`. It is what the program expects, and it proves nothing. The owner is still whoever is signed in when the key is used.
- `serves`: pointers written out in full: `vault:NAME`, `infra://NAME` or `infra://group/NAME`.

It goes at the top of a `.holo` or `.hsplus` file, or directly inside a composition.

## What is refused (`HS1017`)

- no name, tier, owner or list of pointers
- anything in `serves` that is not a pointer
- anything else in the block, or a setting written twice
- two vaults of one name, or a key listed twice, since a key has one home
- a vault somewhere nothing reads it, such as inside an object
- a `@needs_key` for a key that no vault in the program serves

A program without a vault may still use `@needs_key`, as before. No message repeats what was written, because it may be a key.

## What Remains After This Plan

- It is checked, not used. Nothing at run time reads the block yet, so a vault does not fetch, lend or guard a key. `@needs_key` still does its own fetching.
- Exporters copy the block out like any named block. An exported scene can show the vault's name and its pointers, never a key.
- The check cannot know whether HoloKey really has the key, or whether the tier and owner are true.
- No car vault. A car vault must name what makes it destroy its keys, and who may order that is still an open question in the HoloKey plan (#770).
- `borrow` is the next step (`borrow.md`). `revoke` (`revoke.md`) comes after it. `burn` is the last, a new word that needs its own yes.
- `.hs` files do not know the word.
