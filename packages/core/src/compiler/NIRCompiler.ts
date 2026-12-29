/**
 * HoloScript -> NIR (Neuromorphic Intermediate Representation) Compiler
 *
 * Generates NIR graph format from HoloScript compositions containing
 * neuromorphic traits (LIF_Neuron, SynapticConnection, SpikeEncoder, etc.).
 *
 * NIR is a unified instruction set for interoperable brain-inspired computing
 * that connects to:
 *   - Intel Loihi 2
 *   - SpiNNaker 2
 *   - SynSense Speck / Xylo
 *   - BrainScaleS-2
 *
 * Maps:
 *   - Composition -> NIR Graph
 *   - Objects with neuron traits -> NIR neuron nodes (LIF, CubaLIF, IF, LI)
 *   - Objects with synapse traits -> NIR connection nodes (Affine, Linear, Conv2d)
 *   - Objects with encoder traits -> NIR encoding subgraphs (Threshold + Affine)
 *   - connect statements -> NIR edges (or declaration-order auto-connect when no connect lines)
 *   - Templates -> Reusable NIR subgraph patterns
 *
 * Output: JSON serialization of NIR graph (compatible with nir.read()/nir.write())
 *
 * Specification: https://neuroir.org/docs/
 * Paper: Nature Communications (2025) DOI:10.1038/s41467-024-52259-9
 * Repository: https://github.com/neuromorphs/NIR
 *
 * @version 1.0.0
 */

import { CompilerBase } from './CompilerBase';
import { ANSCapabilityPath, type ANSCapabilityPathValue } from '@holoscript/core-types/ans';
import type {
  HoloComposition,
  HoloConnection,
  HoloObjectDecl,
  HoloTemplate,
  HoloState,
} from '../parser/HoloCompositionTypes';
import {
  type NIRGraph,
  type NIRNode,
  type NIREdge,
  type NeuromorphicPlatform,
  NIR_TRAIT_MAP,
  getNIRTraitMapping,
  validateNIRGraph,
} from './NIRTraitMap';
import { NEUROMORPHIC_NIR_TRAITS } from '../traits/constants/neuromorphic-nir';
import { isKnownTrait } from '../validation/KnownTraits';

// =============================================================================
// DIAGNOSTIC CODES & ERROR CLASS
// =============================================================================

/** NIR target: scene asks for neurons (or misspells an SNN word) and makes none. */
export const NIR_NO_NEURONS_CODE = 'HS1037' as const;

/** NIR target: a connect statement names an endpoint that is not an SNN part. */
export const NIR_BAD_CONNECT_CODE = 'HS1038' as const;

export type NIRErrorCode = typeof NIR_NO_NEURONS_CODE | typeof NIR_BAD_CONNECT_CODE;

export class NIRCompileError extends Error {
  readonly code: NIRErrorCode;
  readonly objectName: string;
  readonly line: number;

  constructor(code: NIRErrorCode, objectName: string, line: number, message: string) {
    super(message);
    this.name = 'NIRCompileError';
    this.code = code;
    this.objectName = objectName;
    this.line = line;
  }
}

// =============================================================================
// SNN TRAIT / SPELLING HELPERS
// =============================================================================

function normalizeSNNWord(raw: string): string {
  return raw.replace(/^@/, '').trim().toLowerCase().replace(/-/g, '_');
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const d: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[m][n];
}

function findMisspelledSNNWord(rawName: string): string | null {
  const norm = normalizeSNNWord(rawName);
  if (!norm || norm in NIR_TRAIT_MAP) return null;
  if (isKnownTrait(norm)) return null;

  let bestWord: string | null = null;
  let bestDist = Infinity;

  for (const word of NEUROMORPHIC_NIR_TRAITS) {
    const maxDist = word.length <= 7 ? 1 : 2;
    const dist = damerauLevenshtein(norm, word);
    if (dist > 0 && dist <= maxDist && dist < bestDist) {
      bestDist = dist;
      bestWord = word;
    }
  }
  return bestWord;
}

function isSNNLookingName(rawName: string): boolean {
  const norm = normalizeSNNWord(rawName);
  if (!norm) return false;
  if (norm in NIR_TRAIT_MAP) return true;
  return /^(snn_|nir_|spike_|loihi)/.test(norm) || /_neuron$/.test(norm);
}

