/**
 * @holoscript/snn-webgpu — NIR-to-Package Execution Route ("One neuron, one answer")
 *
 * Routes HoloScript spiking neural networks compiled through NIRCompiler into
 * @holoscript/snn-webgpu's canonical LIF execution path (CPUReferenceSimulator,
 * LIFSimulator, and SNNNetwork), eliminating the divergence against the legacy
 * Forward Euler shader math in NIRToWGSLCompiler.
 *
 * Tolerance contract (Harbor R20 calibration/02 Condition 1):
 *   Pass mark is identical spike decisions (0 spike mismatches) with membrane
 *   potentials within abs < 5e-5 and rel < 1e-4. Byte-identity is explicitly
 *   NEVER the pass mark.
 *
 * @module @holoscript/snn-webgpu/nir-runner
 */

import type { GPUContext } from './gpu-context.js';
import { LIFSimulator } from './lif-simulator.js';
import { CPUReferenceSimulator, generateSynapticInput } from './poc/cpu-reference.js';
import type { LIFParams, NetworkConfig, LayerConfig, ConnectionConfig } from './types.js';
import { DEFAULT_LIF_PARAMS } from './types.js';

// =============================================================================
// WRITTEN TOLERANCE CONTRACT (Harbor R20 calibration/02 Condition 1)
// =============================================================================

/**
 * Written numerical equivalence contract for cross-engine LIF verification.
 * Byte-identity is explicitly prohibited as a pass mark.
 */
export interface OneNeuronToleranceContract {
  /** Maximum allowed absolute membrane potential difference (mV). */
  readonly absoluteTolerance: number;
  /** Maximum allowed relative membrane potential difference. */
  readonly relativeTolerance: number;
  /** Maximum allowed spike-decision mismatches (0 = exact spike-time match). */
  readonly maxSpikeMismatches: number;
  /** Byte-identity is explicitly NEVER the pass mark. */
  readonly byteIdentityRequired: false;
  /** Measured empirical justification for these tolerances. */
  readonly measuredReason: string;
}

/**
 * Canonical Step-3 tolerance contract.
 *
 * Matches LIFTwinTest.test.ts (abs < 5e-5, rel < 1e-4, 0 spike mismatches) and
 * clocksmith/fawn bench/external-projects/holoscript-snn-webgpu/lif-determinism.inputs.json.
 */
export const ONE_NEURON_TOLERANCE_CONTRACT: OneNeuronToleranceContract = {
  absoluteTolerance: 5e-5,
  relativeTolerance: 1e-4,
  maxSpikeMismatches: 0,
  byteIdentityRequired: false,
  measuredReason:
    'Recorded cross-vendor GPU membrane hashes already differ (NVIDIA RTX 3060 Laptop vs ' +
    'Intel UHD Gen-12LP measured max abs diff 1.5259e-5, mean abs diff 5.4893e-6; ' +
    'packages/snn-webgpu/cross-vendor-determinism-results.md, 2026-05-10), and JS Math.exp ' +
    'vs WGSL f32 exp() differ at ulp scale (LIFTwinTest.test.ts). Pass mark is identical ' +
    'spike times with voltages within abs < 5e-5 and rel < 1e-4; byte-identity is never required.',
};

// =============================================================================
// STRUCTURAL NIR GRAPH INTERFACES (zero runtime dependency on @holoscript/core)
// =============================================================================

