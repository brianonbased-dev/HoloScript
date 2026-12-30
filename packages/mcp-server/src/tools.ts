/**
 * MCP Tool Definitions for HoloScript
 *
 * Provides AI agents with tools to parse, validate, generate, and render HoloScript.
 * Includes graph understanding, IDE features, and Brittney-Lite AI assistant (free tier).
 */

import { Tool } from '@modelcontextprotocol/sdk/types.js';
import { graphTools } from './graph-tools';
import { ideTools } from './ide-tools';
import { brittneyLiteTools } from './brittney-lite';
import { PluginManager } from './PluginManager';
import {
  codebaseTools,
  graphRagTools,
  absorbServiceTools,
  absorbTypescriptTools,
  oracleTools,
} from '@holoscript/absorb-service/mcp';
import { selfImproveTools } from './self-improve-tools';
import { gltfImportTools } from './gltf-import-tools';
import { generateMeshTools } from './generate-mesh-tools';
import { editHoloTools } from './edit-holo-tools';
import { wisdomGotchaTools } from './wisdom-gotcha-tools';
import { receiptQueryTools } from './receipt-query-tools';
import { serviceContractTools } from './service-contract-tools';
import { fairnessTools } from './fairness-mcp-tools';
import { validationTools } from './validation-tools';
import { agentOrchestrationTools } from './agent-orchestration-tools';
import { agentIdentityTools } from './agent-identity-tools';
import { observabilityTools } from './observability-tools';
import { pluginManagementTools } from './plugin-management-tools';
import { holoshellDownloadRecoveryToolDefinitions } from './holoshell-download-recovery-tools';
import { economyTools } from './economy-tools';
import { developerTools } from './developer-tools';
import { holomeshTools } from './holomesh-door';
import { protocolTools } from './protocol-tools';
import { codeHealthTools } from './code-health-tools';
import { simulationTools } from './simulation-tools';
import { holoCiTools } from './holo-ci-tools';
import { worldRenderTools } from './world-render-tools';
import { absorbProvenanceTools } from './absorb-provenance-tools';
import { toolingDiscoveryTools } from './tooling-discovery-tools';
import { compilerTools } from './compiler-tools';
import { networkingTools } from './networking-tools';
import { snapshotTools } from './snapshot-tools';
import { monitoringTools } from './monitoring-tools';
import { holotestTools } from './holotest-tools';
import { refactorCodegenTools } from './refactor-codegen-tools';
import { traitTools } from './trait-tools';
import { hololandMcpTools } from './hololand-mcp-tools';
import { robotAiMcpTools } from './robot-ai-mcp-tools';
import { hologramToolDefinitions } from './hologram-mcp-tools';
import { estimateTaskDurationTools } from './tools/estimate_task_duration';
import { kolmogorovTaskScoreTools } from './tools/kolmogorov_task_score';
import { criticTools } from './critic-tools';
import { founderTools } from './founder-tools';
import { premortemTools } from './premortem-tools';
import { oracleMcpTools } from './oracle-mcp-tools';
import { secretsBrokerTools } from './secrets-broker-tools';
import { holoTunnelTools } from './holo-tunnel-tools';
import { simulationBillingTools } from './simulation-billing-tools';
import { rigMatchSkeletonToolDefinition } from './tools/rig_match_skeleton';
import { memoryTools } from './memory-tools';
import { holotuneToolDefinitions } from './holotune-mcp-tools';
import { fromScratchToolDefinitions } from './from-scratch-mcp-tools';

/**
 * All MCP tools for HoloScript
 *
 * Core tools (15) + Graph tools (6) + IDE tools (9) + Brittney-Lite AI (4) = 34 tools
 */
