> Superseded by HoloScript Spec v0.1 (docs/spec/holoscript-spec-v0.1.md) where they disagree.

# File Formats

HoloScript is one general-purpose semantic systems programming language with three source
surfaces. Each currently owns a parser/runtime lane; those lanes are an implementation map, not
three domain DSLs and not a ceiling on the language.

The simplest mental model:

- `.hs` tells a logic/process story: computation, data, validation, and headless execution.
- `.hsplus` tells a behavior/effect story: state, traits, actions, events, agents, and resources.
- `.holo` tells a whole-system story: programs, environments, metadata, targets, and orchestration live together.

## Overview

| Extension | Purpose                    | Parser                | Best For                                                          |
| --------- | -------------------------- | --------------------- | ----------------------------------------------------------------- |
| `.holo`   | Whole-system composition   | HoloCompositionParser | Programs spanning environments, targets, services, and embodiment |
| `.hsplus` | Typed behavior and effects | HoloScriptPlusParser  | Agent logic, traits, reactive state, data pipelines               |
| `.hs`     | Deterministic typed logic  | Rust/WASM reader      | Policy and decisions that must come out the same every run        |

## Story-First Examples

These examples are useful when explaining HoloScript to someone who has not learned the syntax yet:

| If the user says...                                   | Show this file                                                                                                                                                                                           | Why it lands                                                                                                                                   |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| "I need to keep two business systems in sync."        | [`examples/pipelines/inventory-sync.hsplus`](https://github.com/brianonbased-dev/HoloScript/blob/main/examples/pipelines/inventory-sync.hsplus)                                                          | The file reads like a scheduled job: source, transform, filter, validate, sink.                                                                |
| "I want a scene that becomes interactive over time."  | [`examples/three-format-showcase/smart-gallery.hsplus`](https://github.com/brianonbased-dev/HoloScript/blob/main/examples/three-format-showcase/smart-gallery.hsplus)                                    | The same gallery gains templates, state, tap behavior, grabbable sculptures, and audio.                                                        |
| "I have sensors and want a live operational display." | [`examples/iot/holotwin-smart-farm.holo`](https://github.com/brianonbased-dev/HoloScript/blob/main/examples/iot/holotwin-smart-farm.holo)                                                                | MQTT sensors drive visible 3D state in a digital twin.                                                                                         |
| "I need simulation, agents, and robotics together."   | [`examples/novel-use-cases/05-robot-training-metaverse.holo`](https://github.com/brianonbased-dev/HoloScript/blob/main/examples/novel-use-cases/05-robot-training-metaverse.holo) (aspirational grammar) | One composition ties training, feedback, agents, and robotics targets into a product story; track parser status in the examples health matrix. |

Start with the use case, then show the format. The syntax makes more sense after the reader can picture the system.

## Format Selection Guide

| Use Case                        | Format    | Why                                        |
| ------------------------------- | --------- | ------------------------------------------ |
| AI-generated scenes             | `.holo`   | Declarative, scene-centric                 |
| Complete game levels            | `.holo`   | Templates, spatial groups, environment     |
| VR interactions, reactive state | `.hsplus` | @trait decorators, event handlers          |
| Agent behaviors, behavior trees | `.hsplus` | State machines, networking                 |
| Inventory sync from POS         | `.hsplus` | source → transform → sink                  |
| Social media monitoring         | `.hsplus` | Multi-source merge, LLM classify, branch   |
| Deploy health monitoring        | `.hsplus` | HTTP checks → alert routing                |
| Knowledge compression           | `.hsplus` | Filesystem source → LLM extract → MCP sink |

## Format Boundaries (Enforced)

`object` is not invalid in `.hs`. The old "object is invalid in .hs" rule is historical / pipeline-only.
compiler-wasm accepts `object Cube { @grabbable geometry: "x" }` in `.hs`.

Using spatial keywords such as `environment` in a pipeline file still produces a `SyntaxError`:

```yaml
SyntaxError: 'environment' is not valid in a pipeline context.
Use .holo for spatial compositions or .hsplus for behaviors.
```

| Concept          | .hs | .hsplus | .holo       |
| ---------------- | --- | ------- | ----------- |
| pipeline         | ❌  | ✅      | ✅ (inline) |
| source/sink      | ❌  | ✅      | ✅ (inline) |
| @trait           | ❌  | ✅      | ✅          |
| environment      | ❌  | ❌      | ✅          |
| spatial_group    | ❌  | ❌      | ✅          |
| template         | ❌  | ❌      | ✅          |
| object           | ✅  | ✅      | ✅          |
| state machine    | ❌  | ✅      | ✅          |
| networked_object | ❌  | ✅      | ❌          |

---

## Data Pipelines (in .hsplus and .holo)

A pipeline is a construct, not a format of its own: it goes in a `.hsplus` or `.holo` file, and `holoscript validate` refuses it in a `.hs` one ([FORMATS.md](https://github.com/brianonbased-dev/HoloScript/blob/main/docs/FORMATS.md)). Declarative data flow definitions. Describe **what** data goes where — the compiler decides **how** (Node.js, Python, Lambda, etc.).

```hsplus
pipeline "InventorySync" {
  schedule: "*/5 * * * *"
  timeout: 30s

  source POS {
    type: "rest"
    endpoint: "${env.POS_API_URL}/products"
    auth: { type: "bearer", token: "${env.POS_TOKEN}" }
    method: "GET"
  }

  transform MapFields {
    sku       -> productId
    qty       -> stock
    unit_cost -> costCents : multiply(100)
    name      -> displayName : trim() : titleCase()
  }

  filter StockChanged {
    where: stock != previous.stock
  }

  validate Inventory {
    productId : required, string, minLength(3)
    stock     : required, integer, min(0)
  }

  sink Storefront {
    type: "rest"
    endpoint: "${env.STORE_API}/inventory"
    method: "PATCH"
    batch: { size: 50, parallel: 3 }
  }
}
```

### Pipeline Blocks

| Block       | Purpose                                                     |
| ----------- | ----------------------------------------------------------- |
| `source`    | Where data comes from (rest, filesystem, mcp, stream, list) |
| `transform` | Reshape data (field mapping, LLM, MCP tool, HTTP)           |
| `filter`    | Conditional pass-through (`where:` expression)              |
| `validate`  | Schema enforcement (required, string, min/max)              |
| `merge`     | Combine multiple sources (concat, zip, dedup)               |
| `branch`    | Route records to different sinks (`when`/`default`)         |
| `sink`      | Where data goes (rest, webhook, mcp, filesystem)            |

### Compilation Targets

| Target       | Output                               |
| ------------ | ------------------------------------ |
| `node`       | ES module that keeps its own time    |
| `python`     | Async script with APScheduler        |
| `lambda`     | AWS Lambda handler + CloudWatch rule |
| `docker`     | Dockerfile + entrypoint with crond   |
| `kubernetes` | CronJob YAML manifest                |

### When to Use a Pipeline

- API sync jobs (POS → storefront)
- Social media monitoring and triage
- Knowledge compression pipelines
- Deploy health monitoring
- Any scheduled data flow

Full grammar reference: [pipeline-grammar.md](./pipeline-grammar.md)

---

## .hsplus — Typed Behaviors and Effects

Typed behavior surface with traits, reactive state, agent logic, effects, and reusable runtime
contracts. VR interaction is one library domain, not the surface boundary.

```hsplus
@state {
  score: 0
  wave: 1
  gameActive: false
}

composition player {
  @collidable
  @physics
  @networked

  position: [0, 1.6, 0]

  state {
    health: 100
    isAlive: true
  }

  on_collision(other) {
    if (other.is_enemy) {
      this.state.health -= 10
    }
  }
}

composition weapon {
  @grabbable(snap_to_hand: true)
  @throwable(velocity_multiplier: 2.0)
  @glowing(color: "#00ffff")

  position: [1, 1, -2]

  on_grab: {
    haptic_feedback("dominant", 0.5)
    play_sound("pickup.wav")
  }
}

networked_object syncedPlayer {
  sync_rate: 20hz
  position: synced
  rotation: synced
}
```

### Key Features

- All `.hs` procedural keywords plus:
- `@trait` decorators for VR/AR behavior
- `@state { }` for reactive global state
- `state { }` for object-local state
- `networked_object` for multiplayer sync
- `on_collision`, `on_grab`, `on_throw` event handlers
- `@for`, `@while`, `@forEach` control flow
- `@import` for TypeScript companion files

### When to Use .hsplus

- Agent behavior definitions
- VR/AR interaction components
- Multiplayer game logic
- Reactive state management
- Trait composition libraries

---

## .holo — Whole-System Compositions

Whole-system composition surface for binding programs, environments, services, agents, devices,
deployment targets, and spatial worlds. The example below exercises the spatial subset.

```holo
composition "Dispensary" {
  environment {
    skybox: "storefront"
    ambient_light: 0.6
    gravity: -9.81
  }

  template "ProductDisplay" {
    @physics
    @grabbable
    state { price: 0, strain: "" }
    action purchase() {
      Player.cart.add(this)
    }
  }

  object "Player" {
    @collidable
    position: [0, 1.6, 0]
    state { cart: [] }
  }

  spatial_group "Shelf" {
    position: [2, 1, -3]
    object "Product_1" using "ProductDisplay" {
      strain: "Blue Dream"
      price: 35
    }
    object "Product_2" using "ProductDisplay" {
      strain: "OG Kush"
      price: 40
    }
  }

  // Inline data pipeline (scene + ETL in one file)
  pipeline "InventorySync" {
    schedule: "*/5 * * * *"
    source POS {
      type: "rest"
      endpoint: "${env.POS_API}/products"
    }
    transform Map {
      sku -> productId
      qty -> stock
    }
    sink Store {
      type: "rest"
      endpoint: "${env.STORE_API}/inventory"
      method: "PATCH"
    }
  }

  logic {
    on_player_enter("Checkout") {
      process_cart()
    }
  }
}
```

### Key Features

- `composition "Name" { }` wraps everything
- `environment { }` configures world (skybox, lighting, gravity, fog)
- `template "Name" { }` defines reusable types
- `object "Name" using "Template" { }` creates instances
- `spatial_group "Name" { }` groups objects hierarchically
- `pipeline "Name" { }` embeds data pipelines inline
- `logic { }` defines game rules and triggers
- Brittney AI features: `npc`, `quest`, `ability`, `dialogue`, `achievement`, `talent_tree`

### When to Use .holo

- AI-generated scenes (Brittney, Claude)
- Complete game levels and worlds
- Multi-object spatial compositions
- Scenes that need their own data pipelines
- Systems that bind agents, services, policies, devices, and deployment targets
- Cross-platform compilation to registered targets

---

## Format Comparison

| Feature          | .hs (Logic)         | .hsplus (Behaviors)                                          | .holo (Worlds)             |
| ---------------- | ------------------- | ------------------------------------------------------------ | -------------------------- |
| Mental model     | Deterministic logic | Typed behavior and effects                                   | Whole-system composition   |
| Root block       | (none)              | (none), or `pipeline "Name" {}`                              | `composition "Name" {}`    |
| Objects          | `object Cube {}`    | `composition name {}`                                        | `object "name" {}`         |
| Data source/sink | ❌                  | ✅ (pipeline)                                                | ✅ (inline pipeline)       |
| VR Traits        | ❌                  | `@grabbable`                                                 | `@grabbable`               |
| Reactive State   | ❌                  | `@state {}`                                                  | `state {}`                 |
| Templates        | ❌                  | ❌                                                           | `template "Name" {}`       |
| Environment      | ❌                  | ❌                                                           | `environment {}`           |
| Spatial Groups   | ❌                  | ❌                                                           | `spatial_group {}`         |
| Logic Block      | ❌                  | ❌                                                           | `logic {}`                 |
| Compiles to      | Native, VM          | Registered spatial targets; a pipeline: Node, Python, Lambda | Registered spatial targets |

---

## Brittney and the Three Formats

Brittney is a polyglot orchestrator. When a client describes their business, she decides which format each piece needs:

```holoscript

Client: "I need a dispensary with real-time inventory"

Brittney generates:
  storefront.holo    → 3D storefront scene + inline inventory pipeline
  agent-greeter.hsplus → NPC greeter with behavior tree
  analytics-sync.hsplus → Nightly sales data → analytics dashboard

All compile from HoloScript to whatever runtime the target needs.

```

HoloScript is the **programming language** and also supplies the semantic intermediate
representations used by its compilers. TypeScript, Rust, Python, C++, engines, and registered
targets are bootstrap implementations, foreign interfaces, or generated outputs—not a higher
"real" implementation layer. The systems-language program progressively moves compiler, runtime,
standard-library, memory/resource, and native execution responsibilities into HoloScript itself.

---

## Parser API Reference

The core parser APIs are built using Tree-Sitter and are available under `@holoscript/core`.

- **HoloCompositionParser** (for `.holo`)
  - `parse(source: string, options?: ParseOptions): ParseResult`
  - Returns `ParseResult` holding the AST for compositions and an array of `errors`. If `options.tolerant` is true, parses partial trees gracefully.
- **HoloScriptPlusParser** (for `.hsplus`)
  - `parse(source: string): ParseResult`
- **PipelineParser** (for a `pipeline` in `.hsplus` and `.holo`)
  - `parse(source: string): ParseResult`

For full typing, consult the JSDoc references in `packages/core/src/parser/` module.

---

## Parser Error Messages

When `parser.parse()` returns an AST it may also include an `errors[]` array containing `SyntaxError` objects.

| Error                                              | Common Cause                                                                | Resolution                                    |
| -------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------- |
| `SyntaxError: Unexpected '{'`                      | Missing keyword like `object` or property value assignments lacking quotes. | Check line for missing directives.            |
| `SyntaxError: 'environment' not valid in pipeline` | Using scene words inside a pipeline.                                        | Put the scene in a `.holo` file.              |
| `Error: Unknown trait '@behavior_tree'`            | Missing imports or unregistered extension trait.                            | Import library providing trait via `@import`. |

---

## Import / Module Resolution

`.holo` and `.hsplus` files support module resolution using standard import syntax for sharing traits and templates across standard libraries.

- **Absolute Resolution**: `@import { Assistant } from "@holoscript/std"`
  - Resolves against standard published packages or workspace internal dependencies.
- **Relative Resolution**: `@import { CustomBehavior } from "./behaviors.hsplus"`
  - Resolves locally relative to the directory path of the active source file.

---

## AI Generation

| Tool                 | Input            | Output Format      |
| -------------------- | ---------------- | ------------------ |
| `generate_scene`     | Natural language | `.holo`            |
| `generate_object`    | Natural language | `.hsplus`          |
| `parse_pipeline`     | Pipeline source  | Pipeline AST       |
| `compile_pipeline`   | Pipeline source  | Node.js / Python   |
| `compile_holoscript` | Any format       | Registered targets |
