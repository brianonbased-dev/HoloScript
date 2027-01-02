# HoloScript error contract, v1

**The rule this adds: HoloScript can say no.** Without it nothing in the
toolchain can. `{{{@@@`, a SQL statement, a JSON document and an empty file all
parse as a successful empty composition in the npm core.

This contract is implemented in `holo_strict.mjs` as a layer over the existing
tokenizer and parser, so it ships without a grammar rewrite and can be absorbed
into the parser later keeping the same codes.

`compileToWASM` takes a composition or source text. Source is parsed with
`parseHolo` first and a failed parse throws (garbage such as `{{{@@@` used to
compile to the same artifact as a real composition); a value that is neither a
string nor a composition object throws a `TypeError` naming `HS1009`.

## Two modes, both documented

| Mode | Returns | For |
| --- | --- | --- |
| `parseTolerant(src)` | `{ ok: true, ast, diagnostics }` — whatever parsed, plus every diagnostic | Editors, language servers, partial input while typing |
| `parseStrict(src)` | `{ ok: false, ast: null, diagnostics }` if any diagnostic has severity `error` | CI, compilers, agent-generated code, anything that acts on the result |

Both modes run the same checks and report the same diagnostics at the same
places; they differ only in what they return. Tolerant never throws and never
hides a diagnostic. Strict never returns an AST it had to guess at.
`parseHolo` keeps its current signature so nothing breaks; `parseHoloStrict`
is the name that changes behaviour. (It used to fabricate trait nodes named
`"@"` and `""` from noise; it now throws on such input, e.g. `{{{@@@`, but
throwing is not a diagnostic, so `parseStrict` remains the contract.)

Both take an optional second argument:

- `knownTraits` — extra trait names for that call, for vocabularies core does
  not ship (a plugin's, a host's).
- `consentRules` — the caller's `.hs` `render_likeness` result: for each grant,
  the likeness sources the rule said yes to (`{ "grant_ava": ["face", "voice"] }`).
  See `HS1011`.
- `unknownTraits: "error"` — make `HS1006` an error, for a caller that wants
  invented traits refused (for example generated code checked against a closed
  vocabulary). The default is `"warning"`.

**Strict mode refuses what is not HoloScript**: empty, unbalanced, a token that
cannot start anything, a trait with no name, a parser error, or a source that
parses into nothing. It does not refuse a well-formed file over its trait
vocabulary (see `HS1006`).

## Codes

Every diagnostic carries `{ code, severity, message, line, column }` and an
optional `hint`. `line` and `column` are 1-based and point at a real place in
the source: the token the problem is about, or, for a trait, the `@` in front
of its name. Diagnostics about the whole file (`HS1001`, `HS1009`, `HS1010`)
point at line 1, column 1. Codes are stable: a new check gets a new code in a
minor release; renaming or removing one is a major release.

