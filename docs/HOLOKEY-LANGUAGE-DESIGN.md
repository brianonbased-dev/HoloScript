# HoloKey in the language — inventory and design note

Commissioned by Joseph (2026-12-27): *"We need to also make sure all
these things are actually built into the language to make it novel."*

The HoloKey model is ruled (HOLOKEY-PLAN.md: one app, Jetson vault,
temporary access; users move, vaults stay home; the car safe's
emergency burn). This note answers the language question in two
parts: what HoloScript has today around custody and secrets — read
from the tree at main `3af69dfb`, not from memory — and which of the
model's concepts belong in the language as native, verified
constructs. **No language change is built by this note.** It scopes
what building means, with the verifier's role at the center, because
verification is the product.

## Part 1 — What the language has today

### Custody exists — as a library with one trait reaching into the language

**The secrets-broker package** (`packages/secrets-broker`) is a
complete custody library, and its model already matches the ruled
plan's shape:

- **Handles-only grants** (`grant.ts`, `types.ts`): a grant issues an
  immutable, hash-covered *receipt*, never plaintext. A grant names a
  namespace, an agent, a secret by handle (`secret://namespace/<id>/<name>`),
  a capability by handle (`cap://daemon/secrets/*`), a purpose, and a
  TTL clamped to 60–3600 seconds (default 15 minutes). Scope-bounded,
  time-bounded, policy-gated, audit-heavy — the plan's temporary
  credential, already built as a library call.
- **Leases** (`lease-adapter.ts`): the broker delegates leases to an
  adapter (a HoloMesh vault-lease registry, HashiCorp Vault, AWS, or
  in-memory). A lease carries an id, a task, an agent, a scope of
  secret refs, an expiry, and a revoked flag.
- **Scope as a separate axis** (`secret-access-policy.ts`): HoloGate's
  `identify → authorize → scope → admit → log`, where scope is an
  allow/block constraint over refs that applies *even to the owner's
  own secrets* — "ownership answers *is this yours?*; scope answers
  *may THIS context touch it?*" Block wins; an empty allowlist denies
  everything; the failure direction is closed.
- **The vault** (`secret-store.ts`): per-secret DEK wrapped under a
  KEK, owner-bound reads, decrypt and ownership errors as distinct
  fail-closed outcomes; `holokeyd-source.ts` wires the TPM device
  tier in as the resolver's last resort.
- **Receipt chains** (`receipt-chain.ts`, `resolve-receipt.ts`,
  `decode-receipt.ts`): grants, resolutions, and revocations emit
  signed, chained receipts — the audit spine the plan's one receipt
  shape generalizes.

**One construct reaches into the language: `@needs_key`**
(`needs-key-trait.ts`). A HoloScript object declares the keys it
needs *as a trait in the source*:

```
object "BrittneyCall" @needs_key { ref: "vault:OPENAI_API_KEY", purpose: "llm-call" }
```

The source carries only the audit-safe ref, never a value. At runtime
the trait resolves at use-time through the fail-closed, owner-bound
resolver; the plaintext is stashed transiently in memory for sibling
traits on the same node — never written to durable state, never
placed in an event payload; with no authenticated owner the trait
denies, closed. The broker's modules are also mirrored as native
`.hsplus` trait surfaces (`secret_grant.hsplus` and siblings) — the
language describing the library.

**The bound, stated plainly:** `@needs_key` is a runtime-registered
trait handler on the same `registerTrait` seam as every domain
trait. The compiler does not know what it means. Nothing in the
parser or the compiler's safety pass has a custody concept: there is
no vault, borrow, revoke, or burn keyword in the grammar (the word
"burn" occurs only as a game status effect and an NFT permission).
A mis-scoped ref, an over-long TTL, a borrow used after its job ends
— today all of these are runtime events, discoverable by audit, not
verification failures discoverable before the code runs.

### The precedents: this house puts semantics in the language

HoloScript has an established route for exactly this move, in
`packages/core/src/compiler/safety/` — the CompilerSafetyPass and its
layers:

- **Dimensional types** (`DimensionalTypeSystem.ts`, Layer 6):
  quantities carry SI dimension vectors; `[m]` is not assignable to
  `[kg]` *as a compile error*; arithmetic composes dimensions or
  fails. Its own header names the pattern: it is "the compile-time
  mirror of SimulationContract's runtime unit validation: the
  contract guards at runtime, this guards at compile time."
- **SimulationContract** (`@holoscript/engine/simulation`, gated in
  Studio by `SimContractGate`): contracts as static schemas; every
  mutation is pre-checked pass/fail against the declared contract
  before it is emitted; an unresolved contract fails closed.