export interface NIRNodeLike {
  id: string;
  type: string;
  params: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

export interface NIREdgeLike {
  source: string;
  target: string;
}

export interface NIRGraphLike {
  version?: string;
  nodes: Record<string, NIRNodeLike>;
  edges: NIREdgeLike[];
  metadata?: Record<string, unknown>;
}

// =============================================================================
// EXTRACTION & NETWORK CONVERSION
// =============================================================================

/** Fixed refractory period in @holoscript/snn-webgpu's CPUReferenceSimulator and lif-neuron.wgsl (ms). */
export const PACKAGE_REFRACTORY_PERIOD_MS = 2.0;

export interface ExtractedNIRLIFConfig {
  nodeId: string;
  neuronCount: number;
  params: LIFParams;
  refractoryPeriod: number;
  /** True when the NIR node requested a refractory period other than the package's fixed 2.0 ms. */
  refractoryClampedToPackageDefault: boolean;
}

export interface NIRRunOptions {
  /** Target LIF node ID in the NIR graph. Defaults to the first LIF node found. */
  nodeId?: string;
  /** Number of simulation timesteps to execute. */
  tickCount: number;
  /** Explicit per-neuron synaptic input current [neuronCount]. Overrides seed/min/max. */
  stimulus?: Float32Array;
  /** Deterministic xorshift32 seed for generateSynapticInput (used when stimulus is omitted). */
  stimulusSeed?: number;
  /** Minimum synaptic current for generateSynapticInput (default 0). */
  stimulusMin?: number;
  /** Maximum synaptic current for generateSynapticInput (default 15). */
  stimulusMax?: number;
}

export interface NIRSimulationResult {
  nodeId: string;
  neuronCount: number;
  params: LIFParams;
  tickCount: number;
  finalMembraneV: Float32Array;
  finalSpikes: Uint32Array;
  /** Per-step spike masks (populated by CPU runners; omitted by batch GPU stepN). */
  spikeHistory?: Uint32Array[];
  /** Total spikes across all steps when spikeHistory is present, else final-step spike sum. */
  totalSpikes: number;
}

export interface LIFEquivalenceResult {
  passed: boolean;
  contract: OneNeuronToleranceContract;
  maxAbsDiff: number;
  maxRelDiff: number;
  finalSpikeMismatches: number;
  spikeTimeMismatches: number;
  reasons: string[];
}

function parseNIRGraph(nir: NIRGraphLike | string): NIRGraphLike {
  if (typeof nir === 'string') {
    return JSON.parse(nir) as NIRGraphLike;
  }
  return nir;
}

function firstFiniteNumber(val: unknown): number | undefined {
  if (Array.isArray(val) && val.length > 0 && typeof val[0] === 'number' && Number.isFinite(val[0])) {
    return val[0];
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return val;
  }
  return undefined;
}

/**
 * Extract LIF population parameters from a compiled NIR graph for @holoscript/snn-webgpu.
 */
export function extractNIRLIFConfig(
  nir: NIRGraphLike | string,
  nodeId?: string
): ExtractedNIRLIFConfig {
  const graph = parseNIRGraph(nir);
  const lifNodes = Object.values(graph.nodes).filter((n) => n.type === 'LIF');

  if (lifNodes.length === 0) {
    throw new Error('NIR graph contains no LIF nodes to run on @holoscript/snn-webgpu.');
  }

  const node = nodeId
    ? (graph.nodes[nodeId] ?? graph.nodes[nodeId.toLowerCase()])
    : lifNodes[0];
  if (!node) {
    throw new Error(`NIR graph does not contain node "${nodeId}".`);
  }
  if (node.type !== 'LIF') {
    throw new Error(`NIR node "${node.id}" has type "${node.type}", expected "LIF".`);
  }

  const tauArr = Array.isArray(node.params.tau) ? (node.params.tau as number[]) : undefined;
  const metaCount =
    typeof node.metadata?.num_neurons === 'number' ? node.metadata.num_neurons : undefined;
  const neuronCount = tauArr?.length ?? metaCount ?? 0;

  if (neuronCount <= 0 || !Number.isInteger(neuronCount)) {
    throw new Error(`NIR LIF node "${node.id}" has invalid neuron count: ${neuronCount}.`);
  }

  const tau = firstFiniteNumber(node.params.tau) ?? DEFAULT_LIF_PARAMS.tau;
  const vThreshold = firstFiniteNumber(node.params.v_threshold) ?? DEFAULT_LIF_PARAMS.vThreshold;
  const vRest = firstFiniteNumber(node.params.v_leak) ?? DEFAULT_LIF_PARAMS.vRest;
  const vReset =
    firstFiniteNumber(node.params.v_reset) ??
    firstFiniteNumber(node.metadata?.v_reset) ??
    DEFAULT_LIF_PARAMS.vReset;
  const dt = firstFiniteNumber(node.metadata?.dt) ?? DEFAULT_LIF_PARAMS.dt;
  const requestedRefractory =
    firstFiniteNumber(node.metadata?.refractory_period) ?? PACKAGE_REFRACTORY_PERIOD_MS;

  return {
    nodeId: node.id,
    neuronCount,
    params: {
      tau,
      vThreshold,
      vReset,
      vRest,
      dt,
    },
    refractoryPeriod: requestedRefractory,
    refractoryClampedToPackageDefault: requestedRefractory !== PACKAGE_REFRACTORY_PERIOD_MS,
  };
}

/**
 * Convert a compiled NIR graph into an @holoscript/snn-webgpu NetworkConfig
 * suitable for `new SNNNetwork(ctx, config)`.
 *
 * Resolves direct LIF->LIF edges as well as LIF->Affine/Linear->LIF paths
 * emitted by NIRCompiler's `connect` wiring.
 */
export function toSNNNetworkConfig(nir: NIRGraphLike | string): NetworkConfig {
  const graph = parseNIRGraph(nir);
  const lifNodes = Object.values(graph.nodes).filter((n) => n.type === 'LIF');

  if (lifNodes.length === 0) {
    throw new Error('NIR graph contains no LIF nodes to convert to SNNNetwork NetworkConfig.');
  }

  const lifIds = new Set(lifNodes.map((n) => n.id));
  const layers: LayerConfig[] = lifNodes.map((node) => {
    const cfg = extractNIRLIFConfig(graph, node.id);
    return {
      name: cfg.nodeId,
      neuronCount: cfg.neuronCount,
      lifParams: cfg.params,
    };
  });

  // Build adjacency list to collapse intermediate Affine/Linear/Delay connector nodes
  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }

