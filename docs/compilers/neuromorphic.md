# Neuromorphic Compiler (NIR)

Compiles HoloScript compositions containing neuromorphic traits to **Neuromorphic Intermediate Representation (NIR)** JSON graphs, and optionally lowers NIR graphs to WebGPU compute shaders via `NIRToWGSLCompiler`.

## Overview

HoloScript provides two neuromorphic compiler classes in `@holoscript/core`:

| Compiler | Input | Output |
| --- | --- | --- |
| `NIRCompiler` | Parsed `HoloComposition` | NIR v0.5.0 JSON graph (`nodes`, `edges`, `metadata`) |
| `NIRToWGSLCompiler` | NIR JSON graph | WGSL compute shader source |

### How to invoke

The `holoscript compile` CLI does not currently include an `nir` or `nir-wgsl` target (see `packages/cli/src/cli.ts`). Invoke NIR compilation through either:

- **MCP tool:** `holo_compile_nir` (parses `.holo` source and runs `NIRCompiler`) and `holo_compile_wgsl` (runs `NIRToWGSLCompiler`).
- **TypeScript API (`@holoscript/core`):**

```ts
import { parseHolo } from '@holoscript/core';
import { NIRCompiler } from '@holoscript/core/compiler/NIRCompiler';

const parsed = parseHolo(source);
const compiler = new NIRCompiler({ targetPlatforms: ['loihi2', 'spinnaker2'] });
const nirJson = compiler.compile(parsed.ast, agentToken);
```

## Supported Hardware Targets

`NIRCompiler` accepts `targetPlatforms` from:

| Platform key | Hardware |
| --- | --- |
| `loihi2` | Intel Loihi 2 |
| `spinnaker2` | SpiNNaker 2 |
| `synsense_speck` | SynSense Speck |
| `synsense_xylo` | SynSense Xylo |
| `brainscales2` | BrainScaleS-2 |

## The 15 SNN Trait Words

`NIRCompiler` maps the 15 traits registered in `NIR_TRAIT_MAP` (`packages/core/src/compiler/NIRTraitMap.ts`):

| Trait | NIR Node(s) | Description |
| --- | --- | --- |
| `@lif_neuron` | `LIF` | Leaky Integrate-and-Fire neuron (`tau * dv/dt = (v_leak - v) + R * i(t)`) |
| `@cuba_lif_neuron` | `CubaLIF` | Current-Based LIF neuron with synaptic filtering (`tau_syn`, `tau_mem`) |
| `@if_neuron` | `IF` | Integrate-and-Fire neuron without leak |
| `@leaky_integrator` | `LI` | Leaky Integrator without spiking |
| `@integrator` | `Integrator` | Pure integrator (`dv/dt = R * i(t)`) |
| `@synaptic_connection` | `Affine` | Weighted synaptic connection with optional bias (`y = W * x + b`) |
| `@linear_connection` | `Linear` | Linear synaptic connection without bias (`y = W * x`) |
| `@conv_connection` | `Conv2d` | 2D convolutional synaptic connection |
| `@spike_encoder` | `Affine`, `Threshold` | Encodes continuous signals into spike trains via threshold crossing |
| `@rate_encoder` | `Affine`, `LIF` | Rate coding: converts scalar values to spike rates via LIF neurons |
| `@spike_decoder` | `LI` | Decodes spike trains to continuous signals via leaky integration |
| `@spike_delay` | `Delay` | Axonal delay (`output(t) = input(t - tau)`) |
| `@spike_pooling` | `SumPooling` | Spatial sum pooling for spike population reduction |
| `@flatten` | `Flatten` | Flattens multi-dimensional spike tensors to 1D |
| `@scaling` | `Scale` | Element-wise scaling (`y = s * x`); also kept as a container trait outside NIR |

## Example

Write neurons and synapses with the `@` traits above and wire them with `connect`:

```holo
composition SpatialSNN {
  state {
    input_size: 784
    output_size: 10
  }

  object Encoder @spike_encoder {
    input_size: 784
    threshold: 1.0
    gain: 1.0
  }

  object InputToHidden @synaptic_connection {
    input_size: 784
    output_size: 128
    weight_init: 0.05
  }

  object Hidden @lif_neuron {
    num_neurons: 128
    tau: 20.0
    r: 1.0
    v_leak: 0.0
    v_threshold: 1.0
  }

  object HiddenToOutput @synaptic_connection {
    input_size: 128
    output_size: 10
    weight_init: 0.08
  }

  object OutputLayer @lif_neuron {
    num_neurons: 10
    tau: 30.0
    r: 1.0
    v_leak: 0.0
    v_threshold: 0.8
  }

  object Decoder @spike_decoder {
    output_size: 10
    tau: 20.0
  }

  connect Encoder to InputToHidden
  connect InputToHidden to Hidden
  connect Hidden to HiddenToOutput
  connect HiddenToOutput to OutputLayer
  connect OutputLayer to Decoder
}
```

