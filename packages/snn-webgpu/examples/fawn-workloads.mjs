// Untested: not run yet. Nobody has executed this file. It was checked against the
// source only (packages/snn-webgpu/src at main, and the published 8.9.0 .d.ts files).
//
// Node example: the three @holoscript/snn-webgpu workloads that clocksmith/fawn runs.
// fawn commit bf4ec1794630862601f179ac2def96f4b3ed3f8c, which pins @holoscript/snn-webgpu 8.9.0.
// The API used here is the same in 8.9.0 and at main (see the README note).
//
//   1. spiking-network   GPUContext + SNNNetwork
//      fawn: bench/external-projects/metal-applications/applications/spiking-network.mjs
//   2. tropical SpMV     GPUContext + TropicalShortestPaths
//      fawn: bench/external-projects/holoscript-snn-webgpu/run-workload.mjs
//   3. LIF determinism   GPUContext + LIFSimulator
//      fawn: bench/external-projects/holoscript-snn-webgpu/run-lif-determinism-workload.mjs
//
// Uses only the npm package @holoscript/snn-webgpu (plus the `webgpu` binding it loads in Node).
// fawn's tropical workload builds its graphs and CPU oracle with
// @holoscript/core/math/tropical-spmv
// (run-workload.mjs:145). Those helpers are not exported by @holoscript/snn-webgpu, so this file
// carries its own copies of the same generators and oracle.
//
// Run:  node examples/fawn-workloads.mjs
// Needs a WebGPU adapter (a real GPU, or a software one). Not Electron.

import {
  GPUContext,
  SNNNetwork,
  TropicalShortestPaths,
  LIFSimulator,
  CPUReferenceSimulator,
  generateSynapticInput,
  runLIFDeterminismProbe,
  PAPER_2_CANONICAL_CONFIG,
  TROPICAL_INF,
} from '@holoscript/snn-webgpu';

// ---------------------------------------------------------------------------
// 1. spiking-network (SNNNetwork)
// ---------------------------------------------------------------------------
// fawn spiking-network.mjs:6-7   LAYERS, PATTERNS, SPIKE_RATE, INPUT_CURRENT
// fawn spiking-network.mjs:11-17 GPUContext, SNNNetwork(context, config), initialize
// fawn spiking-network.mjs:19-27 input patterns, setInputSpikes, setSynapticInput, step,
//                                readConnectionWeights
// fawn run-application.mjs:45    seedRandom(1); environment.mjs:55-59 is the seeded Math.random
const LAYERS = [
  ['input', 2048],
  ['hidden', 4096],
  ['output', 4096],
];
const PATTERNS = 8;
const SPIKE_RATE = 0.3;
const INPUT_CURRENT = 20;
// fawn contract.json:8 spiking-network: warm 20, samples 400. fawn stops on its sample count;
// here the loop runs a fixed 20 + 400 steps.
const SPIKING_STEPS = 20 + 400;

function seedRandom(seed) {
  const modulus = 2 ** 31 - 1;
  let state = seed;
  Math.random = () => (state = (state * 48271) % modulus) / modulus;
}

async function spikingNetwork(context) {
  seedRandom(1);
  const network = new SNNNetwork(context, {
    layers: LAYERS.map(([name, neuronCount]) => ({ name, neuronCount })),
    connections: [
      ['input', 'hidden'],
      ['hidden', 'output'],
    ].map(([from, to]) => ({ from, to, weightInit: 'random', stdpEnabled: true })),
  });
  await network.initialize();
  try {
    const size = LAYERS[0][1];
    const patterns = Array.from({ length: PATTERNS }, () =>
      Float32Array.from({ length: size }, () => Number(Math.random() < SPIKE_RATE))
    );
    const current = new Float32Array(size).fill(INPUT_CURRENT);
    const spikes = [];
    for (let i = 0; i < SPIKING_STEPS; i++) {
      network.setInputSpikes('input', patterns[spikes.length % PATTERNS]);
      network.setSynapticInput('input', current);
      spikes.push((await network.step()).totalSpikes);
    }
    const { data } = await network.readConnectionWeights('hidden', 'output');
    console.log(
      `spiking-network: ${spikes.length} steps, ` +
        `last step totalSpikes=${spikes[spikes.length - 1]}, ` +
        `hidden->output weights read=${data.length}`
    );
  } finally {
    network.destroy();
  }
}