export const coreTools: Tool[] = [
  // === PARSING ===
  {
    name: 'parse_hs',
    description:
      'Parse HoloScript (.hs) or HoloScript Plus (.hsplus) code into an AST. Use for understanding structure of existing code.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The HoloScript or HoloScript Plus code to parse',
        },
        format: {
          type: 'string',
          enum: ['hs', 'hsplus'],
          description: 'The format of the input code. Defaults to hsplus (auto-detects)',
        },
        includeSourceMap: {
          type: 'boolean',
          description: 'Include source map for debugging',
        },
        includeUnknownStructMeaning: {
          type: 'boolean',
          description:
            'For format "hsplus", include the bounded, fail-closed HoloMeaning projection of parser-admitted @unknown struct fields. This is not complete program meaning or native execution.',
        },
        sourceId: {
          type: 'string',
          description:
            'Optional stable source name carried into the HoloMeaning projection and its receipt metadata.',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'parse_holo',
    description:
      'Parse a .holo composition file into an AST. Use for scene-centric declarative files with compositions.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The .holo composition code to parse',
        },
        strict: {
          type: 'boolean',
          description: 'Use strict parsing mode (fails on warnings)',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'parse_pipeline',
    description:
      'Parse a pipeline definition (.hsplus or .holo) into a structured pipeline AST (sources, transforms, filters, sinks).',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The pipeline source code (pipeline "Name" { ... })',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'compile_pipeline',
    description:
      'Compile a pipeline (.hsplus or .holo) into a runnable Node.js ESM module (index.mjs).',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The pipeline source code to compile',
        },
        target: {
          type: 'string',
          enum: ['node'],
          description: 'Compilation target (currently node)',
        },
        moduleName: {
          type: 'string',
          description: 'Optional output module filename hint (e.g., index.mjs)',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'compile_fanout',
    description:
      'Run ONE compile job across MANY real export targets in parallel and write per-target status, real artifact size, and the compile receipt hash into the compile-job-{jobId} StateAuthority entity — the render-independent twin @verified_view panels are checked against (CG-757). Results are genuine compiles, never estimates; degraded fallbacks are reported as degraded, not ok.',
    inputSchema: {
      type: 'object',
      properties: {
        jobId: {
          type: 'string',
          description:
            'Job identifier; results land in the compile-job-{jobId} StateAuthority entity. Alphanumeric, dash, underscore.',
        },
        code: {
          type: 'string',
          description: 'The HoloScript source (.hs/.hsplus/.holo) to compile on every target',
        },
        targets: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Export target names to fan out across (see list_export_targets). Each compiles in parallel.',
        },
      },
      required: ['jobId', 'code', 'targets'],
    },
  },

  // === VALIDATION ===
  {
    name: 'validate_holoscript',
    description:
      'Validate HoloScript code for syntax errors, unknown traits, and best practices. Returns AI-friendly error messages with suggestions.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The HoloScript code to validate (any format: .hs, .hsplus, .holo)',
        },
        content: {
          type: 'string',
          description: 'Compatibility alias for code. Prefer code for new callers.',
        },
        format: {
          type: 'string',
          enum: ['hs', 'hsplus', 'holo', 'auto'],
          description: 'The format of the input. Defaults to auto-detect.',
        },
        includeWarnings: {
          type: 'boolean',
          description: 'Include warnings in addition to errors',
        },
        includeSuggestions: {
          type: 'boolean',
          description: 'Include fix suggestions for each error',
        },
        consentRules: {
          type: 'object',
          description:
            'The .hs render_likeness result (.holo only): for each grant, the likeness sources the rule said yes to, e.g. {"grant_ava": ["face", "voice"]}. Without it @face_mesh, @voice_print and @body_scan fail with HS1011.',
          additionalProperties: {
            type: 'array',
            items: { type: 'string', enum: ['face', 'voice', 'body'] },
          },
        },
      },
      required: ['code'],
    },
  },

  // === TRAITS ===
  {
    name: 'list_traits',
    description:
      'List traits available in HoloScript. Category slugs match packages/core/src/traits/constants/*.ts (basename without .ts). Legacy short names (interaction, physics, …) still work. Use category=all for full list plus categorySlugs.',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description:
            "Filter: 'all' (default), a core slug (e.g. core-vr-interaction, physics-expansion), or a legacy alias (interaction, physics, visual, …).",
        },
      },
    },
  },
  {
    name: 'explain_trait',
    description:
      'Get detailed documentation for a specific trait including parameters and example usage.',
    inputSchema: {
      type: 'object',
      properties: {
        trait: {
          type: 'string',
          description: 'The trait name (with or without @, e.g., "grabbable" or "@grabbable")',
        },
      },
      required: ['trait'],
    },
  },
  {
    name: 'suggest_traits',
    description:
      'Suggest appropriate VR traits for an object based on its description. For browsing by category, use list_traits (slugs align with packages/core/src/traits/constants).',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description:
            'Description of the object (e.g., "a sword that can be picked up and thrown")',
        },
        context: {
          type: 'string',
          description: 'Additional context about the scene or use case',
        },
      },
      required: ['description'],
    },
  },
  {
    name: 'suggest_universal_traits',
    description:
      'Suggest v6 universal platform traits for a service or infrastructure component. ' +
      'Covers 8 domains: service, contract, data, network, pipeline, metric, container, resilience.',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description:
            'Description of the service or component (e.g., "REST API with JWT auth and Redis caching")',
        },
        domain: {
          type: 'string',
          enum: [
            'service',
            'contract',
            'data',
            'network',
            'pipeline',
            'metric',
            'container',
            'resilience',
          ],
          description:
            'Filter suggestions to a specific domain. Omit for cross-domain suggestions.',
        },
        context: {
          type: 'string',
          description: 'Additional context about the system architecture or use case',
        },
      },
      required: ['description'],
    },
  },
  {
    name: 'suggest_2d_traits',
    description: 'Suggest Semantic2D traits for a 2D UI element based on its description.',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description: 'Description of the UI element (e.g., "a primary call to action button")',
        },
        context: {
          type: 'string',
          description: 'Additional context about the dashboard or app',
        },
      },
      required: ['description'],
    },
  },

  // === CODE GENERATION ===
  {
    name: 'generate_object',
    description: 'Generate a HoloScript object definition from a natural language description.',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description: 'Natural language description of the object to create',
        },
        format: {
          type: 'string',
          enum: ['hs', 'hsplus', 'holo'],
          description: 'Output format. Defaults to hsplus.',
        },
        includeDocs: {
          type: 'boolean',
          description: 'Include inline documentation comments',
        },
      },
      required: ['description'],
    },
  },
  {
    name: 'generate_scene',
    description: 'Generate a complete .holo scene composition from a natural language description.',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description: 'Natural language description of the scene to create',
        },
        style: {
          type: 'string',
          enum: ['minimal', 'detailed', 'production'],
          description: 'Level of detail in the generated code',
        },
        features: {
          type: 'array',
          items: { type: 'string' },
          description: 'Specific features to include (e.g., ["physics", "audio", "networking"])',
        },
      },
      required: ['description'],
    },
  },
  {
    name: 'generate_semantic_ui',
    description: 'Generate a V6 Semantic2D UI composition from a natural language description.',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description:
            'Natural language description of the UI to create (e.g., "an admin dashboard with a sidebar and metric cards")',
        },
      },
      required: ['description'],
    },
  },

  // === DOCUMENTATION ===
  {
    name: 'get_syntax_reference',
    description: 'Get syntax documentation for a specific HoloScript construct.',
    inputSchema: {
      type: 'object',
      properties: {
        topic: {
          type: 'string',
          enum: [
            'composition',
            'template',
            'object',
            'environment',
            'logic',
            'animation',
            'physics',
            'events',
            'networking',
            'traits',
            'orb',
            'spatial_group',
          ],
          description:
            'The syntax topic to get documentation for. Prefer composition/template/object (modern) over orb/spatial_group (legacy).',
        },
      },
      required: ['topic'],
    },
  },
  {
    name: 'get_examples',
    description:
      'Browse or fetch HoloScript examples. Omit `pattern` (or pass "list") to browse ' +
      'the full audited repo catalog + inventory (counts by format/category, real example ' +
      'paths with parser status, link to examples/INDEX.md). Pass a slug ("interactive-object"), ' +
      'a repo path ("examples/physics/..."), or a keyword ("physics", "robot", "teleport") to ' +
      'fetch a specific example — inline patterns return runnable code, catalog entries return ' +
      'the repo path + status.',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: {
          type: 'string',
          description:
            'Optional. A slug, repo path, or keyword. Omit (or use "list"/"all") to browse the ' +
            'full example catalog instead of fetching one example.',
        },
      },
    },
  },
  {
    name: 'explain_code',
    description: 'Get a plain English explanation of what HoloScript code does.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The HoloScript code to explain',
        },
        detail: {
          type: 'string',
          enum: ['brief', 'detailed', 'tutorial'],
          description: 'Level of detail in the explanation',
        },
      },
      required: ['code'],
    },
  },
  {
    name: 'analyze_code',
    description: 'Analyze HoloScript code for complexity, performance, and best practices.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The HoloScript code to analyze',
        },
      },
      required: ['code'],
    },
  },

  // === RENDERING (requires HOLOSCRIPT_RENDER_URL; falls back to playground link) ===
  {
    name: 'render_preview',
    description:
      'Generate a preview of a HoloScript scene. When HOLOSCRIPT_RENDER_URL is configured returns a real image URL (png/gif/mp4/webp). Without it, returns a playground link you can open in a browser — no static image is produced locally.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The HoloScript code to render',
        },
        format: {
          type: 'string',
          enum: ['png', 'gif', 'mp4', 'webp'],
          description: 'Output format. Defaults to png.',
        },
        resolution: {
          type: 'array',
          items: { type: 'number' },
          description: 'Resolution [width, height]. Defaults to [800, 600].',
        },
        camera: {
          type: 'object',
          properties: {
            position: {
              type: 'array',
              items: { type: 'number' },
            },
            target: {
              type: 'array',
              items: { type: 'number' },
            },
          },
          description: 'Camera position and target',
        },
        duration: {
          type: 'number',
          description: 'Animation duration in milliseconds (for gif/mp4)',
        },
        quality: {
          type: 'string',
          enum: ['draft', 'preview', 'production'],
          description: 'Render quality level',
        },
      },
      required: ['code'],
    },
  },

  // === SHARING (requires HOLOSCRIPT_RENDER_URL for rich previews; always produces playground link) ===
  {
    name: 'create_share_link',
    description:
      'Create a shareable link for HoloScript code. When HOLOSCRIPT_RENDER_URL is configured, returns full social preview metadata (QR code, Twitter card). Without it, returns a playground URL with the code embedded. Useful for X posts.',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The HoloScript code to share',
        },
        title: {
          type: 'string',
          description: 'Title for the shared scene',
        },
        description: {
          type: 'string',
          description: 'Description for social previews',
        },
        platform: {
          type: 'string',
          enum: ['x', 'generic', 'codesandbox', 'stackblitz'],
          description: 'Optimize for specific platform. Defaults to x.',
        },
      },
      required: ['code'],
    },
  },

  // === TRANSFORMATION ===
  {
    name: 'convert_format',
    description: 'Convert HoloScript code between formats (.hs, .hsplus, .holo).',
    inputSchema: {
      type: 'object',
      properties: {
        code: {
          type: 'string',
          description: 'The code to convert',
        },
        from: {
          type: 'string',
          enum: ['hs', 'hsplus', 'holo'],
          description: 'Source format',
        },
        to: {
          type: 'string',
          enum: ['hs', 'hsplus', 'holo'],
          description: 'Target format',
        },
      },
      required: ['code', 'to'],
    },
  },
];

