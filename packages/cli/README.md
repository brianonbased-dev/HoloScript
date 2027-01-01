# @holoscript/cli

Command-line interface for HoloScript development.

## Installation

```bash
npm install -g @holoscript/cli
```

### Install size

Expect a large download. Measured on 2026-12-18 with Node 22 and npm 10, using version 8.9.0 plus the absorb-service dependency fix from #667: the install adds about 1.8 GB (460 packages). Two causes account for most of it:

- About 680 MB is a machine-learning runtime (`onnxruntime-node`, `onnxruntime-web` and `@huggingface/transformers`). `@holoscript/core` lists it under optional dependencies, and npm installs optional dependencies by default.
- Three copies of `@holoscript/core` (8.9.0, 8.0.6 and 6.1.4) arrive through older published versions of `@holoscript/sdk`, `@holoscript/mesh` and `@holoscript/engine`.

If you only need to validate and compile, skip the optional packages:

```bash
npm install -g @holoscript/cli --omit=optional
```

Measured the same day: 377 MB (116 packages) in 27 seconds, with `hs --version`, `hs validate` and `hs compile <file> --target threejs` working. Features that use the machine-learning runtime were not tested this way. Both measurements had the #667 fix applied by hand; until a release carries it, npm 9 and 10 cannot install the CLI at all (see the known issue in the main README). Cutting both causes is the next install fix to make; update this note when it lands.

## Commands

### Build / Compile

Compile HoloScript files to target platforms:

```bash
holoscript build src/
holoscript build --target web --output dist/
holoscript compile scene.holo --target unity
```

### Parse & Validate

```bash
holoscript parse scene.holo
holoscript validate src/
holoscript ast scene.holo          # Show AST output
```

For `.hs`, `parse` and `validate` give the same answer: the one from the Rust/WASM reader that
defines the format.

### Run & Dev

```bash
holoscript run scene.holo          # Execute headless
holoscript run policy.hs           # Run main() of a typed .hs file
holoscript repl                    # Interactive shell
holoscript watch src/              # Watch for changes
holoscript headless scene.holo     # Headless runtime
holoscript ask scene.holo Ball --at 0.5   # Where the ball is after half a second, and what it stands on
```

### Test typed `.hs`

```bash
holoscript test                    # Every *.test.hs under the current folder
holoscript test policy.test.hs     # One file
holoscript test --filter fuel      # Only checks whose name contains "fuel"
holoscript test --json             # Machine-readable report
```

A check is an exported function whose name starts with `test_`, that takes no inputs and returns
`bool`. `true` passes. A check may also return `i32`, where `0` passes.

```hs
// fuel.test.hs
import { runtime_minutes } from "./fuel.hs"

export function test_low_fuel_stops(): bool {
  return runtime_minutes(14) == 0
}
```

Every check ends in one of three ways: `passed`, `FAILED`, or `COULD NOT RUN` with the reason. The
command exits cleanly only when at least one check ran and all of them passed. Scenes and state
machines in a `.hs` file are accepted but not run, and the report says so.

Checks run on the portable engine, which needs nothing but this package. `run` and `test` stop
after a fixed number of steps so that a runaway loop ends; `--max-steps <n>` changes the limit. With
`--second-engine <path to holotest>`, the native engine judges the same checks, and a check that
the two engines judge differently is reported as `COULD NOT RUN`.

### Package Management

```bash
holoscript add @holoscript/std
holoscript remove @holoscript/std
holoscript list                    # List installed packages
holoscript pack                    # Package assets
holoscript unpack bundle.hsa       # Unpack assets
```

### Registry & Publishing

```bash
holoscript publish                 # Publish package
holoscript login                   # Authenticate
holoscript logout                  # Sign out
holoscript whoami                  # Show identity
holoscript access grant user pkg   # Manage access
holoscript org create my-team      # Organization management
holoscript token create            # Token management
```

### HoloGram — 2D → 3D Bundle

Convert a still image, GIF, or video into a content-addressed HoloGram bundle (depth map + normal map + optional quilt/MV-HEVC/parallax render targets):

```bash
# Depth-only bundle (no render targets — Sprint 0a)
holoscript hologram photo.jpg --targets ''

# Full bundle with all render targets (requires HOLOGRAM_WORKER_URL)
holoscript hologram photo.png --targets quilt,mvhevc,parallax

# Custom output directory
holoscript hologram clip.mp4 --out ./my-bundle --targets quilt

# Named bundle (label stored in meta.json)
holoscript hologram avatar.webp --name "My Avatar"
```

The bundle is written to `./hologram-<hash>/` by default. Pass `--out <dir>` to override. The directory name encodes the full content hash so bundles are self-verifying. Node providers call the hologram-worker service; set `HOLOGRAM_WORKER_URL` before requesting render targets without injected providers.

### Code Tools

```bash
holoscript traits                  # List available traits
holoscript suggest scene.holo      # Get code suggestions
holoscript generate "a VR lobby"   # AI code generation
holoscript templates               # Show available templates
holoscript inspect output.js       # Inspect compiled output
holoscript diff a.holo b.holo      # Show differences
holo fmt src --check               # Check .hs/.hsplus/.holo formatting
holo fmt world.hs --write          # Write canonical formatting
```

### Deployment

```bash
holoscript deploy scene.holo       # Deploy to remote
holoscript monitor                 # Monitor runtime
holoscript wot-export scene.holo   # W3C Web of Things export
```

## Configuration

Create `holoscript.config.json`:

```json
{
  "$schema": "https://holoscript.net/schemas/config.v3.json",
  "version": 3,
  "compiler": {
    "target": "web",
    "strict": true
  }
}
```

## Package boundary & release posture

`@holoscript/cli` targets the external HoloScript developer/operator audience — anyone driving `.holo`/`.hs`/`.hsplus` builds from a terminal, CI job, or an agent framework that shells out to `holoscript` as a build step. The CLI does not assume a founder-owned deployment target: you bring your own project directory, `holoscript.config.json`, and environment variables (`HOLOSCRIPT_MCP_API_KEY`, registry credentials, `HOLOGRAM_WORKER_URL`, etc.) — point it at your own services rather than a private instance.

This package does not ship founder-local infrastructure. Commands that talk to a backend (`deploy`, `publish`, `org`, `token`, `hologram` render targets) call whatever endpoint you configure; there is no private workspace or founder-local default baked into the package boundary — filling that in is the caller's job.

Status: **v0-preview**. Core commands (`build`, `compile`, `parse`, `validate`, `run`, `watch`) are stable for day-to-day use; registry/publishing commands (`publish`, `org`, `token`) are newer and carry known limitations around auth-flow coverage and error reporting — treat those as preview-quality. Pin a version if you need reproducible behavior; rollback is a plain `npm install @holoscript/cli@<version>`.

## License

MIT