// ---------------------------------------------------------------------------
// 2. tropical SpMV (TropicalShortestPaths)
// ---------------------------------------------------------------------------
// fawn run-workload.mjs:150-151  new GPUContext(); await ctx.initialize()
// fawn run-workload.mjs:167-170  new TropicalShortestPaths(ctx,
//                                  { preferGPU: true, sparseCpuThreshold: 1 })
// fawn run-workload.mjs:171      rng = core.mulberry32(inputs.seed)
// fawn run-workload.mjs:177-186  graph per topology, dist = INF with dist[0] = 0, tropicalSpmv
// fawn run-workload.mjs:203-216  warmup runs, then measured runs
// fawn inputs.json:3-13          seed 42, nodeCount 512, warmupRuns 1, measuredRuns 16,
//                                tolerance 0.001, topologies
const TROPICAL_INPUTS = {
  seed: 42,
  nodeCount: 512,
  warmupRuns: 1,
  measuredRuns: 16,
  tolerance: 0.001,
  topologies: [
    { id: 'erdos-renyi-002', kind: 'erdos-renyi', probability: 0.02 },
    { id: 'erdos-renyi-005', kind: 'erdos-renyi', probability: 0.05 },
    { id: 'barabasi-albert-4', kind: 'barabasi-albert', edgesPerVertex: 4 },
    { id: 'layered-neural-8-012', kind: 'layered-neural', layers: 8, skipProbability: 0.12 },
  ],
};

// Copies of @holoscript/core/src/math/tropicalSpmv.ts at main:
// mulberry32 :25-33, tropicalMinPlusSpmv :39-61, erdosRenyiCsr :119-131,
// barabasiAlbertCsr :138-179, layeredNeuralCsr :182-203, packCsr :205-222, maxAbsDiff :225-233.
function mulberry32(seed) {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function packCsr(n, rows, vals) {
  const rowPtr = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) rowPtr[i + 1] = rowPtr[i] + rows[i].length;
  const colIdx = new Uint32Array(rowPtr[n]);
  const values = new Float32Array(rowPtr[n]);
  let w = 0;
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < rows[i].length; k++) {
      colIdx[w] = rows[i][k];
      values[w] = vals[i][k];
      w++;
    }
  }
  return { n, rowPtr, colIdx, values };
}

function erdosRenyiCsr(n, p, rng) {
  const rows = Array.from({ length: n }, () => []);
  const vals = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (rng() < p) {
        rows[i].push(j);
        vals[i].push(1e-6 + rng() * (1 - 1e-6));
      }
    }
  }
  return packCsr(n, rows, vals);
}

function barabasiAlbertCsr(n, m, rng) {
  if (n < 2 || m < 1) throw new Error('barabasiAlbertCsr: need n>=2, m>=1');
  const rows = Array.from({ length: n }, () => []);
  const vals = Array.from({ length: n }, () => []);
  const indeg = new Uint32Array(n);
  const addEdge = (from, to, w) => {
    rows[from].push(to);
    vals[from].push(w);
    indeg[to]++;
  };
  const m0 = Math.min(m + 1, n);
  for (let i = 1; i < m0; i++) addEdge(i, 0, 1e-6 + rng());
  for (let v = m0; v < n; v++) {
    const chosen = new Set();
    let guard = 0;
    while (chosen.size < Math.min(m, v) && guard < m * v * 5) {
      guard++;
      let tot = 0;
      for (let u = 0; u < v; u++) tot += indeg[u] + 1;
      const r = rng() * tot;
      let acc = 0;
      let pick = 0;
      for (let u = 0; u < v; u++) {
        acc += indeg[u] + 1;
        if (r <= acc) {
          pick = u;
          break;
        }
      }
      if (!chosen.has(pick)) {
        chosen.add(pick);
        addEdge(v, pick, 1e-6 + rng());
      }
    }
  }
  return packCsr(n, rows, vals);
}