/**
 * Text-to-3D pipeline tools (requires MESHY_API_KEY or TRIPO_API_KEY)
 */
export const textTo3DTools: Tool[] = [
  {
    name: 'generate_3d_object',
    description:
      'Generate a 3D object from a text description using AI (Meshy/Tripo). ' +
      'Returns a .holo file with the model reference, auto-suggested traits, and optional native auto-rigging. ' +
      'Requires MESHY_API_KEY or TRIPO_API_KEY environment variable.',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description:
            'Text description of the 3D object to generate (e.g. "a glowing sword", "wooden treasure chest")',
        },
        provider: {
          type: 'string',
          enum: ['meshy', 'tripo'],
          description: 'Which text-to-3D provider to use. Defaults to meshy.',
        },
        style: {
          type: 'string',
          enum: ['realistic', 'cartoon', 'low-poly', 'pbr'],
          description: 'Art style for the generated model. Defaults to pbr.',
        },
        objectName: {
          type: 'string',
          description: 'Optional custom name for the generated object.',
        },
        rig: {
          type: 'string',
          enum: ['humanoid', 'custom'],
          description:
            'Optional native HoloScript auto-rig pipeline. humanoid emits @generated_mesh + @auto_rig + bound @skeleton metadata; custom emits a compact envelope skeleton.',
        },
        pose: {
          type: 'string',
          enum: ['t-pose', 'a-pose'],
          description:
            'Bind pose for native auto-rigging. Defaults to t-pose when rig is provided.',
        },
      },
      required: ['description'],
    },
  },
];