  const connections: ConnectionConfig[] = [];
  const seenEdges = new Set<string>();

  for (const srcLif of lifNodes) {
    // BFS from srcLif through non-LIF nodes until reaching downstream LIF nodes
    const queue = [...(outgoing.get(srcLif.id) ?? [])];
    const visited = new Set<string>([srcLif.id]);

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) continue;
      visited.add(current);

      if (lifIds.has(current)) {
        const key = `${srcLif.id}->${current}`;
        if (!seenEdges.has(key)) {
          seenEdges.add(key);
          connections.push({
            from: srcLif.id,
            to: current,
            weightInit: 'random',
            stdpEnabled: false,
          });
        }
        continue;
      }

      const node = graph.nodes[current];
      if (!node || node.type === 'Input' || node.type === 'Output') continue;

      for (const next of outgoing.get(current) ?? []) {
        if (!visited.has(next)) {
          queue.push(next);
        }
      }
    }
  }

  const firstDt = layers[0]?.lifParams?.dt ?? DEFAULT_LIF_PARAMS.dt;
  return {
    layers,
    connections,
    dt: firstDt,
  };
}

function resolveStimulus(neuronCount: number, options: NIRRunOptions): Float32Array {
  if (options.stimulus) {
    if (options.stimulus.length !== neuronCount) {
      throw new Error(
        `Stimulus length ${options.stimulus.length} does not match neuronCount ${neuronCount}.`
      );
    }
    return options.stimulus;
  }
  return generateSynapticInput(
    neuronCount,
    options.stimulusSeed ?? 42,
    options.stimulusMin ?? 0,
    options.stimulusMax ?? 15
  );
}

// =============================================================================
// EXECUTION RUNNERS (PACKAGE CPU REFERENCE & WEBGPU LIFSimulator)
// =============================================================================

/**
 * Execute a compiled NIR LIF node on @holoscript/snn-webgpu's CPUReferenceSimulator.
 */
export function runNIROnCPU(
  nir: NIRGraphLike | string,
  options: NIRRunOptions
): NIRSimulationResult {
  const cfg = extractNIRLIFConfig(nir, options.nodeId);
  const stimulus = resolveStimulus(cfg.neuronCount, options);
  const sim = new CPUReferenceSimulator(cfg.neuronCount, cfg.params);
  const spikeHistory: Uint32Array[] = [];
  let totalSpikes = 0;

  for (let t = 0; t < options.tickCount; t++) {
    const stepRes = sim.step(stimulus);
    totalSpikes += stepRes.totalSpikes;
    spikeHistory.push(sim.getSpikes());
  }

  return {
    nodeId: cfg.nodeId,
    neuronCount: cfg.neuronCount,
    params: cfg.params,
    tickCount: options.tickCount,
    finalMembraneV: sim.getMembraneV(),
    finalSpikes: sim.getSpikes(),
    spikeHistory,
    totalSpikes,
  };
}