function findClosestName(badName: string, candidates: Iterable<string>): string | null {
  const normBad = badName.toLowerCase();
  let best: string | null = null;
  let bestDist = Infinity;
  let first: string | null = null;

  for (const cand of candidates) {
    if (first === null) first = cand;
    const dist = damerauLevenshtein(normBad, cand.toLowerCase());
    if (dist < bestDist) {
      bestDist = dist;
      best = cand;
    }
  }
  return best ?? first;
}

function extractTraitsListEntries(obj: HoloObjectDecl): Array<{ name: string; line: number }> {
  const out: Array<{ name: string; line: number }> = [];
  if (!obj.properties) return out;
  for (const prop of obj.properties) {
    if (prop.key !== 'traits' || !Array.isArray(prop.value)) continue;
    const line = prop.loc?.start?.line ?? obj.loc?.start?.line ?? 1;
    for (const entry of prop.value) {
      if (typeof entry === 'string') {
        out.push({ name: entry, line });
      } else if (
        entry &&
        typeof entry === 'object' &&
        'name' in entry &&
        typeof (entry as { name?: unknown }).name === 'string'
      ) {
        out.push({ name: (entry as { name: string }).name, line });
      }
    }
  }
  return out;
}

function formatHS1038Message(
  sceneName: string,
  line: number,
  badEndpoint: string,
  snnObjectNames: Iterable<string>
): string {
  const suggestion = findClosestName(badEndpoint, snnObjectNames);
  if (suggestion) {
    return `In "${sceneName}" at line ${line}, connect names "${badEndpoint}", which is not a neuron part in this scene. Change "${badEndpoint}" to the name of an object that has an SNN word, such as "${suggestion}".`;
  }
  return `In "${sceneName}" at line ${line}, connect names "${badEndpoint}", which is not a neuron part in this scene. Add an SNN word such as @lif_neuron to the connected objects.`;
}

// =============================================================================
// COMPILER OPTIONS
// =============================================================================

export interface NIRCompilerOptions {
  /** Target neuromorphic platforms (default: all) */
  targetPlatforms?: NeuromorphicPlatform[];
  /** Include metadata comments in output (default: true) */
  includeMetadata?: boolean;
  /** Validate graph structure (default: true) */
  validateGraph?: boolean;
  /** Pretty-print JSON output (default: true) */
  prettyPrint?: boolean;
  /** Default neuron size when not specified (default: 128) */
  defaultNeuronSize?: number;
  /** Auto-generate Input/Output nodes (default: true) */
  autoGenerateBoundaryNodes?: boolean;
  /** Auto-connect objects based on declaration order when no connect lines are present (default: true) */
  autoConnect?: boolean;
}

// =============================================================================
// NIR COMPILER
// =============================================================================

export class NIRCompiler extends CompilerBase {
  protected readonly compilerName = 'NIRCompiler';

  protected override getRequiredCapability(): ANSCapabilityPathValue {
    return ANSCapabilityPath.NIR;
  }

  private options: Required<NIRCompilerOptions>;

  constructor(options: NIRCompilerOptions = {}) {
    super();
    this.options = {
      targetPlatforms: options.targetPlatforms ?? [
        'loihi2',
        'spinnaker2',
        'synsense_speck',
        'synsense_xylo',
        'brainscales2',
      ],
      includeMetadata: options.includeMetadata ?? true,
      validateGraph: options.validateGraph ?? true,
      prettyPrint: options.prettyPrint ?? true,
      defaultNeuronSize: options.defaultNeuronSize ?? 128,
      autoGenerateBoundaryNodes: options.autoGenerateBoundaryNodes ?? true,
      autoConnect: options.autoConnect ?? true,
    };
  }

  /**
   * Compile a HoloScript composition to NIR graph JSON.
   */
  compile(composition: HoloComposition, agentToken: string, outputPath?: string): string {
    this.validateCompilerAccess(agentToken, outputPath);

    const graph = this.buildNIRGraph(composition);

    // Validate if enabled
    if (this.options.validateGraph) {
      const validation = validateNIRGraph(graph);
      if (!validation.valid) {
        // Add validation warnings to metadata instead of throwing
        graph.metadata.validationWarnings = validation.errors;
      }
    }

    return this.options.prettyPrint ? JSON.stringify(graph, null, 2) : JSON.stringify(graph);
  }