/**
 * Browser control tools (AI-controlled browser preview)
 */
export const browserControlTools: Tool[] = [
  {
    name: 'browser_session',
    description:
      'Operate one leased sovereign browser session through open, navigate, read-only ' +
      'observation (DOM text/markdown, console, network), typed actions, screenshots, local human takeover, ' +
      'guarded resume, status, and residue-checked close.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        operation: {
          type: 'string',
          enum: [
            'open',
            'navigate',
            'observe',
            'act',
            'screenshot',
            'takeover',
            'resume',
            'status',
            'close',
          ],
          description: 'Lifecycle operation to perform',
        },
        ownerId: { type: 'string', description: 'Lease owner identity; required for open' },
        url: { type: 'string', description: 'URL for open or navigate' },
        sessionId: { type: 'string', description: 'Session returned by open' },
        leaseToken: { type: 'string', description: 'Bearer lease returned once by open' },
        leaseTtlMs: { type: 'number', description: 'Lease lifetime, 10 seconds to 1 hour' },
        allowedOrigins: {
          type: 'array',
          items: { type: 'string' },
          description: 'Origins leased to the agent; defaults to the opening URL origin only',
        },
        width: { type: 'number', description: 'Viewport width' },
        height: { type: 'number', description: 'Viewport height' },
        headless: { type: 'boolean', description: 'Disable a visible local window' },
        includeDom: {
          type: 'boolean',
          description:
            'observe: include page title/URL/body text/markdown/element count (default: true)',
        },
        includeConsole: {
          type: 'boolean',
          description: 'observe: include recent console/log entries (default: true)',
        },
        includeNetwork: {
          type: 'boolean',
          description: 'observe: include recent network requests (default: true)',
        },
        consoleLimit: {
          type: 'number',
          description: 'observe: max console entries to return, 1-200 (default: 50)',
        },
        networkLimit: {
          type: 'number',
          description: 'observe: max network entries to return, 1-200 (default: 50)',
        },
        domTextLimit: {
          type: 'number',
          description:
            'observe: max body-text and markdown characters to return, 0-200000 (default: 80000)',
        },
        action: {
          type: 'object',
          description: 'Typed click, fill, press, scroll, or wait action',
        },
        type: { type: 'string', enum: ['png', 'jpeg'], description: 'Screenshot format' },
        quality: { type: 'number', description: 'JPEG quality' },
        fullPage: { type: 'boolean', description: 'Capture the full page' },
        expectedControlEpoch: {
          type: 'number',
          description: 'Takeover epoch required for safe agent resume',
        },
      },
      required: ['operation'],
    },
  },
  {
    name: 'browser_launch',
    description:
      'Launch HoloScript file in browser preview with AI control. ' +
      'Opens a browser window showing the 3D scene and returns a session ID for further control.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        holoscriptFile: {
          type: 'string',
          description: 'Path to HoloScript file to preview, or an http/https URL',
        },
        width: { type: 'number', description: 'Browser viewport width (default: 1280)' },
        height: { type: 'number', description: 'Browser viewport height (default: 720)' },
        headless: {
          type: 'boolean',
          description: 'Run in headless mode without visible window (default: false)',
        },
      },
      required: ['holoscriptFile'],
    },
  },
  {
    name: 'browser_execute',
    description:
      'Execute JavaScript in the browser to inspect or validate HoloScript scenes. ' +
      'Use for trait validation, performance checking, and scene manipulation.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        sessionId: {
          type: 'string',
          description: 'Browser session ID returned by browser_launch',
        },
        script: {
          type: 'string',
          description: 'JavaScript code to execute in the browser context',
        },
        captureConsole: {
          type: 'boolean',
          description: 'Capture console.log output (default: true)',
        },
      },
      required: ['sessionId', 'script'],
    },
  },
  {
    name: 'browser_screenshot',
    description:
      'Take screenshot of HoloScript preview for visual validation and regression testing. ' +
      'Returns base64-encoded image or saves to file.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        sessionId: {
          type: 'string',
          description: 'Browser session ID returned by browser_launch',
        },
        outputPath: {
          type: 'string',
          description: 'Optional file path to save screenshot to disk',
        },
        type: {
          type: 'string',
          enum: ['png', 'jpeg'],
          description: 'Image format (default: png)',
        },
        quality: {
          type: 'number',
          description: 'JPEG quality 0-100 (default: 90)',
          minimum: 0,
          maximum: 100,
        },
        fullPage: {
          type: 'boolean',
          description: 'Capture full scrollable page (default: false)',
        },
      },
      required: ['sessionId'],
    },
  },
];