/**
 * Execute a compiled NIR LIF node on @holoscript/snn-webgpu's WebGPU LIFSimulator.
 *
 * Caller is responsible for initializing and destroying `ctx`.
 */
export async function runNIROnWebGPU(
  ctx: GPUContext,
  nir: NIRGraphLike | string,
  options: NIRRunOptions
): Promise<NIRSimulationResult> {
  const cfg = extractNIRLIFConfig(nir, options.nodeId);
  const stimulus = resolveStimulus(cfg.neuronCount, options);
  const sim = new LIFSimulator(ctx, cfg.neuronCount, cfg.params);

  try {
    await sim.initialize();
    sim.resetState();
    sim.setSynapticInput(stimulus);
    await sim.stepN(options.tickCount);

    const membraneReadback = await sim.readMembranePotentials();
    const spikeReadback = await sim.readSpikes();
    const finalSpikes = new Uint32Array(spikeReadback.data.length);
    let totalSpikes = 0;
    for (let i = 0; i < spikeReadback.data.length; i++) {
      const fired = spikeReadback.data[i]! >= 0.5 ? 1 : 0;
      finalSpikes[i] = fired;
      totalSpikes += fired;
    }

    return {
      nodeId: cfg.nodeId,
      neuronCount: cfg.neuronCount,
      params: cfg.params,
      tickCount: options.tickCount,
      finalMembraneV: new Float32Array(membraneReadback.data),
      finalSpikes,
      totalSpikes,
    };
  } finally {
    sim.destroy();
  }
}

// =============================================================================
// EQUIVALENCE CHECKER (TOLERANCE CONTRACT)
// =============================================================================

/**
 * Compare two LIF simulation results under the written tolerance contract.
 *
 * Pass mark: identical spike decisions (0 mismatches) with membrane voltages
 * within absoluteTolerance (5e-5) and relativeTolerance (1e-4). Byte-identity
 * is never required.
 */
export function compareLIFOutputs(
  expected: Pick<NIRSimulationResult, 'finalMembraneV' | 'finalSpikes' | 'spikeHistory'>,
  actual: Pick<NIRSimulationResult, 'finalMembraneV' | 'finalSpikes' | 'spikeHistory'>,
  contract: OneNeuronToleranceContract = ONE_NEURON_TOLERANCE_CONTRACT
): LIFEquivalenceResult {
  const reasons: string[] = [];

  if (expected.finalMembraneV.length !== actual.finalMembraneV.length) {
    reasons.push(
      `Membrane array length mismatch: expected ${expected.finalMembraneV.length}, got ${actual.finalMembraneV.length}.`
    );
  }
  if (expected.finalSpikes.length !== actual.finalSpikes.length) {
    reasons.push(
      `Spike array length mismatch: expected ${expected.finalSpikes.length}, got ${actual.finalSpikes.length}.`
    );
  }

  const len = Math.min(expected.finalMembraneV.length, actual.finalMembraneV.length);
  let maxAbsDiff = 0;
  let maxRelDiff = 0;
  let finalSpikeMismatches = 0;

  for (let i = 0; i < len; i++) {
    const expV = expected.finalMembraneV[i]!;
    const actV = actual.finalMembraneV[i]!;
    const absDiff = Math.abs(expV - actV);
    const relDiff = absDiff / (Math.abs(expV) + 1e-6);
    if (absDiff > maxAbsDiff) maxAbsDiff = absDiff;
    if (relDiff > maxRelDiff) maxRelDiff = relDiff;
    if (expected.finalSpikes[i] !== actual.finalSpikes[i]) {
      finalSpikeMismatches++;
    }
  }

  let spikeTimeMismatches = 0;
  if (expected.spikeHistory && actual.spikeHistory) {
    if (expected.spikeHistory.length !== actual.spikeHistory.length) {
      reasons.push(
        `Spike history tick count mismatch: expected ${expected.spikeHistory.length}, got ${actual.spikeHistory.length}.`
      );
    }
    const ticks = Math.min(expected.spikeHistory.length, actual.spikeHistory.length);
    for (let t = 0; t < ticks; t++) {
      const expTick = expected.spikeHistory[t]!;
      const actTick = actual.spikeHistory[t]!;
      const n = Math.min(expTick.length, actTick.length);
      for (let i = 0; i < n; i++) {
        if (expTick[i] !== actTick[i]) {
          spikeTimeMismatches++;
        }
      }
    }
  }

  if (!(maxAbsDiff < contract.absoluteTolerance)) {
    reasons.push(
      `maxAbsDiff ${maxAbsDiff} exceeds absoluteTolerance ${contract.absoluteTolerance}.`
    );
  }
  if (!(maxRelDiff < contract.relativeTolerance)) {
    reasons.push(
      `maxRelDiff ${maxRelDiff} exceeds relativeTolerance ${contract.relativeTolerance}.`
    );
  }
  if (finalSpikeMismatches > contract.maxSpikeMismatches) {
    reasons.push(
      `finalSpikeMismatches ${finalSpikeMismatches} exceeds maxSpikeMismatches ${contract.maxSpikeMismatches}.`
    );
  }
  if (spikeTimeMismatches > contract.maxSpikeMismatches) {
    reasons.push(
      `spikeTimeMismatches ${spikeTimeMismatches} exceeds maxSpikeMismatches ${contract.maxSpikeMismatches}.`
    );
  }

  return {
    passed: reasons.length === 0,
    contract,
    maxAbsDiff,
    maxRelDiff,
    finalSpikeMismatches,
    spikeTimeMismatches,
    reasons,
  };
}