function layeredNeuralCsr(n, layers, skipProbability, rng) {
  if (layers < 2) throw new Error('layeredNeuralCsr: layers >= 2');
  const rows = Array.from({ length: n }, () => []);
  const vals = Array.from({ length: n }, () => []);
  const layerOf = (i) => Math.floor((i * layers) / n);
  for (let i = 0; i < n; i++) {
    const li = layerOf(i);
    for (let j = 0; j < n; j++) {
      const lj = layerOf(j);
      if (lj === li + 1 || (lj > li && rng() < skipProbability)) {
        rows[i].push(j);
        vals[i].push(1e-6 + rng());
      }
    }
  }
  return packCsr(n, rows, vals);
}

function tropicalMinPlusSpmv(csr, x, y) {
  const { n, rowPtr, colIdx, values } = csr;
  for (let i = 0; i < n; i++) {
    let best = TROPICAL_INF;
    const end = rowPtr[i + 1];
    for (let k = rowPtr[i]; k < end; k++) {
      const aij = values[k];
      const xj = x[colIdx[k]];
      if (aij >= TROPICAL_INF || xj >= TROPICAL_INF) continue;
      const s = aij + xj;
      if (s < best) best = s;
    }
    y[i] = best;
  }
}

function maxAbsDiff(a, b) {
  let m = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > m) m = d;
  }
  return m;
}

function buildGraph(topology, n, rng) {
  if (topology.kind === 'erdos-renyi') return erdosRenyiCsr(n, topology.probability, rng);
  if (topology.kind === 'barabasi-albert') {
    return barabasiAlbertCsr(n, topology.edgesPerVertex, rng);
  }
  if (topology.kind === 'layered-neural') {
    return layeredNeuralCsr(n, topology.layers, topology.skipProbability, rng);
  }
  throw new Error(`Unknown topology kind ${topology.kind}.`);
}

async function tropicalSpmv(context) {
  const inputs = TROPICAL_INPUTS;
  const tropical = new TropicalShortestPaths(context, { preferGPU: true, sparseCpuThreshold: 1 });
  const rng = mulberry32(inputs.seed);
  let allWithin = true;
  try {
    for (const topology of inputs.topologies) {
      const graph = buildGraph(topology, inputs.nodeCount, rng);
      const dist = new Float32Array(inputs.nodeCount).fill(TROPICAL_INF);
      dist[0] = 0;
      const oracle = new Float32Array(inputs.nodeCount);
      tropicalMinPlusSpmv(graph, dist, oracle);

      let maxDiff = maxAbsDiff(await tropical.tropicalSpmv(graph, dist), oracle);
      for (let run = 1; run < inputs.warmupRuns; run++) {
        maxDiff = Math.max(maxDiff, maxAbsDiff(await tropical.tropicalSpmv(graph, dist), oracle));
      }
      for (let run = 0; run < inputs.measuredRuns; run++) {
        maxDiff = Math.max(maxDiff, maxAbsDiff(await tropical.tropicalSpmv(graph, dist), oracle));
      }
      const within = maxDiff < inputs.tolerance;
      allWithin &&= within;
      console.log(
        `tropical-spmv ${topology.id}: nnz=${graph.values.length} maxAbsDiff=${maxDiff} ` +
          `within tolerance ${inputs.tolerance}: ${within}`
      );
    }
  } finally {
    tropical.destroy();
  }
  return allWithin;
}

// ---------------------------------------------------------------------------
// 3. LIF determinism (LIFSimulator)
// ---------------------------------------------------------------------------
// fawn run-lif-determinism-workload.mjs:94-95    new GPUContext(); await context.initialize()
// fawn run-lif-determinism-workload.mjs:102-112  generateSynapticInput, CPUReferenceSimulator,
//                                               cpu.stepN
// fawn run-lif-determinism-workload.mjs:114-127  LIFSimulator(context, n, params), initialize,
//                                               resetState, setSynapticInput, stepN,
//                                               readMembranePotentials, readSpikes
// fawn run-lif-determinism-workload.mjs:57-69    compareTwin
// fawn run-lif-determinism-workload.mjs:146-165  runLIFDeterminismProbe repeats and variants
// fawn lif-determinism.inputs.json:1-37          tolerances and the three cases
const LIF_INPUTS = {
  absoluteTolerance: 0.00005,
  relativeTolerance: 0.0001,
  cases: [
    {
      id: 'canonical-1000x100',
      neuronCount: 1000,
      tickCount: 100,
      stimulusSeed: 42,
      stimulusMin: 0,
      stimulusMax: 15,
    },
    {
      id: 'large-65536x10',
      neuronCount: 65536,
      tickCount: 10,
      stimulusSeed: 2026,
      stimulusMin: 0,
      stimulusMax: 15,
    },
    {
      id: 'override-2048x20',
      neuronCount: 2048,
      tickCount: 20,
      stimulusSeed: 7,
      stimulusMin: 0,
      stimulusMax: 10,
      params: { tau: 10, vThreshold: -50, vReset: -70, vRest: -65, dt: 0.5 },
    },
  ],
};