/**
 * Hololand training data generation tools
 */
export const hololandTrainingTools: Tool[] = [
  {
    name: 'generate_hololand_training',
    description:
      'Generate Brittney v6.0 Hololand fine-tune training data as Alpaca-style JSONL. ' +
      'Covers 9 categories × 4 difficulties including spatial objects, VR interactions, ' +
      'multiplayer networking, Web3/Zora, AI generation, and more. ' +
      'Returns JSONL string or saves to file.',
    inputSchema: {
      type: 'object',
      properties: {
        variations_per_example: {
          type: 'number',
          description: 'Number of variations to generate per canonical example (default: 4)',
        },
        category: {
          type: 'string',
          enum: [
            'spatial_objects',
            'vr_interactions',
            'multiplayer_networking',
            'web3_zora',
            'ai_generation',
            'scene_composition',
            'system_components',
            'error_correction',
            'edge_cases',
            'all',
          ],
          description: 'Filter to a specific category or "all" (default: all)',
        },
        output_file: {
          type: 'string',
          description:
            'Optional file path to save JSONL output (e.g. "hololand-substrate-v1.jsonl")',
        },
      },
      required: [],
    },
  },
];

/**
 * All MCP tools — single source of truth.
 * Both stdio (index.ts) and HTTP (http-server.ts) import this array.
 * Never add tools to index.ts or http-server.ts separately.
 */
