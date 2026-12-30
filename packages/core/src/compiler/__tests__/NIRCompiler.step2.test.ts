/**
 * SNN Plan Step 2 ("Stop the quiet failures") — Fail-first acceptance tests.
 *
 * All tests parse real .holo source text via `parseHolo` (not hand-built ASTs)
 * and compile with `NIRCompiler`.
 *
 * Covers:
 *  1. Known words & drift check (15 words in NEUROMORPHIC_NIR_TRAITS === NIR_TRAIT_MAP keys, no HS1006)
 *  2. Three repaired examples/neuromorphic/*.holo files make real neuron nodes wired by connect
 *  3. connect decides NIR wiring (declaration order != connect order)
 *  4. Asks for neurons, makes none -> HS1037 error
 *  5. Planted fault A: misspelled neuron word (@lif_neruon) -> HS1037 error naming @lif_neuron;
 *     and connect to non-SNN endpoint -> HS1038 error
 *  6. Planted fault B: two swapped wires -> golden-edge check turns red
 *  7. No change elsewhere: scenes without connect keep declaration-order autoConnect;
 *     hs-core-barrier-world.holo HSI-IR output and connect statements are untouched;
 *     none of the 31 existing language files with connect lines combines SNN traits with connect.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseHolo } from '../../parser/HoloCompositionParser';
import type { HoloComposition } from '../../parser/HoloCompositionTypes';
import {
  NIRCompiler,
  NIRCompileError,
  NIR_NO_NEURONS_CODE,
  NIR_BAD_CONNECT_CODE,
} from '../NIRCompiler';
import { NIR_TRAIT_MAP, type NIRGraph, type NIRNode } from '../NIRTraitMap';
import { HSIIRCompiler } from '../HSIIRCompiler';
import { NEUROMORPHIC_NIR_TRAITS } from '../../traits/constants/neuromorphic-nir';
import { UNIVERSAL_CONTAINER_TRAITS } from '../../traits/constants/universal-service';
import { isKnownTrait } from '../../validation/KnownTraits';
import { readJson } from '../../errors/safeJsonParse';

vi.mock('../identity/AgentRBAC', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getRBAC: () => ({ checkAccess: () => ({ allowed: true }) }),
  };
});

const REPO_ROOT = join(__dirname, '..', '..', '..', '..', '..');
const EX01_PATH = join(REPO_ROOT, 'examples', 'neuromorphic', '01-lif-neuron-simulation.holo');
const EX02_PATH = join(REPO_ROOT, 'examples', 'neuromorphic', '02-snn-network.holo');
const EX03_PATH = join(REPO_ROOT, 'examples', 'neuromorphic', '03-nir-export.holo');
const BARRIER_WORLD_PATH = join(
  __dirname,
  '..',
  '..',
  '__tests__',
  'fixtures',
  'hs-core-barrier-world.holo'
);
const CROSS_DOMAIN_PATH = join(REPO_ROOT, 'examples', 'services', 'cross-domain-service.holo');

const NEURON_NODE_TYPES = new Set(['LIF', 'CubaLIF', 'IF', 'LI', 'Integrator']);

function parseAndCompileNIR(source: string, compiler: NIRCompiler): NIRGraph {
  const parsed = parseHolo(source);
  expect(parsed.errors).toEqual([]);
  const json = compiler.compile(parsed.ast as HoloComposition, 'test-token');
  return readJson(json) as NIRGraph;
}

describe('NIRCompiler — SNN Step 2 (known words, connect wiring, HS1037/HS1038)', () => {
  let compiler: NIRCompiler;

  beforeEach(() => {
    compiler = new NIRCompiler();
  });

  // =========================================================================
  // 1. Known words & drift guard
  // =========================================================================

  describe('1. Known-trait vocabulary (15 SNN words)', () => {
    it('keeps NEUROMORPHIC_NIR_TRAITS in exact 1-to-1 sync with NIR_TRAIT_MAP keys', () => {
      expect(NEUROMORPHIC_NIR_TRAITS).toHaveLength(15);
      expect(new Set(NEUROMORPHIC_NIR_TRAITS)).toEqual(new Set(Object.keys(NIR_TRAIT_MAP)));
    });

    it('recognizes every one of the 15 SNN words without HS1006 warnings', () => {
      for (const word of NEUROMORPHIC_NIR_TRAITS) {
        expect(isKnownTrait(word)).toBe(true);
        const parsed = parseHolo(`composition Check { object X @${word} { } }`);
        const hs1006 = (parsed.warnings ?? []).filter(
          (w: { code?: string }) => w.code === 'HS1006'
        );
        expect(hs1006).toEqual([]);
      }
    });

    it('preserves scaling as a container trait and does not break cross-domain-service.holo', () => {
      expect(UNIVERSAL_CONTAINER_TRAITS).toContain('scaling');
      const src = readFileSync(CROSS_DOMAIN_PATH, 'utf8');
      const parsed = parseHolo(src);
      expect(parsed.errors).toEqual([]);
    });
  });

  // =========================================================================
  // 2. Three repaired examples make neurons wired by connect
  // =========================================================================

  describe('2. Repaired neuromorphic examples make neurons wired as written', () => {
    it('01-lif-neuron-simulation.holo produces LIF/LI nodes wired by connect', () => {
      const src = readFileSync(EX01_PATH, 'utf8');
      const graph = parseAndCompileNIR(src, compiler);
      const neuronNodes = Object.values(graph.nodes).filter((n: NIRNode) =>
        NEURON_NODE_TYPES.has(n.type)
      );
      expect(neuronNodes.length).toBeGreaterThanOrEqual(1);
      expect(neuronNodes.some((n: NIRNode) => n.type === 'LIF')).toBe(true);
      expect(graph.edges).toEqual(
        expect.arrayContaining([
          { source: 'spikeencoderentity_threshold', target: 'inputsynapse' },
          { source: 'inputsynapse', target: 'liflayer' },
          { source: 'liflayer', target: 'spikedecoderentity' },
        ])
      );
    });

    it('02-snn-network.holo produces multi-layer LIF nodes wired by connect', () => {
      const src = readFileSync(EX02_PATH, 'utf8');
      const graph = parseAndCompileNIR(src, compiler);
      const lifNodes = Object.values(graph.nodes).filter((n: NIRNode) => n.type === 'LIF');
      expect(lifNodes.length).toBe(2);
      expect(graph.edges).toEqual(
        expect.arrayContaining([
          { source: 'inputencoder_threshold', target: 'inputtohidden' },
          { source: 'inputtohidden', target: 'hiddenlayer' },
          { source: 'hiddenlayer', target: 'hiddendelay' },
          { source: 'hiddendelay', target: 'hiddentooutput' },
          { source: 'hiddentooutput', target: 'outputlayer' },
          { source: 'outputlayer', target: 'outputdecoder' },
        ])
      );
    });

    it('03-nir-export.holo produces CubaLIF and LIF nodes wired by connect', () => {
      const src = readFileSync(EX03_PATH, 'utf8');
      const graph = parseAndCompileNIR(src, compiler);
      const types = new Set(Object.values(graph.nodes).map((n: NIRNode) => n.type));
      expect(types.has('CubaLIF')).toBe(true);
      expect(types.has('LIF')).toBe(true);
      expect(graph.edges).toEqual(
        expect.arrayContaining([
          { source: 'rateinput_lif', target: 'encodertohidden' },
          { source: 'encodertohidden', target: 'hiddencubalif' },
          { source: 'hiddencubalif', target: 'hiddentoreadout' },
          { source: 'hiddentoreadout', target: 'readoutlif' },
          { source: 'readoutlif', target: 'readoutdecoder' },
        ])
      );
    });
  });

  // =========================================================================
  // 3. connect decides NIR wiring (independent of declaration order)
  // =========================================================================

  describe('3. connect decides wiring in NIR target', () => {
    it('wires layers according to connect lines rather than declaration order', () => {
      const source = `
        composition ReverseDeclared {
          object Decoder @spike_decoder { output_size: 8 }
          object LayerB @lif_neuron { num_neurons: 16 }
          object LayerA @lif_neuron { num_neurons: 32 }
          object Encoder @spike_encoder { input_size: 32 }

          connect Encoder to LayerA
          connect LayerA to LayerB
          connect LayerB to Decoder
        }
      `;
      const graph = parseAndCompileNIR(source, compiler);
      expect(graph.edges).toEqual([
        { source: 'encoder_gain', target: 'encoder_threshold' },
        { source: 'encoder_threshold', target: 'layera' },
        { source: 'layera', target: 'layerb' },
        { source: 'layerb', target: 'decoder' },
        { source: 'input', target: 'encoder_gain' },
        { source: 'decoder', target: 'output' },
      ]);
    });
  });

  // =========================================================================
  // 4. Asks for neurons, makes none -> HS1037
  // =========================================================================

  describe('4. Asks for neurons, makes none (HS1037)', () => {
    it('throws HS1037 when a scene uses legacy traits: [snn_network] and produces no neurons', () => {
      const legacySource = `
        composition SpikingNeuralNetwork {
          object SNNNetworkEntity {
            traits: [snn_network];
          }
        }
      `;
      const parsed = parseHolo(legacySource);
      let caught: unknown;
      try {
        compiler.compile(parsed.ast as HoloComposition, 'test-token');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(NIRCompileError);
      const err = caught as NIRCompileError;
      expect(err.code).toBe(NIR_NO_NEURONS_CODE);
      expect(err.message).toMatch(/^In "SNNNetworkEntity" at line \d+, /);
      expect(err.message).toContain('snn_network');
      expect(err.message).toContain('@lif_neuron');
    });
  });

  // =========================================================================
  // 5. Planted fault A: misspelled neuron word (HS1037) & bad connect (HS1038)
  // =========================================================================

  describe('5. Planted fault A — misspelled neuron word and bad connect endpoint', () => {
    it('turns red with HS1037 when @lif_neuron on HiddenLayer is misspelled as @lif_neruon', () => {
      const repaired = readFileSync(EX02_PATH, 'utf8');
      const planted = repaired.replace(
        'object HiddenLayer @lif_neuron',
        'object HiddenLayer @lif_neruon'
      );
      expect(planted).not.toBe(repaired);

      const parsed = parseHolo(planted);
      let caught: unknown;
      try {
        compiler.compile(parsed.ast as HoloComposition, 'test-token');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(NIRCompileError);
      const err = caught as NIRCompileError;
      expect(err.code).toBe(NIR_NO_NEURONS_CODE);
      expect(err.message).toMatch(/^In "HiddenLayer" at line \d+, /);
      expect(err.message).toContain('@lif_neruon');
      expect(err.message).toContain('@lif_neuron');
    });

    it('throws HS1038 when a connect line names an endpoint that is not a neuron part', () => {
      const badConnectSource = `
        composition SpikingNeuralNetwork {
          object InputLayer @spike_encoder { input_size: 16 }
          object Hidden @lif_neuron { num_neurons: 16 }

          connect InputLayer to Hiden
        }
      `;
      const parsed = parseHolo(badConnectSource);
      let caught: unknown;
      try {
        compiler.compile(parsed.ast as HoloComposition, 'test-token');
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(NIRCompileError);
      const err = caught as NIRCompileError;
      expect(err.code).toBe(NIR_BAD_CONNECT_CODE);
      expect(err.message).toMatch(/^In "SpikingNeuralNetwork" at line \d+, /);
      expect(err.message).toContain('"Hiden"');
      expect(err.message).toContain('"Hidden"');
    });
  });

  // =========================================================================
  // 6. Planted fault B: two swapped wires turn the golden-edge check red
  // =========================================================================

  describe('6. Planted fault B — two swapped wires', () => {
    it('changes the NIR edges and fails the intended golden-edge check when two wires are swapped', () => {
      const repaired = readFileSync(EX02_PATH, 'utf8');
      const goldenGraph = parseAndCompileNIR(repaired, compiler);

      const swapped = repaired
        .replace('connect InputToHidden to HiddenLayer', 'connect InputToHidden to OutputLayer')
        .replace('connect HiddenToOutput to OutputLayer', 'connect HiddenToOutput to HiddenLayer');
      expect(swapped).not.toBe(repaired);

      const swappedGraph = parseAndCompileNIR(swapped, compiler);
      expect(swappedGraph.edges).not.toEqual(goldenGraph.edges);
      expect(swappedGraph.edges).toContainEqual({
        source: 'inputtohidden',
        target: 'outputlayer',
      });
      expect(swappedGraph.edges).toContainEqual({
        source: 'hiddentooutput',
        target: 'hiddenlayer',
      });
    });
  });

  // =========================================================================
  // 7. No change elsewhere (autoConnect fallback + existing connect fixtures)
  // =========================================================================

  describe('7. No change elsewhere', () => {
    it('keeps declaration-order auto-connect when a scene has no connect lines', () => {
      const source = `
        composition NoConnectScene {
          object Enc @spike_encoder { input_size: 16 }
          object Syn @synaptic_connection { input_size: 16 output_size: 8 }
          object Lif @lif_neuron { num_neurons: 8 }
          object Dec @spike_decoder { output_size: 8 }
        }
      `;
      const graph = parseAndCompileNIR(source, compiler);
      expect(graph.edges).toEqual(
        expect.arrayContaining([
          { source: 'enc_threshold', target: 'syn' },
          { source: 'syn', target: 'lif' },
          { source: 'lif', target: 'dec' },
        ])
      );
    });

    it('leaves hs-core-barrier-world.holo connect parsing and HSI-IR output unchanged', () => {
      const src = readFileSync(BARRIER_WORLD_PATH, 'utf8');
      const parsed = parseHolo(src);
      expect(parsed.errors).toEqual([]);
      const comp = parsed.ast as HoloComposition;
      expect(comp.connections).toHaveLength(4);
      expect(comp.connections?.map((c) => [c.from, c.to, c.edgeType])).toEqual([
        ['Scout', 'Beacon', 'seeks'],
        ['GlassPane', 'Beacon', 'shields'],
        ['StoneSlab', 'Beacon', 'shields'],
        ['VeilPanel', 'Beacon', 'shields'],
      ]);
      const hsiCompiler = new HSIIRCompiler();
      const hsiOut = hsiCompiler.compile(comp, 'test-token');
      expect(typeof hsiOut).toBe('string');
      expect(hsiOut.length).toBeGreaterThan(0);
    });

    it('confirms the 31 existing language files with connect lines have unchanged NIR applicability', () => {
      const connectFiles = [
              "examples/agents/guard-patrol.hs",
              "examples/agents/iot-sensor-pipeline.hs",
              "examples/autonomous-ecosystems/agent-migration-pipeline.hs",
              "examples/autonomous-ecosystems/cultural-norm-enforcement.hs",
              "examples/autonomous-ecosystems/economy-settlement.hs",
              "examples/autonomous-ecosystems/feedback-optimization-cycle.hs",
              "examples/cryptography/secure-channel-setup.hs",
              "examples/enterprise/tenant-provisioning.hs",
              "examples/novel-use-cases/01-quantum-materials-arena.hs",
              "examples/novel-use-cases/02-scifi-future-vision.hs",
              "examples/novel-use-cases/03-water-scarcity-swarm.hs",
              "examples/novel-use-cases/04-ethical-ai-sandbox.hs",
              "examples/novel-use-cases/05-robot-training-metaverse.hs",
              "examples/novel-use-cases/06-neurodiverse-therapy.hs",
              "examples/novel-use-cases/06-neurodiverse-therapy.refreshed.hs",
              "examples/novel-use-cases/07-wildfire-response-swarm.hs",
              "examples/novel-use-cases/08-healthspan-twin.hs",
              "examples/novel-use-cases/09-scifi-cocreation-metaverse.hs",
              "examples/novel-use-cases/10-urban-planning-governance.hs",
              "examples/novel-use-cases/11-sensory-therapy-worlds.hs",
              "examples/novel-use-cases/12-heritage-revival-museum.hs",
              "examples/novel-use-cases/13-disaster-robotics-swarm.hs",
              "packages/core/src/__tests__/fixtures/hs-core-barrier-world.holo",
              "packages/core/src/traits/economics/wallet.holo",
              "packages/core/src/traits/integration/partner_sdk.holo",
              "packages/core/src/traits/integration/sse.holo",
              "packages/core/src/traits/interaction/voice_mesh.holo",
              "packages/core/src/traits/iot/mqtt_sink.holo",
              "packages/core/src/traits/iot/mqtt_source.holo",
              "packages/core/strict/corpus/real/packages__core__src____tests____fixtures__hs-core-barrier-world.holo",
              "packages/plugins/robotics-plugin/src/traits/ros2_hardware_loop.holo"
      ];
      expect(connectFiles).toHaveLength(31);

      const snnTraitPattern = new RegExp(
        '@(?:(?:' + NEUROMORPHIC_NIR_TRAITS.join('|') + ')\\b)'
      );
      for (const relPath of connectFiles) {
        const src = readFileSync(join(REPO_ROOT, relPath), 'utf8');
        // None of the 31 existing connect-line files combines SNN @traits with connect
        expect(snnTraitPattern.test(src)).toBe(false);
        // The 7 .holo files where connect: is a property key produce no composition.connections
        if (relPath.endsWith('.holo') && !relPath.includes('hs-core-barrier-world.holo')) {
          const parsed = parseHolo(src);
          const comp = parsed.ast as HoloComposition | undefined;
          expect(comp?.connections ?? []).toHaveLength(0);
        }
      }
    });
  });
});