// =============================================================================
// PLANTED FAULT REFERENCE: LEGACY NIRToWGSLCompiler.ts:536-549 FORWARD EULER MATH
// =============================================================================

/**
 * Reproduces the legacy HoloScript LIF neuron math from
 * `packages/core/src/compiler/NIRToWGSLCompiler.ts:536-549` (`generateLIFEulerKernel`):
 *   1. Forward Euler: `dv = ((v_leak - v) + r * i_in) / tau * dt; v = v + dv;`
 *   2. Drops `v_reset` (hardcodes `resetVoltage = 0.0`, NIRToWGSLCompiler.ts:81, 417, 546)
 *   3. Drops the 2.0 ms refractory period after spiking.
 *
 * Used by Step 3's planted-fault acceptance test (Harbor R20 calibration/02
 * Condition 2) to prove that restoring the old math turns the equivalence check red.
 */
export function runLegacyNIRToWGSLMath(
  nir: NIRGraphLike | string,
  options: NIRRunOptions
): NIRSimulationResult {
  const graph = parseNIRGraph(nir);
  const cfg = extractNIRLIFConfig(graph, options.nodeId);
  const node = graph.nodes[cfg.nodeId]!;
  const rVal = firstFiniteNumber(node.params.r) ?? 1.0;
  const stimulus = resolveStimulus(cfg.neuronCount, options);

  const n = cfg.neuronCount;
  const v = new Float32Array(n).fill(cfg.params.vRest);
  const spikes = new Uint32Array(n);
  const spikeHistory: Uint32Array[] = [];
  const legacyResetVoltage = 0.0; // NIRToWGSLCompiler.ts:81 default resetVoltage
  let totalSpikes = 0;

  for (let t = 0; t < options.tickCount; t++) {
    for (let i = 0; i < n; i++) {
      // Exact Forward Euler step from NIRToWGSLCompiler.ts:536-549 (no refractory)
      const dv = (((cfg.params.vRest - v[i]!) + rVal * stimulus[i]!) / cfg.params.tau) * cfg.params.dt;
      const nextV = v[i]! + dv;
      if (nextV >= cfg.params.vThreshold) {
        spikes[i] = 1;
        v[i] = legacyResetVoltage;
        totalSpikes++;
      } else {
        spikes[i] = 0;
        v[i] = nextV;
      }
    }
    spikeHistory.push(new Uint32Array(spikes));
  }

  return {
    nodeId: cfg.nodeId,
    neuronCount: n,
    params: cfg.params,
    tickCount: options.tickCount,
    finalMembraneV: v,
    finalSpikes: spikes,
    spikeHistory,
    totalSpikes,
  };
}