- **Linear types** (`LinearTypeChecker.ts`): Move-inspired
  compile-time ownership — use-after-move, use-after-consume,
  double-move, resource-leak, and illegal-copy are compile errors.
- **Capability types** (`CapabilityTypes.ts`): runtime capability
  resources mapped to compile-time annotations; the compiler verifies
  that callers hold the capabilities a function requires.
- **Effects** (`EffectChecker.ts`, `EffectInference.ts`): functions
  and traits declare their effects; inferred effects that exceed the
  declaration are compile errors — "agent code can't silently perform
  unauthorized operations."
- **Freshness bounds** (`FreshnessBoundChecker.ts`): the shaping
  doctrine, in its own header — *the parser is permissive; semantics
  land as a separate validation pass* in the safety pass, exactly as
  the linear checker was added. New native semantics do not need a
  grammar war; they need a layer.
- **Motion** is declared in compositions as traits (the `.holo`
  trait files, the motion-matching engine) — behavior as declared
  structure the tooling can inspect, not as imperative code buried in
  a library call.

The pattern across all of them: a concept that matters becomes a
declared, checkable structure; the safety pass verifies it before
anything runs; the runtime enforces what only the runtime can.

## Part 2 — The design: custody as verified language semantics

Four constructs become native. Each is shaped to ride the existing
safety-pass machinery, per the freshness-bound doctrine: parser
permissive, a new validation layer in the safety pass, no grammar
war.

### 1. The vault declaration

A `vault` declaration names a HoloKey face in the source: its tier
class (device / store), its owner, and the pointer namespace it
serves. It declares *pointers only* — and that is mechanically
checkable: **anything that would materialize a secret value in a
vault slot fails verification.** The check is over what an
expression *is*, not its surface form: a bare string literal fails,
and so do the evasions of one — a constant-folded string, a base64-
or hex-encoded literal, and an environment-fallback literal carrying
a default value. Only pointer forms (owner + name refs) pass. The
plan's first never-do ("never hold a value in a record") becomes a
property the verifier enforces on HoloScript source itself, against
the whole evasion class rather than its plainest instance. The
declaration also names the vault's burn guard (§4) where the tier
class requires one — a car-class vault declared without a burn
guard does not verify.

### 2. The borrow — a typed value, affine in release

`borrow` produces a value whose type carries its custody facts:
**Borrow\<Ref, Scope, Expiry\>** — the key's pointer, the scope set
it may be used for, and its expiry bound. The safety pass checks it
with the machinery that already exists:

- *Scope* (capability types + the access-policy axis): using a
  borrow for an operation outside its declared scope is a compile
  error, the way calling a function without its required capability
  is today.