| Code | Severity | Means | Example input |
| --- | --- | --- | --- |
| `HS1001` | error | Source is empty — nothing but whitespace and comments | `""` |
| `HS1002` | error | A delimiter never closes, or closes with nothing open | `object Cube {` |
| `HS1003` | error | A token that cannot start a top-level item | `SELECT * FROM users;` |
| `HS1004` | error | Tokens exist, nothing parsed into the composition | `this is not holo at all` |
| `HS1005` | error | A trait with no name, including `@` alone | `{{{@@@` |
| `HS1006` | warning (both modes; error with `unknownTraits: "error"`) | Trait is in no known vocabulary | `@nope_xyz` |
| `HS1007` | error | The parser's own error, carried through (the parser's own code is kept when it has one, e.g. HS1005; only the first error on a token is kept) | `object Cube { position: [0, 1, 0]` |
| `HS1008` | warning | The parser's own warning, carried through | — |
| `HS1009` | error | Source was not a string | `parse(42)` |
| `HS1010` | error | The tokenizer or parser threw | — |
| `HS1011` | error | A likeness source (face, voice, body) without the `.hs` `render_likeness` rule's yes | `object "Ava" { @voice_print(grant: "g") }` |
| `HS1012` | error | A `way` block nobody could step into: a move with no label or icon, a view with no body, a ride into a thing with no `@viewable`, two of one name. Core's canonical validator only (`src/validation/WayCheck.ts`) | `way "Tour" { @view { kind: "first_person" } }` |
| `HS1013` | warning | A trait under an older name, read as the one it is now. Core's parsers (`src/validation/TraitAliases.ts`) | `@input_mapper` |
| `HS1014` | error or warning | A number outside its trait's listed range. An error when nothing real could have it (a weight below zero, a fraction above 1), else a warning and the scene opens. A plain `stays_at:` that is not true or false is a warning, and so is an environment's `humidity:` that is not a percentage. Core only (`src/validation/ImpossibleValueCheck.ts`) | `@physics(mass: -5)` |
| `HS1015` | error | A `@needs_key` that is not a plain pointer: a pasted, encoded, joined or looked-up value, no `ref`, or a setting nothing reads. The message never repeats the value. Core only (`src/validation/CustodyCheck.ts`) | `@needs_key { ref: "my-real-key" }` |
| `HS1016` | error | A real key pasted anywhere in the program, comments included, known by its maker's shape. The message names the kind and place, never the key. Core only (`src/validation/PastedKeyCheck.ts`) | `headers: "Bearer <a GitHub token>"` |
| `HS1017` | error | A `vault` without a name, tier, owner or list of pointers, with anything else in it, with a key already listed, or where nothing reads it; or a `@needs_key` for a key no vault in the program serves. `owner` is not checked and proves nothing. The message never repeats a value. Core only (`src/validation/VaultCheck.ts`) | `vault "House" { serves: ["my-real-key"] }` |
| `HS1018` | error | A `borrow` without a name, a pointer, the operations it is for or a time limit of 1 minute to 1 hour; for a key no `@needs_key` asks for; whose key goes anywhere but straight to those operations, or is named outside its block; or where nothing reads it, such as a `.hsplus` file. The message never repeats a value. Core only (`src/validation/BorrowCheck.ts`) | `borrow key from "vault:A" for ask until "5m" { state.copy = key }` |
| `HS1019` | error | A `revoke` that names no key borrowed around it and no pointer; of a key no `@needs_key` asks for; followed, in the same steps, by a use of the key; or where nothing reads it, such as a `.hsplus` file. The message never repeats a value. Core only (`src/validation/BorrowCheck.ts`) | `revoke key` then `ask(key)` |
| `HS1020` | error | An `ask_first` that names a kind of change there is none of. The kinds are look, size, place, contents, remove, or any. Core's canonical validator only (`src/validation/AskFirstCheck.ts`) | `ask_first: ["paint"]` |
| `HS1040` | error | Something stands after a number in a scene and would be lost. This row and those to `HS1051` are for a scene that is read with amounts on (`readAmounts`), and come from `src/validation/AmountCheck.ts` | `width: 5 stone` |
| `HS1041` | error | The word after an amount is not the sign of a unit, or a number is written as a text | `mass: 520 pounds` |
| `HS1042` | error | A unit of another kind than the setting takes | `mass: 5 m` |
| `HS1043` | error | A range where one number is needed | `mass: 4 to 6 kg` |
| `HS1044` | error | A range, or how far off a number may be, that is not written right | `width: 45 in ± 1 cm` |
| `HS1045` | error | A number, or a limit of it, that no real thing could have | `temperature: -500 °F` |
| `HS1046` | error | A number too large, too small or too long to hold | `mass: 1e400 kg` |
| `HS1047` | error | A setting written twice when one of them is an amount, a name twice in `amounts`, or two `amounts` on one thing | `mass: 3 then mass: 5 lb` |
| `HS1048` | error | `amounts` that is not a group, or a line in it that is not a name, a colon and a number | `amounts { flour 500 g }` |
| `HS1049` | error | A line of `amounts` of another kind than the same line in the template | `water: 300 mL over water: 325 g` |
| `HS1050` | error | A number with a unit after the end of the composition, where nothing is read | `} mass: 5 lb` |
| `HS1051` | error | Where an amount came from, written with a colon, empty, or over several lines; or a `source:` line that names no model file on a thing with an amount | `mass: 5 lb source: "scale"` |
| `HS1052` | warning | A weight in `@physics` or a temperature that the 3D window can not use as it is, so it draws with the nearest it can: 0.001 to 100000 kg, -273.15 to 5000 °C. Exports get the number as it was read. Core's canonical validator only (`src/validation/SceneAmounts.ts`) | `@physics(mass: 300000)` |

`HS1003` works from a deliberately short denylist of tokens that cannot begin a
top-level item in any reading of the grammar. A token missing from that list is
not reported, so adding grammar never turns a valid file into an error. The
cost is that some invalid files are caught by `HS1004` instead of `HS1003`,
which is the right way round. `;` is not on the list: core accepts it as a
statement terminator (`import "./x.holo";`).

