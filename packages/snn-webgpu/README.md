# @holoscript/snn-webgpu

**WebGPU Spiking Neural Networks** — GPU-accelerated neuromorphic compute for HoloScript.

Leaky Integrate-and-Fire (LIF) neuron simulation targeting 10K+ neurons per frame at 60Hz with WebGPU compute shaders.

## Installation

```bash
npm install @holoscript/snn-webgpu
```

## Quick Start

> Untested: not run yet. The snippets below were checked against the source, not executed.

In Node, install a WebGPU binding first (`npm install webgpu`). `GPUContext.initialize()` loads it and puts it on `navigator.gpu` (`src/gpu-context.ts:99`, `src/ensure-node-webgpu.ts`). In a browser, `navigator.gpu` is already there.

```ts
import { GPUContext, SNNNetwork } from '@holoscript/snn-webgpu';

// 1. Get a GPU device. GPUContext takes no arguments; initialize() requests the adapter and device.
const ctx = new GPUContext();
await ctx.initialize();

// 2. Create a 3-layer spiking neural network on that device
const network = new SNNNetwork(ctx, {
  layers: [
    { name: 'input', neuronCount: 784 }, // 28x28 image
    { name: 'hidden', neuronCount: 128 },
    { name: 'output', neuronCount: 10 }, // 10 classes
  ],
  connections: [
    { from: 'input', to: 'hidden', weightInit: 'uniform', uniformValue: 0.5, stdpEnabled: false },
    { from: 'hidden', to: 'output', weightInit: 'uniform', uniformValue: 0.8, stdpEnabled: false },
  ],
});

await network.initialize();

// 3. Give the input layer one timestep of spikes (1 = spike, 0 = no spike)
const inputSpikes = Float32Array.from({ length: 784 }, (_, i) => (i % 3 === 0 ? 1 : 0));

// 4. Run the simulation one timestep at a time
for (let t = 0; t < 50; t++) {
  network.setInputSpikes('input', inputSpikes);
  const stats = await network.step();
  console.log(`t=${t}: ${stats.totalSpikes} spikes across all layers`);
}

// 5. Read the output layer's spikes
const output = await network.readLayerSpikes('output');
// output.data: one value per output neuron, 1 = spike, 0 = no spike

network.destroy();
ctx.destroy();
```

## Node example: the fawn workloads

> Untested: not run yet. The example has not been executed. It was checked against the source only.