  /**
   * Build the NIR graph from a HoloScript composition.
   */
  private buildNIRGraph(composition: HoloComposition): NIRGraph {
    const nodes: Record<string, NIRNode> = {};
    const edges: NIREdge[] = [];

    // Track node insertion order for auto-connect
    const neuronNodeIds: string[] = [];
    const connectionNodeIds: string[] = [];
    const encoderNodeIds: string[] = [];
    const decoderNodeIds: string[] = [];

    // Map object name -> first/last generated NIR sub-node IDs for explicit connect lines
    const snnObjectNodes = new Map<string, { firstNodeId: string; lastNodeId: string }>();
    let askedForNeurons: { objectName: string; line: number; reasonWord: string } | null = null;

    // Add Input node
    if (this.options.autoGenerateBoundaryNodes) {
      const inputSize = this.inferInputSize(composition);
      nodes['input'] = {
        id: 'input',
        type: 'Input',
        params: { shape: [inputSize] },
        metadata: { role: 'graph_input' },
      };
    }

    // Process templates to identify reusable patterns
    const templateMap = new Map<string, HoloTemplate>();
    if (composition.templates) {
      for (const template of composition.templates) {
        templateMap.set(template.name, template);
      }
    }

    // Process objects - convert neuromorphic traits to NIR nodes
    if (composition.objects) {
      for (const obj of composition.objects) {
        const objLine = obj.loc?.start?.line ?? composition.loc?.start?.line ?? 1;

        // Inspect @ traits for misspelled SNN words or SNN intent
        const collectedTraits = this.collectTraits(obj, templateMap);
        for (const trait of collectedTraits) {
          const traitName = typeof trait === 'string' ? trait : trait.name;
          const traitLine =
            (typeof trait !== 'string' && trait.line) || objLine;

          if (getNIRTraitMapping(traitName)) {
            if (!askedForNeurons) {
              askedForNeurons = { objectName: obj.name, line: traitLine, reasonWord: traitName };
            }
          } else {
            const closest = findMisspelledSNNWord(traitName);
            if (closest) {
              throw new NIRCompileError(
                NIR_NO_NEURONS_CODE,
                obj.name,
                traitLine,
                `In "${obj.name}" at line ${traitLine}, "@${traitName}" is not an SNN word, so this scene makes no neurons. Change it to @${closest}.`
              );
            }
            if (isSNNLookingName(traitName) && !askedForNeurons) {
              askedForNeurons = { objectName: obj.name, line: traitLine, reasonWord: traitName };
            }
          }
        }

        // Inspect plain property `traits: [...]` lists for misspelled or SNN-looking names
        for (const entry of extractTraitsListEntries(obj)) {
          const closest = findMisspelledSNNWord(entry.name);
          if (closest) {
            throw new NIRCompileError(
              NIR_NO_NEURONS_CODE,
              obj.name,
              entry.line,
              `In "${obj.name}" at line ${entry.line}, "${entry.name}" is not an SNN word, so this scene makes no neurons. Change it to @${closest}.`
            );
          }
          if (isSNNLookingName(entry.name) && !askedForNeurons) {
            askedForNeurons = { objectName: obj.name, line: entry.line, reasonWord: entry.name };
          }
        }

        const result = this.processObject(obj, templateMap);
        if (result.nodes.length > 0) {
          snnObjectNodes.set(obj.name, {
            firstNodeId: result.nodes[0].id,
            lastNodeId: result.nodes[result.nodes.length - 1].id,
          });
        }
        for (const node of result.nodes) {
          nodes[node.id] = node;

          // Categorize nodes for auto-connect
          if (this.isNeuronNode(node)) {
            neuronNodeIds.push(node.id);
          } else if (this.isConnectionNode(node)) {
            connectionNodeIds.push(node.id);
          } else if (this.isEncoderNode(node)) {
            encoderNodeIds.push(node.id);
          } else if (this.isDecoderNode(node)) {
            decoderNodeIds.push(node.id);
          }
        }
        edges.push(...result.edges);
      }
    }

    // Process state for potential parameter overrides
    if (composition.state) {
      this.applyStateOverrides(nodes, composition.state);
    }

    // Explicit connect statements decide NIR wiring when present
    const explicitConnections: HoloConnection[] = composition.connections ?? [];
    const hasExplicitConnections = explicitConnections.length > 0;

    if (hasExplicitConnections) {
      const sceneName = composition.name || 'scene';
      for (const conn of explicitConnections) {
        const connLine = conn.loc?.start?.line ?? composition.loc?.start?.line ?? 1;
        if (!conn.from || !snnObjectNodes.has(conn.from)) {
          throw new NIRCompileError(
            NIR_BAD_CONNECT_CODE,
            sceneName,
            connLine,
            formatHS1038Message(sceneName, connLine, conn.from || '', snnObjectNodes.keys())
          );
        }
        if (!conn.to || !snnObjectNodes.has(conn.to)) {
          throw new NIRCompileError(
            NIR_BAD_CONNECT_CODE,
            sceneName,
            connLine,
            formatHS1038Message(sceneName, connLine, conn.to || '', snnObjectNodes.keys())
          );
        }
        const sourceId = snnObjectNodes.get(conn.from)!.lastNodeId;
        const targetId = snnObjectNodes.get(conn.to)!.firstNodeId;
        const edgeExists = edges.some((e) => e.source === sourceId && e.target === targetId);
        if (!edgeExists) {
          edges.push({ source: sourceId, target: targetId });
        }
      }
    } else if (this.options.autoConnect) {
      // Auto-connect sequential layers when the scene has no connect lines
      const autoEdges = this.autoConnectLayers(
        nodes,
        encoderNodeIds,
        connectionNodeIds,
        neuronNodeIds,
        decoderNodeIds
      );
      edges.push(...autoEdges);
    }

    // HS1037: scene asked for neurons, but no NIR nodes were produced
    if (askedForNeurons !== null && snnObjectNodes.size === 0) {
      const { objectName, line, reasonWord } = askedForNeurons;
      if (getNIRTraitMapping(reasonWord)) {
        throw new NIRCompileError(
          NIR_NO_NEURONS_CODE,
          objectName,
          line,
          `In "${objectName}" at line ${line}, this scene asks for neurons with "@${reasonWord}" but makes none for the selected target platforms. Include a compatible target platform or choose a supported SNN word such as @lif_neuron.`
        );
      }
      throw new NIRCompileError(
        NIR_NO_NEURONS_CODE,
        objectName,
        line,
        `In "${objectName}" at line ${line}, this scene asks for neurons but makes none, because "${reasonWord}" is not a neuron word the SNN compiler reads. Write the neurons with @lif_neuron (or another SNN word) and wire them with connect.`
      );
    }

    // Add Output node
    if (this.options.autoGenerateBoundaryNodes) {
      const outputSize = this.inferOutputSize(composition, nodes);
      nodes['output'] = {
        id: 'output',
        type: 'Output',
        params: { shape: [outputSize] },
        metadata: { role: 'graph_output' },
      };

      if (hasExplicitConnections) {
        const targets = new Set(explicitConnections.map((c) => c.to));
        const sources = new Set(explicitConnections.map((c) => c.from));
        const entryObj =
          explicitConnections.find((c) => !targets.has(c.from))?.from ??
          explicitConnections[0].from;
        const exitObj =
          [...explicitConnections].reverse().find((c) => !sources.has(c.to))?.to ??
          explicitConnections[explicitConnections.length - 1].to;

        const entryNode = snnObjectNodes.get(entryObj)?.firstNodeId;
        if (entryNode) {
          edges.push({ source: 'input', target: entryNode });
        }
        const exitNode = snnObjectNodes.get(exitObj)?.lastNodeId;
        if (exitNode) {
          edges.push({ source: exitNode, target: 'output' });
        }
      } else {
        // Connect input to first encoder or first connection
        const firstEncoderId = encoderNodeIds[0];
        const firstConnectionId = connectionNodeIds[0];
        if (firstEncoderId) {
          // Find the first sub-node of the encoder
          const firstSubNode = this.findFirstSubNode(firstEncoderId, nodes);
          edges.push({ source: 'input', target: firstSubNode });
        } else if (firstConnectionId) {
          const firstSubNode = this.findFirstSubNode(firstConnectionId, nodes);
          edges.push({ source: 'input', target: firstSubNode });
        }

        // Connect last decoder or last neuron to output
        const lastDecoderId = decoderNodeIds[decoderNodeIds.length - 1];
        const lastNeuronId = neuronNodeIds[neuronNodeIds.length - 1];
        if (lastDecoderId) {
          edges.push({ source: lastDecoderId, target: 'output' });
        } else if (lastNeuronId) {
          edges.push({ source: lastNeuronId, target: 'output' });
        }
      }
    }

    return {
      version: '0.5.0',
      nodes,
      edges,
      metadata: {
        source: composition.name,
        generator: 'HoloScript NIRCompiler v1.0.0',
        targetPlatforms: this.options.targetPlatforms,
        generatedAt: new Date().toISOString(),
        totalNodes: Object.keys(nodes).length,
        totalEdges: edges.length,
        neuromorphicTraitsUsed: this.collectUsedTraits(nodes),
      },
    };
  }