`HS1004` counts any field of the composition AST as content except the fields
every node carries (`type`, `loc`, `provenance`) and the composition's `name`.
A construct added to the grammar therefore counts the day it lands.

### `HS1006` is a warning, in both modes

Decided 2026-10-07 by the requester of this layer, closing what was open
question 2. An unknown trait was an error in strict mode. Run over every
tracked `.holo` on that date, that rejected well over a hundred grammatically
valid files, most of them under `examples/`, whose only fault was a trait
missing from core's lists. Core's own validators treat an unknown trait as a warning: the parser
records any `@name`, and `ConfabulationValidator` calls it "a confabulation
risk but NOT always an error", because plugins add traits. Strict mode exists
to refuse garbage (non-HoloScript, empty, broken structure), not to be
stricter about the trait vocabulary than core is. So `HS1006` is a warning in
both modes, still reported at the trait's `@`, and `unknownTraits: "error"`
restores the refusal for a caller who wants it.

### What `HS1006` checks against

One function decides, for every surface: core's `isKnownTrait`
(`packages/core/src/validation/KnownTraits.ts`, exported from `@holoscript/core`
and `@holoscript/core/parser`). This layer, the canonical validator behind
`holoscript validate`, MCP's `validate_holoscript` and `hs_diagnostics`, the
language server, the linter and the `.hsplus` parser's `HSP001`, core's `parseHolo` (as a `warnings` entry with `code: "HS1006"`; the `HoloCompositionParser` class itself does not add it, so the canonical validator does not report it twice) and the legacy `HoloScriptValidator` (a `severity: "warning"` entry) all use it. A
trait is known if it is in any vocabulary core publishes, or declared where it
is used:

1. `VR_TRAITS` (`@holoscript/core/constants`).
2. The trait registry (`@holoscript/core/traits/trait-registry.json`).
3. `buildKnownTraitSet()`: VR_TRAITS plus Native2D panel, code-graph and
   runtime directive names.
4. The names of `DERIVED_TRAIT_SCHEMAS`: every trait declared by a `.holo`
   `@trait { ... }` file under `packages/core/src/traits`.
5. Declared in the same source: `@trait { name: "@x" }` or `trait X { ... }`.
   `@trait` itself is the declaration form, not a use.
6. Passed by the caller in `knownTraits`.

Names compare across spellings: `@fooBar`, `@foo-bar` and `@foo_bar` are the
same trait. Every surface checks parsed trait uses, not raw text, so an `@name`
in a comment is not a trait use. On the canonical path `HS1006` is a warning
and never changes the verdict or an exit code. On `.hsplus`, `HS1006` is the
authoritative report: the parser's own `HSP001` "Unknown directive" is not
repeated for the same `@`.

An unknown trait (`HS1006`) is not the `.hs` `@unknown` value: a struct field
that may be unknown, read with `load(record.field) ?? fallback`
(docs/spec/native-machine-v34.md). They share a word, not a meaning.

**If an older core without `isKnownTrait` is installed**, this layer falls
back to loading the lists above itself, and if none can be loaded `HS1006` is
skipped and every other check still runs. `coreInfo()` says which source was
used (`traitSources`) and whether the check is on (`traitCheck`); the corpus
test asserts the shared function is used inside this repo.

When the parser has read a trait name differently from how it is written,
`HS1006` says so, as a warning, and names the written form: that is a parser
defect, not a fault in the source. (The first known case, `@2d_canvas` read as
a trait named `2`, is fixed: the parser now reads digit-leading names whole.)

### `HS1011`: claim, then rule, then render

The likeness chain from `vision/avatar-format-breakdown.md` (known gaps 1 and 2):
the composition claims a grant, the `.hs` `render_likeness` rule decides, and
no trait renders on its own say-so. Three traits render a real person's
likeness: `@face_mesh` (face), `@voice_print` (voice) and `@body_scan` (body).
Each one is refused, at its `@`, unless all of these hold:

1. The trait itself holds no grant. `@voice_print(grant: "g")` is refused
   even when the rule said yes to `g`: that is fault #1, the voice going around
   the rule.
2. Its object claims a grant through the existing consent trait,
   `@consent_gate(grant: "g")` (`ConsentGateTrait.ts`).
3. The caller's `consentRules` says the rule returned yes for `g` and that
   source. The strict layer does not run `.hs`; the caller evaluates
   `render_likeness` and passes the yes-set, the same seam as `knownTraits`.
   With no `consentRules`, every likeness source is refused.