export const tools: Tool[] = [
  ...coreTools,
  ...graphTools,
  ...ideTools,
  ...brittneyLiteTools,
  ...textTo3DTools,
  ...browserControlTools,
  ...hololandTrainingTools,
  ...codebaseTools,
  ...graphRagTools,
  ...selfImproveTools,
  ...wisdomGotchaTools,
  ...gltfImportTools,
  ...generateMeshTools,
  ...editHoloTools,
  ...absorbServiceTools,
  ...serviceContractTools,
  ...fairnessTools,
  ...validationTools,
  ...absorbTypescriptTools,
  ...agentOrchestrationTools,
  ...agentIdentityTools,
  ...observabilityTools,
  ...pluginManagementTools,
  ...holoshellDownloadRecoveryToolDefinitions,
  ...economyTools,
  ...developerTools,
  ...holomeshTools,
  ...protocolTools,
  ...codeHealthTools,
  ...oracleTools,
  ...simulationTools,
  ...holoCiTools,
  ...worldRenderTools,
  ...absorbProvenanceTools,
  ...toolingDiscoveryTools,
  ...compilerTools,
  ...networkingTools,
  ...snapshotTools,
  ...monitoringTools,
  ...holotestTools,
  ...refactorCodegenTools,
  ...traitTools,
  ...hololandMcpTools,
  ...robotAiMcpTools,
  ...hologramToolDefinitions,
  ...estimateTaskDurationTools,
  ...kolmogorovTaskScoreTools,
  ...criticTools,
  ...founderTools,
  ...premortemTools,
  ...oracleMcpTools,
  ...secretsBrokerTools,
  ...receiptQueryTools,
  ...holoTunnelTools,
  ...simulationBillingTools,
  ...holotuneToolDefinitions,
  // Library-driven from-scratch pretraining lane (dispatches ai-ecosystem CLI)
  ...fromScratchToolDefinitions,
  // Skeleton interop (G4 — rig_match_skeleton)
  rigMatchSkeletonToolDefinition,
  // Native memory substrate (Slice B1 — shared agent memory surface)
  ...memoryTools,
];