function compareTwin(cpuMembrane, gpuMembrane, cpuSpikes, gpuSpikes) {
  let maxAbsDiff = 0;
  let maxRelDiff = 0;
  let spikeMismatches = 0;
  for (let index = 0; index < cpuMembrane.length; index++) {
    const absDiff = Math.abs(cpuMembrane[index] - gpuMembrane[index]);
    const relDiff = absDiff / (Math.abs(cpuMembrane[index]) + 1e-6);
    maxAbsDiff = Math.max(maxAbsDiff, absDiff);
    maxRelDiff = Math.max(maxRelDiff, relDiff);
    if (cpuSpikes[index] !== gpuSpikes[index]) spikeMismatches++;
  }
  return { maxAbsDiff, maxRelDiff, spikeMismatches };
}

async function lifDeterminism(context) {
  const inputs = LIF_INPUTS;
  let allPass = true;
  for (const testCase of inputs.cases) {
    const stimulus = generateSynapticInput(
      testCase.neuronCount,
      testCase.stimulusSeed,
      testCase.stimulusMin,
      testCase.stimulusMax
    );
    const cpu = new CPUReferenceSimulator(testCase.neuronCount, testCase.params);
    cpu.stepN(testCase.tickCount, stimulus);

    const gpu = new LIFSimulator(context, testCase.neuronCount, testCase.params);
    try {
      await gpu.initialize();
      gpu.resetState();
      gpu.setSynapticInput(stimulus);
      await gpu.stepN(testCase.tickCount);
      const gpuMembrane = (await gpu.readMembranePotentials()).data;
      const gpuSpikes = (await gpu.readSpikes()).data;
      const delta = compareTwin(cpu.getMembraneV(), gpuMembrane, cpu.getSpikes(), gpuSpikes);
      const pass =
        delta.maxAbsDiff < inputs.absoluteTolerance &&
        delta.maxRelDiff < inputs.relativeTolerance &&
        delta.spikeMismatches === 0;
      allPass &&= pass;
      console.log(
        `lif-determinism ${testCase.id}: maxAbsDiff=${delta.maxAbsDiff} ` +
          `maxRelDiff=${delta.maxRelDiff} spikeMismatches=${delta.spikeMismatches} pass=${pass}`
      );
    } finally {
      gpu.destroy();
    }
  }

  const hashes = [];
  for (let i = 0; i < 3; i++) {
    hashes.push(await probeHash(context, PAPER_2_CANONICAL_CONFIG));
  }
  const seedVariant = await probeHash(context, { ...PAPER_2_CANONICAL_CONFIG, stimulusSeed: 43 });
  const tickVariant = await probeHash(context, { ...PAPER_2_CANONICAL_CONFIG, tickCount: 10 });
  const nondegenerate =
    new Set(hashes).size === 1 && seedVariant !== hashes[0] && tickVariant !== hashes[0];
  console.log(`lif-determinism probe: repeats identical and variants differ: ${nondegenerate}`);
  return allPass && nondegenerate;
}

async function probeHash(context, options) {
  const bytes = await runLIFDeterminismProbe(context, options);
  const { createHash } = await import('node:crypto');
  return createHash('sha256')
    .update(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength))
    .digest('hex');
}

// ---------------------------------------------------------------------------

async function main() {
  // GPUContext takes no arguments. initialize() loads the Node `webgpu` binding if needed,
  // then requests an adapter and a device (src/gpu-context.ts:89-99, :112-115, :144-148).
  const context = new GPUContext();
  await context.initialize();
  let ok = true;
  try {
    await spikingNetwork(context);
    ok = (await tropicalSpmv(context)) && ok;
    ok = (await lifDeterminism(context)) && ok;
  } finally {
    context.destroy();
  }
  if (!ok) process.exitCode = 1;
}

await main();