  /**
   * Process a single HoloScript object declaration into NIR nodes.
   */
  private processObject(
    obj: HoloObjectDecl,
    templateMap: Map<string, HoloTemplate>
  ): { nodes: NIRNode[]; edges: NIREdge[] } {
    const allNodes: NIRNode[] = [];
    const allEdges: NIREdge[] = [];

    // Collect traits from the object and its template
    const traits = this.collectTraits(obj, templateMap);

    // Process each trait
    for (const trait of traits) {
      const traitName = typeof trait === 'string' ? trait : trait.name;
      const traitConfig = typeof trait === 'string' ? {} : trait.config || {};

      // Merge object properties into trait config
      const config = { ...traitConfig };
      if (obj.properties) {
        for (const prop of obj.properties) {
          if (!(prop.key in config) && prop.value !== null && prop.value !== undefined) {
            config[prop.key] = prop.value as unknown;
          }
        }
      }

      // Apply default neuron size if not specified
      if (!config.size && !config.num_neurons && !config.input_size && !config.output_size) {
        config.size = this.options.defaultNeuronSize;
      }

      const mapping = getNIRTraitMapping(traitName);
      if (mapping) {
        // Check platform compatibility
        const compatible = mapping.platforms.some((p) => this.options.targetPlatforms.includes(p));
        if (!compatible) continue;

        const nodeId = this.sanitizeNodeId(obj.name);
        const result = mapping.generate(nodeId, config);
        allNodes.push(...result.nodes);
        allEdges.push(...result.edges);
      }
    }

    return { nodes: allNodes, edges: allEdges };
  }