const toolDescriptionOverrides: Record<string, string> = {
  render_world_on_fleet:
    'Build or submit a HoloScript world render workload through the GPU-fleet orchestrator. Safe by default: dryRun is true unless explicitly set false. Compile-backed targets return render-ready data and receipts; raster targets fail closed until the render-engine image exists.',
  compile_to_gaussian_train:
    'Compile a @gaussian_train trait into a sovereign Gaussian-splat training job. Emits executor, dataset refs, hyperparameters, and validation metadata. Use compile_to_3dgs for KHR_gaussian_splatting export.',
  compile_to_edge:
    'Compile HoloScript to an edge-device deployment bundle for Ollama-capable Linux nodes. Default runtime is the canonical TS AgentRunner with gates and receipts; legacy python runtime remains explicit and deprecated.',
  compile_to_bot_swarm:
    'Compile an MMO composition to an in-process Colyseus bot-swarm balance harness. Emits runBotSwarm and assertBalance helpers that exercise legal moves, anti-cheat checks, and tick-budget receipts.',
  compile_to_dungeon_instance:
    'Compile dungeon_instance blocks into a server-authoritative instance-pool module with completion receipts and compile-time validation of declared completion quests.',
  compile_to_world_shard:
    'Compile world_shard blocks into a shard registry, shardForPosition helper, and handoff router. Cross-shard handoffs are receipt-sealed and validated against declared neighbors and bounds.',
  compile_to_mcp_server:
    'Compile a trait/brain composition with llm_agent, rag_knowledge, agent_memory, or tool traits into a standalone MCP server TypeScript module with Tool[] definitions, adapter registration, wiring checks, and governance metadata.',
  compile_to_qasm:
    'Compile HoloScript quantum-circuit traits to OpenQASM 3.0 plus metadata such as qubit counts, depth, circuit type, backend recommendation, warnings, molecule, and weight matrix. Supports vqe, qaoa, and stub circuits.',
  create_shard:
    'Create a HoloLand shard with region, capacity, and persistence metadata. Shards partition world state for MMO zones and runtime receipts.',
  create_place:
    'Create a HoloLand Place inside a Zone, with optional coordinates, owner, tags, AR anchors, and metadata for navigation, quests, and discovery.',
  create_location_quest:
    'Create a location quest bound to a Place or Zone, including objective, reward, start/end times, requirements, and optional AR marker metadata.',
  hololand_shard_status:
    'Return shard health, capacity, region, zone counts, active session hints, and integrity metadata for a HoloLand shard.',
  hololand_publish_zone:
    'Publish a Zone with tier and visibility metadata, returning a publication receipt for HoloLand discovery and runtime validation.',
  hololand_create_geo_anchor:
    'Create a Twin Earth geo anchor that binds a GPS coordinate to a Place or Zone for location gameplay, geofencing, and AR fallback.',
  hololand_update_npc:
    "Update a HoloLand NPC's dialogue, schedule, quest hooks, safety limits, memory tags, and metadata.",
  sim_quote:
    'Quote a paid simulation run without executing it. Returns estimated units, cost, policy checks, idempotency data, and payment instructions.',
  sim_run_paid:
    'Run a paid simulation after validating policy, idempotency, and payment proof. Returns execution status, receipt fields, and settlement metadata.',
  rig_match_skeleton:
    'Match a source skeleton to a target rig profile and return bone mapping, confidence, missing bones, and retargeting hints.',
};

for (const tool of tools) {
  const description = toolDescriptionOverrides[tool.name];
  if (description) tool.description = description;
}

// Tool name type for type safety
export type ToolName = (typeof tools)[number]['name'];

// Helper to get tool by name
export function getTool(name: string): Tool | undefined {
  return tools.find((t) => t.name === name);
}

// Re-export tool arrays for selective registration
export { graphTools, ideTools, brittneyLiteTools, agentIdentityTools };
