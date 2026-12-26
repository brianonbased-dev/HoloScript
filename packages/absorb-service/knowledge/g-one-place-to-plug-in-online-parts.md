---
id: HABS.G.15
class: EXPIRE
provenance:
  type: observation
  ref: 'the split of local search from the online tools at a932b78d, by Claude, 2026-12-26; src/local.test.ts'
  date: 2026-12-26
trigger:
  kind: event
  detail: 'src/engine/online-port.ts changes, or the local tools move to their own package'
confidence:
  score: 0.8
  importance: 7
  level: experimental
status: active
---

**HABS.G.15**: Local search asks one place for anything online, and works when nothing is there.

- **Rule:** only the `online.ts` files may call out. They connect themselves to `src/engine/online-port.ts`. No file that `src/local.ts` reaches may import one.
- **Easy to miss:** a list of tools did not show every way out. Two were found only by reading what the local door reaches: a page address given to `holo_absorb_repo`, and a Python helper that could download its base model. The background worker also loaded the online door by name.
- **Prevention:** the test follows the real imports and also checks the online door, which must fail the same checks. Its first version missed a third of the files and passed; it now stops on an import it cannot follow.
- **Measured once, built package:** with a shared server set, the local door made 0 calls and the full door 2. Loading took 83 ms and 74 MB, against 276 ms and 129 MB.
- **Not covered:** the encoder worker file still holds the online encoders, though local search cannot ask for them. The local door still needs `@holoscript/core` and `@holoscript/holoembed`.