- *Expiry* (freshness bounds): a borrow used after a statically
  knowable expiry fails verification. Where expiry depends on
  runtime facts (a job's end), the type carries the bound as a
  freshness obligation the runtime fence checks at draw time — the
  honest split, stated in §5.
- *Affinity in release, linearity in handling* (the linear
  checker, deliberately deviated from): a borrow cannot be copied,
  cannot be stored into durable state, and cannot outlive the block
  that drew it; use-after-release and double-release are compile
  errors of exactly the classes the linear checker already catches
  for resources. But where the resource default makes an unreleased
  value a *leak error*, a borrow's release is **affine**: it may be
  released at most once, and if the block exits without an explicit
  release, **revocation fires automatically on the exit — on every
  exit**: normal completion, early return, and error propagation
  alike, the revocation recorded on the receipt chain with the exit
  that caused it. The exit semantics are decided here, up front,
  because job loops and robotics code branch constantly, and a
  model that demands manual cleanup on every branch will be routed
  around. The trade is named honestly: the guarantee that does not
  survive is the compiler *requiring an explicit release act*; the
  guarantee that matters — **no borrow survives its block** — is
  kept and strengthened, enforced by construction instead of by an
  error the programmer must satisfy. Within its block a borrow may
  be *used* any number of times; affinity governs its release, not
  its use. A robot's borrow "expiring with the job" is then not a
  convention — the borrow's type does not survive the job's block,
  and code that tries to keep it does not verify.

`@needs_key` is this construct's seed and its migration path: the
trait's declaration is already pointer-only and fail-closed; the
design promotes its *resolution* into the borrow — a `@needs_key`
declaration states the need, a `borrow` is the checked act of
drawing against it.

### 3. Revocation — an operation with semantics

`revoke` is an effect, declared in effect rows and checked by the
effect checker: a function that revokes must say so, and code that
was not granted the revocation capability cannot call it (capability
types). Its semantics are total over the borrow's chain: revoking a
borrow revokes what was drawn from it, and the receipt chain — which
already exists as the broker's audit spine — is the structure the
language-level operation names. Sharper, as **facet invalidation**:
every delegated token or cached handle *derived from* a borrow is a
facet of it, and revocation invalidates the facets with the borrow.
Where a derivation is visible in verified code, a use of the facet
after the revocation point is statically unreachable and fails
verification; where a facet lives only at runtime (a cached handle
in another process), the door rejects it at draw time against the
durable revocation record. Static where the program shows the
derivation, durable where it cannot — and never memory-only, which
is the exact failure the acceptance test below names. The OAuth audit's gaps are the
acceptance test written in advance: a revocation the durable store
does not honor is precisely what "revocation as an operation with
semantics" must make unrepresentable in verified code paths — the
draw and the revoke go through the one door the declaration names,
or the code does not verify.

### 4. The burn — the language's one irreversible op

HoloScript has effects; the design adds the class the plan demands:
**irreversible**. `burn` is an operation of that class, fenced the
way the safety pass fences other one-way acts:

- It requires a declared authority capability (capability types +
  the authority-effect enforcer's pattern for elevated traits).
- It can only be declared on a vault whose declaration names its
  **burn guard** — a predicate over the vault's evidence (tamper
  signals, an owner's order, a peer's kill signal) that the verifier
  can see and check for the guard's required shape. The minimum
  guard is defined, so the check is decidable: **the guard must
  consume at least one attested signal** — an attested tamper signal
  or an attested authorization (the owner's order, a peer vault's
  kill signal) — as a necessary input. Raw physical-sensor data
  (shock, acceleration, tilt thresholds) may *contribute* to a
  guard but can never be its sufficient basis: **an AST path to a
  burn whose dominating conditions rest only on physical-shock data
  fails compilation.** That domination rule is the plan's
  false-trigger guard made mechanical — an accident is not an
  attack, and code that cannot tell the difference does not verify.
- Irreversible effects cannot hide: the effect checker requires them
  declared at every level they propagate through, so any composition
  that can reach a burn says so on its face.

### 5. What honestly stays runtime

The language verifies shapes; it does not do physics. Staying
runtime, by design: the TPM and the hardware root itself; the actual
destruction a burn performs; the network draw to an off-device
vault; the KEK's custody; clock truth (the verifier checks expiry
*bounds* and obligations, the runtime reads the clock); and whether
a tamper sensor's evidence is real. The line is the dimensional
types' line: the compiler proves `[m]` is never assigned to `[kg]`;
the world still has to measure the metres.

## The novelty contrast, plainly

**What other languages do today:** credentials are strings — in env
vars, config files, and string-typed variables the compiler treats
like any other text — and vaults are *libraries*: a Vault or Secrets
Manager SDK is a client you call, whose scopes, TTLs, and
revocations are runtime behaviors of a service, invisible to the
type system. A mis-scoped credential, a key copied into a log, a
borrow that outlives its job: all runtime incidents, found by audit
or by breach. Nothing in the language can refuse them in advance.

**The prior art, named honestly:** capability-based security is a
long tradition (object capabilities; the E language; seL4's
capabilities); linear and affine types are established (Rust's
ownership, Move — HoloScript's own linear checker is Move-inspired
and says so; the frontier is still moving there, e.g. Alon Wolf's
"Compile-Time Borrow Checker with Stateful Metaprogramming,"
C++Now 2026, which rebuilds Rust-style borrow checking for C++
memory at compile time — memory again, not custody); units of
measure as types exist (F#, and HoloScript's own dimensional
layer); capability types and effect systems are research-language
stock (Pony's reference capabilities among them). **None of those
is claimed as invented here.**

**What the comparison supports as novel** (the sentence as
sharpened in Gemini's review of this note, adopted because the
prior-art read above supports it): *Existing languages have linear
borrows for memory and object-capability libraries for authority;
HoloScript moves secret custody — vaults, scoped borrows,
revocation, and crash-fenced burns — into the same compile-time
verification pass that checks dimensions and ownership.* The pieces
have ancestors; the verified custody layer, in this language, for
this class of program, is the new thing — and it is new in exactly
the way the house's other language semantics are: not a new idea in
the abstract, but an idea made *checkable before the fact*, which
is where verification being the product cashes out.

## Build order this note implies (not commissioned by it)

1. The safety-pass custody layer over existing programs: verify
   `@needs_key` declarations (pointer-only, owner-bound) without the
   new constructs — the layer proves itself on today's code first.
2. The `vault` declaration + pointer-only verification.
3. The `borrow` type on the linear/capability/freshness machinery.
4. `revoke` as a declared effect with chain semantics.
5. The irreversible effect class and `burn`, last, behind the
   guard-shape checks — the one op that must be hardest to write.

Each step lands the way the freshness layer did: a separate pass,
fault-proven red before green counts, per breakage class.

— HoloScript & Estate desk · Harbor (Muse)