  /**
   * Collect all traits from an object and its template.
   */
  private collectTraits(
    obj: HoloObjectDecl,
    templateMap: Map<string, HoloTemplate>
  ): Array<string | { name: string; config: Record<string, unknown>; line?: number }> {
    const traits: Array<string | { name: string; config: Record<string, unknown>; line?: number }> =
      [];

    // Add template traits first
    if (obj.template && templateMap.has(obj.template)) {
      const template = templateMap.get(obj.template)!;
      if (template.traits) {
        for (const t of template.traits) {
          if (typeof t === 'string') {
            traits.push(t);
          } else {
            traits.push({
              name: t.name,
              config: (t.config || {}) as Record<string, unknown>,
              line: t.loc?.start?.line,
            });
          }
        }
      }
    }

    // Add object's own traits (override template traits)
    if (obj.traits) {
      for (const t of obj.traits) {
        if (typeof t === 'string') {
          traits.push(t);
        } else {
          traits.push({
            name: t.name,
            config: (t.config || {}) as Record<string, unknown>,
            line: t.loc?.start?.line,
          });
        }
      }
    }

    return traits;
  }

  /**
   * Apply state properties as parameter overrides to NIR nodes.
   */
  private applyStateOverrides(nodes: Record<string, NIRNode>, state: HoloState): void {
    for (const prop of state.properties) {
      // Pattern: node_name.param_name = value
      const parts = prop.key.split('.');
      if (parts.length === 2) {
        const [nodeName, paramName] = parts;
        const nodeId = this.sanitizeNodeId(nodeName);
        if (nodes[nodeId]) {
          (nodes[nodeId].params as Record<string, unknown>)[paramName] = prop.value;
        }
      }
    }
  }

  /**
   * Auto-connect layers in a sequential fashion.
   *
   * Connection order: encoder -> [connection -> neuron]+ -> decoder
   * This creates a feedforward spiking neural network topology.
   */
  private autoConnectLayers(
    nodes: Record<string, NIRNode>,
    encoderIds: string[],
    connectionIds: string[],
    neuronIds: string[],
    decoderIds: string[]
  ): NIREdge[] {
    const edges: NIREdge[] = [];

    // Build the ordered sequence of layers
    const orderedLayers: string[] = [];

    // Encoders first
    for (const id of encoderIds) {
      // Find the last sub-node of composite encoders
      const lastSubNode = this.findLastSubNode(id, nodes);
      orderedLayers.push(lastSubNode);
    }

    // Interleave connections and neurons
    const maxLen = Math.max(connectionIds.length, neuronIds.length);
    for (let i = 0; i < maxLen; i++) {
      if (i < connectionIds.length) {
        orderedLayers.push(connectionIds[i]);
      }
      if (i < neuronIds.length) {
        orderedLayers.push(neuronIds[i]);
      }
    }

    // Decoders last
    orderedLayers.push(...decoderIds);

    // Connect sequential pairs
    for (let i = 0; i < orderedLayers.length - 1; i++) {
      const sourceId = orderedLayers[i];
      const targetId = orderedLayers[i + 1];

      // Only add edge if both nodes exist and edge doesn't already exist
      if (nodes[sourceId] && nodes[targetId]) {
        const edgeExists = edges.some((e) => e.source === sourceId && e.target === targetId);
        if (!edgeExists) {
          edges.push({ source: sourceId, target: targetId });
        }
      }
    }

    return edges;
  }