When a scene has `connect` statements, `NIRCompiler` creates one NIR edge per `connect` (from the source object's last sub-node to the target object's first sub-node) and does not add declaration-order auto edges. When a scene has no `connect` statements, `NIRCompiler` keeps declaration-order auto-connect when `autoConnect` is enabled.

## NIR JSON Output

`NIRCompiler.compile()` emits a NIR v0.5.0 JSON graph with `version`, `nodes`, `edges`, and `metadata`:

```json
{
  "version": "0.5.0",
  "nodes": {
    "input": { "id": "input", "type": "Input", "params": { "shape": [784] } },
    "encoder_gain": { "id": "encoder_gain", "type": "Affine", "params": { "weight": [], "bias": [] } },
    "encoder_threshold": { "id": "encoder_threshold", "type": "Threshold", "params": { "threshold": [] } },
    "inputtohidden": { "id": "inputtohidden", "type": "Affine", "params": { "weight": [], "bias": [] } },
    "hidden": { "id": "hidden", "type": "LIF", "params": { "tau": [], "r": [], "v_leak": [], "v_threshold": [] } },
    "hiddentooutput": { "id": "hiddentooutput", "type": "Affine", "params": { "weight": [], "bias": [] } },
    "outputlayer": { "id": "outputlayer", "type": "LIF", "params": { "tau": [], "r": [], "v_leak": [], "v_threshold": [] } },
    "decoder": { "id": "decoder", "type": "LI", "params": { "tau": [], "r": [], "v_leak": [] } },
    "output": { "id": "output", "type": "Output", "params": { "shape": [10] } }
  },
  "edges": [
    { "source": "encoder_gain", "target": "encoder_threshold" },
    { "source": "encoder_threshold", "target": "inputtohidden" },
    { "source": "inputtohidden", "target": "hidden" },
    { "source": "hidden", "target": "hiddentooutput" },
    { "source": "hiddentooutput", "target": "outputlayer" },
    { "source": "outputlayer", "target": "decoder" },
    { "source": "input", "target": "encoder_gain" },
    { "source": "decoder", "target": "output" }
  ],
  "metadata": {
    "source": "SpatialSNN",
    "generator": "HoloScript NIRCompiler v1.0.0",
    "targetPlatforms": ["loihi2", "spinnaker2", "synsense_speck", "synsense_xylo", "brainscales2"]
  }
}
```

## Diagnostics

- **`HS1037`** (error, NIR target): The scene asks for neurons (for example via a `traits: [snn_network]` property list or a misspelled SNN trait such as `@lif_neruon`) but makes no neurons, or uses a misspelled SNN word.
- **`HS1038`** (error, NIR target): A `connect` line names an endpoint that is missing or carries no SNN trait in the scene.

## Compiler Options (`NIRCompilerOptions`)

| Option | Default | Description |
| --- | --- | --- |
| `targetPlatforms` | all 5 platforms | Neuromorphic platforms to include |
| `includeMetadata` | `true` | Include metadata block in NIR JSON |
| `validateGraph` | `true` | Run `validateNIRGraph` and attach warnings to metadata |
| `prettyPrint` | `true` | Format JSON output with 2-space indentation |
| `defaultNeuronSize` | `128` | Fallback size when an object omits `num_neurons` / `size` |
| `autoGenerateBoundaryNodes` | `true` | Emit `Input` and `Output` boundary nodes |
| `autoConnect` | `true` | Auto-connect layers by declaration order when no `connect` lines exist |

## Related Packages

| Package | Role |
| --- | --- |
| `@holoscript/snn-webgpu` | GPU-accelerated SNN compute shaders and reference LIF implementation |

## See Also

- [TSL Compiler](/compilers/tsl) — WGSL shader pipeline
- [WASM Compiler](/compilers/wasm) — For compute-heavy non-neural workloads
- [AI & Behavior Traits](/traits/ai-behavior) — `@llm_agent`, `@state_machine`