[`examples/fawn-workloads.mjs`](examples/fawn-workloads.mjs) runs the three `@holoscript/snn-webgpu` workloads used by the outside benchmark [clocksmith/fawn](https://github.com/clocksmith/fawn), using only this npm package:

- `spiking-network`: `GPUContext` and `SNNNetwork`, a three-layer network with STDP learning.
- tropical SpMV: `GPUContext` and `TropicalShortestPaths.tropicalSpmv` on seeded graphs, compared with a CPU min-plus oracle.
- LIF determinism: `GPUContext` and `LIFSimulator`, compared with `CPUReferenceSimulator`.

The example targets `@holoscript/snn-webgpu` 8.9.0, the version fawn pins. The API it uses is the same at main.

Node WebGPU setup it assumes: Node has no built-in `navigator.gpu`, so install the `webgpu` npm package (Dawn's Node bindings) next to this package. `GPUContext.initialize()` loads `webgpu`, calls its `create([])`, and sets `globalThis.navigator.gpu` plus the WebGPU globals (`src/gpu-context.ts:99`, `src/ensure-node-webgpu.ts`). fawn does the same thing itself before loading the package: its Dawn arm imports the `webgpu` package (version 0.6.2 in `bench/external-projects/metal-applications/dawn/package.json`), installs its globals, and defines `navigator` with `gpu: provider.create([])` (`bench/external-projects/metal-applications/environment.mjs:33-37`). Its tropical and LIF harnesses instead redirect `import('webgpu')` to a provider module (`bench/external-projects/holoscript-snn-webgpu/provider-loader.mjs`). A WebGPU adapter is required, from a real GPU or a software adapter. Electron is not covered here.

```bash
npm install webgpu
node examples/fawn-workloads.mjs
```

Run both inside `packages/snn-webgpu` of a repo checkout, after the workspace is installed and this package is built. The example imports `@holoscript/snn-webgpu` by name, which resolves to this package's `dist/`. The published npm package does not ship `examples/` (`package.json` `files` lists `dist`, `LICENSE` and `README.md`).

## LIF Neuron Simulation

Direct GPU-accelerated Leaky Integrate-and-Fire neuron model:

```ts
import { GPUContext, LIFSimulator, DEFAULT_LIF_PARAMS } from '@holoscript/snn-webgpu';

const ctx = new GPUContext();
await ctx.initialize();

const simulator = new LIFSimulator(ctx, 1024, {
  ...DEFAULT_LIF_PARAMS,
  tau: 20.0, // Membrane time constant (ms)
  vThreshold: -55.0, // Spike threshold (mV)
  vReset: -70.0, // Reset voltage (mV)
});

await simulator.initialize();

// Input current for each neuron
simulator.setSynapticInput(new Float32Array(1024).fill(10.0));

// Simulate one timestep
await simulator.step();

const spikes = await simulator.readSpikes();
// spikes.data: one value per neuron, 1 = fired, 0 = did not fire

simulator.destroy();
ctx.destroy();
```

## Encoding Modes

`SpikeEncoder` takes the `GPUContext` first, then a parameter object. `dataCount` is required. The modes are `EncodingMode.Rate`, `EncodingMode.Temporal` and `EncodingMode.Delta` (`src/types.ts:32-39`, `src/spike-codec.ts:109`).

```ts
import { GPUContext, SpikeEncoder, EncodingMode } from '@holoscript/snn-webgpu';

const ctx = new GPUContext();
await ctx.initialize();

// RATE: firing probability proportional to input intensity
const rateEncoder = new SpikeEncoder(ctx, {
  dataCount: 784,
  encodingMode: EncodingMode.Rate,
  timeWindow: 10,
});
await rateEncoder.initialize();

await rateEncoder.encode(new Float32Array(784).fill(0.5));
const trains = await rateEncoder.readSpikeTrains();
// trains.data: 784 * 10 values

rateEncoder.destroy();
ctx.destroy();
```

## Decoding Modes

`SpikeDecoder` takes the `GPUContext` first, then a parameter object. `neuronCount` and `timeWindow` are required, and `decodingMode` picks the scheme (`src/spike-codec.ts:241-244`). The modes are `DecodingMode.Rate`, `DecodingMode.Temporal`, `DecodingMode.Population` and `DecodingMode.FirstSpike` (`src/types.ts:42-51`).

```ts
import { GPUContext, SpikeDecoder, DecodingMode } from '@holoscript/snn-webgpu';

const ctx = new GPUContext();
await ctx.initialize();

// Rate: spikes per time bin
const rateDecoder = new SpikeDecoder(ctx, {
  neuronCount: 10,
  timeWindow: 50,
  decodingMode: DecodingMode.Rate,
});

// FirstSpike: winner-take-all on the earliest spike
const firstSpikeDecoder = new SpikeDecoder(ctx, {
  neuronCount: 10,
  timeWindow: 50,
  decodingMode: DecodingMode.FirstSpike,
});

await rateDecoder.initialize();
const spikeTrains = new Float32Array(10 * 50); // 10 neurons * 50 time bins, 1 = spike
await rateDecoder.decode(spikeTrains);
const decoded = await rateDecoder.readOutput();

rateDecoder.destroy();
ctx.destroy();
```

## WebGPU Architecture

- **GPUContext**: Device, queue, and capability detection
- **BufferManager**: GPU buffer lifecycle with usage tracking
- **PipelineFactory**: Compute pipeline caching for LIF/encode/decode shaders
- **LIFSimulator**: Single-layer LIF neuron simulation with refractory period
- **SpikeEncoder/Decoder**: Spike train conversion to/from continuous values
- **SNNNetwork**: Multi-layer orchestration with synaptic connections

## Tropical Algebra Bridge (ReLU + Shortest Paths)

The package includes tropical primitives that bridge SNN rate coding, ReLU-style activation,
and graph shortest paths.

```ts
import {
  GPUContext,
  TropicalActivationTrait,
  TropicalShortestPaths,
  type TropicalCSRGraph,
} from '@holoscript/snn-webgpu';

// ReLU bridge: gain * max(0, rate - threshold)
const tropicalAct = new TropicalActivationTrait();
const activations = tropicalAct.forward(new Float32Array([0.2, 0.9, 1.6]), {
  variant: 'max-plus',
  gain: 1,
  threshold: 0.5,
});

// GPU + CPU-auto shortest paths
const ctx = new GPUContext();
await ctx.initialize();

const tropicalPaths = new TropicalShortestPaths(ctx, {
  denseCpuThreshold: 128,
  sparseCpuThreshold: 256,
});

const apsp = await tropicalPaths.computeAPSP(adjacencyMatrix, nodeCount);

const csr: TropicalCSRGraph = { rowPtr, colIdx, values };
const sssp = await tropicalPaths.computeSSSP(csr, 0);
```

Graph utility helpers are also available:

```ts
import {
  TROPICAL_INF,
  assertGraphShape,
  normalizeAdjacency,
  denseToCSR,
  fromEdges,
  csrToDense,
} from '@holoscript/snn-webgpu';

const normalized = normalizeAdjacency(rawAdjacency, n);
const csr = denseToCSR(normalized, n);
const csrFromEdges = fromEdges(n, [
  { from: 0, to: 1, weight: 3 },
  { from: 1, to: 2, weight: 2 },
]);
assertGraphShape(csrFromEdges);
const denseAgain = csrToDense(csr);
```

Runtime policy:

- Small matrices/graphs use CPU fallback paths automatically.
- Larger problems use WebGPU tropical kernels with automatic CPU fallback on GPU errors.

## Botanical Photo-to-Material Extraction

Organic assets can now derive renderer-ready material parameters from provenance
reference pixels instead of asking an agent to guess from the word "lotus".

```ts
import {
  extractBotanicalLotusMaterial,
  normalizeBotanicalMaterialExtraction,
  toBotanicalLotusTrait,
} from '@holoscript/snn-webgpu';

const extraction = extractBotanicalLotusMaterial([
  {
    id: 'lotus-reference-01',
    width: imageData.width,
    height: imageData.height,
    data: imageData.data,
    role: 'material',
    provenance: { contentHash: 'sha256:...', walletSignature: 'wallet:...' },
  },
]);

console.log(extraction.material.subsurface_scattering);
console.log(normalizeBotanicalMaterialExtraction(extraction));
console.log(toBotanicalLotusTrait(extraction));
```

The extractor accepts RGBA pixel buffers so browser callers can pass `ImageData`
directly, while Node pipelines can keep decoding, hashing, and CAEL wallet
signing in their own trusted ingestion step.

Use `extractBotanicalMaterialFromPhotoFixtures` when the pipeline already has
signed region samples instead of raw pixels. Pass either output through
`normalizeBotanicalMaterialExtraction` before renderer, agent, or provenance
handoff code so both paths share one canonical status, material, color, and
confidence shape.

## Performance

- **10K neurons @ 60Hz**: ~5.2ms per timestep on RTX 3080
- **100K neurons @ 30Hz**: ~18ms per timestep
- **WebGPU compute shaders**: WGSL-based LIF kernel with workgroup size 64
- **Double-buffered**: Ping-pong buffers for voltage/spike state

## Neuromorphic Export

HoloScript supports NIR (Neuromorphic Intermediate Representation) export, enabling compilation to Intel Loihi 2 and other neuromorphic hardware.

```bash
holoc my_network.hs --target=nir --output=network.nir
```

## Scripts

```bash
npm run test    # Run tests
npm run build   # Build to dist/
npm run dev     # Watch mode
```

## Package boundary & release posture

`@holoscript/snn-webgpu` is a **v0-preview** WebGPU compute library for external, public, and agent-framework consumers who need GPU-accelerated spiking-neural-network simulation inside their own application — it is not bound to any HoloScript-hosted service. The package does not ship a GPU device, adapter, or browser: you bring your own WebGPU context (browser `navigator.gpu`, or a Node WebGPU polyfill such as the `webgpu` peer dependency) and are responsible for requesting the adapter/device and handing it to `GPUContext`.

The tropical-algebra and botanical-extraction helpers accept caller-supplied buffers and provenance metadata directly; this package does not ship or assume any wallet, signing key, or private ingestion pipeline — hashing and wallet-signature attachment are the operator's own trusted step, performed before data reaches this library.

**Known limitations:** the performance figures above were measured on specific hardware (RTX 3080) and are illustrative, not a guarantee — actual throughput on your own GPU will vary. Interfaces (WGSL kernel layout, tropical solver thresholds) may change before v1; validate throughput on your own hardware (`npm run test`, `benchmark:automate:local`) before depending on exact numbers.