  /**
   * Find the first sub-node of a composite node (e.g., spike_encoder_gain).
   */
  private findFirstSubNode(baseId: string, nodes: Record<string, NIRNode>): string {
    // Check if there are sub-nodes with common prefixes
    const subNodeIds = Object.keys(nodes).filter((id) => id.startsWith(baseId + '_'));
    if (subNodeIds.length > 0) {
      return subNodeIds[0];
    }
    return baseId;
  }

  /**
   * Find the last sub-node of a composite node.
   */
  private findLastSubNode(baseId: string, nodes: Record<string, NIRNode>): string {
    const subNodeIds = Object.keys(nodes).filter((id) => id.startsWith(baseId + '_'));
    if (subNodeIds.length > 0) {
      return subNodeIds[subNodeIds.length - 1];
    }
    return baseId;
  }

  /**
   * Check if a node is a neuron model node.
   */
  private isNeuronNode(node: NIRNode): boolean {
    return ['LIF', 'CubaLIF', 'IF', 'LI', 'Integrator'].includes(node.type);
  }

  /**
   * Check if a node is a connection/synapse node.
   */
  private isConnectionNode(node: NIRNode): boolean {
    return ['Affine', 'Linear', 'Conv1d', 'Conv2d'].includes(node.type);
  }

  /**
   * Check if a node is an encoder node.
   */
  private isEncoderNode(node: NIRNode): boolean {
    return (
      node.metadata?.source_trait === 'spike_encoder' ||
      node.metadata?.source_trait === 'rate_encoder'
    );
  }

  /**
   * Check if a node is a decoder node.
   */
  private isDecoderNode(node: NIRNode): boolean {
    return node.metadata?.source_trait === 'spike_decoder';
  }

  /**
   * Infer input size from composition state or default.
   */
  private inferInputSize(composition: HoloComposition): number {
    if (composition.state) {
      const inputProp = composition.state.properties.find(
        (p) => p.key === 'input_size' || p.key === 'inputSize'
      );
      if (inputProp && typeof inputProp.value === 'number') {
        return inputProp.value;
      }
    }
    return this.options.defaultNeuronSize;
  }

  /**
   * Infer output size from the last neuron layer or composition state.
   */
  private inferOutputSize(composition: HoloComposition, nodes: Record<string, NIRNode>): number {
    // Check state for explicit output_size
    if (composition.state) {
      const outputProp = composition.state.properties.find(
        (p) => p.key === 'output_size' || p.key === 'outputSize'
      );
      if (outputProp && typeof outputProp.value === 'number') {
        return outputProp.value;
      }
    }

    // Try to infer from the last neuron node
    const neuronNodes = Object.values(nodes).filter((n) => this.isNeuronNode(n));
    if (neuronNodes.length > 0) {
      const lastNeuron = neuronNodes[neuronNodes.length - 1];
      const params = lastNeuron.params as Record<string, unknown>;
      if (Array.isArray(params.tau)) return (params.tau as number[]).length;
      if (Array.isArray(params.r)) return (params.r as number[]).length;
      if (Array.isArray(params.v_threshold)) return (params.v_threshold as number[]).length;
    }

    return this.options.defaultNeuronSize;
  }

  /**
   * Collect all neuromorphic trait names used in the graph.
   */
  private collectUsedTraits(nodes: Record<string, NIRNode>): string[] {
    const traits = new Set<string>();
    for (const node of Object.values(nodes)) {
      if (node.metadata?.source_trait && typeof node.metadata.source_trait === 'string') {
        traits.add(node.metadata.source_trait);
      }
    }
    return Array.from(traits);
  }

  /**
   * Sanitize a node ID for NIR graph compatibility.
   */
  private sanitizeNodeId(name: string): string {
    return name
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .replace(/^_+|_+$/g, '')
      .replace(/_+/g, '_')
      .toLowerCase();
  }
}

export default NIRCompiler;
