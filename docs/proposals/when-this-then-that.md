# Proposal: when this, then that

Status: waiting for Joseph. No code is written. The language spec's
[no-break policy](../spec/holoscript-spec-v0.1.md#no-break-policy) asks for this page first.

## What changes

**No new words.** HoloScript already has them:

```holo
object "Ball" {
  geometry: "sphere"
  color: "#cc3333"
  on_click() { this.color = "#2255cc" }
}
```

Today the `.holo` reader accepts this, reports no error, and throws away everything between the
braces. The change is that it keeps what is inside when it can read it. When it cannot, it skips it,
exactly as today.

The first version acts on three moments: `on_click`, `on_hover_enter` and `on_hover_exit`, in every
spelling the reader accepts now (`onClick`, with or without `()` or `:`).

It can do one kind of thing: change how something looks. That is `color`, `scale`, `position`,
`rotation`, `opacity`, `emissive`, `emissiveIntensity`, `animate` and `animSpeed`, plus `visible`,
which the window does not draw yet and would learn.

## Why

- In Studio, "turn blue when I click it" does nothing. It is first on the house build list.
- The docs already teach these words (HoloSchool lesson 1.7, the objects guide), so people and AIs
  write them and nothing happens.
- Measured on 2026-12-22: 18 of 18 reactions written inside an object, in many spellings, were read
  without an error, and all 18 lost what was inside.
- The reader already understands the same lines. In a scene's `logic` block, `this.color = "#2255cc"`
  is kept whole.

## Examples

```holo
// Click the button, the lamp lights up.
object "Button" {
  geometry: "cylinder"
  on_click() { Lamp.emissive = "#ffee88" }
}

// Grow while pointed at.
object "Star" {
  geometry: "star"
  on_hover_enter() { this.scale = 1.3 }
  on_hover_exit() { this.scale = 1 }
}

// Click once for blue, again for red.
object "Ball" {
  geometry: "sphere"
  color: "#cc3333"
  on_click() { this.color = this.color == "#cc3333" ? "#2255cc" : "#cc3333" }
}
```

## Rules

- **It never runs code.** A shared scene can come from a stranger, so the window follows only the
  short list above. It does not call functions, open addresses or fetch anything.
- **Anything else is named on the page,** as now: "Studio can't show this yet: ...". If one line of a
  reaction is not on the list, none of that reaction happens, so nobody gets half of it.
- **A click changes only what that visitor sees.** The saved scene is unchanged, and opening it again
  starts from the beginning.
- **A click stays done** unless the scene says how to go back.

## What existing files would break

None should. Every file that parses today keeps parsing, because what cannot be read is still
skipped. What is kept goes in a new place beside the old one, so exports to other engines get exactly
what they get now.

Of 1,973 `.holo` files in the repo, 121 hold 795 reactions of every kind. The reader could follow 438
of them and not the other 357, which are mostly longer programs. (Counted by a quick script that
finds the braces, so take these as close, not exact.) Only 4 do nothing but set a look to a fixed
value, and none of those 4 is a click.

## The test

Written and frozen before the code:

1. **Nothing else moves.** Read all 1,973 files before and after. The result must be the same for
   every one, apart from the new place.
2. **Asks in a real browser:** click, click again, point, stop pointing, change another thing, start a
   movement, on a computer and by touch at phone size. Each compares pictures before and after, with
   the pointer checked to be on the thing. A click beside it must change nothing.
3. **Refusals:** a function call, a web address and an endless loop inside a reaction. None may run,
   and the page must name each.
4. **Faults planted** in each part must turn a test red.

The reader is shared code, so a reviewer who is not Claude must clear it.

## What remains after this plan

- Picking up, falling, following a path, timers, coming near, sound and score.
- `.hsplus` files, the browser runtime, old Studio and exports to other engines.
- Pressing things with a keyboard or a screen reader. A 3D window gives neither anything to land on,
  so this needs its own answer.
- Whether the real house AI writes these words well. It has not been tried.
