/**
 * SNN Plan Step 3 — "One neuron, one answer" Acceptance & Planted-Fault Suite
 *
 * Verifies:
 *   1. HoloScript .holo compositions compiled via NIRCompiler run on
 *      @holoscript/snn-webgpu and match CPUReferenceSimulator on every spike
 *      with membrane potentials within ONE_NEURON_TOLERANCE_CONTRACT
 *      (abs < 5e-5, rel < 1e-4, 0 spike mismatches; byte-identity is NEVER the pass mark).
 *   2. Clocksmith's three frozen LIF determinism cases (reproduced from MIT-licensed
 *      clocksmith/fawn @ 48a951b9, lif-determinism.inputs.json) expressed as a
 *      HoloScript file (examples/neuromorphic/04-clocksmith-lif-determinism.holo)
 *      parse cleanly, compile through NIRCompiler, and pass the tolerance contract.
 *   3. Planted fault (Harbor R20 calibration/02 Condition 2): restoring the legacy
 *      NIRToWGSLCompiler.ts:536-549 Forward Euler math (drops v_reset to 0.0, drops
 *      2.0 ms refractory period, divides input by tau) turns the equivalence check RED.
 *   4. Multi-layer HoloScript networks (examples/neuromorphic/02-snn-network.holo)
 *      translate through toSNNNetworkConfig into @holoscript/snn-webgpu NetworkConfig.
 *   5. Live-GPU parity check runs only when GPU_LIVE is true; mock fallback never
 *      claims GPU parity.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parseHolo } from '../../../core/src/parser/HoloCompositionParser';
import { NIRCompiler } from '../../../core/src/compiler/NIRCompiler';

import { GPUContext } from '../gpu-context.js';
import { CPUReferenceSimulator, generateSynapticInput } from '../poc/cpu-reference.js';
import { DEFAULT_LIF_PARAMS } from '../types.js';
import {
  ONE_NEURON_TOLERANCE_CONTRACT,
  extractNIRLIFConfig,
  toSNNNetworkConfig,
  runNIROnCPU,
  runNIROnWebGPU,
  compareLIFOutputs,
  runLegacyNIRToWGSLMath,
} from '../nir-runner.js';
import { GPU_LIVE } from './setup.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '../../../..');
const CLOCKSMITH_HOLO_PATH = resolve(
  REPO_ROOT,
  'examples/neuromorphic/04-clocksmith-lif-determinism.holo'
);
const EXAMPLE_02_HOLO_PATH = resolve(
  REPO_ROOT,
  'examples/neuromorphic/02-snn-network.holo'
);

function compileHoloToNIR(source: string): string {
  const parsed = parseHolo(source);
  expect(parsed.success).toBe(true);
  expect(parsed.ast).toBeDefined();
  const compiler = new NIRCompiler();
  return compiler.compile(parsed.ast!, 'snn-step3-test-token');
}

describe('SNN Plan Step 3: One neuron, one answer (HoloScript -> NIR -> @holoscript/snn-webgpu)', () => {
  it('declares the written tolerance contract with measured reason and never requires byte-identity', () => {
    expect(ONE_NEURON_TOLERANCE_CONTRACT.absoluteTolerance).toBe(5e-5);
    expect(ONE_NEURON_TOLERANCE_CONTRACT.relativeTolerance).toBe(1e-4);
    expect(ONE_NEURON_TOLERANCE_CONTRACT.maxSpikeMismatches).toBe(0);
    expect(ONE_NEURON_TOLERANCE_CONTRACT.byteIdentityRequired).toBe(false);
    expect(ONE_NEURON_TOLERANCE_CONTRACT.measuredReason).toContain('1.5259e-5');
    expect(ONE_NEURON_TOLERANCE_CONTRACT.measuredReason).toContain('byte-identity is never required');
  });

  it('matches @holoscript/snn-webgpu on the single-neuron plan case (4 spikes in 100 steps)', () => {
    const source = `
      composition SingleNeuronCheck {
        object OneLIF @lif_neuron {
          num_neurons: 1
          tau: 20.0
          r: 1.0
          v_leak: -65.0
          v_threshold: -55.0
          v_reset: -75.0
          dt: 1.0
          refractory_period: 2.0
        }
      }
    `;

    const nirJson = compileHoloToNIR(source);
    const stimulus = new Float32Array([1.0]);

    // Route through HoloScript -> NIR -> @holoscript/snn-webgpu
    const nirResult = runNIROnCPU(nirJson, {
      nodeId: 'onelif',
      tickCount: 100,
      stimulus,
    });

    // Direct package reference
    const directSim = new CPUReferenceSimulator(1, DEFAULT_LIF_PARAMS);
    const directHistory: Uint32Array[] = [];
    let directTotal = 0;
    for (let t = 0; t < 100; t++) {
      directTotal += directSim.step(stimulus).totalSpikes;
      directHistory.push(directSim.getSpikes());
    }

    expect(nirResult.totalSpikes).toBe(4);
    expect(directTotal).toBe(4);

    const eq = compareLIFOutputs(
      {
        finalMembraneV: directSim.getMembraneV(),
        finalSpikes: directSim.getSpikes(),
        spikeHistory: directHistory,
      },
      nirResult
    );
    expect(eq.passed).toBe(true);
    expect(eq.spikeTimeMismatches).toBe(0);
    expect(eq.finalSpikeMismatches).toBe(0);
    expect(eq.maxAbsDiff).toBeLessThan(ONE_NEURON_TOLERANCE_CONTRACT.absoluteTolerance);
    expect(eq.maxRelDiff).toBeLessThan(ONE_NEURON_TOLERANCE_CONTRACT.relativeTolerance);
  });

  it('parses and compiles clocksmith 04-clocksmith-lif-determinism.holo with its sim_contract', () => {
    const source = readFileSync(CLOCKSMITH_HOLO_PATH, 'utf8');
    const parsed = parseHolo(source);
    expect(parsed.success).toBe(true);
    expect(parsed.ast?.objects?.map((o) => o.name)).toEqual([
      'Canonical1000x100',
      'Large65536x10',
      'Override2048x20',
    ]);
    expect(parsed.ast?.contract).toBeDefined();
    expect(parsed.ast?.contract?.invariants.map((inv) => inv.name)).toEqual([
      'membrane_abs_within_tolerance',
      'membrane_rel_within_tolerance',
      'exact_spike_parity',
    ]);

    const nirJson = new NIRCompiler().compile(parsed.ast!, 'snn-step3-test-token');

    const canonicalCfg = extractNIRLIFConfig(nirJson, 'canonical1000x100');
    expect(extractNIRLIFConfig(nirJson, 'Canonical1000x100').nodeId).toBe('canonical1000x100');
    expect(canonicalCfg.neuronCount).toBe(1000);
    expect(canonicalCfg.params).toEqual({
      tau: 20,
      vThreshold: -55,
      vReset: -75,
      vRest: -65,
      dt: 1,
    });

    const overrideCfg = extractNIRLIFConfig(nirJson, 'override2048x20');
    expect(overrideCfg.neuronCount).toBe(2048);
    expect(overrideCfg.params).toEqual({
      tau: 10,
      vThreshold: -50,
      vReset: -70,
      vRest: -65,
      dt: 0.5,
    });
  });

  it('passes all 3 frozen clocksmith cases (canonical-1000x100, large-65536x10, override-2048x20)', () => {
    const source = readFileSync(CLOCKSMITH_HOLO_PATH, 'utf8');
    const nirJson = compileHoloToNIR(source);

    const cases = [
      {
        nodeId: 'canonical1000x100',
        neuronCount: 1000,
        tickCount: 100,
        stimulusSeed: 42,
        stimulusMin: 0,
        stimulusMax: 15,
        params: DEFAULT_LIF_PARAMS,
      },
      {
        nodeId: 'large65536x10',
        neuronCount: 65536,
        tickCount: 10,
        stimulusSeed: 2026,
        stimulusMin: 0,
        stimulusMax: 15,
        params: DEFAULT_LIF_PARAMS,
      },
      {
        nodeId: 'override2048x20',
        neuronCount: 2048,
        tickCount: 20,
        stimulusSeed: 7,
        stimulusMin: 0,
        stimulusMax: 10,
        params: { tau: 10, vThreshold: -50, vReset: -70, vRest: -65, dt: 0.5 },
      },
    ];

    for (const c of cases) {
      const stimulus = generateSynapticInput(
        c.neuronCount,
        c.stimulusSeed,
        c.stimulusMin,
        c.stimulusMax
      );
      const nirResult = runNIROnCPU(nirJson, {
        nodeId: c.nodeId,
        tickCount: c.tickCount,
        stimulus,
      });

      const directSim = new CPUReferenceSimulator(c.neuronCount, c.params);
      const directHistory: Uint32Array[] = [];
      for (let t = 0; t < c.tickCount; t++) {
        directSim.step(stimulus);
        directHistory.push(directSim.getSpikes());
      }

      const eq = compareLIFOutputs(
        {
          finalMembraneV: directSim.getMembraneV(),
          finalSpikes: directSim.getSpikes(),
          spikeHistory: directHistory,
        },
        nirResult
      );
      expect(eq.passed).toBe(true);
      expect(eq.spikeTimeMismatches).toBe(0);
      expect(eq.finalSpikeMismatches).toBe(0);
    }
  });

  it('accepts cross-vendor-scale membrane variance (1.5e-5) with identical spikes (not byte-identity)', () => {
    const source = readFileSync(CLOCKSMITH_HOLO_PATH, 'utf8');
    const nirJson = compileHoloToNIR(source);
    const baseline = runNIROnCPU(nirJson, {
      nodeId: 'canonical1000x100',
      tickCount: 100,
      stimulusSeed: 42,
      stimulusMin: 0,
      stimulusMax: 15,
    });

    // Perturb membrane voltages by 1.5e-5 (matching the 2026-05-10 NVIDIA vs Intel delta)
    // while keeping spikes identical — must PASS under ONE_NEURON_TOLERANCE_CONTRACT.
    const perturbedV = new Float32Array(baseline.finalMembraneV);
    for (let i = 0; i < perturbedV.length; i++) {
      perturbedV[i] = perturbedV[i]! + 1.5e-5;
    }

    const eq = compareLIFOutputs(baseline, {
      finalMembraneV: perturbedV,
      finalSpikes: baseline.finalSpikes,
      spikeHistory: baseline.spikeHistory,
    });

    expect(eq.passed).toBe(true);
    expect(eq.maxAbsDiff).toBeGreaterThan(0);
    expect(eq.maxAbsDiff).toBeLessThan(ONE_NEURON_TOLERANCE_CONTRACT.absoluteTolerance);
    expect(eq.spikeTimeMismatches).toBe(0);
  });

  it('converts multi-layer connect-wired HoloScript networks (02-snn-network.holo) to SNNNetwork NetworkConfig', () => {
    const source = readFileSync(EXAMPLE_02_HOLO_PATH, 'utf8');
    const nirJson = compileHoloToNIR(source);
    const netCfg = toSNNNetworkConfig(nirJson);

    expect(netCfg.layers.length).toBeGreaterThanOrEqual(2);
    expect(netCfg.connections.length).toBeGreaterThanOrEqual(1);
    for (const layer of netCfg.layers) {
      expect(layer.neuronCount).toBeGreaterThan(0);
      expect(layer.lifParams).toBeDefined();
    }
  });

  describe('Planted fault (Harbor R20 calibration/02 Condition 2): restoring old NIRToWGSLCompiler math must turn check RED', () => {
    it('turns RED on the single-neuron case when legacy Forward Euler + resetVoltage=0 + no-refractory math is restored', () => {
      const source = `
        composition SingleNeuronPlantedFault {
          object OneLIF @lif_neuron {
            num_neurons: 1
            tau: 20.0
            r: 1.0
            v_leak: -65.0
            v_threshold: -55.0
            v_reset: -75.0
            dt: 1.0
            refractory_period: 2.0
          }
        }
      `;
      const nirJson = compileHoloToNIR(source);
      const stimulus = new Float32Array([1.0]);

      const expected = runNIROnCPU(nirJson, { nodeId: 'onelif', tickCount: 100, stimulus });
      const legacyFault = runLegacyNIRToWGSLMath(nirJson, {
        nodeId: 'onelif',
        tickCount: 100,
        stimulus,
      });

      expect(expected.totalSpikes).toBe(4);
      expect(legacyFault.totalSpikes).toBe(0);

      const eq = compareLIFOutputs(expected, legacyFault);
      expect(eq.passed).toBe(false);
      expect(eq.spikeTimeMismatches).toBeGreaterThan(0);
      expect(eq.maxAbsDiff).toBeGreaterThan(ONE_NEURON_TOLERANCE_CONTRACT.absoluteTolerance);
    });

    it('turns RED on clocksmith canonical-1000x100 when legacy NIRToWGSLCompiler math is restored', () => {
      const source = readFileSync(CLOCKSMITH_HOLO_PATH, 'utf8');
      const nirJson = compileHoloToNIR(source);
      const opts = {
        nodeId: 'canonical1000x100',
        tickCount: 100,
        stimulusSeed: 42,
        stimulusMin: 0,
        stimulusMax: 15,
      };

      const expected = runNIROnCPU(nirJson, opts);
      const legacyFault = runLegacyNIRToWGSLMath(nirJson, opts);

      const eq = compareLIFOutputs(expected, legacyFault);
      expect(eq.passed).toBe(false);
      expect(eq.finalSpikeMismatches).toBeGreaterThan(0);
      expect(eq.spikeTimeMismatches).toBeGreaterThan(0);
      expect(eq.maxAbsDiff).toBeGreaterThan(ONE_NEURON_TOLERANCE_CONTRACT.absoluteTolerance);
    });

    it('turns RED on clocksmith override-2048x20 when legacy NIRToWGSLCompiler math is restored', () => {
      const source = readFileSync(CLOCKSMITH_HOLO_PATH, 'utf8');
      const nirJson = compileHoloToNIR(source);
      const opts = {
        nodeId: 'override2048x20',
        tickCount: 20,
        stimulusSeed: 7,
        stimulusMin: 0,
        stimulusMax: 10,
      };

      const expected = runNIROnCPU(nirJson, opts);
      const legacyFault = runLegacyNIRToWGSLMath(nirJson, opts);

      const eq = compareLIFOutputs(expected, legacyFault);
      expect(eq.passed).toBe(false);
      expect(eq.spikeTimeMismatches).toBeGreaterThan(0);
    });
  });

  describe('Live-GPU parity (gated on GPU_LIVE; fallback is not GPU evidence)', () => {
    let ctx: GPUContext;

    beforeAll(async () => {
      ctx = new GPUContext();
      await ctx.initialize();
    });

    afterAll(() => {
      ctx.destroy();
    });

    it('matches CPUReferenceSimulator on live GPU for Canonical1000x100 and Override2048x20', async () => {
      if (!GPU_LIVE) {
        console.log('[nir-one-neuron] Skipping live-GPU parity assertion: mock compute is no-op');
        return;
      }

      const source = readFileSync(CLOCKSMITH_HOLO_PATH, 'utf8');
      const nirJson = compileHoloToNIR(source);

      for (const opts of [
        {
          nodeId: 'canonical1000x100',
          tickCount: 100,
          stimulusSeed: 42,
          stimulusMin: 0,
          stimulusMax: 15,
        },
        {
          nodeId: 'override2048x20',
          tickCount: 20,
          stimulusSeed: 7,
          stimulusMin: 0,
          stimulusMax: 10,
        },
      ]) {
        const cpu = runNIROnCPU(nirJson, opts);
        const gpu = await runNIROnWebGPU(ctx, nirJson, opts);
        const eq = compareLIFOutputs(cpu, gpu);
        expect(eq.passed).toBe(true);
        expect(eq.finalSpikeMismatches).toBe(0);
      }
    });
  });
});