It is an error, so strict mode refuses the file. Tolerant mode reports the
same diagnostic and keeps the AST, as for every code. It is a new code rather
than a reuse of `HS1006` (a vocabulary warning, settled 2026-10-07) or of
`HS011` (a core legacy-parser code, outside this contract's `HS10xx` range).

## How it is enforced

`test/corpus.test.mjs` (`node --test`, the package's `test` script) holds the
layer to `corpus/manifest.json`:

- `corpus/valid/*.holo` — small hand-written files; must be accepted, with the
  object count in the manifest.
- `corpus/real/*.holo` — verbatim copies of real files from this repo (each
  entry names where it came from): quickstart examples, `@trait` definitions,
  scenes, imports ending in `;`, panels, domain blocks. Must be accepted with no
  error diagnostics. These exist because the first version of this layer
  rejected most of the repo's own valid files and the hand-written corpus did
  not notice.
- `corpus/warns/*.holo` — must be accepted by strict mode, with exactly the
  listed warnings (an unknown trait; a trait name the parser misread).
- `corpus/invalid/*.holo` — must be rejected with exactly the listed error
  codes, each at the listed line and column.

The layer is not run by core's vitest suite (`packages/core/vitest.config.ts`
excludes `strict/**`); run it with `node --test test/corpus.test.mjs` from this
folder.

### Planned, not built

A second runtime: compile `holo_strict.mjs` to WASM so the Python package can
call the same layer, with a Python corpus runner that must reach the same
verdicts as the Node one on every corpus file. None of this exists yet — no
WASM build, no Python runner. `holo_strict.mjs` already takes its tokenizer,
parser and vocabulary as arguments and uses no Node built-ins, so that it can
be compiled this way later.

## Known gaps

- **`HS1011` runs on both paths.** Core's canonical validator
  (`holoscript validate`, MCP `validate_holoscript`, the LSP) runs the same
  check as this layer (`packages/core/src/validation/LikenessCheck.ts`, wired
  into the canonical validator by PR #590) and refuses the
  `invalid/likeness-*` files at the same positions;
  `src/validation/__tests__/rejection-corpus.test.ts` asserts the canonical
  refusal, and `inspector-fault-suite.test.ts` beside it grades the full
  fault suite by name. (This entry previously listed canonical enforcement
  as missing; that was true when written and stopped being true with #590.)
- **Custom block keywords are accepted.** `blorp Thing { position: [0, 1, 0] }`
  passes: core's grammar accepts any word as the keyword of a domain block
  (`HoloDomainType` includes `'custom'`, "any user-defined block keyword"), so
  the AST holds a real block. Refusing it is a grammar decision, not a strict
  layer fix.
- **Real files that still fail.** Running every tracked `.holo` through core
  and this layer, the only files core accepts and strict refuses (outside this
  folder's invalid corpus) are JSON-shaped documents (most do not even parse as JSON) saved with a `.holo` extension
  (`examples/v5.0-hardened/`, some of `examples/v6/`,
  `packages/studio/holoscript-editor.holo`). Core accepts them as an empty
  composition; `HS1004` is right and core is wrong.
- **Traits nothing declares get a warning only.** Many real files use traits
  that no vocabulary above declares (`@interactable`, `@reactive`,
  `@ambient`, `@hand_tracked`, `@verified_view`, and more). Either core's
  vocabulary is missing them or the files use traits nothing defines; core's
  parser accepts any `@name`, so it cannot tell. Hosts that supply such
  traits pass them in `knownTraits`.

## Open questions — these are grammar decisions, not bugs

1. **Which constructs are actually implemented?** `zone Lobby { bounds: [10, 4, 10] }`
   parses to an empty composition, so the strict layer rejects it with
   `HS1004`. If zones are real grammar, that is a parser gap; if they are not
   yet, the error is correct.
2. **Which trait list is the truth?** The Python package's `list_traits()`
   advertises `@grabbable`, `@physics`, `@clickable`, `@color` and `@position`.
   The first three are in `VR_TRAITS`; `color` and `position` are properties,
   not traits, in every vocabulary core ships. Decide before either list is
   published again.

## Where this goes

The layer is a wrapper now so it can ship without a grammar change. Folding it
into the parser proper means moving `HS1002`, `HS1003` and `HS1005` into the
token loop, where they can carry exact spans, giving the lexer one column
convention (today words are reported 1-based and most symbols one column
early, and newlines inside strings are not counted), and making `HS1004`
unnecessary because the parser itself will have refused. Keep the codes when
that happens — the corpus is written against them.
