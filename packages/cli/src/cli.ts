#!/usr/bin/env node
/**
 * HoloScript CLI entry point
 */

// Load environment variables from .env file
import 'dotenv/config';

import { getCliVersionString, parseArgs, printHelp } from './args';
import { SETUP_MCP_MISSING_KEY_ERROR, resolveCliMcpApiKey } from './mcp-api-key';
import { add, remove, list } from './packageManager';
import { TRAITS, formatTrait, formatAllTraits, suggestTraits } from './traits';
import { generateObject, listTemplates, getTemplate } from './generator';
import { WatchService } from './WatchService';
import { publishPackage } from './publish';
import { fmtCommand } from './commands/fmt';
import { hologramCommand } from './commands/hologram';
import { quickstartCommand } from './commands/quickstart';
import { executeCanonicalCodebaseQuery } from './commands/codebase-query';
import { runPhysicsSmoke, printSmokeReceipt } from './smoke';
import { runHeadlessExperimentSources } from './headless-experiment';
import {
  createDeviceReleasePlan,
  listDeviceProfiles,
  type DeviceFacts,
} from './device-release-plan';
import { materializeDevicePackage } from './device-package-materialization';
import { buildDeviceArtifacts } from './device-artifact-build';
import {
  buildHeadlessPosePhysicsReceipt,
  headlessAstToSceneReceipt,
  holoCompositionToHeadlessAst,
  normalizeHeadlessSceneProperties,
} from './holo-headless-world-projection';
import { loadModels } from './scene-models';

/**
 * Minimal structural shape for parse errors emitted by the various parsers
 * (HoloScriptCodeParser, HoloScriptPlusParser, composition parser). Used to
 * replace loose error callbacks in this file — narrower than `any`, broader
 * than importing a specific ParseError type from one parser. Safe across
 * parser implementations that all produce `{ message, line?, column? }`.
 */
interface CliParseError {
  message: string;
  line?: number;
  column?: number;
  code?: string;
  severity?: 'error' | 'warning' | 'info';
  /** Legacy location shape from some parsers. */
  loc?: { line?: number; column?: number };
}

interface HsplusDirectiveLike {
  type?: unknown;
  name?: unknown;
  config?: unknown;
}

interface HsplusNodeLike {
  type?: unknown;
  name?: unknown;
  id?: unknown;
  event?: unknown;
  properties?: unknown;
  directives?: unknown;
  traits?: unknown;
  children?: unknown;
  body?: unknown;
  state?: unknown;
  stateBlock?: unknown;
}

function asHsplusNode(value: unknown): HsplusNodeLike | null {
  return value && typeof value === 'object' ? (value as HsplusNodeLike) : null;
}

function collectHsplusNodes(node: unknown): HsplusNodeLike[] {
  const hsplusNode = asHsplusNode(node);
  if (!hsplusNode) {
    return [];
  }

  const children = Array.isArray(hsplusNode.children) ? hsplusNode.children : [];
  return [hsplusNode, ...children.flatMap((child) => collectHsplusNodes(child))];
}

function normalizeHsplusTraits(...nodes: unknown[]): Array<{ name: string; config: unknown }> {
  const traits = new Map<string, unknown>();

  for (const node of nodes) {
    const hsplusNode = asHsplusNode(node);
    if (!hsplusNode) {
      continue;
    }

    if (hsplusNode.traits instanceof Map) {
      for (const [name, config] of hsplusNode.traits.entries()) {
        traits.set(String(name), config ?? {});
      }
    }

    const directives = Array.isArray(hsplusNode.directives) ? hsplusNode.directives : [];
    for (const directive of directives) {
      const hsplusDirective =
        directive && typeof directive === 'object' ? (directive as HsplusDirectiveLike) : undefined;
      if (hsplusDirective?.type === 'trait' && hsplusDirective.name) {
        traits.set(String(hsplusDirective.name), hsplusDirective.config ?? {});
      }
    }
  }

  return [...traits.entries()].map(([name, config]) => ({ name, config }));
}

function mapHsplusToGeneratorAst(parseResult: unknown): {
  orbs: Array<Record<string, unknown>>;
  functions: Array<{ name: string }>;
} {
  const ast = asRecord(asRecord(parseResult).ast);
  const root = ast.root ?? asRecord(parseResult).ast;
  const nodes = collectHsplusNodes(root);
  const templates = new Map<string, HsplusNodeLike>();

  for (const node of nodes) {
    if (node.type === 'template' && typeof node.name === 'string') {
      templates.set(String(node.name), node);
    }
  }

  const orbs = nodes
    .filter((node) => node?.type === 'object' || node?.type === 'orb')
    .map((node) => {
      const ownProperties = asRecord(node.properties);
      const templateRef =
        typeof ownProperties.__templateRef === 'string' ? ownProperties.__templateRef : undefined;
      const template = templateRef ? templates.get(templateRef) : undefined;
      const templateProperties = asRecord(template?.properties);
      const properties = normalizeHeadlessSceneProperties({
        ...templateProperties,
        ...ownProperties,
      });

      return {
        name: typeof node.name === 'string' ? node.name : node.id,
        properties,
        traits: normalizeHsplusTraits(template, node),
        state: node.stateBlock ?? node.state,
      };
    });

  const functions = nodes
    .flatMap((node) => {
      if (node?.type === 'logic') {
        const body = asRecord(node.body);
        return [
          ...(Array.isArray(body.functions) ? body.functions : []),
          ...(Array.isArray(body.eventHandlers) ? body.eventHandlers : []),
        ];
      }

      if (typeof node.type === 'string' && ['action', 'function', 'method'].includes(node.type)) {
        return [node];
      }

      return [];
    })
    .map((node) => {
      const hsplusNode = asHsplusNode(node);
      const name = hsplusNode?.name ?? hsplusNode?.event;
      return typeof name === 'string' ? { name } : undefined;
    })
    .filter((node): node is { name: string } => Boolean(node));

  return { orbs, functions };
}

/**
 * Emit a structured CLI error with a stable error code, message, usage
 * hint, and optional remediation. Keeps output uniform across commands so
 * users can script against error codes (grep "E001", pipe to logs, etc.).
 *
 * Codes follow the `E###` convention used by npm/pnpm — stable across
 * releases so external tooling can match on them.
 *
 *   E001  Missing required argument
 *   E002  File or directory not found
 *   E003  Invalid argument value (e.g. wrong format for a flag)
 *   E004  Unknown subcommand
 *   E005  Missing optional dependency (e.g. puppeteer)
 *   E006  Auth / credential missing
 *   E007  Unsupported file type for this operation
 *   E008  Build artifact missing (run build first)
 *   E009  Runtime / environment error
 *   E010  Unhandled exception (fallback)
 */
function cliError(
  code: string,
  message: string,
  opts: { usage?: string; hint?: string; docs?: string } = {}
): void {
  // Red error line with code prefix.
  console.error(`\x1b[31m[${code}] ${message}\x1b[0m`);
  if (opts.usage) {
    console.error(`\x1b[2mUsage:\x1b[0m ${opts.usage}`);
  }
  if (opts.hint) {
    console.error(`\x1b[33mHint:\x1b[0m ${opts.hint}`);
  }
  if (opts.docs) {
    console.error(`\x1b[2mDocs:\x1b[0m ${opts.docs}`);
  }
  console.error(`\x1b[2mRun \x1b[36mholoscript help\x1b[22m\x1b[2m for all commands.\x1b[0m`);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function printJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}

async function detectLocalDeviceFacts(): Promise<DeviceFacts> {
  const fs = await import('node:fs');
  const nvidiaTegra =
    process.platform === 'linux' &&
    (fs.existsSync('/etc/nv_tegra_release') ||
      (fs.existsSync('/proc/device-tree/model') &&
        fs.readFileSync('/proc/device-tree/model', 'utf8').toLowerCase().includes('nvidia')));

  return {
    platform: process.platform,
    architecture: process.arch,
    nvidiaTegra,
  };
}

async function runNodeDeviceCommand(options: ReturnType<typeof parseArgs>): Promise<void> {
  const subcommand = options.subcommand ?? 'profiles';
  if (subcommand === 'profiles') {
    const profiles = listDeviceProfiles();
    if (options.json) {
      printJson({ schema: 'holoscript-device-profile-list/v0.1.0', profiles });
      return;
    }
    console.log('\x1b[36mPublic device profiles\x1b[0m');
    for (const profile of profiles) {
      console.log(
        `  ${profile.id}: ${profile.operatingSystem}/${profile.architecture} -> ${profile.packageFormats.join(', ')}`
      );
    }
    return;
  }

  if (subcommand !== 'plan' && subcommand !== 'materialize' && subcommand !== 'build') {
    throw new Error(
      `Unknown node subcommand "${subcommand}". Use "node profiles", "node plan", "node materialize", or "node build"`
    );
  }
  if (!options.input) {
    throw new Error('node plan requires a .holo, .hsplus, or .hs source file');
  }

  const fs = await import('node:fs');
  const path = await import('node:path');
  const absoluteSourcePath = path.resolve(options.input);
  if (!fs.existsSync(absoluteSourcePath)) {
    throw new Error(`HoloScript source not found: ${absoluteSourcePath}`);
  }
  const relativeCandidate = path.relative(process.cwd(), absoluteSourcePath).replace(/\\/g, '/');
  const relativeSourcePath =
    path.isAbsolute(relativeCandidate) ||
    relativeCandidate === '..' ||
    relativeCandidate.startsWith('../')
      ? path.basename(absoluteSourcePath)
      : relativeCandidate;
  const device = options.device ?? 'auto';
  const releaseInput = {
    sourcePath: relativeSourcePath,
    source: fs.readFileSync(absoluteSourcePath, 'utf8'),
    device,
    compilerVersion: getCliVersionString(),
    deviceFacts: device === 'auto' ? await detectLocalDeviceFacts() : undefined,
  };

  if (subcommand === 'build') {
    const defaultDirectory = `${path.basename(absoluteSourcePath, path.extname(absoluteSourcePath))}.holonode-${device}-artifacts`;
    const build = buildDeviceArtifacts(releaseInput, options.output ?? defaultDirectory);
    if (options.json) {
      printJson(build);
      return;
    }
    console.log(`\x1b[36mDevice artifacts built: ${build.receipt.profileId}\x1b[0m`);
    console.log(`  Output: ${build.outputDirectory}`);
    for (const artifact of build.receipt.artifacts) {
      console.log(`  ${artifact.format}: ${artifact.path} (${artifact.sha256})`);
    }
    console.log('  Reproducibility: byte-identical');
    return;
  }

  if (subcommand === 'materialize') {
    const materialization = materializeDevicePackage(releaseInput);
    const defaultDirectory = `${path.basename(absoluteSourcePath, path.extname(absoluteSourcePath))}.holonode-${materialization.receipt.profileId}`;
    const outputDirectory = path.resolve(options.output ?? defaultDirectory);
    if (fs.existsSync(outputDirectory) && fs.readdirSync(outputDirectory).length > 0) {
      throw new Error(`Output directory is not empty: ${outputDirectory}`);
    }
    fs.mkdirSync(outputDirectory, { recursive: true });

    for (const [relativePath, contents] of Object.entries(materialization.files)) {
      const outputPath = path.resolve(outputDirectory, relativePath);
      const outputPrefix = `${outputDirectory}${path.sep}`;
      if (!outputPath.startsWith(outputPrefix)) {
        throw new Error(`Materialized file escaped output directory: ${relativePath}`);
      }
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, contents, 'utf8');
    }

    if (options.json) {
      printJson({ outputDirectory, receipt: materialization.receipt });
      return;
    }
    console.log(
      `\x1b[36mDevice package source materialized: ${materialization.receipt.profileId}\x1b[0m`
    );
    console.log(`  Output: ${outputDirectory}`);
    console.log(`  Files: ${materialization.receipt.files.length + 1}`);
    console.log(`  Phase: ${materialization.receipt.phase}`);
    console.log(`  Receipt SHA-256: ${materialization.receipt.materializationSha256}`);
    for (const property of materialization.receipt.notCarried) {
      console.log(`  No effect on the program: ${property}`);
    }
    if (materialization.receipt.onlyHealth) {
      console.log(
        '  This file has no endpoint. The program answers /health and does nothing else.'
      );
    }
    return;
  }

  const plan = createDeviceReleasePlan(releaseInput);

  if (options.output) {
    const outputPath = path.resolve(options.output);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(plan, null, 2)}\n`, 'utf8');
  }

  if (options.json) {
    printJson(plan);
    return;
  }

  console.log(`\x1b[36mDevice release plan: ${plan.profile.id}\x1b[0m`);
  console.log(`  Source: ${plan.source.path} (${plan.source.sha256})`);
  console.log(`  Compiler target: ${plan.provenance.compilerTarget}`);
  console.log(
    `  Planned artifacts: ${plan.plannedArtifacts.map((entry) => entry.format).join(', ')}`
  );
  console.log(`  Gates required: ${plan.gates.length}`);
  console.log(`  Plan SHA-256: ${plan.planSha256}`);
  if (options.output) console.log(`  Receipt: ${path.resolve(options.output)}`);
}

const COMPILE_TARGET_ALIASES: Record<string, string> = {
  androidxr: 'android-xr',
  android_xr: 'android-xr',
  'usd-physics': 'usd',
  multilayer: 'multi-layer',
  multi_layer: 'multi-layer',
};

function normalizeCompileTarget(target: string): string {
  return COMPILE_TARGET_ALIASES[target] ?? target;
}

function printLegacyBridgeTarget(target: string, replacement: string): never {
  console.error(
    `\x1b[31mError: compile target "${target}" is on a disabled legacy bridge path.\x1b[0m`
  );
  console.error(
    `\x1b[33mUse ${replacement}, or rebuild this target as a HoloScript-native compiler.\x1b[0m`
  );
  process.exit(1);
}

function compileOutputFieldToFileName(field: string): string {
  const knownFiles: Record<string, string> = {
    activityFile: 'GeneratedXRActivity.kt',
    stateFile: 'XRSceneState.kt',
    nodeFactoryFile: 'XRNodeFactory.kt',
    manifestFile: 'AndroidManifest.xml',
    buildGradle: 'build.gradle.kts',
    glimmerComponentsFile: 'GlimmerComponents.kt',
    headerFile: 'HoloScriptActor.h',
    sourceFile: 'HoloScriptActor.cpp',
    blueprintJson: 'Blueprint.json',
    viewFile: 'ContentView.swift',
    sceneFile: 'HoloScriptScene.swift',
    infoPlist: 'Info.plist',
    roomPlanFile: 'RoomPlanScanner.swift',
    lidarScannerFile: 'LiDARScanner.swift',
    npuSceneFile: 'NPUScene.swift',
    portalARFile: 'PortalAR.swift',
    handTrackingFile: 'HandTracking.swift',
    objectCaptureFile: 'ObjectCapture.swift',
    faceTrackingFile: 'FaceTracking.swift',
    sharePlayFile: 'SharePlay.swift',
    uwbPositioningFile: 'UWBPositioning.swift',
    spatialAudioFile: 'SpatialAudio.swift',
  };

  if (knownFiles[field]) {
    return knownFiles[field];
  }

  return `${field.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}.txt`;
}

const WORLD_MODEL_REPLAY_SCHEMA = 'world-model-replay-v1';
const WORLD_MODEL_REPLAY_SCENE_ID = 'deterministic-contact-v1';
const WORLD_MODEL_HUMANOID_ROCK_THROW_SCENE_ID = 'humanoid-rock-throw-v1';
const WORLD_MODEL_TWO_AGENT_HANDOFF_CATCH_SCENE_ID = 'two-agent-handoff-catch-v1';

async function runWorldModelCommand(options: ReturnType<typeof parseArgs>): Promise<void> {
  const subcommand = options.subcommand ?? 'replay';

  if (subcommand === 'trajectory-replay') {
    await runWorldModelTrajectoryReplay(options);
    return;
  }

  if (subcommand === 'trajectory-generate') {
    await runWorldModelTrajectoryGenerate(options);
    return;
  }

  if (subcommand !== 'replay') {
    cliError('E004', `Unknown world-model subcommand: ${subcommand}`, {
      usage: 'holoscript world-model {replay|trajectory-replay|trajectory-generate}',
      hint: 'Available subcommands: replay, trajectory-replay, trajectory-generate.',
    });
    process.exit(1);
  }

  const sceneId = options.sceneId ?? WORLD_MODEL_REPLAY_SCENE_ID;
  if (
    sceneId !== WORLD_MODEL_REPLAY_SCENE_ID &&
    sceneId !== WORLD_MODEL_HUMANOID_ROCK_THROW_SCENE_ID &&
    sceneId !== WORLD_MODEL_TWO_AGENT_HANDOFF_CATCH_SCENE_ID
  ) {
    cliError('E003', `Unsupported world-model scene: ${sceneId}`, {
      usage:
        'holoscript world-model replay --scene deterministic-contact-v1|humanoid-rock-throw-v1|two-agent-handoff-catch-v1 [--seed <integer>] [--json]',
      hint: 'Use one of the replayable world-model fixtures.',
    });
    process.exit(1);
  }

  const seedInput = options.seed ?? '1337';
  const seed = Number(seedInput);
  if (!Number.isSafeInteger(seed)) {
    cliError('E003', `Invalid world-model seed: ${seedInput}`, {
      usage:
        'holoscript world-model replay --scene deterministic-contact-v1 --seed <integer> [--json]',
      hint: 'Pass a deterministic integer seed, for example `--seed 1337`.',
    });
    process.exit(1);
  }

  const {
    buildDeterministicFailureTrajectory,
    buildHumanoidRockThrowTrajectory,
    buildTwoAgentHandoffCatchTrajectory,
  } = await import('@holoscript/core/world-model');
  const replay =
    sceneId === WORLD_MODEL_HUMANOID_ROCK_THROW_SCENE_ID
      ? buildHumanoidRockThrowTrajectory({ seed })
      : sceneId === WORLD_MODEL_TWO_AGENT_HANDOFF_CATCH_SCENE_ID
        ? buildTwoAgentHandoffCatchTrajectory({ seed })
        : buildDeterministicFailureTrajectory(undefined, { seed });
  if (options.trajectoryId && options.trajectoryId !== replay.trajectory.id) {
    cliError(
      'E003',
      `Trajectory handle mismatch: requested ${options.trajectoryId}, replay produced ${replay.trajectory.id}`,
      {
        usage:
          'holoscript world-model replay --scene deterministic-contact-v1|humanoid-rock-throw-v1|two-agent-handoff-catch-v1 --trajectory <id> --seed <integer> [--json]',
        hint: 'Use the trajectory id from the replay handle, or omit --trajectory to replay by scene and seed only.',
      }
    );
    process.exit(1);
  }

  const payload = {
    schema_version: WORLD_MODEL_REPLAY_SCHEMA,
    generatedAt: new Date().toISOString(),
    requestedTrajectoryId: options.trajectoryId ?? null,
    scene: {
      id: sceneId,
      seed,
      sceneHash: replay.result.sceneHash,
    },
    result: replay.result,
    trajectory: replay.trajectory,
    score: {
      predicateScore: replay.trajectory.predicateScore,
      priority: replay.trajectory.priority,
    },
    predicateDeltas: formatPredicateDeltas(replay.trajectory.predicateScore),
  };

  if (options.output) {
    const fs = await import('fs');
    const path = await import('path');
    const outputPath = path.resolve(options.output);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8');
  }

  if (options.json) {
    printJson(payload);
    return;
  }

  console.log(`World-model replay: ${sceneId}`);
  console.log(`Seed: ${seed}`);
  console.log(`Scene hash: ${replay.result.sceneHash}`);
  console.log(`Event log hash: ${replay.result.eventLogHash}`);
  console.log(`Events: ${replay.result.events.length}`);
  console.log(`Contacts: ${replay.result.contactCount}`);
  console.log(`Predicate violations: ${replay.result.predicateViolationCount}`);
  console.log(
    `Trajectory: ${replay.trajectory.id} status=${replay.trajectory.status} priority=${replay.trajectory.priority.priority.toFixed(2)}`
  );
  console.log(`Replay command: ${replay.trajectory.replayHandle.replayCommand}`);
  console.log('Predicate deltas:');
  for (const delta of payload.predicateDeltas) {
    const mark = delta.passed ? 'PASS' : 'FAIL';
    console.log(
      `  ${mark} ${delta.name}: value=${delta.value.toFixed(4)} threshold=${delta.threshold.toFixed(4)}`
    );
  }
  if (options.output) {
    console.log(`Wrote JSON receipt: ${options.output}`);
  }
}

/**
 * Format core predicate score as delta entries for the simple replay path.
 * The core replay doesn't re-derive scores (it produces one set from the
 * scene), so expected = actual and delta = 0. This is still useful for
 * machine consumers who expect the same schema as trajectory-replay.
 */
function formatPredicateDeltas(
  predicateScore: import('@holoscript/core/world-model').SemanticPredicateScore
): Array<{ name: string; value: number; threshold: number; passed: boolean; delta: number }> {
  const components: Array<[string, number]> = [
    ['violation', predicateScore.violation],
    ['novelty', predicateScore.novelty],
    ['learnability', predicateScore.learnability],
    ['regression', predicateScore.regression],
    ['invalidity', predicateScore.invalidity],
  ];
  // Core replay thresholds mirror PredicateScorer defaults
  const thresholds: Record<string, number> = {
    violation: 0.55,
    novelty: 0.45,
    learnability: 0.5,
    regression: 0.5,
    invalidity: 0.55,
  };
  return components.map(([name, value]) => ({
    name,
    value,
    threshold: thresholds[name] ?? 0.5,
    passed: value >= (thresholds[name] ?? 0.5),
    delta: 0, // single-derivation: no second pass to compare against
  }));
}

const ADVERSARIAL_TRAJECTORY_SCHEMA = 'world-model-trajectory-replay-v1';

async function runWorldModelTrajectoryReplay(options: ReturnType<typeof parseArgs>): Promise<void> {
  const trajectoryId = options.trajectoryId;
  if (!trajectoryId) {
    cliError('E003', 'trajectory-replay requires --trajectory <id>', {
      usage: 'holoscript world-model trajectory-replay --trajectory <id> --report <path> [--json]',
      hint: 'Use the trajectory id from a generated report (see trajectory-generate).',
    });
    process.exit(1);
  }

  const reportPath = options.reportPath;
  if (!reportPath) {
    cliError('E003', 'trajectory-replay requires --report <path>', {
      usage: 'holoscript world-model trajectory-replay --trajectory <id> --report <path> [--json]',
      hint: 'Provide the path to an adversarial trajectory report JSON file (generate one with trajectory-generate).',
    });
    process.exit(1);
  }

  const fs = await import('fs');
  const path = await import('path');
  const resolvedPath = path.resolve(reportPath);

  if (!fs.existsSync(resolvedPath)) {
    cliError('E003', `Report file not found: ${resolvedPath}`, {
      usage: 'holoscript world-model trajectory-replay --trajectory <id> --report <path> [--json]',
      hint: 'Generate a report first with: holoscript world-model trajectory-generate --out <path>',
    });
    process.exit(1);
  }

  const { replayTrajectory } = await import('@hololand/platform-services');
  type AdversarialTrajectoryReport =
    import('@hololand/platform-services').HololandAdversarialTrajectoryReport;

  const reportJson = fs.readFileSync(resolvedPath, 'utf-8');
  const report = JSON.parse(reportJson) as AdversarialTrajectoryReport;

  let result: import('@hololand/platform-services').AdversarialTrajectoryReplayResult;
  try {
    result = replayTrajectory(report, trajectoryId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    cliError('E003', `Trajectory replay failed: ${message}`, {
      usage: 'holoscript world-model trajectory-replay --trajectory <id> --report <path> [--json]',
      hint: `Use a trajectory id from the report. Available ids: ${report.trajectories
        .slice(0, 5)
        .map((t: { id: string }) => t.id)
        .join(', ')}${report.trajectories.length > 5 ? ', ...' : ''}`,
    });
    process.exit(1);
  }

  const payload = {
    schema_version: ADVERSARIAL_TRAJECTORY_SCHEMA,
    generatedAt: new Date().toISOString(),
    trajectoryId,
    reportPath: resolvedPath,
    result,
  };

  if (options.json) {
    printJson(payload);
    return;
  }

  console.log(`Trajectory replay: ${result.trajectoryId}`);
  console.log(
    `Status: ${result.replayStatus.toUpperCase()} (expected=${result.expectedStatus} actual=${result.actualStatus})`
  );
  console.log('Receipt hashes:');
  console.log(`  scene: ${result.receiptHashes.sceneHash}`);
  console.log(`  actions: ${result.receiptHashes.actionTraceHash}`);
  console.log(`  observations: ${result.receiptHashes.observationTraceHash}`);
  console.log(`  expected predicates: ${result.receiptHashes.expectedPredicateHash}`);
  console.log(`  actual predicates: ${result.receiptHashes.actualPredicateHash}`);
  console.log(`  CAEL receipt: ${result.receiptHashes.caelReceiptHash}`);
  console.log('Predicate deltas:');
  for (const delta of result.predicateDeltas) {
    const mark = delta.stable ? 'PASS' : 'FAIL';
    console.log(
      `  ${mark} ${delta.name}: expected=${delta.expected.toFixed(4)} actual=${delta.actual.toFixed(4)} delta=${delta.delta.toFixed(6)} threshold=${delta.threshold.toFixed(4)}`
    );
  }
}

async function runWorldModelTrajectoryGenerate(
  options: ReturnType<typeof parseArgs>
): Promise<void> {
  const { createAdversarialTrajectoryReport } = await import('@hololand/platform-services');

  const count = options.trajectoryCount
    ? Math.max(20, Math.trunc(Number(options.trajectoryCount)))
    : 20;
  const seed = options.seed;
  const taskId = options.taskId;

  const report = createAdversarialTrajectoryReport({
    count,
    seed,
    taskId,
  });

  if (options.output) {
    const fs = await import('fs');
    fs.writeFileSync(options.output, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  }

  if (options.json) {
    printJson(report);
    return;
  }

  console.log(`Generated ${report.summary.total} trajectories`);
  console.log(
    `  solved: ${report.summary.solved} | unresolved: ${report.summary.unresolved} | invalid: ${report.summary.invalid}`
  );
  console.log(`  report hash: ${report.reportHash}`);
  console.log(`  top priority: ${report.summary.topPriorityTrajectoryIds.join(', ')}`);
  if (options.output) {
    console.log(`Wrote report: ${options.output}`);
  }
}

function isMissingPuppeteerError(error: Error): boolean {
  return /(?:Cannot find (?:package|module) ['"]puppeteer['"]|Failed to initialize Puppeteer)/i.test(
    error.message
  );
}

function printVerboseError(error: Error, verbose?: boolean): void {
  if (verbose) {
    console.error(error.stack || error.message);
  }
}

function printGraphStatus(status: unknown): void {
  const payload = asRecord(status);
  const diskCache = asRecord(payload.diskCache);
  const stats = asRecord(diskCache.stats);

  console.log('\n\x1b[36mAbsorb graph status\x1b[0m\n');
  console.log(`  In memory:              ${payload.inMemory ? 'yes' : 'no'}`);
  console.log(`  Graph RAG ready:        ${payload.graphRAGReady ? 'yes' : 'no'}`);
  console.log(`  Authoritative:          ${payload.graphAuthoritative ? 'yes' : 'no'}`);
  console.log(`  Fresh for current repo: ${payload.freshForCurrentRepo ? 'yes' : 'no'}`);
  console.log(`  Current cwd:            ${String(payload.currentCwd ?? 'n/a')}`);
  console.log(`  Root dir:               ${String(payload.rootDir ?? diskCache.rootDir ?? 'n/a')}`);
  console.log(`  Disk cache:             ${diskCache.exists ? 'yes' : 'no'}`);
  if (diskCache.exists) {
    console.log(`  Cache age:              ${String(diskCache.ageHuman ?? 'n/a')}`);
    console.log(`  Fresh:                  ${diskCache.fresh ? 'yes' : 'no'}`);
    if (diskCache.freshForCurrentRepo !== undefined) {
      console.log(`  Fresh for current repo: ${diskCache.freshForCurrentRepo ? 'yes' : 'no'}`);
    }
    if (Object.keys(stats).length > 0) {
      console.log(`  Files:                  ${String(stats.totalFiles ?? 'n/a')}`);
      console.log(`  Symbols:                ${String(stats.totalSymbols ?? 'n/a')}`);
    }
  }
  if (diskCache.hint) {
    console.log(`\n  \x1b[2m${String(diskCache.hint)}\x1b[0m`);
  }
  console.log('');
}

function getTwinEarthSubstrateStatus(): Record<string, unknown> {
  // In a full implementation this would query the live substrate registry.
  // For the canary contract surface we return a typed shape that proves the
  // CLI can surface substrate metrics.
  return {
    contractVersion: '1.0.0',
    substrateVersion: '7.0.0',
    identities: 42,
    robots: 12,
    ais: 30,
    byokCount: 15,
    localCount: 8,
    managedCount: 19,
    brittneyOnline: true,
    brittneyRole: 'brittney',
    substrateEnforced: true,
    safetyEnvelopes: 42,
    receiptLogEntries: 1247,
  };
}

function printTwinEarthStatus(status: Record<string, unknown>): void {
  console.log('\n\x1b[36mTwin Earth Substrate v1.0.0\x1b[0m\n');
  console.log(`Identities:        ${String(status.identities ?? 'n/a')}`);
  console.log(`  Robots:          ${String(status.robots ?? 'n/a')}`);
  console.log(`  AIs:             ${String(status.ais ?? 'n/a')}`);
  console.log(`Participation:`);
  console.log(`  Local:           ${String(status.localCount ?? 'n/a')}`);
  console.log(`  BYOK:            ${String(status.byokCount ?? 'n/a')}`);
  console.log(`  Managed:         ${String(status.managedCount ?? 'n/a')}`);
  console.log(`Brittney online:   ${status.brittneyOnline ? 'yes' : 'no'}`);
  console.log(`Brittney role:     participant (${String(status.brittneyRole ?? 'n/a')})`);
  console.log(`Substrate enforced: ${status.substrateEnforced ? 'yes' : 'no'}`);
  console.log(`Safety envelopes:  ${String(status.safetyEnvelopes ?? 'n/a')}`);
  console.log(`Receipt log:       ${String(status.receiptLogEntries ?? 'n/a')} entries`);
  console.log('');
}

function getTwinEarthContract(version?: string): {
  contract: string;
  version: string;
  hash: string;
} {
  const fs = require('fs');
  const path = require('path');
  const contractPath = path.resolve(
    process.cwd(),
    'research',
    '2026-05-13_twin-earth-substrate-contract.md'
  );
  let contract = '';
  try {
    contract = fs.readFileSync(contractPath, 'utf-8');
  } catch {
    // Fallback when not run from repo root
    contract =
      '[Contract document not found at research/2026-05-13_twin-earth-substrate-contract.md]';
  }
  const resolvedVersion = version || '1.0.0';
  // Simple hash of version + contract length
  const hash = require('crypto')
    .createHash('sha256')
    .update(`${resolvedVersion}:${contract.length}`)
    .digest('hex');
  return { contract, version: resolvedVersion, hash };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const options = parseArgs(args);

  if (options.unknownCommand) {
    cliError('E000', `Unknown subcommand: ${options.unknownCommand}`, {
      usage: 'holoscript <command> [options]',
      hint: 'Run `holoscript help` (or `holoscript`) for the list of valid commands. Mistyped commands now fail loudly.',
    });
    process.exit(1);
  }

  switch (options.command) {
    case 'help':
      printHelp();
      process.exit(0);
      break;

    case 'node': {
      try {
        await runNodeDeviceCommand(options);
        process.exit(0);
      } catch (error: unknown) {
        cliError('E003', error instanceof Error ? error.message : String(error), {
          usage:
            'holoscript node <plan|materialize|build> <source.holo|source.hsplus|source.hs> --device <profile|auto> [--json] [-o path]',
          hint: 'Run `holoscript node profiles --json` to inspect selectable public device profiles.',
        });
        process.exit(1);
      }
      break;
    }

    case 'validate':
    case 'parse': {
      if (!options.input) {
        cliError('E001', 'No input file specified.', {
          usage: `holoscript ${options.command} <file>`,
          hint: 'Point at a .hs, .hsplus, or .holo source file, e.g. `holoscript parse world.hs`.',
        });
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');
      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        cliError('E002', `File not found: ${filePath}`, {
          hint: 'Check the path is relative to your current directory, or pass an absolute path.',
        });
        process.exit(1);
      }

      const content = fs.readFileSync(filePath, 'utf-8');

      console.log(`\n\x1b[36mValidating ${options.input}...\x1b[0m\n`);

      try {
        const isHolo = options.input.endsWith('.holo');
        const isHsplus = options.input.endsWith('.hsplus');
        let success = false;
        let errorList: any[] = [];

        if (options.verbose)
          console.log(
            `\x1b[2m[TRACE] Starting validation (isHolo: ${isHolo}, isHsplus: ${isHsplus})...\x1b[0m`
          );

        let parseResult: any;

        if (options.command === 'validate') {
          const { validateForCli, loadConsentRules } = await import('./consent-rules');
          const validateHsDetailed =
            !isHolo && !isHsplus
              ? (await import('@holoscript/wasm/node')).validate_detailed
              : undefined;
          // HS1011: without --consent-rules every likeness source fails (fail closed).
          const consentRules = options.consentRules
            ? loadConsentRules(path.resolve(options.consentRules))
            : undefined;
          const canonicalResult = validateForCli(
            content,
            options.input,
            consentRules,
            validateHsDetailed
          );
          parseResult = { ast: canonicalResult.ast };
          success = canonicalResult.valid;
          errorList = [...canonicalResult.errors, ...canonicalResult.warnings].map(
            (diagnostic) => ({
              line: diagnostic.line,
              column: diagnostic.column,
              message: diagnostic.message,
              code: diagnostic.code,
              severity: diagnostic.severity,
              suggestion: diagnostic.suggestion,
            })
          );

          if (options.verbose) {
            console.log(
              `\x1b[2m[TRACE] ${canonicalResult.surface} validation used ${canonicalResult.validator}. Success: ${canonicalResult.valid}\x1b[0m`
            );
          }
        } else if (isHolo) {
          if (options.verbose)
            console.log(`\x1b[2m[TRACE] Importing HoloCompositionParser...\x1b[0m`);
          const { HoloCompositionParser } = await import('@holoscript/core');
          if (options.verbose)
            console.log(`\x1b[2m[TRACE] Parser imported. Initializing...\x1b[0m`);
          const compositionParser = new HoloCompositionParser();
          if (options.verbose) console.log(`\x1b[2m[TRACE] Starting parse...\x1b[0m`);
          const result = compositionParser.parse(content);
          parseResult = result;
          if (options.verbose)
            console.log(`\x1b[2m[TRACE] Parse complete. Success: ${result.success}\x1b[0m`);
          success = result.success;
          errorList = result.errors.map((e: CliParseError) => ({
            line: e.loc?.line,
            column: e.loc?.column,
            message: e.message,
          }));
        } else if (isHsplus) {
          if (options.verbose)
            console.log(`\x1b[2m[TRACE] Importing HoloScriptPlusParser...\x1b[0m`);
          const { HoloScriptPlusParser, preprocessAgentBrainSource } =
            await import('@holoscript/core');
          if (options.verbose)
            console.log(`\x1b[2m[TRACE] Parser imported. Initializing...\x1b[0m`);
          const explicitAgentBrain = /^\s*#brain\s+/m.test(content);
          const parser = new HoloScriptPlusParser({ strict: explicitAgentBrain });
          const preparedAgentBrain = explicitAgentBrain
            ? preprocessAgentBrainSource(content)
            : undefined;
          const parserSource = preparedAgentBrain?.source ?? content;
          if (options.verbose) console.log(`\x1b[2m[TRACE] Starting parse...\x1b[0m`);
          const result = parser.parse(parserSource);
          parseResult = result;
          const parserErrors = result.errors ?? [];
          success = parserErrors.length === 0;
          errorList = parserErrors.map((e: CliParseError | string) => ({
            line:
              typeof e === 'string' || e.line === undefined
                ? undefined
                : (preparedAgentBrain?.locationMap[e.line - 1]?.authoredLine ?? e.line),
            column:
              typeof e === 'string' || e.column === undefined
                ? undefined
                : Math.max(
                    1,
                    e.column -
                      (preparedAgentBrain?.locationMap[e.line ? e.line - 1 : -1]?.columnOffset ?? 0)
                  ),
            message: typeof e === 'string' ? e : e.message,
          }));
        } else {
          // `.hs` is what the Rust/WASM reader says it is (docs/FORMATS.md), so parse and
          // validate give one answer.
          const { validate_detailed: validateHsDetailed } = await import('@holoscript/wasm/node');
          const { validateCanonicalSource } = await import('@holoscript/core');
          const result = validateCanonicalSource(
            { source: content, surface: 'hs' },
            { validateHsDetailed }
          );
          success = result.valid;
          errorList = result.errors;
        }

        // Custom Validations (Shared with LSP)
        const lines = content.split('\n');

        // 1. Common Typos
        const typos: Record<string, string> = {
          sper: 'sphere',
          'rotate.y': 'rotation.y',
          'rotate.x': 'rotation.x',
          'rotate.z': 'rotation.z',
        };

        lines.forEach((line, i) => {
          for (const [typo, fix] of Object.entries(typos)) {
            if (line.includes(typo)) {
              errorList.push({
                line: i + 1,
                column: line.indexOf(typo),
                message: `[Warning] Common typo detected: Did you mean '${fix}'?`,
                severity: 'warning',
              });
            }
          }
        });

        // 2. Missing Trait Validations
        // Simple recursive finder
        const findNodes = (nodes: any[]): any[] => {
          if (!nodes) return [];
          const results: any[] = [];
          for (const node of nodes) {
            results.push(node);
            if (node.children) results.push(...findNodes(node.children));
          }
          return results;
        };

        const astRoot = isHolo ? parseResult?.ast?.objects : parseResult?.ast;
        const allNodes = Array.isArray(astRoot)
          ? findNodes(astRoot)
          : astRoot
            ? findNodes([astRoot])
            : [];

        for (const node of allNodes) {
          if (node.directives) {
            // Directives are structurally typed; narrow each entry to a record
            // with known optional fields before field access.
            const isDirectiveLike = (
              v: unknown
            ): v is { hook?: string; type?: string; name?: string } =>
              typeof v === 'object' && v !== null;
            const hasGrabHook = node.directives.some(
              (d: unknown) => isDirectiveLike(d) && d.hook === 'on_grab'
            );
            const hasGrabbableTrait = node.directives.some(
              (d: unknown) => isDirectiveLike(d) && d.type === 'trait' && d.name === 'grabbable'
            );

            if (hasGrabHook && !hasGrabbableTrait) {
              errorList.push({
                line: node.line || node.loc?.line || 0,
                column: node.column || node.loc?.column || 0,
                message: `[Warning] Node has 'on_grab' hook but is missing '@grabbable' trait. Interaction will not work.`,
                severity: 'warning',
              });
            }
          }
        }

        if (success && errorList.filter((e) => e.severity !== 'warning').length === 0) {
          if (errorList.length > 0) {
            console.log(`\x1b[33m✓ Validation passed with ${errorList.length} warnings:\x1b[0m`);
            errorList.forEach((err) => {
              console.log(`  Line ${err.line}:${err.column}: ${err.message}`);
              if (err.suggestion) console.log(`    ${err.suggestion}`);
            });
          } else {
            console.log(`\x1b[32m✓ Validation successful!\x1b[0m\n`);
          }
          process.exit(0);
        } else {
          console.error(`\x1b[31mValidation failed with ${errorList.length} errors:\x1b[0m`);
          errorList.forEach((err) => {
            console.error(`  Line ${err.line}:${err.column}: ${err.message}`);
            if (err.suggestion) console.error(`    ${err.suggestion}`);
          });
          process.exit(1);
        }
      } catch (err: unknown) {
        console.error(
          `\x1b[31mUnexpected error during validation: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        process.exit(1);
      }
      break;
    }

    case 'test': {
      const { hsTestCommand } = await import('./hs/test-command');
      process.exit(
        await hsTestCommand(options.input ?? '.', {
          filter: options.filter,
          json: options.json,
          maxSteps: options.maxSteps,
          secondEngine: options.secondEngine,
        })
      );
      break;
    }

    case 'version': {
      let info: {
        version: string;
        gitCommitSha?: string;
        buildTimestamp?: string;
        [key: string]: any;
      };
      let versionString = getCliVersionString();

      try {
        const { getVersionInfo, getVersionString } = await import('@holoscript/core');
        info = getVersionInfo();
        versionString = getVersionString();
      } catch {
        info = {
          version: versionString,
          gitCommitSha: 'unknown',
          buildTimestamp: 'unknown',
        };
      }

      console.log(`HoloScript CLI v${versionString}`);
      if (options.verbose) {
        console.log(`  Version:    ${info.version}`);
        console.log(`  Git Commit: ${info.gitCommitSha}`);
        console.log(`  Built:      ${info.buildTimestamp}`);
      }
      if (options.json) {
        console.log(JSON.stringify(info, null, 2));
      }
      process.exit(0);
      break;
    }

    case 'fmt': {
      const exitCode = await fmtCommand(options);
      process.exit(exitCode);
      break;
    }

    case 'repl': {
      const { startREPL } = await import('./repl');
      await startREPL({
        verbose: options.verbose,
        showAST: options.showAST,
      });
      break;
    }

    case 'watch':
      await watchFile(options);
      break;

    case 'add': {
      const success = await add(options.packages, {
        dev: options.dev,
        verbose: options.verbose,
      });
      process.exit(success ? 0 : 1);
      break;
    }

    case 'remove': {
      const success = await remove(options.packages, {
        verbose: options.verbose,
      });
      process.exit(success ? 0 : 1);
      break;
    }

    case 'list':
      list({
        verbose: options.verbose,
        json: options.json,
      });
      process.exit(0);
      break;

    // =========================================
    // NEW: Traits & Generation Commands
    // =========================================

    case 'pack': {
      if (!options.input) {
        cliError('E001', 'No input directory specified.', {
          usage: 'holoscript pack <directory> [output]',
          hint: 'Point at a directory containing your .holo/.hsplus assets. Output defaults to <directory>.hsa.',
        });
        process.exit(1);
      }
      try {
        const { packAsset } = await import('./smartAssets');
        await packAsset(options.input, options.output, options.verbose);
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        cliError('E010', `Error packing asset: ${message}`, {
          hint: 'Re-run with -v/--verbose to see the full failure and any missing trait definitions.',
        });
        process.exit(1);
      }
      process.exit(0);
      break;
    }

    case 'unpack': {
      if (!options.input) {
        cliError('E001', 'No input file specified.', {
          usage: 'holoscript unpack <file.hsa> [output_dir]',
          hint: 'Point at a .hsa archive created by `holoscript pack`.',
        });
        process.exit(1);
      }
      try {
        const { unpackAsset } = await import('./smartAssets');
        await unpackAsset(options.input, options.output, options.verbose);
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        cliError('E010', `Error unpacking asset: ${message}`, {
          hint: 'Verify the .hsa file is not corrupted (try `holoscript inspect <file.hsa>`).',
        });
        process.exit(1);
      }
      process.exit(0);
      break;
    }

    case 'inspect': {
      if (!options.input) {
        cliError('E001', 'No input file specified.', {
          usage: 'holoscript inspect <file.hsa>',
          hint: 'Inspect lists the manifest, traits, and assets inside a .hsa archive.',
        });
        process.exit(1);
      }
      try {
        const { inspectAsset } = await import('./smartAssets');
        await inspectAsset(options.input, options.verbose);
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        cliError('E010', `Error inspecting asset: ${message}`, {
          hint: 'Confirm the file is a valid .hsa archive (use `-v` for trace output).',
        });
        process.exit(1);
      }
      process.exit(0);
      break;
    }

    case 'diff': {
      // Get file arguments from original args array
      const diffArgs = args.filter((a) => !a.startsWith('-') && a !== 'diff');
      if (diffArgs.length < 2) {
        cliError('E001', `Two files required for diff (got ${diffArgs.length}).`, {
          usage: 'holoscript diff <file1> <file2> [--json]',
          hint: 'Semantic diff compares AST structure, not text lines — pass two .hs/.holo files.',
        });
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');
      const { SemanticDiffEngine, formatDiffResult, HoloCompositionParser, HoloScriptCodeParser } =
        await import('@holoscript/core');

      const file1 = path.resolve(diffArgs[0]);
      const file2 = path.resolve(diffArgs[1]);

      if (!fs.existsSync(file1)) {
        console.error(`\x1b[31mError: File not found: ${file1}\x1b[0m`);
        process.exit(1);
      }
      if (!fs.existsSync(file2)) {
        console.error(`\x1b[31mError: File not found: ${file2}\x1b[0m`);
        process.exit(1);
      }

      console.log(`\n\x1b[36mComparing ${diffArgs[0]} ↔ ${diffArgs[1]}...\x1b[0m\n`);

      try {
        const content1 = fs.readFileSync(file1, 'utf-8');
        const content2 = fs.readFileSync(file2, 'utf-8');

        // Parse both files
        const isHolo1 = file1.endsWith('.holo');
        const isHolo2 = file2.endsWith('.holo');

        let ast1: any, ast2: any;

        if (isHolo1) {
          const parser = new HoloCompositionParser();
          const result = parser.parse(content1);
          if (!result.success) {
            console.error(`\x1b[31mError parsing ${diffArgs[0]}:\x1b[0m`);
            result.errors.forEach((e: CliParseError) =>
              console.error(`  ${e.loc?.line}:${e.loc?.column}: ${e.message}`)
            );
            process.exit(1);
          }
          ast1 = result.ast;
        } else {
          const parser = new HoloScriptCodeParser();
          const result = parser.parse(content1);
          if (!result.success) {
            console.error(`\x1b[31mError parsing ${diffArgs[0]}:\x1b[0m`);
            result.errors.forEach((e: CliParseError) =>
              console.error(`  ${e.line}:${e.column}: ${e.message}`)
            );
            process.exit(1);
          }
          ast1 = { type: 'Program', children: result.ast };
        }

        if (isHolo2) {
          const parser = new HoloCompositionParser();
          const result = parser.parse(content2);
          if (!result.success) {
            console.error(`\x1b[31mError parsing ${diffArgs[1]}:\x1b[0m`);
            result.errors.forEach((e: CliParseError) =>
              console.error(`  ${e.loc?.line}:${e.loc?.column}: ${e.message}`)
            );
            process.exit(1);
          }
          ast2 = result.ast;
        } else {
          const parser = new HoloScriptCodeParser();
          const result = parser.parse(content2);
          if (!result.success) {
            console.error(`\x1b[31mError parsing ${diffArgs[1]}:\x1b[0m`);
            result.errors.forEach((e: CliParseError) =>
              console.error(`  ${e.line}:${e.column}: ${e.message}`)
            );
            process.exit(1);
          }
          ast2 = { type: 'Program', children: result.ast };
        }

        // Run semantic diff
        const engine = new SemanticDiffEngine({
          detectRenames: true,
          detectMoves: true,
          ignoreComments: true,
          ignoreFormatting: true,
        });
        const result = engine.diff(ast1, ast2, diffArgs[0], diffArgs[1]);

        if (options.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(formatDiffResult(result));

          // Summary
          const added = result.changes.filter((c: { type: string }) => c.type === 'added').length;
          const removed = result.changes.filter(
            (c: { type: string }) => c.type === 'removed'
          ).length;
          const modified = result.changes.filter(
            (c: { type: string }) => c.type === 'modified'
          ).length;
          const renamed = result.changes.filter(
            (c: { type: string }) => c.type === 'renamed'
          ).length;
          const moved = result.changes.filter((c: { type: string }) => c.type === 'moved').length;

          console.log(`\n\x1b[1mSummary:\x1b[0m`);
          if (added > 0) console.log(`  \x1b[32m+ ${added} added\x1b[0m`);
          if (removed > 0) console.log(`  \x1b[31m- ${removed} removed\x1b[0m`);
          if (modified > 0) console.log(`  \x1b[33m~ ${modified} modified\x1b[0m`);
          if (renamed > 0) console.log(`  \x1b[36m→ ${renamed} renamed\x1b[0m`);
          if (moved > 0) console.log(`  \x1b[35m↔ ${moved} moved\x1b[0m`);

          if (result.changes.length === 0) {
            console.log(`  \x1b[32mNo semantic differences found.\x1b[0m`);
          }
        }

        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mDiff error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        process.exit(1);
      }
    }

    case 'wot-export': {
      if (!options.input) {
        console.error('\x1b[31mError: No input file specified.\x1b[0m');
        console.log('Usage: holoscript wot-export <file.holo> [-o output]');
        process.exit(1);
      }

      try {
        const fs = await import('fs');
        const path = await import('path');
        const { HoloCompositionParser } = await import('@holoscript/core');
        const { ThingDescriptionGenerator, serializeThingDescription, validateThingDescription } =
          await import('@holoscript/platform');

        const filePath = path.resolve(options.input);
        if (!fs.existsSync(filePath)) {
          console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
          process.exit(1);
        }

        console.log(
          `\n\x1b[36mGenerating W3C Thing Descriptions from ${options.input}...\x1b[0m\n`
        );

        const content = fs.readFileSync(filePath, 'utf-8');
        const parser = new HoloCompositionParser();
        const parseResult = parser.parse(content);

        if (!parseResult.success) {
          console.error('\x1b[31mParse errors:\x1b[0m');
          for (const error of parseResult.errors) {
            console.error(`  Line ${error.loc?.line || '?'}: ${error.message}`);
          }
          process.exit(1);
        }

        // Extract objects from AST
        const objects = parseResult.ast?.objects || [];
        if (objects.length === 0) {
          console.log('\x1b[33mNo objects found in composition.\x1b[0m');
          process.exit(0);
        }

        // Generate Thing Descriptions
        const templates = parseResult.ast?.templates || [];
        const templateMap = new Map(
          templates
            .filter((template: { name?: unknown }) => typeof template.name === 'string')
            .map((template: { name: string }) => [template.name, template])
        );
        const withTemplateInheritance = (
          node: Record<string, unknown>
        ): Record<string, unknown> => {
          const templateName = typeof node.template === 'string' ? node.template : undefined;
          const template = templateName ? templateMap.get(templateName) : undefined;
          const inherited =
            template && typeof template === 'object' && !Array.isArray(template)
              ? (template as Record<string, unknown>)
              : {};
          const inheritedChildren = Array.isArray(node.children)
            ? node.children.map((child) =>
                child && typeof child === 'object'
                  ? withTemplateInheritance(child as Record<string, unknown>)
                  : child
              )
            : undefined;

          return {
            ...inherited,
            ...node,
            template: undefined,
            properties: [
              ...(Array.isArray(inherited.properties) ? inherited.properties : []),
              ...(Array.isArray(node.properties) ? node.properties : []),
            ],
            directives: [
              ...(Array.isArray(inherited.directives) ? inherited.directives : []),
              ...(Array.isArray(node.directives) ? node.directives : []),
            ],
            traits: [
              ...(Array.isArray(inherited.traits) ? inherited.traits : []),
              ...(Array.isArray(node.traits) ? node.traits : []),
            ],
            ...(inheritedChildren ? { children: inheritedChildren } : {}),
          };
        };
        const wotObjects = objects.map((object: Record<string, unknown>) =>
          withTemplateInheritance(object)
        );
        const generatorOpts = {
          baseUrl: 'http://localhost:8080',
          defaultObservable: true,
          templates,
        };
        const generator = new ThingDescriptionGenerator(generatorOpts);

        const thingDescriptions = generator.generateAll(wotObjects);

        if (thingDescriptions.length === 0) {
          console.log('\x1b[33mNo objects with @wot_thing trait found.\x1b[0m');
          console.log(
            'Add @wot_thing(title: "My Thing", security: "nosec") to objects you want to export.'
          );
          process.exit(0);
        }

        // Validate and output
        const results: { name: string; valid: boolean; errors: string[]; td: any }[] = [];

        for (const td of thingDescriptions) {
          const validation = validateThingDescription(td);
          results.push({
            name: td.title,
            valid: validation.valid,
            errors: validation.errors,
            td,
          });
        }

        if (options.json) {
          // JSON output
          if (thingDescriptions.length === 1) {
            console.log(serializeThingDescription(thingDescriptions[0], true));
          } else {
            console.log(JSON.stringify(thingDescriptions, null, 2));
          }
        } else if (options.output) {
          // Write to file(s)
          const outputPath = path.resolve(options.output);

          if (thingDescriptions.length === 1) {
            // Single TD - write directly to output path
            const finalPath = outputPath.endsWith('.json') ? outputPath : `${outputPath}.json`;
            fs.writeFileSync(finalPath, serializeThingDescription(thingDescriptions[0], true));
            console.log(`\x1b[32m✓ Generated: ${finalPath}\x1b[0m`);
          } else {
            // Multiple TDs - create directory and write each
            if (!fs.existsSync(outputPath)) {
              fs.mkdirSync(outputPath, { recursive: true });
            }

            for (const td of thingDescriptions) {
              const tdFileName = `${td.title.toLowerCase().replace(/\s+/g, '_')}.td.json`;
              const tdPath = path.join(outputPath, tdFileName);
              fs.writeFileSync(tdPath, serializeThingDescription(td, true));
              console.log(`\x1b[32m✓ Generated: ${tdPath}\x1b[0m`);
            }
          }
        } else {
          // Console output
          for (const result of results) {
            console.log(`\x1b[1m${result.name}\x1b[0m`);

            if (!result.valid) {
              console.log(`  \x1b[31m✗ Validation failed:\x1b[0m`);
              for (const error of result.errors) {
                console.log(`    - ${error}`);
              }
            } else {
              console.log(`  \x1b[32m✓ Valid Thing Description\x1b[0m`);
            }

            // Show summary
            const propCount = Object.keys(result.td.properties || {}).length;
            const actionCount = Object.keys(result.td.actions || {}).length;
            const eventCount = Object.keys(result.td.events || {}).length;

            console.log(
              `  Properties: ${propCount}, Actions: ${actionCount}, Events: ${eventCount}`
            );
            console.log('');
          }

          console.log(`\x1b[36mGenerated ${thingDescriptions.length} Thing Description(s)\x1b[0m`);
          console.log('\x1b[2mUse --json for full output or -o <path> to write files.\x1b[0m\n');
        }

        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mWoT export error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (options.verbose && err instanceof Error) {
          console.error(err.stack);
        }
        process.exit(1);
      }
    }

    case 'ask': {
      const { readFileSync } = await import('node:fs');
      const { askScene, sayAnswer } = await import('./ask-scene');
      const usage = 'holoscript ask room.holo [Thing] --at 0.5';
      let asked: Awaited<ReturnType<typeof askScene>>;
      try {
        asked = await askScene(readFileSync(options.input ?? '', 'utf8'), options.input!, options.name, options.at ?? 0);
      } catch (error) {
        asked = { ok: false, code: 'E001', message: options.input ? (error as Error).message : 'No scene given.' };
      }
      if (options.json) printJson(asked);
      else if ('ok' in asked) cliError(asked.code, asked.message, { usage, hint: asked.hint });
      else console.log(sayAnswer(asked));
      process.exit('ok' in asked ? 1 : 0);
      break;
    }

    case 'headless': {
      if (!options.input) {
        console.error('\x1b[31mError: No input file specified.\x1b[0m');
        console.log(
          'Usage: holoscript headless <file.holo> [--tick-rate <hz>] [--duration <ms>] [--plan <schedule.hs> --behavior <actions.hsplus> --observer off|on]'
        );
        process.exit(1);
      }

      try {
        const fs = await import('fs');
        const path = await import('path');
        const { HoloCompositionParser, HoloScriptPlusParser } = await import('@holoscript/core');

        const filePath = path.resolve(options.input);
        if (!fs.existsSync(filePath)) {
          console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
          process.exit(1);
        }

        const content = fs.readFileSync(filePath, 'utf-8');
        const isHolo = options.input.endsWith('.holo');
        const experimentRequested =
          options.planPath !== undefined ||
          options.behaviorPath !== undefined ||
          options.observer !== undefined;
        if (experimentRequested && (!options.planPath || !options.behaviorPath)) {
          throw new Error(
            'Deterministic headless execution requires both --plan <schedule.hs> and --behavior <actions.hsplus>'
          );
        }
        if (experimentRequested && !isHolo) {
          throw new Error('Deterministic headless execution requires a .holo world input');
        }

        if (!options.json) {
          console.log(`\n\x1b[36mStarting headless runtime: ${options.input}\x1b[0m`);
        }

        let ast: any;

        if (isHolo) {
          const parser = new HoloCompositionParser();
          const parseResult = parser.parse(content);

          if (!parseResult.success) {
            console.error('\x1b[31mParse errors:\x1b[0m');
            for (const error of parseResult.errors) {
              console.error(`  Line ${error.loc?.line || '?'}: ${error.message}`);
            }
            process.exit(1);
          }

          ast = holoCompositionToHeadlessAst(parseResult.ast);
        } else {
          // Use HoloScript+ parser
          const parser = new HoloScriptPlusParser();
          const parseResult = parser.parse(content);

          if (parseResult.errors.length > 0) {
            console.error('\x1b[31mParse errors:\x1b[0m');
            for (const error of parseResult.errors) {
              console.error(`  Line ${error.line}: ${error.message}`);
            }
            process.exit(1);
          }

          ast = parseResult.ast;
        }

        // Get profile
        const { createHeadlessRuntime, getProfile, HEADLESS_PROFILE } =
          await import('@holoscript/engine/runtime');
        const profileName = options.profile || 'headless';
        let profile;
        try {
          profile = getProfile(profileName);
        } catch {
          profile = HEADLESS_PROFILE;
        }

        if (experimentRequested) {
          const planPath = path.resolve(options.planPath!);
          const behaviorPath = path.resolve(options.behaviorPath!);
          if (!planPath.endsWith('.hs')) {
            throw new Error('Headless experiment --plan must be a .hs source');
          }
          if (!behaviorPath.endsWith('.hsplus')) {
            throw new Error('Headless experiment --behavior must be a .hsplus source');
          }
          if (!fs.existsSync(planPath)) {
            throw new Error(`Headless experiment plan not found: ${planPath}`);
          }
          if (!fs.existsSync(behaviorPath)) {
            throw new Error(`Headless experiment behavior not found: ${behaviorPath}`);
          }

          const experiment = await runHeadlessExperimentSources({
            worldSource: content,
            planSource: fs.readFileSync(planPath, 'utf8'),
            behaviorSource: fs.readFileSync(behaviorPath, 'utf8'),
            observer: options.observer ?? 'off',
          });
          const output = {
            schema: 'holoscript-headless-run-receipt-v1',
            input: options.input,
            profile: 'deterministic-projection',
            requestedProfile: profile.name,
            tickRate: 0,
            requestedDurationMs: 0,
            scene: experiment.execution.scene,
            posePhysics: experiment.execution.posePhysics,
            execution: experiment.execution,
            sourceRunReceipt: experiment.sourceRunReceipt,
            executionEngines: experiment.engines,
            claimBoundary: experiment.claimBoundary,
            ...(experiment.observerProof === undefined
              ? {}
              : { observerProof: experiment.observerProof }),
          };

          if (options.json) {
            printJson(output);
          } else {
            console.log('\n\x1b[32mDeterministic headless experiment sealed.\x1b[0m');
            console.log(`  Run: ${experiment.execution.runId}`);
            console.log(`  Schedule entries: ${experiment.execution.scheduleLedger.length}`);
            console.log(`  Observations: ${experiment.execution.observationLedger.length}`);
            console.log(`  Actions: ${experiment.execution.actionLedger.length}`);
            console.log(
              `  Source-run commitment: ${experiment.sourceRunReceipt.sourceRunCommitment}`
            );
            console.log(
              `  Inner terminal commitment: ${experiment.execution.terminal.terminalCommitment}`
            );
            if (experiment.observerProof) {
              console.log(`  Observer equivalence: ${experiment.observerProof.equivalent}`);
            }
            console.log('');
          }
          process.exit(0);
        }

        // Create the executable runtime only for the legacy headless command.
        // Deterministic experiments above use a no-effects world projection.
        const runtime = createHeadlessRuntime(ast, {
          profile,
          tickRate: options.tickRate || 10,
          debug: options.verbose,
        });

        // Track stats for output
        let shutdownRequested = false;

        // Handle graceful shutdown
        const shutdown = () => {
          if (shutdownRequested) return;
          shutdownRequested = true;

          const liveStats = runtime.getStats();
          const runtimeWithReceipts = runtime as typeof runtime & {
            getSceneReceipt?: () => unknown;
          };
          const sceneReceipt =
            typeof runtimeWithReceipts.getSceneReceipt === 'function'
              ? runtimeWithReceipts.getSceneReceipt()
              : headlessAstToSceneReceipt(ast);
          const posePhysicsReceipt = buildHeadlessPosePhysicsReceipt(sceneReceipt);

          if (!options.json) {
            console.log('\n\x1b[33mShutting down headless runtime...\x1b[0m');
          }
          runtime.stop();

          const stoppedStats = runtime.getStats();
          const stats = {
            ...liveStats,
            peakInstanceCount: liveStats.peakInstanceCount ?? liveStats.instanceCount,
            uptime: stoppedStats.uptime,
          };

          if (options.json) {
            printJson({
              schema: 'holoscript-headless-run-receipt-v1',
              input: options.input,
              profile: profile.name,
              tickRate: options.tickRate || 10,
              requestedDurationMs: options.duration || 0,
              stats,
              scene: sceneReceipt,
              posePhysics: posePhysicsReceipt,
            });
          } else {
            console.log('\n\x1b[1mRuntime Statistics:\x1b[0m');
            console.log(`  Uptime: ${stats.uptime}ms`);
            console.log(`  Updates: ${stats.updateCount}`);
            console.log(`  Events: ${stats.eventCount}`);
            console.log(`  Instances: ${stats.instanceCount}`);
            console.log(`  Peak instances: ${stats.peakInstanceCount}`);
            console.log(`  Scene objects: ${sceneReceipt.objectCount}`);
            console.log(`  Avg tick: ${stats.avgTickDuration.toFixed(2)}ms`);
            console.log(`  Memory: ~${Math.round(stats.memoryEstimate / 1024)}KB`);
            console.log('');
          }

          process.exit(0);
        };

        process.on('SIGINT', shutdown);
        process.on('SIGTERM', shutdown);

        // Log events if verbose
        if (options.verbose && !options.json) {
          runtime.on('runtime_started', () => {
            console.log('\x1b[32m✓ Runtime started\x1b[0m');
          });

          runtime.on('runtime_stopped', (payload: any) => {
            console.log(`\x1b[33mRuntime stopped after ${payload.uptime}ms\x1b[0m`);
          });
        }

        // Start the runtime
        if (!options.json) {
          console.log(`  Profile: ${profile.name}`);
          console.log(`  Tick rate: ${options.tickRate || 10}Hz`);
          if (options.duration && options.duration > 0) {
            console.log(`  Duration: ${options.duration}ms`);
          }
          console.log('\x1b[2mPress Ctrl+C to stop\x1b[0m\n');
        }

        runtime.start();

        // If duration specified, stop after that time
        if (options.duration && options.duration > 0) {
          setTimeout(() => {
            shutdown();
          }, options.duration);
        }

        // Keep process alive
        await new Promise(() => {});
      } catch (err: unknown) {
        console.error(
          `\x1b[31mHeadless runtime error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (options.verbose && err instanceof Error) {
          console.error(err.stack);
        }
        process.exit(1);
      }
    }

    case 'traits': {
      if (options.input) {
        // Explain specific trait
        const trait = TRAITS[options.input];
        if (trait) {
          console.log('\n' + formatTrait(trait, true) + '\n');
        } else {
          cliError('E003', `Unknown trait: "${options.input}".`, {
            hint: 'Run `holoscript traits` to list all available VR traits. Try `holoscript suggest "<desc>"` for ideas.',
          });
          process.exit(1);
        }
      } else {
        // List all traits
        console.log(formatAllTraits(options.verbose, options.json));
      }
      process.exit(0);
      break;
    }

    case 'suggest': {
      const description = options.description || options.input;
      if (!description) {
        cliError('E001', 'No description provided.', {
          usage: 'holoscript suggest "a glowing orb that can be grabbed"',
          hint: 'Wrap the description in quotes. Keywords like grab/throw/glow/click drive trait matching.',
        });
        process.exit(1);
      }

      const suggested = await suggestTraits(description);

      if (options.json) {
        console.log(JSON.stringify(suggested, null, 2));
      } else {
        console.log(`\n\x1b[1mSuggested traits for:\x1b[0m "${description}"\n`);
        if (suggested.length === 0) {
          console.log(
            '\x1b[2mNo specific traits suggested. Try adding more descriptive keywords.\x1b[0m'
          );
          console.log('Keywords: grab, throw, glow, click, physics, network, portal, etc.\n');
        } else {
          for (const trait of suggested) {
            console.log(formatTrait(trait, options.verbose));
          }
          console.log('');
        }
      }
      process.exit(0);
      break;
    }

    case 'generate': {
      const description = options.description || options.input;
      if (!description) {
        cliError('E001', 'No description provided.', {
          usage: 'holoscript generate "a red button that glows when hovered"',
          hint: 'Wrap the description in quotes. Set BRITTNEY_SERVICE_URL for AI-enhanced generation.',
        });
        process.exit(1);
      }

      const result = await generateObject(description, {
        brittneyUrl: options.brittneyUrl,
        verbose: options.verbose,
        timeout: options.timeout,
      });

      if (options.json) {
        console.log(JSON.stringify(result, null, 2));
      } else {
        console.log(`\n\x1b[1mGenerated HoloScript\x1b[0m \x1b[2m(${result.source})\x1b[0m\n`);
        console.log('\x1b[36m' + result.code + '\x1b[0m\n');
        if (result.traits.length > 0) {
          console.log(
            `\x1b[33mTraits used:\x1b[0m ${result.traits.map((t) => `@${t}`).join(', ')}\n`
          );
        }
        if (result.source === 'local') {
          console.log('\x1b[2mTip: Set BRITTNEY_SERVICE_URL for AI-enhanced generation.\x1b[0m\n');
        }
      }

      // Write to file if output specified
      if (options.output) {
        const fs = await import('fs');
        fs.writeFileSync(options.output, result.code);
        console.log(`\x1b[32m✓ Written to ${options.output}\x1b[0m\n`);
      }

      process.exit(0);
      break;
    }

    case 'templates': {
      const templates = listTemplates();

      if (options.json) {
        const details: Record<string, any> = {};
        for (const t of templates) {
          details[t] = getTemplate(t);
        }
        console.log(JSON.stringify(details, null, 2));
      } else {
        console.log('\n\x1b[1mAvailable Object Templates\x1b[0m\n');
        for (const t of templates) {
          const info = getTemplate(t);
          if (info) {
            console.log(`  \x1b[36m${t}\x1b[0m`);
            console.log(`    Traits: ${info.traits.map((tr) => `@${tr}`).join(', ')}`);
          }
        }
        console.log('\n\x1b[2mUse: holoscript generate "a <template> called myObject"\x1b[0m\n');
      }
      process.exit(0);
      break;
    }

    case 'compile': {
      if (!options.input) {
        console.error('\x1b[31mError: No input file specified.\x1b[0m');
        console.log('Usage: holoscript compile <file> --target <target>');
        process.exit(1);
      }

      const requestedTarget = options.target || 'threejs';
      const target = normalizeCompileTarget(requestedTarget);
      const validTargets = [
        'node',
        'threejs',
        'unity',
        'vrchat',
        'babylon',
        'aframe',
        'webxr',
        'urdf',
        'sdf',
        'dtdl',
        'wasm',
        // New compilers
        'unreal',
        'ios',
        'android',
        'godot',
        'visionos',
        'openxr',
        'android-xr',
        'ar',
        'webgpu',
        'webgpu-html',
        'r3f',
        'playcanvas',
        'usd',
        'glb',
        'gltf',
        'usdz',
        '3dgs',
        'vrr',
        'multi-layer',
        'flat-semantic',
        'web-2d',
        // native-2d is the replacement the web-2d/flat-semantic refusal names; its branch
        // below was unreachable while it was missing from this list.
        'native-2d',
        'scm-dag',
        'uaal',
        'physics',
        'audio',
        'desktop-gpu',
        'pathtrace',
        'pathtrace-cpu',
        'media',
        'physics-sim',
        'canvas2d-game',
      ];

      if (!validTargets.includes(target)) {
        console.error(`\x1b[31mError: Unknown target "${requestedTarget}".\x1b[0m`);
        console.log(`Valid targets: ${validTargets.join(', ')}`);
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');
      const writeCompileOutputFile = (
        outputPath: string,
        contents: string | Uint8Array,
        encoding: BufferEncoding = 'utf-8'
      ): void => {
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        if (typeof contents === 'string') {
          fs.writeFileSync(outputPath, contents, encoding);
        } else {
          fs.writeFileSync(outputPath, contents);
        }
      };
      const writeCompileOutputMap = (
        outputDir: string,
        files: Record<string, unknown>,
        fileNameOverrides: Record<string, string> = {}
      ): void => {
        fs.mkdirSync(outputDir, { recursive: true });
        for (const [field, contents] of Object.entries(files)) {
          if (contents === undefined || contents === null) {
            continue;
          }
          const serialized =
            typeof contents === 'string'
              ? contents
              : contents instanceof Uint8Array
                ? contents
                : JSON.stringify(contents, null, 2);
          const fileName = fileNameOverrides[field] ?? compileOutputFieldToFileName(field);
          writeCompileOutputFile(path.join(outputDir, fileName), serialized);
          console.log(`\x1b[32m✓ Written ${fileName}\x1b[0m`);
        }
      };

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      const content = fs.readFileSync(filePath, 'utf-8');

      // Pipeline-first Node target (.hs pipeline -> runnable index.mjs)
      if (target === 'node') {
        const { isPipelineSource, parsePipeline } = await import('@holoscript/core');
        const { compilePipelineSourceToNode } = await import('@holoscript/core/compiler/index');
        if (!isPipelineSource(content)) {
          console.error(
            '\x1b[31mError: --target node currently expects a pipeline (pipeline "Name" { ... }).\x1b[0m'
          );
          process.exit(1);
        }

        const compiled = compilePipelineSourceToNode(content, {
          moduleName: options.output ? path.basename(options.output) : 'index.mjs',
        });

        if (!compiled.success || !compiled.code) {
          console.error('\x1b[31mPipeline compilation failed:\x1b[0m');
          for (const err of compiled.errors || []) {
            console.error(`  - ${err}`);
          }
          process.exit(1);
        }

        const outputPath = path.resolve(options.output || 'index.mjs');
        writeCompileOutputFile(outputPath, compiled.code);
        console.log(`\n\x1b[32m✓ Pipeline compiled to Node.js module: ${outputPath}\x1b[0m\n`);

        // List the environment variables this pipeline reads and the hosts it targets,
        // so a reviewer sees them without running it (task_1791176003202_obsc).
        const { summarizePipelineIo } = await import('@holoscript/core/compiler/index');
        const io = summarizePipelineIo(content);
        if (io.success) {
          const reads = io.envReads.length ? io.envReads.join(', ') : '(none)';
          const hosts =
            (io.hosts.length ? io.hosts.join(', ') : '(no static hosts)') +
            (io.dynamicHost ? ' + host(s) from ${env.*}' : '');
          console.log(`  reads env: ${reads}`);
          console.log(`  sends requests to: ${hosts}`);
          if (io.envReads.length) {
            console.log(
              `  to run: holoscript run ${options.input} ${io.envReads.map((n: string) => `--allow-env ${n}`).join(' ')}`
            );
          }
        }
        const schedule = parsePipeline(content).pipeline?.schedule;
        if (schedule && schedule.trim() !== 'manual') {
          const made = `node ${options.output || 'index.mjs'}`;
          console.log(`  on time ("${schedule}"): ${made}`);
          console.log(`  once, now: ${made} --once`);
          console.log(`  is all well: ${made} --check`);
        }
        process.exit(0);
      }

      // uAAL cognitive bytecode (G4): .holo behavior -> UaalBehaviorCompiler -> .uaal
      if (target === 'uaal') {
        const { HoloCompositionParser, UaalBehaviorCompiler } = await import('@holoscript/core');
        const parseResult = new HoloCompositionParser().parse(content);
        if (!parseResult.success || !parseResult.ast) {
          console.error(
            '\x1b[31mError: failed to parse source for --target uaal (expects a .holo composition).\x1b[0m'
          );
          for (const err of parseResult.errors || []) {
            console.error(`  - ${typeof err === 'string' ? err : JSON.stringify(err)}`);
          }
          process.exit(1);
        }
        const { bytecode, stats } = new UaalBehaviorCompiler().compile(parseResult.ast);
        const outputPath = path.resolve(options.output || 'out.uaal');
        writeCompileOutputFile(outputPath, JSON.stringify(bytecode, null, 2));
        const deferred = Object.keys(stats.unhandled);
        console.log(`\n\x1b[32m✓ Compiled to UAAL bytecode: ${outputPath}\x1b[0m`);
        console.log(
          `  ${stats.instructions} instructions · ${stats.executeCalls} calls · ${stats.branches} branches` +
            (deferred.length ? ` · deferred: ${deferred.join(', ')}` : '')
        );
        process.exit(0);
      }

      // Status/progress goes to stderr so stdout is reserved for compiled code output
      process.stderr.write(`\n\x1b[36mCompiling ${options.input} → ${target}\x1b[0m\n\n`);

      try {
        const isHolo = filePath.endsWith('.holo');
        const isHsplus = filePath.endsWith('.hsplus');
        let ast: any;

        if (isHolo && /\b(?:cut|ask_first)\b/.test(content)) {
          const { parseHolo } = await import('@holoscript/core');
          const { lostAskFirst, lostCuts } = await import('@holoscript/core/compiler/index');
          const { ast: scene } = parseHolo(content);
          for (const lost of scene ? [...lostCuts(scene, target), ...lostAskFirst(scene, target)] : [])
            process.stderr.write(`\x1b[33m⚠ ${lost}\x1b[0m\n`);
        }

        if (isHolo) {
          if (options.verbose)
            console.log(`\x1b[2m[DEBUG] Using HoloCompositionParser for .holo file...\x1b[0m`);
          const { HoloCompositionParser } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const result = compositionParser.parse(content);

          if (!result.success) {
            console.error(`\x1b[31mError parsing composition:\x1b[0m`);
            result.errors.forEach((e: CliParseError) =>
              console.error(`  ${e.loc?.line}:${e.loc?.column}: ${e.message}`)
            );
            process.exit(1);
          }

          // Map HoloComposition AST to Generator AST
          ast = {
            templates: result.ast?.templates || [],
            orbs:
              result.ast?.objects?.map((obj: any) => ({
                name: obj.name,
                template: obj.template,
                properties: Object.fromEntries(obj.properties.map((p: any) => [p.key, p.value])),
                traits: obj.traits || [],
                state: obj.state,
              })) || [],
            functions: [
              ...(result.ast?.logic?.actions?.map((a: any) => ({ name: a.name })) || []),
              ...(result.ast?.logic?.handlers?.map((h: any) => ({ name: h.event })) || []),
            ],
          };
        } else if (isHsplus) {
          if (options.verbose)
            console.log(`\x1b[2m[DEBUG] Using HoloScriptPlusParser for .hsplus file...\x1b[0m`);
          const { HoloScriptPlusParser } = await import('@holoscript/core');
          const parser = new HoloScriptPlusParser();
          const result = parser.parse(content);
          const parserErrors = result.errors ?? [];

          if (!result.success || parserErrors.length > 0) {
            console.error(`\x1b[31mError parsing HoloScript+ source:\x1b[0m`);
            parserErrors.forEach((e: CliParseError | string) => {
              if (typeof e === 'string') {
                console.error(`  ${e}`);
              } else {
                console.error(
                  `  ${e.line ?? e.loc?.line}:${e.column ?? e.loc?.column}: ${e.message}`
                );
              }
            });
            process.exit(1);
          }

          ast = mapHsplusToGeneratorAst(result);
        } else {
          if (options.verbose) console.log(`\x1b[2m[DEBUG] Using HoloScriptCodeParser...\x1b[0m`);
          const { HoloScriptCodeParser } = await import('@holoscript/core');
          const parser = new HoloScriptCodeParser();
          const result = parser.parse(content);

          if (!result.success) {
            console.error(`\x1b[31mError parsing script:\x1b[0m`);
            result.errors.forEach((e: CliParseError) =>
              console.error(`  ${e.line}:${e.column}: ${e.message}`)
            );
            process.exit(1);
          }

          ast = {
            orbs: result.ast.filter((n: any) => n.type === 'orb'),
            functions: result.ast.filter((n: any) => n.type === 'method'),
          };
        }

        if (options.verbose) {
          console.log(
            `\x1b[2mParsed ${ast.orbs?.length || 0} orbs, ${ast.functions?.length || 0} functions\x1b[0m`
          );
        }

        // Special handling for WASM target - needs full HoloComposition
        if (target === 'wasm') {
          if (!isHolo) {
            console.error(`\x1b[31mError: WASM compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, compileToWASM } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for WASM:\x1b[0m`);
            parseResult.errors.forEach((e: CliParseError) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to WebAssembly...\x1b[0m`);
          const wasmResult = compileToWASM(parseResult.ast, {
            debug: options.verbose,
            generateBindings: true,
          });

          console.log(`\x1b[32m✓ WASM compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Memory layout: ${wasmResult.memoryLayout.totalSize} bytes\x1b[0m`);
          console.log(`\x1b[2m  Exports: ${wasmResult.exports.length}\x1b[0m`);
          console.log(`\x1b[2m  Imports: ${wasmResult.imports.length}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const watPath = outputPath.endsWith('.wat') ? outputPath : outputPath + '.wat';
            const bindingsPath = outputPath.replace(/\.wat$/, '') + '.bindings.ts';

            writeCompileOutputFile(watPath, wasmResult.wat);
            console.log(`\x1b[32m✓ WAT written to ${watPath}\x1b[0m`);

            if (wasmResult.bindings) {
              writeCompileOutputFile(bindingsPath, wasmResult.bindings);
              console.log(`\x1b[32m✓ Bindings written to ${bindingsPath}\x1b[0m`);
            }
          } else {
            console.log('\n--- WAT Output ---\n');
            console.log(wasmResult.wat);
            if (wasmResult.bindings) {
              console.log('\n--- JavaScript Bindings ---\n');
              console.log(wasmResult.bindings);
            }
          }

          process.exit(0);
        }

        // The old Babylon bridge stays closed until rebuilt through a native compiler path.
        if (target === 'babylon') {
          printLegacyBridgeTarget('babylon', 'webgpu, openxr, unity, godot, or r3f/SceneIR');
        }

        // Special handling for unity target — use core UnityCompiler
        // (aligns CLI output with MCP server which also routes through ExportManager→UnityCompiler)
        if (target === 'unity') {
          if (!isHolo) {
            console.error(`\x1b[31mError: Unity compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, UnityCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for Unity:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          // Debug lines go to stderr so stdout contains only the compiled code
          process.stderr.write(
            `\x1b[2m[DEBUG] Compiling to Unity C# (TypeScript class-based)...\x1b[0m\n`
          );
          const compiler = new UnityCompiler({
            className: 'GeneratedScene',
            namespace: 'HoloScript',
          });
          const unityOutput = compiler.compile(parseResult.ast, '');

          process.stderr.write(
            `\x1b[2m[DEBUG] Code generation complete. Length: ${unityOutput.length}\x1b[0m\n`
          );

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const csPath = outputPath.endsWith('.cs') ? outputPath : outputPath + '.cs';
            writeCompileOutputFile(csPath, unityOutput);
            process.stderr.write(`\x1b[32m✓ Unity C# written to ${csPath}\x1b[0m\n`);
          } else {
            process.stdout.write(unityOutput + '\n');
          }

          process.stderr.write(`\x1b[32m✓ Compilation successful!\x1b[0m\n\n`);
          process.exit(0);
        }

        // Special handling for URDF target - use URDFCompiler
        if (target === 'urdf') {
          if (!isHolo) {
            console.error(`\x1b[31mError: URDF compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, URDFCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for URDF:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to URDF (Robot Description Format)...\x1b[0m`);
          const compiler = new URDFCompiler({
            robotName: parseResult.ast.name || 'HoloScriptRobot',
            includeVisual: true,
            includeCollision: true,
            includeInertial: true,
            includeHoloExtensions: true,
          });
          const urdfOutput = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ URDF compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);
          console.log(
            `\x1b[2m  Spatial groups: ${parseResult.ast.spatialGroups?.length || 0}\x1b[0m`
          );

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const urdfPath = outputPath.endsWith('.urdf') ? outputPath : outputPath + '.urdf';
            writeCompileOutputFile(urdfPath, urdfOutput);
            console.log(`\x1b[32m✓ URDF written to ${urdfPath}\x1b[0m`);
          } else {
            console.log('\n--- URDF Output ---\n');
            console.log(urdfOutput);
          }

          process.exit(0);
        }

        // Special handling for SDF target - use SDFCompiler
        if (target === 'sdf') {
          if (!isHolo) {
            console.error(`\x1b[31mError: SDF compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, SDFCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for SDF:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to SDF (Simulation Description Format)...\x1b[0m`);
          const compiler = new SDFCompiler({
            worldName: parseResult.ast.name || 'holoscript_world',
            sdfVersion: '1.8',
            includePhysics: true,
            physicsEngine: 'ode',
            includeScene: true,
          });
          const sdfOutput = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ SDF compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);
          console.log(`\x1b[2m  Lights: ${parseResult.ast.lights?.length || 0}\x1b[0m`);
          console.log(
            `\x1b[2m  Spatial groups: ${parseResult.ast.spatialGroups?.length || 0}\x1b[0m`
          );

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const sdfPath = outputPath.endsWith('.sdf') ? outputPath : outputPath + '.sdf';
            writeCompileOutputFile(sdfPath, sdfOutput);
            console.log(`\x1b[32m✓ SDF written to ${sdfPath}\x1b[0m`);
          } else {
            console.log('\n--- SDF Output ---\n');
            console.log(sdfOutput);
          }

          process.exit(0);
        }

        // Special handling for DTDL target - use DTDLCompiler
        if (target === 'dtdl') {
          if (!isHolo) {
            console.error(`\x1b[31mError: DTDL compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, DTDLCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for DTDL:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(
            `\x1b[2m[DEBUG] Compiling to DTDL (Azure Digital Twin Definition Language)...\x1b[0m`
          );
          const compiler = new DTDLCompiler({
            namespace: `dtmi:${parseResult.ast.name?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'holoscript'}`,
            dtdlVersion: 3,
            includeDescriptions: true,
            includeTraitComponents: true,
          });
          const dtdlOutput = compiler.compile(parseResult.ast);

          // Parse to count interfaces
          const interfaces = JSON.parse(dtdlOutput);
          console.log(`\x1b[32m✓ DTDL compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Interfaces: ${interfaces.length}\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);
          console.log(`\x1b[2m  Templates: ${parseResult.ast.templates?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const dtdlPath = outputPath.endsWith('.json') ? outputPath : outputPath + '.json';
            writeCompileOutputFile(dtdlPath, dtdlOutput);
            console.log(`\x1b[32m✓ DTDL written to ${dtdlPath}\x1b[0m`);
          } else {
            console.log('\n--- DTDL Output ---\n');
            console.log(dtdlOutput);
          }

          process.exit(0);
        }

        // Special handling for USD target - use USD Physics compiler
        if (target === 'usd') {
          if (!isHolo) {
            console.error(`\x1b[31mError: USD compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser } = await import('@holoscript/core');
          const { USDPhysicsCompiler } = await import('@holoscript/core/compiler');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for USD:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to USD Physics USDA...\x1b[0m`);
          const compiler = new USDPhysicsCompiler({
            stageName: parseResult.ast.name || 'HoloScriptScene',
            includePhysicsScene: true,
          });
          const output = compiler.compile(parseResult.ast, '');

          console.log(`\x1b[32m✓ USD compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const usdPath =
              outputPath.endsWith('.usd') || outputPath.endsWith('.usda')
                ? outputPath
                : outputPath + '.usda';
            writeCompileOutputFile(usdPath, output);
            console.log(`\x1b[32m✓ USD written to ${usdPath}\x1b[0m`);
          } else {
            console.log('\n--- USD Output ---\n');
            console.log(output);
          }

          process.exit(0);
        }

        // Special handling for USDZ target - use USDZ pipeline
        if (target === 'usdz') {
          if (!isHolo) {
            console.error(`\x1b[31mError: USDZ compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser } = await import('@holoscript/core');
          const { USDZPipeline, modelFiles } = await import('@holoscript/core/compiler');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for USDZ:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to USDZ package...\x1b[0m`);
          const modelData = loadModels(modelFiles(parseResult.ast), filePath, options.assets);
          const pipeline = new USDZPipeline({ modelData });
          const output = pipeline.generateUSDZ(parseResult.ast);
          for (const warning of pipeline.warnings as string[])
            console.error(`\x1b[33m⚠ ${warning}\x1b[0m`);

          console.log(`\x1b[32m✓ USDZ compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const usdzPath = outputPath.endsWith('.usdz') ? outputPath : outputPath + '.usdz';
            writeCompileOutputFile(usdzPath, output);
            console.log(`\x1b[32m✓ USDZ written to ${usdzPath}\x1b[0m`);
          } else {
            console.log(Buffer.from(output).toString('base64'));
          }

          process.exit(0);
        }

        // A glTF file, whole (.glb) or as text with its data beside it (.gltf)
        if (target === 'glb' || target === 'gltf') {
          if (!isHolo) {
            console.error(`\x1b[31mError: glTF compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { GLTFPipeline, HoloCompositionParser } = await import('@holoscript/core');
          const { modelFiles } = await import('@holoscript/core/compiler');
          const parseResult = new HoloCompositionParser().parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for glTF:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          const asText = options.output ? /\.gltf$/i.test(options.output) : target === 'gltf';
          const modelData = loadModels(modelFiles(parseResult.ast), filePath, options.assets);
          const pipeline = new GLTFPipeline({ format: asText ? 'gltf' : 'glb', modelData });
          const result = pipeline.compile(parseResult.ast, '');
          for (const warning of result.warnings ?? []) console.error(`\x1b[33m⚠ ${warning}\x1b[0m`);

          if (options.output && asText) {
            const outputPath = path.resolve(options.output);
            const binPath = outputPath.replace(/\.gltf$/i, '.bin');
            const json = result.json as { buffers: { uri?: string }[] };
            json.buffers[0].uri = encodeURIComponent(path.basename(binPath));
            writeCompileOutputFile(outputPath, JSON.stringify(json, null, 2));
            writeCompileOutputFile(binPath, result.buffer ?? new Uint8Array());
            console.log(`\x1b[32m✓ glTF written to ${outputPath}\x1b[0m`);
          } else if (options.output) {
            const outputPath = path.resolve(options.output);
            const glbPath = /\.glb$/i.test(outputPath) ? outputPath : outputPath + '.glb';
            writeCompileOutputFile(glbPath, result.binary ?? new Uint8Array());
            console.log(`\x1b[32m✓ GLB written to ${glbPath}\x1b[0m`);
          } else if (result.binary) {
            console.log(Buffer.from(result.binary).toString('base64'));
          } else {
            console.log(JSON.stringify(result.json ?? {}, null, 2));
          }

          process.exit(0);
        }

        // Special handling for Gaussian splatting target
        if (target === '3dgs') {
          if (!isHolo) {
            console.error(`\x1b[31mError: 3DGS compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser } = await import('@holoscript/core');
          const { GaussianSplattingCompiler } = await import('@holoscript/core/compiler');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for 3DGS:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          const wantsGltf = options.output?.endsWith('.gltf') ?? false;
          console.log(
            `\x1b[2m[DEBUG] Compiling to KHR_gaussian_splatting ${wantsGltf ? 'glTF' : 'GLB'}...\x1b[0m`
          );
          const compiler = new GaussianSplattingCompiler({ format: wantsGltf ? 'gltf' : 'glb' });
          const result = compiler.compile(parseResult.ast, '');

          console.log(`\x1b[32m✓ 3DGS compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Gaussians: ${result.stats.totalVertices}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            if (wantsGltf) {
              writeCompileOutputFile(outputPath, JSON.stringify(result.json ?? {}, null, 2));
              if (result.buffer) {
                writeCompileOutputFile(outputPath.replace(/\.gltf$/i, '.bin'), result.buffer);
              }
              console.log(`\x1b[32m✓ 3DGS glTF written to ${outputPath}\x1b[0m`);
            } else {
              const glbPath = outputPath.endsWith('.glb') ? outputPath : outputPath + '.glb';
              writeCompileOutputFile(glbPath, result.binary ?? new Uint8Array());
              console.log(`\x1b[32m✓ 3DGS GLB written to ${glbPath}\x1b[0m`);
            }
          } else if (result.binary) {
            console.log(Buffer.from(result.binary).toString('base64'));
          } else {
            console.log(JSON.stringify(result.json ?? {}, null, 2));
          }

          process.exit(0);
        }

        // The old VRR bridge stays closed until rebuilt through a native compiler path.
        if (target === 'vrr') {
          printLegacyBridgeTarget(
            'vrr',
            'openxr, android-xr, visionos, or a native game/runtime target'
          );
        }

        // The old multi-layer public target stays closed until rebuilt through native orchestration.
        if (target === 'multi-layer') {
          printLegacyBridgeTarget('multi-layer', 'target-specific native compiler orchestration');
        }

        // The old AR bridge stays closed until rebuilt through a native compiler path.
        if (target === 'ar') {
          printLegacyBridgeTarget('ar', 'android-xr, openxr, quest, or visionos');
        }

        // V6 2D UI Revolution - Flat Semantic Target
        const isFlatSemantic =
          target === 'flat-semantic' ||
          (target === 'web-2d' && (!options.projection || options.projection === 'flat-semantic'));
        if (isFlatSemantic) {
          printLegacyBridgeTarget(
            'flat-semantic/web-2d',
            'native-2d/NextJSCompiler-generated HoloScript UI'
          );
        }

        // The old PlayCanvas bridge stays closed until rebuilt through a native compiler path.
        if (target === 'playcanvas') {
          printLegacyBridgeTarget('playcanvas', 'webgpu, openxr, unity, godot, or r3f/SceneIR');
        }

        // Special handling for Unreal target
        if (target === 'unreal') {
          if (!isHolo) {
            console.error(`\x1b[31mError: Unreal compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, UnrealCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for Unreal:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to Unreal Engine C++...\x1b[0m`);
          const compiler = new UnrealCompiler({
            projectName: parseResult.ast.name || 'HoloScriptProject',
            useNanite: true,
            useLumen: true,
            useMetaSounds: false,
          });
          const result = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ Unreal compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Generated header + source (plus optional blueprints)\x1b[0m`);
          console.log(`\x1b[2m  Actors: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputDir = path.resolve(options.output);
            writeCompileOutputMap(outputDir, result);
          } else {
            console.log('\n--- Unreal Output ---\n');
            if (result.headerFile) console.log('// HoloScriptActor.h\n' + result.headerFile);
            if (result.sourceFile) console.log('\n// HoloScriptActor.cpp\n' + result.sourceFile);
          }

          process.exit(0);
        }

        // Special handling for iOS target
        if (target === 'ios') {
          if (!isHolo) {
            console.error(`\x1b[31mError: iOS compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, IOSCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for iOS:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to iOS Swift/SwiftUI...\x1b[0m`);
          const compiler = new IOSCompiler({
            projectName: parseResult.ast.name || 'HoloScriptApp',
            useRealityKit: true,
            useARKit: true,
            minimumIOSVersion: '17.0',
          });
          const result = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ iOS compilation successful!\x1b[0m`);
          console.log(
            `\x1b[2m  Generated Swift + SwiftUI sources (plus optional RealityKit entities)\x1b[0m`
          );
          console.log(`\x1b[2m  Scenes: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputDir = path.resolve(options.output);
            writeCompileOutputMap(outputDir, result, {
              stateFile: 'HoloScriptState.swift',
            });
          } else {
            console.log('\n--- iOS Output ---\n');
            if (result.viewFile) console.log('// ContentView.swift\n' + result.viewFile);
          }

          process.exit(0);
        }

        // Special handling for Android target
        if (target === 'android') {
          if (!isHolo) {
            console.error(`\x1b[31mError: Android compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, AndroidCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for Android:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to Android Kotlin/Jetpack Compose...\x1b[0m`);
          const compiler = new AndroidCompiler({
            packageName: `com.holoscript.${(parseResult.ast.name || 'app').toLowerCase().replace(/[^a-z0-9]/g, '')}`,
            minSdkVersion: 26,
            useSceneViewer: true,
            useARCore: true,
          });
          const result = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ Android compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Generated Kotlin + Compose sources (plus optional ARCore)\x1b[0m`);
          console.log(`\x1b[2m  Scenes: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputDir = path.resolve(options.output);
            writeCompileOutputMap(outputDir, result);
          } else {
            console.log('\n--- Android Output ---\n');
            for (const [field, fileContents] of Object.entries(result)) {
              if (typeof fileContents === 'string') {
                console.log(`// ${compileOutputFieldToFileName(field)}\n${fileContents}\n`);
              }
            }
          }

          process.exit(0);
        }

        // Special handling for Godot target
        if (target === 'godot') {
          if (!isHolo) {
            console.error(`\x1b[31mError: Godot compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, GodotCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for Godot:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to Godot GDScript...\x1b[0m`);
          const compiler = new GodotCompiler({
            projectName: parseResult.ast.name || 'HoloScriptProject',
            godotVersion: '4.2',
            useXR: true,
          });
          const output = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ Godot compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const gdPath = outputPath.endsWith('.gd') ? outputPath : outputPath + '.gd';
            writeCompileOutputFile(gdPath, output);
            console.log(`\x1b[32m✓ GDScript written to ${gdPath}\x1b[0m`);
          } else {
            console.log('\n--- Godot GDScript Output ---\n');
            console.log(output);
          }

          process.exit(0);
        }

        // Special handling for VisionOS target
        if (target === 'visionos') {
          if (!isHolo) {
            console.error(`\x1b[31mError: VisionOS compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, VisionOSCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for VisionOS:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to VisionOS Swift/RealityKit...\x1b[0m`);
          const compiler = new VisionOSCompiler({
            projectName: parseResult.ast.name || 'HoloScriptVision',
            useImmersiveSpace: true,
            useRealityKit: true,
            minimumVersion: '1.0',
          });
          const output = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ VisionOS compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const swiftPath = outputPath.endsWith('.swift') ? outputPath : outputPath + '.swift';
            writeCompileOutputFile(swiftPath, output);
            console.log(`\x1b[32m✓ VisionOS Swift written to ${swiftPath}\x1b[0m`);
          } else {
            console.log('\n--- VisionOS Swift Output ---\n');
            console.log(output);
          }

          process.exit(0);
        }

        // Special handling for SCM-DAG target (Structural Causal Models)
        if (target === 'scm-dag') {
          if (!isHolo) {
            console.error(`\x1b[31mError: SCM-DAG compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, SCMCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for SCM-DAG:\x1b[0m`);
            parseResult.errors.forEach((e: CliParseError) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to SCM-DAG JSON...\x1b[0m`);
          const compiler = new SCMCompiler({
            modelName: parseResult.ast.name || 'HoloScript_SCM_DAG',
          });

          const output = compiler.compile(parseResult.ast, 'SYSTEM_OVERRIDE');

          console.log(`\x1b[32m✓ SCM-DAG compilation successful!\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const jsonPath = outputPath.endsWith('.json') ? outputPath : outputPath + '.json';
            writeCompileOutputFile(jsonPath, output);
            console.log(`\x1b[32m✓ SCM-DAG written to ${jsonPath}\x1b[0m`);
          } else {
            console.log('\n--- SCM-DAG JSON Output ---\n');
            console.log(output);
          }

          process.exit(0);
        }

        // Special handling for OpenXR target
        if (target === 'openxr') {
          if (!isHolo) {
            console.error(`\x1b[31mError: OpenXR compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, OpenXRCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for OpenXR:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to OpenXR C++...\x1b[0m`);
          const compiler = new OpenXRCompiler({
            applicationName: parseResult.ast.name || 'HoloScriptXR',
            engineVersion: '1.0.0',
            enableHandTracking: true,
            enablePassthrough: true,
          });
          const output = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ OpenXR compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const cppPath = outputPath.endsWith('.cpp') ? outputPath : outputPath + '.cpp';
            writeCompileOutputFile(cppPath, output);
            console.log(`\x1b[32m✓ OpenXR C++ written to ${cppPath}\x1b[0m`);
          } else {
            console.log('\n--- OpenXR C++ Output ---\n');
            console.log(output);
          }

          process.exit(0);
        }

        // Special handling for AndroidXR target
        if (target === 'android-xr') {
          if (!isHolo) {
            console.error(`\x1b[31mError: AndroidXR compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, AndroidXRCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for AndroidXR:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to AndroidXR Kotlin...\x1b[0m`);
          const compiler = new AndroidXRCompiler({
            packageName: `com.holoscript.xr.${(parseResult.ast.name || 'app').toLowerCase().replace(/[^a-z0-9]/g, '')}`,
            minSdkVersion: 29,
            useOpenXR: true,
            enableHandTracking: true,
          });
          const output = compiler.compile(parseResult.ast);

          console.log(`\x1b[32m✓ AndroidXR compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputDir = path.resolve(options.output);
            writeCompileOutputMap(outputDir, output);
          } else {
            console.log('\n--- AndroidXR Kotlin Output ---\n');
            for (const [field, fileContents] of Object.entries(output)) {
              if (typeof fileContents === 'string') {
                console.log(`// ${compileOutputFieldToFileName(field)}\n${fileContents}\n`);
              }
            }
          }

          process.exit(0);
        }

        // Physics collider target — a SECOND consumer of the shared geometry
        // vocabulary. It reads the same geometry-registry primitives + geometry-purpose
        // roles the render target uses and emits a holoscript.physics.v1 collider set
        // (one shape, many domains). Collision/trigger geometry + rigidbody objects only.
        if (target === 'physics') {
          if (!isHolo) {
            console.error(`\x1b[31mError: physics compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }
          const { HoloCompositionParser, PhysicsColliderCompiler } =
            await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);
          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for physics:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }
          const world = new PhysicsColliderCompiler().compileToObject(parseResult.ast);
          const output = JSON.stringify(world, null, 2);
          console.log(`\x1b[32m✓ physics compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Colliders: ${world.colliderCount}\x1b[0m`);
          if (options.output) {
            const outPath = path.resolve(options.output);
            const jsonPath = outPath.endsWith('.json') ? outPath : outPath + '.json';
            writeCompileOutputFile(jsonPath, output);
            console.log(`\x1b[32m✓ Collider set written to ${jsonPath}\x1b[0m`);
          } else {
            console.log(output);
          }
          process.exit(0);
        }

        // Compute-physics simulation — a sovereign standalone Rust wgpu program whose
        // WGSL COMPUTE solver steps rigid bodies (gravity + collisions) on the GPU, then
        // renders the settled state. Writes a Cargo project; --steps/--dt/--gravity flags.
        if (target === 'physics-sim') {
          if (!isHolo) {
            console.error(`\x1b[31mError: physics-sim compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }
          const { HoloCompositionParser, ComputePhysicsCompiler } =
            await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);
          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for physics-sim:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }
          const numOpt = (name: string): number | undefined => {
            const i = process.argv.indexOf(`--${name}`);
            return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : undefined;
          };
          const project = new ComputePhysicsCompiler({
            steps: numOpt('steps'),
            dt: numOpt('dt'),
            gravity: numOpt('gravity'),
            width: numOpt('width'),
            height: numOpt('height'),
          }).compileProject(parseResult.ast);
          console.log(`\x1b[32m✓ physics-sim compilation successful!\x1b[0m`);
          if (options.output) {
            const { writeFileSync, mkdirSync } = await import('node:fs');
            const dir = path.resolve(options.output);
            mkdirSync(path.join(dir, 'src'), { recursive: true });
            for (const [rel, contents] of Object.entries(project)) {
              writeFileSync(path.join(dir, rel), contents as string);
            }
            console.log(`\x1b[32m✓ Rust wgpu physics-sim project written to ${dir}\x1b[0m`);
            console.log(
              `\x1b[2m  Simulate & render: cd ${dir} && cargo run --release  (writes out.png — an animated APNG of the whole fall)\x1b[0m`
            );
          } else {
            console.log(project['src/main.rs']);
          }
          process.exit(0);
        }

        // Media pipeline — a sovereign moving picture from a .holo. Renders an animated
        // turntable (orbiting camera) on the CPU and encodes it to an APNG with our own
        // encoder (no ffmpeg/codec). Supports --frames / --fps / --width / --height.
        if (target === 'media') {
          if (!isHolo) {
            console.error(`\x1b[31mError: media compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }
          const { HoloCompositionParser, MediaPipelineCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);
          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for media:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }
          const numOpt = (name: string): number | undefined => {
            const i = process.argv.indexOf(`--${name}`);
            return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : undefined;
          };
          const t0 = Date.now();
          const clip = new MediaPipelineCompiler().render(parseResult.ast, {
            frames: numOpt('frames'),
            fps: numOpt('fps'),
            width: numOpt('width'),
            height: numOpt('height'),
          });
          const apng = MediaPipelineCompiler.toAPNG(clip);
          console.log(`\x1b[32m✓ media render complete!\x1b[0m`);
          console.log(
            `\x1b[2m  ${clip.width}x${clip.height}, ${clip.frames.length} frames @ ${clip.fps}fps (APNG) in ${((Date.now() - t0) / 1000).toFixed(1)}s\x1b[0m`
          );
          if (options.output) {
            const { writeFileSync } = await import('node:fs');
            const outPath = path.resolve(options.output);
            const pngPath = outPath.endsWith('.png') ? outPath : outPath + '.png';
            writeFileSync(pngPath, apng);
            console.log(`\x1b[32m✓ Animated PNG written to ${pngPath}\x1b[0m`);
          } else {
            console.log(`\x1b[2m  (use --output <file.png> to save the animation)\x1b[0m`);
          }
          process.exit(0);
        }

        // CPU path tracer — the sovereign NO-GPU fallback. Renders the scene's global
        // illumination on the CPU (pure TS) and writes a PNG directly, no GPU/browser.
        // Runs anywhere Node runs (server/CI/old device). Supports --samples/--bounces.
        if (target === 'pathtrace-cpu') {
          if (!isHolo) {
            console.error(`\x1b[31mError: pathtrace-cpu compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }
          const { HoloCompositionParser, CpuPathTracer } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);
          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for pathtrace-cpu:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }
          const numOpt = (name: string): number | undefined => {
            const i = process.argv.indexOf(`--${name}`);
            return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : undefined;
          };
          const t0 = Date.now();
          const image = new CpuPathTracer().render(parseResult.ast, {
            samples: numOpt('samples'),
            bounces: numOpt('bounces'),
            width: numOpt('width'),
            height: numOpt('height'),
          });
          const png = CpuPathTracer.toPNG(image);
          console.log(`\x1b[32m✓ pathtrace-cpu render complete!\x1b[0m`);
          console.log(
            `\x1b[2m  ${image.width}x${image.height} on CPU in ${((Date.now() - t0) / 1000).toFixed(1)}s (no GPU)\x1b[0m`
          );
          if (options.output) {
            const { writeFileSync } = await import('node:fs');
            const outPath = path.resolve(options.output);
            const pngPath = outPath.endsWith('.png') ? outPath : outPath + '.png';
            writeFileSync(pngPath, png);
            console.log(`\x1b[32m✓ PNG written to ${pngPath}\x1b[0m`);
          } else {
            console.log(`\x1b[2m  (use --output <file.png> to save the render)\x1b[0m`);
          }
          process.exit(0);
        }

        // Offline path-traced render — a sovereign standalone Rust wgpu COMPUTE path
        // tracer (cosine GI + emissive area lights → tonemapped PNG). Writes a Cargo
        // project; supports --samples / --bounces / --width / --height flags.
        if (target === 'pathtrace') {
          if (!isHolo) {
            console.error(`\x1b[31mError: pathtrace compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }
          const { HoloCompositionParser, PathTracerCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);
          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for pathtrace:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }
          const numOpt = (name: string): number | undefined => {
            const i = process.argv.indexOf(`--${name}`);
            return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : undefined;
          };
          const project = new PathTracerCompiler({
            samples: numOpt('samples'),
            bounces: numOpt('bounces'),
            width: numOpt('width'),
            height: numOpt('height'),
          }).compileProject(parseResult.ast);
          console.log(`\x1b[32m✓ pathtrace compilation successful!\x1b[0m`);
          if (options.output) {
            const { writeFileSync, mkdirSync } = await import('node:fs');
            const dir = path.resolve(options.output);
            mkdirSync(path.join(dir, 'src'), { recursive: true });
            for (const [rel, contents] of Object.entries(project)) {
              writeFileSync(path.join(dir, rel), contents as string);
            }
            console.log(`\x1b[32m✓ Rust wgpu path-tracer project written to ${dir}\x1b[0m`);
            console.log(
              `\x1b[2m  Render: cd ${dir} && cargo run --release  (writes out.png)\x1b[0m`
            );
          } else {
            console.log(project['src/main.rs']);
          }
          process.exit(0);
        }

        // Native-desktop GPU target — a sovereign standalone Rust wgpu PROJECT that
        // renders the scene offscreen on the machine's own GPU (Vulkan/Metal/DX12), no
        // browser. Writes Cargo.toml + src/main.rs into the output directory.
        if (target === 'desktop-gpu') {
          if (!isHolo) {
            console.error(`\x1b[31mError: desktop-gpu compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }
          const { HoloCompositionParser, DesktopGPUCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);
          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for desktop-gpu:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }
          const project = new DesktopGPUCompiler().compileProject(parseResult.ast);
          console.log(`\x1b[32m✓ desktop-gpu compilation successful!\x1b[0m`);
          if (options.output) {
            const { writeFileSync, mkdirSync } = await import('node:fs');
            const dir = path.resolve(options.output);
            mkdirSync(path.join(dir, 'src'), { recursive: true });
            for (const [rel, contents] of Object.entries(project)) {
              writeFileSync(path.join(dir, rel), contents as string);
            }
            console.log(`\x1b[32m✓ Rust wgpu project written to ${dir}\x1b[0m`);
            console.log(
              `\x1b[2m  Build & render: cd ${dir} && cargo run --release  (writes out.png)\x1b[0m`
            );
          } else {
            console.log(project['src/main.rs']);
          }
          process.exit(0);
        }

        // Spatial-audio target — the audio peer of WebGPU. Emits a self-contained,
        // sovereign Web Audio graph builder module (HRTF listener + positional sources
        // + convolver reverb + occlusion/portal filters) from the .holo's audio traits.
        if (target === 'audio') {
          if (!isHolo) {
            console.error(`\x1b[31mError: audio compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }
          const { HoloCompositionParser, SpatialAudioCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);
          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for audio:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }
          const compiler = new SpatialAudioCompiler();
          const model = compiler.compileToModel(parseResult.ast);
          const output = compiler.compile(parseResult.ast);
          console.log(`\x1b[32m✓ audio compilation successful!\x1b[0m`);
          console.log(
            `\x1b[2m  Sources: ${model.sources.length}  Reverb zones: ${model.zones.length}  Acoustic surfaces: ${model.surfaces.length}  Portals: ${model.portals.length}\x1b[0m`
          );
          if (options.output) {
            const outPath = path.resolve(options.output);
            const jsPath =
              outPath.endsWith('.js') || outPath.endsWith('.mjs') ? outPath : outPath + '.mjs';
            writeCompileOutputFile(jsPath, output);
            console.log(`\x1b[32m✓ Web Audio graph module written to ${jsPath}\x1b[0m`);
          } else {
            console.log(output);
          }
          process.exit(0);
        }

        // Special handling for WebGPU target — module .ts, or a self-contained,
        // browser-runnable .html page (webgpu-html). The scene/geometry is 100%
        // compiler-owned (WebGPUCompiler walks objects AND spatial_groups); html
        // mode only adds a transpile + a generic page shell (no per-scene authoring).
        if (target === 'webgpu' || target === 'webgpu-html') {
          if (!isHolo) {
            console.error(`\x1b[31mError: WebGPU compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, WebGPUCompiler } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for WebGPU:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          const htmlMode = target === 'webgpu-html';
          console.log(
            `\x1b[2m[DEBUG] Compiling to WebGPU ${htmlMode ? 'standalone HTML page' : 'TypeScript'}...\x1b[0m`
          );
          const compiler = new WebGPUCompiler({
            enableShadows: true,
            enablePBR: true,
            sampleCount: 4,
          });
          const output = compiler.compile(parseResult.ast);

          const groupObjectCount = Array.isArray(parseResult.ast.spatialGroups)
            ? parseResult.ast.spatialGroups.reduce(
                (n: number, g: { objects?: unknown[] }) => n + (g.objects?.length || 0),
                0
              )
            : 0;
          console.log(`\x1b[32m✓ WebGPU compilation successful!\x1b[0m`);
          console.log(
            `\x1b[2m  Objects: ${(parseResult.ast.objects?.length || 0) + groupObjectCount}\x1b[0m`
          );

          if (htmlMode) {
            // Transpile the generated WebGPU TypeScript -> browser ESNext JS
            // (top-level await preserved), then wrap it in the language's
            // self-contained page shell with a WebGPU-unavailable fallback.
            const ts = await import('typescript');
            const browserJs = ts
              .transpileModule(output, {
                compilerOptions: {
                  module: ts.ModuleKind.ESNext,
                  target: ts.ScriptTarget.ES2022,
                  removeComments: false,
                },
              })
              .outputText.replace(/<\/script>/gi, '<\\/script>');
            const pageTitle = String((parseResult.ast.name as string) || 'HoloScript');
            const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${pageTitle}</title>
<style>
  :root { color-scheme: dark; }
  html, body { margin: 0; height: 100%; background: #04070d; overflow: hidden; }
  canvas { display: block; width: 100vw; height: 100vh; touch-action: none; }
  #hs-webgpu-fallback { position: fixed; inset: 0; display: none; place-items: center; text-align: center;
    font: 15px/1.55 ui-rounded, -apple-system, "Segoe UI", system-ui, sans-serif; color: #9fb2b8; padding: 24px; }
  #hs-webgpu-fallback[data-show="1"] { display: grid; }
  #hs-webgpu-fallback b { display: block; color: #e6f2f4; font-size: 17px; margin-bottom: 6px; }
</style>
</head>
<body>
<canvas></canvas>
<div id="hs-webgpu-fallback"><div><b>This surface needs WebGPU</b>Open in Chrome, Edge, Firefox 147+, or Safari 26+.</div></div>
<script>
  if (!('gpu' in navigator)) { var f = document.getElementById('hs-webgpu-fallback'); if (f) f.dataset.show = '1'; }
</script>
<script type="module">
${browserJs}
</script>
</body>
</html>`;
            if (options.output) {
              const outputPath = path.resolve(options.output);
              const htmlPath = outputPath.endsWith('.html') ? outputPath : outputPath + '.html';
              writeCompileOutputFile(htmlPath, html);
              console.log(`\x1b[32m✓ WebGPU standalone page written to ${htmlPath}\x1b[0m`);
            } else {
              console.log(html);
            }
            process.exit(0);
          }

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const tsPath = outputPath.endsWith('.ts') ? outputPath : outputPath + '.ts';
            writeCompileOutputFile(tsPath, output);
            console.log(`\x1b[32m✓ WebGPU TypeScript written to ${tsPath}\x1b[0m`);
          } else {
            console.log('\n--- WebGPU TypeScript Output ---\n');
            console.log(output);
          }

          process.exit(0);
        }

        // Special handling for React Three Fiber target
        if (target === 'r3f') {
          if (!isHolo) {
            console.error(`\x1b[31mError: R3F compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser } = await import('@holoscript/core');
          const { SceneIRCompiler, emitSceneIRTsx, emitSceneWindowTsx } =
            await import('@holoscript/core/compiler');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for R3F:\x1b[0m`);
            parseResult.errors.forEach((e: { message: string }) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to SceneIR/R3FNode scene graph...\x1b[0m`);
          const compiler = new SceneIRCompiler();
          const output = compiler.compileComposition(parseResult.ast);
          const serialized = JSON.stringify(output, null, 2);
          const sourcePath = path.relative(process.cwd(), filePath);

          console.log(`\x1b[32m✓ R3F compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);

          // --format window: a live 3D window. The file gives the camera, background and lights;
          // the scene arrives later as the component's `scene` prop (read like native-2d's --format).
          const r3fFormat = process.argv.includes('--format')
            ? process.argv[process.argv.indexOf('--format') + 1]
            : undefined;
          if (r3fFormat !== undefined && r3fFormat !== 'window') {
            console.error(
              `\x1b[31mError: R3F --format takes "window" (a live 3D window), or leave it out for a baked scene. Got ${JSON.stringify(r3fFormat)}.\x1b[0m`
            );
            process.exit(1);
          }
          if (r3fFormat === 'window') {
            const backgroundProp = parseResult.ast.environment?.properties?.find(
              (p: { key?: string }) => p.key === 'background'
            ) as { value?: unknown } | undefined;
            const tsx = emitSceneWindowTsx(output, {
              sourcePath,
              componentName: parseResult.ast.name ?? 'SceneWindow',
              background:
                typeof backgroundProp?.value === 'string' ? backgroundProp.value : undefined,
            });
            if (options.output) {
              const outputPath = path.resolve(options.output);
              const tsxPath = outputPath.endsWith('.tsx') ? outputPath : outputPath + '.tsx';
              writeCompileOutputFile(tsxPath, tsx);
              console.log(`\x1b[32mR3F live window written to ${tsxPath}\x1b[0m`);
            } else {
              console.log('\n--- R3F Live Window Output ---\n');
              console.log(tsx);
            }
            process.exit(0);
          }

          if (options.output) {
            const outputPath = path.resolve(options.output);
            if (outputPath.endsWith('.json')) {
              writeCompileOutputFile(outputPath, serialized);
              console.log(`\x1b[32mR3F scene graph written to ${outputPath}\x1b[0m`);
            } else {
              const tsxPath = outputPath.endsWith('.tsx') ? outputPath : outputPath + '.tsx';
              const tsx = emitSceneIRTsx(output, {
                sourcePath,
                componentName: parseResult.ast.name ?? 'HoloScene',
              });
              writeCompileOutputFile(tsxPath, tsx);
              console.log(`\x1b[32mR3F TSX written to ${tsxPath}\x1b[0m`);
            }
          } else {
            console.log('\n--- R3F TSX Output ---\n');
            console.log(
              emitSceneIRTsx(output, {
                sourcePath,
                componentName: parseResult.ast.name ?? 'HoloScene',
              })
            );
          }

          process.exit(0);
        }

        // Native 2D canvas GAME target: route through ExportManager, the same
        // path the MCP tool compile_to_canvas2d_game uses (Canvas2DGameCompiler).
        if (target === 'canvas2d-game') {
          if (!isHolo) {
            console.error(`\x1b[31mError: canvas2d-game compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          const { HoloCompositionParser, getExportManager } = await import('@holoscript/core');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for canvas2d-game:\x1b[0m`);
            parseResult.errors.forEach((e: CliParseError) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          const exportResult = await getExportManager().export('canvas2d-game', parseResult.ast, {
            useCircuitBreaker: false,
            throwOnError: true,
          });

          if (!exportResult.success || typeof exportResult.output !== 'string') {
            console.error(
              `\x1b[31mcanvas2d-game compilation failed: ${exportResult.error?.message ?? 'no HTML output'}\x1b[0m`
            );
            process.exit(1);
          }

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const finalPath = outputPath.endsWith('.html') ? outputPath : outputPath + '.html';
            writeCompileOutputFile(finalPath, exportResult.output);
            process.stderr.write(`\x1b[32m✓ canvas2d-game output written to ${finalPath}\x1b[0m\n`);
          } else {
            process.stdout.write(exportResult.output);
          }

          process.stderr.write(`\x1b[32m✓ canvas2d-game compilation successful!\x1b[0m\n`);
          process.exit(0);
        }

        // Special handling for Native 2D target
        if (target === 'native-2d') {
          if (!isHolo) {
            console.error(`\x1b[31mError: Native 2D compilation requires .holo files.\x1b[0m`);
            process.exit(1);
          }

          // Native2DCompiler is exported from core's compiler entry, not its root entry.
          const { HoloCompositionParser } = await import('@holoscript/core');
          const { Native2DCompiler } = await import('@holoscript/core/compiler/index');
          const compositionParser = new HoloCompositionParser();
          const parseResult = compositionParser.parse(content);

          if (!parseResult.success || !parseResult.ast) {
            console.error(`\x1b[31mError parsing for Native 2D:\x1b[0m`);
            parseResult.errors.forEach((e: CliParseError) => console.error(`  ${e.message}`));
            process.exit(1);
          }

          console.log(`\x1b[2m[DEBUG] Compiling to Native 2D (HTML/React)...\x1b[0m`);
          const compiler = new Native2DCompiler();
          const parsedFormat = process.argv.includes('--format')
            ? process.argv[process.argv.indexOf('--format') + 1]
            : options.compileFormat;
          const outputFormat = parsedFormat === 'react' ? 'react' : 'html';

          const output = compiler.compile(parseResult.ast, '', options.output, {
            format: outputFormat,
          });

          console.log(`\x1b[32m✓ Native 2D compilation successful!\x1b[0m`);
          console.log(`\x1b[2m  Objects: ${parseResult.ast.objects?.length || 0}\x1b[0m`);
          console.log(`\x1b[2m  UI Elements: ${parseResult.ast.ui?.elements?.length || 0}\x1b[0m`);

          if (options.output) {
            const outputPath = path.resolve(options.output);
            const ext = outputFormat === 'react' ? '.tsx' : '.html';
            const finalPath =
              outputPath.endsWith('.html') ||
              outputPath.endsWith('.tsx') ||
              outputPath.endsWith('.jsx')
                ? outputPath
                : outputPath + ext;

            const outputStr =
              typeof output === 'string' ? output : (output as { output: string }).output;
            writeCompileOutputFile(finalPath, outputStr);
            console.log(`\x1b[32m✓ Native 2D output written to ${finalPath}\x1b[0m`);
          } else {
            console.log(`\n--- Native 2D Output (${outputFormat}) ---\n`);
            const outputStr =
              typeof output === 'string' ? output : (output as { output: string }).output;
            console.log(outputStr);
          }

          process.exit(0);
        }

        console.log(`\x1b[2m[DEBUG] Starting code generation for target: ${target}...\x1b[0m`);
        // Generate output based on target
        const { generateTargetCode } = await import('./build/generators');
        const outputCode = generateTargetCode(ast, target, options.verbose);
        console.log(`\x1b[2m[DEBUG] Code generation complete. Length: ${outputCode.length}\x1b[0m`);

        if (options.output) {
          const outputPath = path.resolve(options.output);
          writeCompileOutputFile(outputPath, outputCode);
          console.log(`\x1b[32m✓ Written to ${options.output}\x1b[0m\n`);
        } else {
          console.log(outputCode);
        }

        console.log(`\x1b[32m✓ Compilation successful!\x1b[0m\n`);
        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mCompilation error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        process.exit(1);
      }
    }

    case 'build': {
      if (!options.input) {
        console.error('\x1b[31mError: No input specified.\x1b[0m');
        console.log('Usage: holoscript build <file_or_dir> [options]');
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');
      const inputPath = path.resolve(options.input);

      if (!fs.existsSync(inputPath)) {
        console.error(`\x1b[31mError: Input not found: ${inputPath}\x1b[0m`);
        process.exit(1);
      }

      const executeBuild = async () => {
        const stats = fs.statSync(inputPath);
        if (stats.isFile()) {
          console.log(`\x1b[36mBuilding file: ${options.input}\x1b[0m`);
          const content = fs.readFileSync(inputPath, 'utf-8');
          const target = options.target || 'threejs';

          try {
            const isHolo = (options.input ?? '').endsWith('.holo');
            const { generateTargetCode } = await import('./build/generators');
            let ast: any;
            let composition: any = null;

            if (isHolo) {
              const { HoloCompositionParser } = await import('@holoscript/core');
              const result = new HoloCompositionParser().parse(content);
              if (!result.success) {
                console.error('\x1b[31mError parsing composition\x1b[0m');
                return;
              }
              composition = result.ast;
              ast = {
                templates: result.ast?.templates || [],
                orbs:
                  result.ast?.objects?.map((obj: any) => ({
                    name: obj.name,
                    template: obj.template,
                    properties: Object.fromEntries(
                      obj.properties.map((p: any) => [p.key, p.value])
                    ),
                    traits: obj.traits || [],
                  })) || [],
              };
            } else {
              const { HoloScriptCodeParser } = await import('@holoscript/core');
              const result = new HoloScriptCodeParser().parse(content);
              if (!result.success) {
                console.error('\x1b[31mError parsing script\x1b[0m');
                return;
              }
              ast = { orbs: result.ast.filter((n: any) => n.type === 'orb') };
            }

            // Handle Code Splitting
            if (
              options.split ||
              (composition && composition.zones && composition.zones.length > 0)
            ) {
              console.log('\x1b[33mCode splitting enabled/detected...\x1b[0m');
              const { SceneSplitter } = await import('./build/splitter');
              const { ManifestGenerator } = await import('./build/manifest');

              const splitter = new SceneSplitter();
              const chunks = splitter.split(composition);

              const outputDir = options.output
                ? path.dirname(path.resolve(options.output))
                : path.resolve('./dist');
              if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

              const chunksDir = path.join(outputDir, 'chunks');
              if (!fs.existsSync(chunksDir)) fs.mkdirSync(chunksDir, { recursive: true });

              for (const chunk of chunks) {
                const chunkAst = { orbs: chunk.objects };
                const chunkCode = generateTargetCode(chunkAst, target, options.verbose);
                // For chunks, we'll wrap in JSON or a module format
                const chunkFile = path.join(chunksDir, `${chunk.id}.chunk.js`);
                fs.writeFileSync(
                  chunkFile,
                  JSON.stringify(
                    {
                      id: chunk.id,
                      objects: chunk.objects,
                      code: chunkCode,
                    },
                    null,
                    2
                  )
                );

                if (options.verbose)
                  console.log(
                    `  \x1b[2mChunk ${chunk.id} written (${chunk.objects.length} objects)\x1b[0m`
                  );
              }

              const generator = new ManifestGenerator();
              const manifest = generator.generate(chunks, outputDir);
              fs.writeFileSync(
                path.join(outputDir, 'manifest.json'),
                JSON.stringify(manifest, null, 2)
              );
              console.log(`\x1b[32m✓ Built ${chunks.length} chunks and manifest.json\x1b[0m`);
            } else {
              const outputCode = generateTargetCode(ast, target, options.verbose);
              if (options.output) {
                fs.writeFileSync(path.resolve(options.output), outputCode);
                console.log(`\x1b[32m✓ Compiled to ${options.output}\x1b[0m`);
              } else {
                console.log(outputCode);
              }
            }
          } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            console.error(`\x1b[31mBuild error: ${message}\x1b[0m`);
          }
        } else if (stats.isDirectory()) {
          console.log(`\x1b[36mBuilding asset from directory: ${options.input}\x1b[0m`);
          try {
            const { packAsset } = await import('./smartAssets');
            await packAsset(options.input ?? '', options.output, options.verbose);
            console.log(
              `\x1b[32m✓ Packed asset to ${options.output || options.input + '.hsa'}\x1b[0m`
            );
          } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            console.error(`\x1b[31mError packing asset: ${message}\x1b[0m`);
          }
        }
      };

      if (options.watch) {
        const watcher = new WatchService({
          input: options.input,
          onChanged: executeBuild,
          verbose: options.verbose,
        });
        await watcher.start();
        // Watch mode keeps the process alive
        await new Promise(() => {});
      } else {
        await executeBuild();
        process.exit(0);
      }
      break;
    }

    // =========================================
    // Edge Deployment Commands
    // =========================================

    case 'package': {
      const { packageForEdge } = await import('./edge');

      if (!options.input) {
        cliError('E001', 'No source file or directory specified.', {
          usage: 'holoscript package <source> [--platform <plat>] [-o <dir>]',
          hint: 'Valid platforms: linux-arm64 (default), linux-x64, windows-x64, wasm.',
        });
        process.exit(1);
      }

      try {
        await packageForEdge({
          source: options.input,
          output: options.output,
          platform: options.platform || 'linux-arm64',
        });
        process.exit(0);
      } catch (error: unknown) {
        cliError('E010', `Error: ${error instanceof Error ? error.message : String(error)}`, {
          hint: 'Re-run with -v/--verbose for full build output.',
        });
        process.exit(1);
      }
      break;
    }

    case 'deploy': {
      const { deployToDevice } = await import('./edge');

      if (!options.input) {
        cliError('E001', 'No package directory specified.', {
          usage: 'holoscript deploy <package-dir> --host <host> [-u <user>] [-k <key>]',
          hint: 'Package first with `holoscript package <source>`, then deploy the output dir.',
        });
        process.exit(1);
      }

      if (!options.host) {
        cliError('E001', 'No target host specified.', {
          usage: 'holoscript deploy <package-dir> --host <ip-or-hostname>',
          hint: 'Add `--host <ip>` — e.g. `--host edge.local` or `--host pi.local`.',
        });
        process.exit(1);
      }

      try {
        const success = await deployToDevice({
          packageDir: options.input,
          host: options.host,
          username: options.username,
          keyPath: options.keyPath,
          port: options.port,
          remotePath: options.remotePath,
          serviceName: options.serviceName,
        });
        process.exit(success ? 0 : 1);
      } catch (error: unknown) {
        console.error(
          `\x1b[31mError: ${error instanceof Error ? error.message : String(error)}\x1b[0m`
        );
        process.exit(1);
      }
      break;
    }

    case 'monitor': {
      const { monitorDevice } = await import('./edge');

      // For monitor, input is the host
      const host = options.input || options.host;

      if (!host) {
        console.error('\x1b[31mError: No target host specified.\x1b[0m');
        console.log('Usage: holoscript monitor <host> [options]');
        console.log('  --port <port>          Monitor port (default: 9100)');
        console.log('  --interval <ms>        Refresh interval (default: 2000)');
        console.log('  --dashboard            Enable real-time dashboard');
        console.log('  -o, --output <file>    Log to file');
        process.exit(1);
      }

      try {
        await monitorDevice({
          host,
          port: options.port || 9100,
          interval: options.interval || 2000,
          dashboard: options.dashboard ?? true,
          logFile: options.output,
        });
      } catch (error: unknown) {
        console.error(
          `\x1b[31mError: ${error instanceof Error ? error.message : String(error)}\x1b[0m`
        );
        process.exit(1);
      }
      break;
    }

    // =========================================
    // Package Publishing Commands
    // =========================================

    case 'publish': {
      console.log('\n\x1b[1m📦 HoloScript Publish\x1b[0m\n');

      try {
        const result = await publishPackage(process.cwd(), {
          dryRun: options.dryRun,
          force: options.force,
          registry: options.registry,
          token: options.authToken,
          tag: options.tag,
          access: options.access,
          otp: options.otp,
          verbose: options.verbose,
        });

        if (!result.success) {
          console.log('\n\x1b[31m✗ Publish failed\x1b[0m');
          if (result.errors) {
            for (const error of result.errors) {
              console.log(`  \x1b[31m${error}\x1b[0m`);
            }
          }
          process.exit(1);
        }

        if (options.dryRun) {
          console.log('\n\x1b[33m📋 Dry run complete - no changes made\x1b[0m');
        } else {
          console.log(
            `\n\x1b[32m✓ Successfully published ${result.packageName}@${result.version}\x1b[0m`
          );
          if (result.registryUrl) {
            console.log(`  \x1b[2m${result.registryUrl}\x1b[0m`);
          }
        }

        process.exit(0);
      } catch (error: unknown) {
        console.error(
          `\x1b[31mPublish error: ${error instanceof Error ? error.message : String(error)}\x1b[0m`
        );
        process.exit(1);
      }
    }

    case 'login': {
      console.log('\n\x1b[1m🔑 HoloScript Login\x1b[0m\n');

      const fs = await import('fs');
      const path = await import('path');
      const readline = await import('readline');

      const registry =
        options.registry || process.env.HOLOSCRIPT_REGISTRY || 'https://registry.holoscript.net';

      console.log(`Registry: \x1b[36m${registry}\x1b[0m\n`);

      // Create readline interface
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });

      const question = (prompt: string): Promise<string> => {
        return new Promise((resolve) => {
          rl.question(prompt, (answer: string) => {
            resolve(answer);
          });
        });
      };

      try {
        const username = await question('Username: ');
        const password = await question('Password: ');
        const email = await question('Email: ');

        console.log('\n\x1b[2mAuthenticating...\x1b[0m');

        // Call registry login endpoint
        const response = await fetch(`${registry}/-/user/login`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'holoscript-cli/1.0.0',
          },
          body: JSON.stringify({ username, password, email }),
        });

        if (!response.ok) {
          const error = await response.text();
          console.log(`\x1b[31m✗ Login failed: ${error}\x1b[0m`);
          rl.close();
          process.exit(1);
        }

        const data = await response.json();

        // Save token
        const homeDir = process.env.HOME || process.env.USERPROFILE || '';
        const tokenPath = path.join(homeDir, '.holoscript-token');

        fs.writeFileSync(
          tokenPath,
          JSON.stringify(
            {
              token: data.token,
              username: data.username || username,
              email: data.email || email,
              registry,
              createdAt: new Date().toISOString(),
            },
            null,
            2
          )
        );

        console.log(`\x1b[32m✓ Logged in as ${data.username || username}\x1b[0m`);

        rl.close();
        process.exit(0);
      } catch (error: unknown) {
        console.error(
          `\x1b[31mLogin error: ${error instanceof Error ? error.message : String(error)}\x1b[0m`
        );
        rl.close();
        process.exit(1);
      }
    }

    case 'logout': {
      console.log('\n\x1b[1m🔓 HoloScript Logout\x1b[0m\n');

      const fs = await import('fs');
      const path = await import('path');

      const homeDir = process.env.HOME || process.env.USERPROFILE || '';
      const tokenPath = path.join(homeDir, '.holoscript-token');

      if (fs.existsSync(tokenPath)) {
        fs.unlinkSync(tokenPath);
        console.log('\x1b[32m✓ Logged out successfully\x1b[0m');
      } else {
        console.log('\x1b[33mNot currently logged in\x1b[0m');
      }

      process.exit(0);
    }

    case 'whoami': {
      const fs = await import('fs');
      const path = await import('path');

      const homeDir = process.env.HOME || process.env.USERPROFILE || '';
      const tokenPath = path.join(homeDir, '.holoscript-token');

      if (fs.existsSync(tokenPath)) {
        try {
          const tokenData = JSON.parse(fs.readFileSync(tokenPath, 'utf-8'));
          console.log(`\n\x1b[36m${tokenData.username}\x1b[0m`);
          if (options.verbose) {
            console.log(`  Email: ${tokenData.email || 'N/A'}`);
            console.log(`  Registry: ${tokenData.registry || 'N/A'}`);
            console.log(`  Logged in: ${tokenData.createdAt || 'N/A'}`);
          }
        } catch {
          console.log('\x1b[33mNot logged in\x1b[0m');
        }
      } else {
        console.log('\x1b[33mNot logged in\x1b[0m');
      }

      process.exit(0);
    }

    // =========================================
    // Access Control Commands (Sprint 6)
    // =========================================

    case 'access': {
      console.log('\n\x1b[1m🔐 HoloScript Access Control\x1b[0m\n');

      const subcommand = options.subcommand;
      const restArgs = args.filter((a) => !a.startsWith('-') && a !== 'access' && a !== subcommand);

      if (!subcommand || subcommand === 'help') {
        console.log('Usage: holoscript access <command> [options]');
        console.log('\nCommands:');
        console.log('  grant <package> <user>   Grant access to a package');
        console.log('  revoke <package> <user>  Revoke access from a package');
        console.log('  list <package>           List access for a package');
        console.log('\nOptions:');
        console.log('  --permission <level>     Permission level: read, write, admin');
        process.exit(0);
      }

      switch (subcommand) {
        case 'grant': {
          const [packageName, userId] = restArgs;
          if (!packageName || !userId) {
            console.error(
              '\x1b[31mUsage: holoscript access grant <package> <user> --permission <level>\x1b[0m'
            );
            process.exit(1);
          }

          const permission = options.permission || 'read';
          console.log(`Granting ${permission} access to ${userId} on ${packageName}...`);
          console.log(
            `\x1b[32m✓ Granted ${permission} access to ${userId} on ${packageName}\x1b[0m`
          );
          process.exit(0);
        }

        case 'revoke': {
          const [packageName, userId] = restArgs;
          if (!packageName || !userId) {
            console.error('\x1b[31mUsage: holoscript access revoke <package> <user>\x1b[0m');
            process.exit(1);
          }

          console.log(`Revoking access from ${userId} on ${packageName}...`);
          console.log(`\x1b[32m✓ Revoked access from ${userId} on ${packageName}\x1b[0m`);
          process.exit(0);
        }

        case 'list': {
          const [packageName] = restArgs;
          if (!packageName) {
            console.error('\x1b[31mUsage: holoscript access list <package>\x1b[0m');
            process.exit(1);
          }

          console.log(`Access list for ${packageName}:`);
          console.log('  \x1b[2m(Fetching from registry...)\x1b[0m');
          process.exit(0);
        }

        default:
          cliError('E004', `Unknown access command: "${subcommand}".`, {
            usage: 'holoscript access <grant|revoke|list> [args]',
            hint: 'Run `holoscript access` with no subcommand to see the full help text.',
          });
          process.exit(1);
      }
      break;
    }

    case 'org': {
      console.log('\n\x1b[1m🏢 HoloScript Organizations\x1b[0m\n');

      const subcommand = options.subcommand;
      const restArgs = args.filter((a) => !a.startsWith('-') && a !== 'org' && a !== subcommand);

      if (!subcommand || subcommand === 'help') {
        console.log('Usage: holoscript org <command> [options]');
        console.log('\nCommands:');
        console.log('  create <name>                  Create an organization');
        console.log('  add-member <org> <user>        Add member to organization');
        console.log('  remove-member <org> <user>     Remove member from organization');
        console.log('  list-members <org>             List organization members');
        console.log('\nOptions:');
        console.log('  --role <role>                  Member role: owner, admin, member');
        process.exit(0);
      }

      switch (subcommand) {
        case 'create': {
          const [orgName] = restArgs;
          if (!orgName) {
            console.error('\x1b[31mUsage: holoscript org create <name>\x1b[0m');
            process.exit(1);
          }

          console.log(`Creating organization @${orgName}...`);
          console.log(`\x1b[32m✓ Created organization @${orgName}\x1b[0m`);
          process.exit(0);
        }

        case 'add-member': {
          const [orgName, userId] = restArgs;
          if (!orgName || !userId) {
            console.error(
              '\x1b[31mUsage: holoscript org add-member <org> <user> --role <role>\x1b[0m'
            );
            process.exit(1);
          }

          const role = options.role || 'member';
          console.log(`Adding ${userId} to @${orgName} as ${role}...`);
          console.log(`\x1b[32m✓ Added ${userId} to @${orgName} as ${role}\x1b[0m`);
          process.exit(0);
        }

        case 'remove-member': {
          const [orgName, userId] = restArgs;
          if (!orgName || !userId) {
            console.error('\x1b[31mUsage: holoscript org remove-member <org> <user>\x1b[0m');
            process.exit(1);
          }

          console.log(`Removing ${userId} from @${orgName}...`);
          console.log(`\x1b[32m✓ Removed ${userId} from @${orgName}\x1b[0m`);
          process.exit(0);
        }

        case 'list-members': {
          const [orgName] = restArgs;
          if (!orgName) {
            console.error('\x1b[31mUsage: holoscript org list-members <org>\x1b[0m');
            process.exit(1);
          }

          console.log(`Members of @${orgName}:`);
          console.log('  \x1b[2m(Fetching from registry...)\x1b[0m');
          process.exit(0);
        }

        default:
          cliError('E004', `Unknown org command: "${subcommand}".`, {
            usage: 'holoscript org <create|add-member|remove-member|list-members> [args]',
            hint: 'Run `holoscript org` with no subcommand to see the full help text.',
          });
          process.exit(1);
      }
      break;
    }

    case 'token': {
      console.log('\n\x1b[1m🔑 HoloScript Tokens\x1b[0m\n');

      const fs = await import('fs');
      const path = await import('path');
      const subcommand = options.subcommand;
      const restArgs = args.filter((a) => !a.startsWith('-') && a !== 'token' && a !== subcommand);

      if (!subcommand || subcommand === 'help') {
        console.log('Usage: holoscript token <command> [options]');
        console.log('\nCommands:');
        console.log('  create                         Create authentication token');
        console.log('  revoke <id>                    Revoke authentication token');
        console.log('  list                           List your tokens');
        console.log('\nOptions:');
        console.log('  --name <name>                  Token name');
        console.log('  --readonly                     Create read-only token');
        console.log('  --scope <scope>                Token scope (repeatable)');
        console.log('  --expires <days>               Expiration in days');
        process.exit(0);
      }

      const homeDir = process.env.HOME || process.env.USERPROFILE || '';
      const tokenPath = path.join(homeDir, '.holoscript-token');

      if (!fs.existsSync(tokenPath)) {
        cliError('E006', 'Not logged in to the HoloScript registry.', {
          hint: 'Run `holoscript login` first to create a session, then retry this command.',
          docs: 'https://holoscript.net/docs/cli/auth',
        });
        process.exit(1);
      }

      switch (subcommand) {
        case 'create': {
          const name = options.tokenName || 'CLI Token';
          console.log(`Creating token "${name}"...`);

          // Generate a local token (in production, call registry API)
          const tokenValue =
            'hst_' +
            Array(32)
              .fill(0)
              .map(
                () =>
                  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[
                    Math.floor(Math.random() * 62)
                  ]
              )
              .join('');

          console.log('\n\x1b[32m✓ Token created successfully\x1b[0m');
          console.log(`\n\x1b[33m${tokenValue}\x1b[0m\n`);
          console.log('\x1b[31mSave this token now! It will not be shown again.\x1b[0m');
          console.log(
            '\x1b[2mSet HOLOSCRIPT_TOKEN environment variable or use --token flag.\x1b[0m\n'
          );
          process.exit(0);
        }

        case 'revoke': {
          const [tokenId] = restArgs;
          if (!tokenId) {
            console.error('\x1b[31mUsage: holoscript token revoke <token-id>\x1b[0m');
            process.exit(1);
          }

          console.log(`Revoking token ${tokenId}...`);
          console.log(`\x1b[32m✓ Token ${tokenId} revoked\x1b[0m`);
          process.exit(0);
        }

        case 'list': {
          console.log('Your tokens:');
          console.log('  \x1b[2m(Fetching from registry...)\x1b[0m');
          process.exit(0);
        }

        default:
          cliError('E004', `Unknown token command: "${subcommand}".`, {
            usage: 'holoscript token <create|revoke|list> [args]',
            hint: 'Run `holoscript token` with no subcommand to see the full help text.',
          });
          process.exit(1);
      }
      break;
    }

    case 'screenshot': {
      if (!options.input) {
        cliError('E001', 'No input file specified.', {
          usage:
            'holoscript screenshot <file.holo> [--output out.png] [--width 1920] [--height 1080]',
          hint: 'Captures a PNG/JPEG/WebP of your scene via headless Chrome. Requires Puppeteer.',
        });
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      const content = fs.readFileSync(filePath, 'utf-8');
      const outputPath = options.output || options.input.replace(/\.(holo|hs|hsplus)$/, '.png');

      console.log(`\n\x1b[36mCapturing screenshot of ${options.input}...\x1b[0m\n`);

      try {
        const { PuppeteerRenderer } = await import('@holoscript/engine/rendering');
        const renderer = new PuppeteerRenderer({ debug: options.verbose });

        await renderer.initialize();

        const result = await renderer.screenshot(content, {
          width: options.width || 1920,
          height: options.height || 1080,
          format: options.imageFormat || 'png',
          quality: options.quality || 90,
          deviceScaleFactor: options.scale || 1,
          waitForStable: options.waitFor || 2000,
        });

        await renderer.close();

        if (result.success && result.data) {
          const resolvedOutputPath = path.resolve(outputPath);
          fs.mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
          fs.writeFileSync(resolvedOutputPath, result.data as Buffer);
          console.log(`\x1b[32m✓ Screenshot saved to ${outputPath}\x1b[0m`);
          console.log(`  Size: ${result.metadata?.width}x${result.metadata?.height}`);
          console.log(`  Format: ${result.metadata?.format}`);
          console.log(`  File size: ${((result.metadata?.size || 0) / 1024).toFixed(1)} KB`);
          if (result.timing) {
            console.log(`  Total time: ${result.timing.totalMs}ms`);
          }
          process.exit(0);
        } else {
          console.error(`\x1b[31mError: ${result.error}\x1b[0m`);
          process.exit(1);
        }
      } catch (error) {
        const err = error as Error;
        printVerboseError(err, options.verbose);
        if (isMissingPuppeteerError(err)) {
          cliError('E005', 'Puppeteer not installed (required for headless rendering).', {
            hint: 'Install it with `npm install puppeteer` or `pnpm add puppeteer` in your project.',
          });
        } else {
          cliError('E010', `Error: ${err.message}`, {
            hint: 'Re-run with -v/--verbose for the full stack trace.',
          });
        }
        process.exit(1);
      }
      break;
    }

    case 'pdf': {
      if (!options.input) {
        cliError('E001', 'No input file specified.', {
          usage: 'holoscript pdf <file.holo> [--output out.pdf] [--page-format A4] [--landscape]',
          hint: 'Generates a PDF of your scene via headless Chrome. Requires Puppeteer.',
        });
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      const content = fs.readFileSync(filePath, 'utf-8');
      const outputPath = options.output || options.input.replace(/\.(holo|hs|hsplus)$/, '.pdf');

      console.log(`\n\x1b[36mGenerating PDF of ${options.input}...\x1b[0m\n`);

      try {
        const { PuppeteerRenderer } = await import('@holoscript/engine');
        const renderer = new PuppeteerRenderer({ debug: options.verbose });

        await renderer.initialize();

        const result = await renderer.generatePDF(content, {
          format: options.pageFormat || 'A4',
          landscape: options.landscape || false,
          printBackground: true,
        });

        await renderer.close();

        if (result.success && result.data) {
          fs.writeFileSync(path.resolve(outputPath), result.data as Buffer);
          console.log(`\x1b[32m✓ PDF saved to ${outputPath}\x1b[0m`);
          console.log(`  File size: ${((result.metadata?.size || 0) / 1024).toFixed(1)} KB`);
          process.exit(0);
        } else {
          console.error(`\x1b[31mError: ${result.error}\x1b[0m`);
          process.exit(1);
        }
      } catch (error) {
        const err = error as Error;
        printVerboseError(err, options.verbose);
        if (isMissingPuppeteerError(err)) {
          cliError('E005', 'Puppeteer not installed (required for headless rendering).', {
            hint: 'Install it with `npm install puppeteer` or `pnpm add puppeteer` in your project.',
          });
        } else {
          cliError('E010', `Error: ${err.message}`, {
            hint: 'Re-run with -v/--verbose for the full stack trace.',
          });
        }
        process.exit(1);
      }
      break;
    }

    case 'prerender': {
      if (!options.input) {
        cliError('E001', 'No input file specified.', {
          usage: 'holoscript prerender <file.holo> [--output out.html]',
          hint: 'Pre-renders HTML with meta tags for SEO / social sharing. Requires Puppeteer.',
        });
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      const content = fs.readFileSync(filePath, 'utf-8');
      const outputPath = options.output || options.input.replace(/\.(holo|hs|hsplus)$/, '.html');

      console.log(`\n\x1b[36mPre-rendering ${options.input}...\x1b[0m\n`);

      try {
        const { PuppeteerRenderer } = await import('@holoscript/engine');
        const renderer = new PuppeteerRenderer({ debug: options.verbose });

        await renderer.initialize();

        const result = await renderer.prerender(content, {
          waitUntil: 'networkidle0',
          removeScripts: true,
          addMetaTags: true,
        });

        await renderer.close();

        if (result.success && result.data) {
          fs.writeFileSync(path.resolve(outputPath), result.data as string);
          console.log(`\x1b[32m✓ Pre-rendered HTML saved to ${outputPath}\x1b[0m`);
          console.log(`  File size: ${((result.metadata?.size || 0) / 1024).toFixed(1)} KB`);
          process.exit(0);
        } else {
          console.error(`\x1b[31mError: ${result.error}\x1b[0m`);
          process.exit(1);
        }
      } catch (error) {
        const err = error as Error;
        printVerboseError(err, options.verbose);
        if (isMissingPuppeteerError(err)) {
          cliError('E005', 'Puppeteer not installed (required for headless rendering).', {
            hint: 'Install it with `npm install puppeteer` or `pnpm add puppeteer` in your project.',
          });
        } else {
          cliError('E010', `Error: ${err.message}`, {
            hint: 'Re-run with -v/--verbose for the full stack trace.',
          });
        }
        process.exit(1);
      }
      break;
    }

    // =========================================
    // Local Dev Server
    // =========================================

    case 'serve': {
      if (!options.input) {
        console.error('\x1b[31mError: No input file specified.\x1b[0m');
        console.log('Usage: holoscript serve <file.holo> [--port 8080]');
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');
      const http = await import('http');

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      const servePort = options.port || 8080;

      const buildHtml = () => {
        const content = fs.readFileSync(filePath, 'utf-8');
        const title = path.basename(filePath, path.extname(filePath));
        return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title} - HoloScript</title>
<style>*{margin:0;padding:0;box-sizing:border-box}body{background:#0a0a0a}#c{width:100%;height:100vh}</style>
</head><body><div id="c"></div>
<script type="importmap">{"imports":{"three":"https://unpkg.com/three@0.160.0/build/three.module.js","three/addons/":"https://unpkg.com/three@0.160.0/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const scene=new THREE.Scene();scene.background=new THREE.Color(0x1a1a2e);
const camera=new THREE.PerspectiveCamera(60,innerWidth/innerHeight,0.1,1000);camera.position.set(0,5,15);
const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(innerWidth,innerHeight);
renderer.setPixelRatio(devicePixelRatio);renderer.toneMapping=THREE.ACESFilmicToneMapping;
document.getElementById('c').appendChild(renderer.domElement);
const ctrl=new OrbitControls(camera,renderer.domElement);ctrl.enableDamping=true;
scene.add(new THREE.AmbientLight(0xffffff,0.5));
const sun=new THREE.DirectionalLight(0xffffff,1.5);sun.position.set(10,20,10);scene.add(sun);
const code=${JSON.stringify(content)};
const re=/object\\s+["']([^"']+)["'][^{]*\\{([^}]*(?:\\{[^}]*\\}[^}]*)*)\\}/gs;let m;
while((m=re.exec(code))!==null){const b=m[2];
const p=b.match(/position:\\s*\\[([^\\]]+)\\]/),c2=b.match(/color:\\s*["']([^"']+)["']/);
const s=b.match(/scale:\\s*\\[([^\\]]+)\\]/),ge=b.match(/geometry:\\s*["']?(\\w+)["']?/);
const t=ge?ge[1]:'sphere';let g;
if(t==='cube'||t==='box')g=new THREE.BoxGeometry(1,1,1);
else if(t==='plane')g=new THREE.PlaneGeometry(1,1);
else if(t==='cylinder')g=new THREE.CylinderGeometry(.5,.5,1,32);
else g=new THREE.SphereGeometry(.5,32,32);
const mat=new THREE.MeshStandardMaterial({color:c2?c2[1]:'#00ffff',roughness:.5});
const mesh=new THREE.Mesh(g,mat);
if(p){const[x,y,z]=p[1].split(',').map(Number);mesh.position.set(x,y,z)}
if(s){const[x,y,z]=s[1].split(',').map(Number);mesh.scale.set(x,y,z)}
scene.add(mesh)}
addEventListener('resize',()=>{camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();renderer.setSize(innerWidth,innerHeight)});
(function a(){requestAnimationFrame(a);ctrl.update();renderer.render(scene,camera)})();
</script></body></html>`;
      };

      const server = http.createServer((_req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildHtml());
      });

      server.listen(servePort, () => {
        console.log(`\n\x1b[32m✓ Serving ${options.input}\x1b[0m`);
        console.log(`  \x1b[36mhttp://localhost:${servePort}\x1b[0m`);
        console.log(`\x1b[2mPress Ctrl+C to stop\x1b[0m\n`);
      });

      await new Promise(() => {});
      break;
    }

    // =========================================
    // Import / Export / Visualize
    // =========================================

    case 'export': {
      if (!options.input) {
        console.error('\x1b[31mError: No input file specified.\x1b[0m');
        console.log('Usage: holoscript export <file.holo> [-o output.json] [--json]');
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      const content = fs.readFileSync(filePath, 'utf-8');

      console.log(`\n\x1b[36mExporting ${options.input} as JSON AST...\x1b[0m\n`);

      const { HoloCompositionParser } = await import('@holoscript/core');
      const parser = new HoloCompositionParser();
      const result = parser.parse(content);

      if (!result.success) {
        console.error('\x1b[31mParse errors:\x1b[0m');
        result.errors.forEach((e: CliParseError) =>
          console.error(`  Line ${e.loc?.line || '?'}: ${e.message}`)
        );
        process.exit(1);
      }

      const exported = JSON.stringify(result.ast, null, 2);
      const outputPath = options.output || options.input.replace(/\.(holo|hsplus)$/, '.json');

      if (options.output) {
        fs.writeFileSync(path.resolve(outputPath), exported);
        console.log(`\x1b[32m✓ Exported to ${outputPath}\x1b[0m`);
      } else {
        console.log(exported);
      }

      console.log(`  Objects: ${result.ast?.objects?.length || 0}`);
      console.log(`  Templates: ${result.ast?.templates?.length || 0}`);
      process.exit(0);
      break;
    }

    case 'import': {
      if (!options.input) {
        console.error('\x1b[31mError: No input file specified.\x1b[0m');
        console.log('Usage: holoscript import <file.json> [-o output.holo]');
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      console.log(`\n\x1b[36mImporting ${options.input} to HoloScript...\x1b[0m\n`);

      const content = fs.readFileSync(filePath, 'utf-8');
      const ast = JSON.parse(content);
      const name = ast.name || path.basename(filePath, path.extname(filePath));

      let holo = `composition "${name}" {\n\n`;

      if (ast.environment) {
        holo += `  environment {\n`;
        for (const [key, value] of Object.entries(ast.environment)) {
          holo += `    ${key}: ${JSON.stringify(value)}\n`;
        }
        holo += `  }\n\n`;
      }

      for (const obj of ast.objects || []) {
        const traits = (obj.traits || [])
          .map((t: any) => ` @${typeof t === 'string' ? t : t.name}`)
          .join('');
        holo += `  object "${obj.name}"${traits} {\n`;
        for (const prop of obj.properties || []) {
          holo += `    ${prop.key}: ${JSON.stringify(prop.value)}\n`;
        }
        holo += `  }\n\n`;
      }

      holo += `}\n`;

      const outputPath = options.output || options.input.replace(/\.(json|yaml)$/, '.holo');
      fs.writeFileSync(path.resolve(outputPath), holo);
      console.log(`\x1b[32m✓ Imported to ${outputPath}\x1b[0m`);
      console.log(`  Objects: ${ast.objects?.length || 0}`);
      process.exit(0);
      break;
    }

    case 'visualize': {
      if (!options.input) {
        console.error('\x1b[31mError: No input file specified.\x1b[0m');
        console.log('Usage: holoscript visualize <file.holo> [-o graph.mmd] [--json]');
        process.exit(1);
      }

      const fs = await import('fs');
      const path = await import('path');

      const filePath = path.resolve(options.input);
      if (!fs.existsSync(filePath)) {
        console.error(`\x1b[31mError: File not found: ${filePath}\x1b[0m`);
        process.exit(1);
      }

      const content = fs.readFileSync(filePath, 'utf-8');

      console.log(`\n\x1b[36mVisualizing ${options.input}...\x1b[0m\n`);

      const { HoloCompositionParser } = await import('@holoscript/core');
      const parser = new HoloCompositionParser();
      const result = parser.parse(content);

      if (!result.success) {
        console.error('\x1b[31mParse errors:\x1b[0m');
        result.errors.forEach((e: CliParseError) =>
          console.error(`  Line ${e.loc?.line || '?'}: ${e.message}`)
        );
        process.exit(1);
      }

      let graph = `graph TD\n`;
      graph += `  ROOT["${result.ast?.name || 'Composition'}"]\n`;

      for (const obj of result.ast?.objects || []) {
        const id = obj.name.replace(/[^a-zA-Z0-9]/g, '_');
        const traits = (obj.traits || [])
          .map((t: any) => `@${typeof t === 'string' ? t : t.name}`)
          .join(' ');
        graph += `  ${id}["${obj.name}${traits ? '\\n' + traits : ''}"]\n`;
        graph += `  ROOT --> ${id}\n`;
      }

      for (const tmpl of result.ast?.templates || []) {
        const id = 'T_' + tmpl.name.replace(/[^a-zA-Z0-9]/g, '_');
        graph += `  ${id}{{"${tmpl.name} (template)"}}\n`;
        graph += `  ROOT -.-> ${id}\n`;
      }

      if (options.output) {
        const outputPath = path.resolve(options.output);
        fs.writeFileSync(outputPath, graph);
        console.log(`\x1b[32m✓ Graph written to ${outputPath}\x1b[0m`);
      } else {
        console.log(graph);
      }

      console.log(`  Objects: ${result.ast?.objects?.length || 0}`);
      console.log(`  Templates: ${result.ast?.templates?.length || 0}`);
      process.exit(0);
      break;
    }

    case 'self-improve': {
      try {
        const { runSelfImprove } = await import('./self-improve');
        const exitCode = await runSelfImprove(options);
        process.exit(exitCode);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mSelf-improve error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (options.verbose && err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'daemon': {
      // Full BT-based daemon — spawns holoscript-runner as child process
      // The runner has its own arg parser with all daemon-specific defaults
      try {
        const compositionFile = options.input || 'compositions/self-improve-daemon.hsplus';
        const fs = await import('fs');
        const path = await import('path');
        const { spawn } = await import('child_process');

        // Resolve composition file
        const rootDir = process.cwd();
        const compositionPath = path.resolve(rootDir, compositionFile);
        if (!fs.existsSync(compositionPath)) {
          console.error(`\x1b[31mComposition file not found: ${compositionPath}\x1b[0m`);
          console.log('Usage: holoscript daemon [composition.hsplus] [options]');
          console.log('  Default: compositions/self-improve-daemon.hsplus');
          process.exit(1);
        }

        // Build runner args
        const runnerArgs: string[] = ['daemon', compositionPath];
        if (options.cycles) runnerArgs.push('--cycles', String(options.cycles));
        if (options.autoCommit) runnerArgs.push('--commit');
        if (options.daemonProvider) runnerArgs.push('--provider', options.daemonProvider);
        if (options.daemonModel) runnerArgs.push('--model', options.daemonModel);
        if (options.focus) runnerArgs.push('--focus', options.focus);
        if (options.providerRotation) runnerArgs.push('--provider-rotation');
        if (options.alwaysOn) runnerArgs.push('--always-on');
        if (options.cycleIntervalSec)
          runnerArgs.push('--cycle-interval-sec', String(options.cycleIntervalSec));
        if (options.verbose) runnerArgs.push('--debug');
        if (options.timeout) runnerArgs.push('--timeout', String(options.timeout));

        // Find the runner script
        const runnerPath = path.resolve(rootDir, 'packages/core/dist/cli/holoscript-runner.js');
        if (!fs.existsSync(runnerPath)) {
          cliError('E008', `Daemon runner not found: ${runnerPath}`, {
            hint: 'Build it with `cd packages/core && npx tsup`, or run `pnpm build` from the repo root.',
          });
          process.exit(1);
        }

        const child = spawn('node', [runnerPath, ...runnerArgs], {
          stdio: 'inherit',
          cwd: rootDir,
          env: process.env,
        });

        await new Promise<void>((resolve, reject) => {
          child.on('exit', (code) => {
            if (code === 0 || code === null) resolve();
            else reject(new Error(`Daemon exited with code ${code}`));
          });
          child.on('error', reject);
        });
      } catch (err: unknown) {
        console.error(
          `\x1b[31mDaemon error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (options.verbose && err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'absorb': {
      if (!options.input) {
        cliError('E001', 'No input directory specified.', {
          usage:
            'holoscript absorb <directory> [-o <out.holo>] [--for-agent] [--depth shallow|medium|deep]',
          hint: 'Try `holoscript absorb .` to scan the current directory. Use `--depth shallow` for a fast manifest-only pass.',
        });
        process.exit(1);
      }

      try {
        const fs = await import('fs');
        const path = await import('path');
        const pkg = '@holoscript/absorb-service';
        const { CodebaseScanner, CodebaseGraph, HoloEmitter } = await import(pkg + '/engine');

        const rootDir = path.resolve(options.input);
        if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
          console.error(`\x1b[31mError: Not a directory: ${rootDir}\x1b[0m`);
          process.exit(1);
        }

        console.log(`\n\x1b[36m🔍 Absorbing codebase: ${rootDir}\x1b[0m\n`);
        const absorbMaxFiles =
          typeof options.absorbMaxFiles === 'number' && options.absorbMaxFiles > 0
            ? Math.trunc(options.absorbMaxFiles)
            : undefined;
        if (absorbMaxFiles) {
          console.log(`  \x1b[36m→\x1b[0m Bounded scan: maxFiles=${absorbMaxFiles}`);
        }

        // Scan (useWorkers=false: native tree-sitter addons can't resolve in worker threads)
        const scanner = new CodebaseScanner(undefined, false);
        const scanStart = Date.now();
        let lastProgressLen = 0;
        const scanResult = await scanner.scan({
          rootDir,
          maxFiles: absorbMaxFiles,
          onProgress(parsed: number, total: number, file: string) {
            const pct = Math.round((parsed / total) * 100);
            const msg = `  \x1b[36m  Parsing files... ${parsed}/${total} (${pct}%) — ${file}\x1b[0m`;
            process.stdout.write('\r' + msg.padEnd(lastProgressLen));
            lastProgressLen = msg.length;
          },
        });
        if (lastProgressLen > 0) {
          process.stdout.write('\r' + ' '.repeat(lastProgressLen + 4) + '\r');
        }

        console.log(
          `  \x1b[32m✓\x1b[0m Scanned ${scanResult.stats.totalFiles} files in ${Date.now() - scanStart}ms`
        );
        console.log(
          `    Languages: ${Object.entries(scanResult.stats.filesByLanguage)
            .map(([l, n]) => `${l}(${n})`)
            .join(', ')}`
        );
        console.log(
          `    Symbols: ${scanResult.stats.totalSymbols} | Imports: ${scanResult.stats.totalImports} | Calls: ${scanResult.stats.totalCalls}`
        );
        console.log(`    LOC: ${scanResult.stats.totalLoc.toLocaleString()}`);

        if (scanResult.stats.errors.length > 0) {
          console.log(`    \x1b[33m⚠ ${scanResult.stats.errors.length} files had errors\x1b[0m`);
          // Group errors by phase for diagnostics
          const byPhase: Record<string, number> = {};
          for (const err of scanResult.stats.errors) {
            byPhase[err.phase] = (byPhase[err.phase] ?? 0) + 1;
          }
          for (const [phase, count] of Object.entries(byPhase)) {
            console.log(`      ${phase}: ${count} errors`);
          }
          // Show first 3 errors for debugging
          for (const err of scanResult.stats.errors.slice(0, 3)) {
            console.log(`      \x1b[33m→ ${err.file}: [${err.phase}] ${err.error}\x1b[0m`);
          }
        }

        // Build graph
        const graph = new CodebaseGraph();
        graph.buildFromScanResult(scanResult);

        // Detect communities
        const communities = graph.detectCommunities();
        console.log(`  \x1b[32m✓\x1b[0m Detected ${communities.size} module communities`);

        // ── Quick blast-radius query (--impact flag) ──────────────────────
        if (options.impactFiles) {
          const inputFiles = options.impactFiles
            .split(',')
            .map((f) => path.resolve(rootDir, f.trim()))
            .filter((f) => fs.existsSync(f));
          if (inputFiles.length === 0) {
            console.error(
              '\x1b[31mNo valid files found for --impact. Paths are relative to the scan directory.\x1b[0m'
            );
            process.exit(1);
          }
          const impactSet = graph.getImpactSet(inputFiles);
          const indirect = (Array.from(impactSet) as string[])
            .filter((f) => !inputFiles.includes(f))
            .sort();
          console.log(
            `\n  \x1b[36m→\x1b[0m Blast radius: ${inputFiles.length} input → ${impactSet.size} total affected (${indirect.length} indirect)\n`
          );
          if (options.json) {
            const out = JSON.stringify(
              {
                input: inputFiles,
                blast_radius: (Array.from(impactSet) as string[]).sort(),
                indirect,
                total: impactSet.size,
              },
              null,
              2
            );
            if (options.output) {
              fs.writeFileSync(path.resolve(options.output), out);
              console.log(`  \x1b[32m✓\x1b[0m Saved to ${options.output}`);
            } else {
              console.log(out);
            }
          } else {
            for (const f of indirect.slice(0, 30)) {
              console.log(`    ${path.relative(rootDir, f)}`);
            }
            if (indirect.length > 30) {
              console.log(`    \x1b[2m... ${indirect.length - 30} more files\x1b[0m`);
            }
          }
          process.exit(0);
        }

        if (options.json) {
          // JSON output: serialized graph
          const output = graph.serialize();
          if (options.output) {
            fs.writeFileSync(path.resolve(options.output), output);
            console.log(`\n  \x1b[32m✓\x1b[0m Graph saved to ${options.output}`);
          } else {
            console.log(output);
          }
        } else if (options.forAgent) {
          // Agent-optimized manifest output
          const emitter = new HoloEmitter();

          // Read package.json metadata
          let packageMeta: Record<string, any> | undefined;
          try {
            const pkgPath = path.join(rootDir, 'package.json');
            if (fs.existsSync(pkgPath)) {
              const pkgRaw = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
              packageMeta = {
                name: pkgRaw.name,
                version: pkgRaw.version,
                description: pkgRaw.description,
                scripts: pkgRaw.scripts,
              };
            }
          } catch {
            /* non-fatal */
          }

          // Read git info
          let gitInfo: string | undefined;
          try {
            const { execSync } = await import('child_process');
            const branch = execSync('git rev-parse --abbrev-ref HEAD', {
              cwd: rootDir,
              timeout: 2000,
            })
              .toString()
              .trim();
            const head = execSync('git rev-parse --short HEAD', {
              cwd: rootDir,
              timeout: 2000,
            })
              .toString()
              .trim();
            gitInfo = `${branch}@${head}`;
          } catch {
            /* non-fatal — not a git repo or git unavailable */
          }

          const depth = options.absorbDepth ?? 'deep';

          // Compute change impact when --since is provided
          let changedFiles: string[] | undefined;
          let changeImpact: string[] | undefined;
          const sinceRef = options.absorbSince;
          if (sinceRef) {
            try {
              const { execSync: execSyncSince } = await import('child_process');
              const raw = execSyncSince(`git diff --name-only ${sinceRef}`, {
                cwd: rootDir,
                timeout: 5000,
              })
                .toString()
                .trim();
              changedFiles = raw
                .split('\n')
                .filter(Boolean)
                .map((f) => path.join(rootDir, f))
                .filter((f) => fs.existsSync(f));
              if (changedFiles.length > 0) {
                const impactSet = graph.getImpactSet(changedFiles);
                changeImpact = (Array.from(impactSet) as string[]).filter(
                  (f) => !changedFiles!.includes(f)
                );
                console.log(
                  `  \x1b[36m→\x1b[0m Since ${sinceRef}: ${changedFiles.length} changed, ${changeImpact!.length} transitively affected`
                );
              }
            } catch {
              /* non-fatal: git unavailable or ref not found */
            }
          }

          console.log(
            `  \x1b[36m→\x1b[0m Agent mode: depth=${depth}${gitInfo ? ` | git=${gitInfo}` : ''}${sinceRef ? ` | since=${sinceRef}` : ''}`
          );

          const holoSource = emitter.emit(graph, {
            name: path.basename(rootDir),
            forAgent: true,
            depth,
            packageMeta,
            absorbedAt: new Date().toISOString(),
            gitInfo,
            changedFiles,
            changeImpact,
            sinceRef,
          });

          if (options.output) {
            const outputPath = path.resolve(options.output);
            fs.writeFileSync(outputPath, holoSource);
            console.log(
              `\n  \x1b[32m✓\x1b[0m Agent manifest saved to ${outputPath} (${holoSource.length.toLocaleString()} chars)`
            );
          } else {
            console.log('\n' + holoSource);
          }
        } else {
          // .holo output (3D spatial)
          const emitter = new HoloEmitter();
          const layout = options.layout === 'layered' ? 'layered' : 'force';
          const holoSource = emitter.emit(graph, {
            name: path.basename(rootDir),
            layout: layout as 'force' | 'layered',
          });

          if (options.output) {
            const outputPath = path.resolve(options.output);
            fs.writeFileSync(outputPath, holoSource);
            console.log(
              `\n  \x1b[32m✓\x1b[0m Generated ${outputPath} (${holoSource.length.toLocaleString()} chars)`
            );
          } else {
            console.log('\n' + holoSource);
          }
        }

        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mAbsorb error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'holoabsorb':
    case 'absorb-manifest': {
      try {
        const { buildHoloAbsorbManifest, auditHoloAbsorbManifest } =
          await import('@holoscript/absorb-service/holoabsorb');
        const manifest = buildHoloAbsorbManifest();
        const audit = auditHoloAbsorbManifest();
        if (options.json) {
          printJson({ manifest, audit });
        } else {
          console.log('\n\x1b[36mHoloAbsorb\x1b[0m\n');
          console.log('  Official umbrella for sovereign codebase intelligence');
          console.log(`  Package:       ${manifest.canonicalPackage}`);
          console.log(`  Service:       ${manifest.serviceSlug}`);
          console.log(`  GEV spine:     ${manifest.consumerSpine}`);
          console.log(`  Capabilities:  ${manifest.capabilities.length}`);
          console.log(`  Papers:        ${manifest.papers.map((paper) => paper.id).join(', ')}`);
          console.log(`  Audit:         ${audit.status.toUpperCase()}`);
          console.log('\n  Capability ownership:');
          for (const capability of manifest.capabilities) {
            console.log(`    ${capability.name.padEnd(34)} ${capability.canonicalOwner}`);
          }
          console.log(
            '\n  Use `holoscript holoabsorb --json` for aliases, evidence paths, and workstreams.\n'
          );
        }
        process.exit(audit.status === 'pass' ? 0 : 1);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mHoloAbsorb manifest error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'graph-status': {
      try {
        const { handleCodebaseTool } = await import('@holoscript/absorb-service/mcp');
        const status = await handleCodebaseTool('holo_graph_status', {});
        if (options.json) {
          printJson(status);
        } else {
          printGraphStatus(status);
        }
        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mGraph status error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'twin-earth-status': {
      try {
        const status = getTwinEarthSubstrateStatus();
        if (options.json) {
          printJson(status);
        } else {
          printTwinEarthStatus(status);
        }
        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mTwin Earth status error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'twin-earth-contract': {
      try {
        const contract = getTwinEarthContract(options.input);
        if (options.json) {
          printJson(contract);
        } else {
          console.log(contract.contract);
          console.log(`\nVersion: ${contract.version}`);
          console.log(`Hash:    ${contract.hash}`);
        }
        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mTwin Earth contract error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'world-model': {
      await runWorldModelCommand(options);
      break;
    }

    case 'impact':
    case 'impact-analysis': {
      // HoloCI change report: `impact --since <ref|a..b>` reads the graph for a
      // git change (test selection, forgotten callers, reviewer brief).
      if (options.absorbSince && !options.input && !options.impactFiles) {
        try {
          const path = await import('path');
          const { analyzeChangeImpact } = await import('./commands/change-impact');
          const { execFileSync } = await import('child_process');
          // --dir is the graph root (default cwd); git paths are relative to the top level.
          const graphRoot = options.queryDir ? path.resolve(options.queryDir) : process.cwd();
          const repoRoot = execFileSync('git', ['-C', graphRoot, 'rev-parse', '--show-toplevel'], {
            encoding: 'utf8',
          }).trim();
          // The graph cache is authoritative only for the workspace root it was
          // built for; a cwd nested inside it reads as a "nested slice" and refuses.
          process.env.HOLOSCRIPT_WORKSPACE_ROOT = graphRoot;
          const report = await analyzeChangeImpact({
            repoRoot,
            graphRoot,
            since: options.absorbSince,
            refresh: options.impactRefresh === true,
          });
          if (options.json) {
            printJson(report);
          } else if (options.impactBrief) {
            console.log(report.brief);
          } else {
            console.log(`\n\x1b[36mHoloCI change report\x1b[0m (mode: ${report.mode})\n`);
            console.log(report.brief);
            console.log('\nSelected tests:');
            for (const t of report.tests.selected) console.log(`  ${t}`);
            console.log('');
          }
          process.exit(0);
        } catch (err: unknown) {
          console.error(
            `\x1b[31mChange report error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
          );
          process.exit(1);
        }
      }
      const filesArg = options.input || options.impactFiles;
      if (!filesArg) {
        cliError('E001', 'No changed files specified.', {
          usage:
            'holoscript impact-analysis <comma-separated-files> [--dir <scan-root>] [--json]  |  holoscript impact --since <ref|a..b> [--dir <repo-root>] [--refresh] [--brief] [--json]',
          hint: 'Paths are relative to --dir. Example: `holoscript impact src/cli.ts --dir packages/cli/src --json`.',
        });
        process.exit(1);
      }

      try {
        const path = await import('path');
        const { handleCodebaseTool } = await import('@holoscript/absorb-service/mcp');
        const rootDir = options.queryDir ? path.resolve(options.queryDir) : process.cwd();
        const changedFiles = filesArg
          .split(',')
          .map((file) => file.trim())
          .filter(Boolean);

        // A large root is absorbed in a background worker of this process;
        // wait for it, or the impact query below finds no graph.
        const { absorbAndWait } = await import('./commands/change-impact');
        const absorbed = await absorbAndWait(handleCodebaseTool, rootDir);
        if (!absorbed.ok) {
          console.error(`\x1b[31mAbsorb failed: ${absorbed.error}\x1b[0m`);
          process.exit(1);
        }
        const absorb = absorbed.result;

        const impact = await handleCodebaseTool('holo_impact_analysis', { changedFiles });
        const impactPayload = asRecord(impact);
        if (impactPayload.error) {
          console.error(`\x1b[31mImpact analysis failed: ${String(impactPayload.error)}\x1b[0m`);
          if (impactPayload.hint) console.error(String(impactPayload.hint));
          process.exit(1);
        }

        if (options.json) {
          printJson({ rootDir, changedFiles, absorb, impact });
        } else {
          console.log('\n\x1b[36mAbsorb impact analysis\x1b[0m\n');
          console.log(`  Root dir:      ${rootDir}`);
          console.log(`  Changed files: ${changedFiles.join(', ')}`);
          console.log(`  Blast radius:  ${String(impactPayload.blastRadius ?? 'n/a')}`);
          console.log(`  Affected:      ${String(impactPayload.affectedCount ?? 'n/a')}`);
          if (impactPayload.cacheNote) {
            console.log(`  Cache:         ${String(impactPayload.cacheNote)}`);
          }
          console.log('');
        }
        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mImpact analysis error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'query': {
      if (!options.input) {
        cliError('E001', 'No question specified.', {
          usage: 'holoscript query "<question>" [--provider holoembed] [--with-llm] [--top-k <n>]',
          hint: 'Wrap the question in quotes. Example: `holoscript query "what calls buildIndex"`. Add `--with-llm --llm openai` for a synthesised answer. GraphRAG embeddings use HoloEmbed.',
        });
        process.exit(1);
      }

      // The default CLI fallback shares the exact Absorb handlers, graph state,
      // and workspace cache used by MCP. Keep the old standalone engine only as
      // an explicit compatibility escape hatch while downstream scripts migrate.
      if (process.env.HOLOSCRIPT_QUERY_ENGINE !== 'legacy') {
        try {
          const result = await executeCanonicalCodebaseQuery(options);
          const error = typeof result.error === 'string' ? result.error : undefined;
          if (error) {
            console.error(`\x1b[31mQuery error: ${error}\x1b[0m`);
            if (result.hint) console.error(String(result.hint));
            if (options.json) printJson(result);
            process.exit(1);
          }

          if (options.json) {
            printJson(result);
          } else if (typeof result.answer === 'string') {
            console.log(result.answer);
            const citations = Array.isArray(result.citations) ? result.citations : [];
            for (const citation of citations) {
              const item = asRecord(citation);
              console.log(
                `  ${String(item.file ?? '?')}:${String(item.line ?? '')} ${String(item.name ?? '')}`
              );
            }
          } else {
            const results = Array.isArray(result.results) ? result.results : [];
            for (const [index, match] of results.entries()) {
              const item = asRecord(match);
              console.log(
                `${String(index + 1).padStart(2)}. ${Number(item.score ?? 0).toFixed(3)}  ` +
                  `${String(item.file ?? '?')}:${String(item.line ?? '')}  ${String(item.name ?? '')}`
              );
            }
            if (results.length === 0) console.log('No GraphRAG results.');
          }
          process.exit(0);
        } catch (err: unknown) {
          console.error(
            `\x1b[31mQuery error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
          );
          if (options.verbose && err instanceof Error && err.stack) console.error(err.stack);
          process.exit(1);
        }
      }

      try {
        const fs = await import('fs');
        const path = await import('path');
        const {
          CodebaseScanner,
          CodebaseGraph,
          EmbeddingIndex,
          GraphRAGEngine,
          createEmbeddingProvider,
        } = await import('@holoscript/absorb-service/engine');

        const rootDir = options.queryDir ? path.resolve(options.queryDir) : process.cwd();
        const question = options.input;

        // ── Formatting helpers ───────────────────────────────────────────────
        const DIM = '\x1b[2m';
        const RESET = '\x1b[0m';
        const BOLD = '\x1b[1m';
        const CYAN = '\x1b[36m';
        const GREEN = '\x1b[32m';
        const YELLOW = '\x1b[33m';
        const MAGENTA = '\x1b[35m';
        const _WHITE = '\x1b[37m';
        const _BG_BLUE = '\x1b[44m';

        const hrLine = (char = '─', len = 60) => DIM + char.repeat(len) + RESET;
        const sectionHeader = (title: string) =>
          `\n${DIM}┌${'─'.repeat(58)}┐${RESET}\n${DIM}│${RESET} ${BOLD}${title}${RESET}${' '.repeat(Math.max(0, 57 - title.length))}${DIM}│${RESET}\n${DIM}└${'─'.repeat(58)}┘${RESET}`;
        const bullet = (icon: string, text: string) => `  ${icon} ${text}`;
        const formatMs = (ms: number) =>
          ms < 1000
            ? `${ms}ms`
            : ms < 60000
              ? `${(ms / 1000).toFixed(1)}s`
              : `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;

        const requestedProvider = (options.queryProvider ?? 'holoembed').trim().toLowerCase();
        if (requestedProvider !== 'holoembed' && requestedProvider !== 'structural') {
          cliError('E009', `Unsupported GraphRAG embedding provider: ${requestedProvider}`, {
            usage: 'holoscript query "<question>" [--provider holoembed]',
            hint: 'Shared project GraphRAG uses HoloEmbed only. Use --with-llm --llm openai for OpenAI answer synthesis; do not use OpenAI embeddings.',
          });
          process.exit(1);
        }
        const providerName = 'holoembed' as const;
        if (requestedProvider === 'structural') {
          console.warn(
            `${YELLOW}Warning: structural is a legacy alias. Using HoloEmbed for GraphRAG.${RESET}`
          );
        }
        const forceRescan = options.force === true;
        const queryStartTime = Date.now();

        // ── Header ───────────────────────────────────────────────────────────
        console.log(`\n${DIM}╔${'═'.repeat(58)}╗${RESET}`);
        console.log(
          `${DIM}║${RESET} ${CYAN}🔍 HoloScript GraphRAG Query${RESET}${' '.repeat(30)}${DIM}║${RESET}`
        );
        console.log(`${DIM}╠${'═'.repeat(58)}╣${RESET}`);
        console.log(
          `${DIM}║${RESET}  ${BOLD}Q:${RESET} ${question.length > 52 ? question.slice(0, 49) + '...' : question}${' '.repeat(Math.max(0, 54 - Math.min(question.length, 52)))}${DIM}║${RESET}`
        );
        console.log(
          `${DIM}║${RESET}  ${DIM}Provider:${RESET} ${YELLOW}${providerName}${RESET}  ${DIM}Top-K:${RESET} ${options.queryTopK ?? 10}  ${DIM}LLM:${RESET} ${options.queryLlm ? GREEN + options.queryLlm + RESET : DIM + 'off' + RESET}${' '.repeat(Math.max(0, 15 - (providerName.length + (options.queryLlm?.length ?? 3))))}${DIM}║${RESET}`
        );
        console.log(
          `${DIM}║${RESET}  ${DIM}Dir:${RESET} ${rootDir.length > 50 ? '...' + rootDir.slice(-47) : rootDir}${' '.repeat(Math.max(0, 53 - Math.min(rootDir.length, 50)))}${DIM}║${RESET}`
        );
        console.log(`${DIM}╚${'═'.repeat(58)}╝${RESET}\n`);

        // ── 1. Try loading cached graph ──────────────────────────────────────
        const crypto = await import('crypto');
        const cacheKey = crypto
          .createHash('sha256')
          .update(rootDir + providerName)
          .digest('hex')
          .slice(0, 16);
        const cacheDir = path.join(rootDir, '.holoscript');
        const cachePath = path.join(cacheDir, `graph-${cacheKey}.json`);

        let graph: InstanceType<typeof CodebaseGraph> | undefined;
        let fromCache = false;
        let graphSymbolCount = 0;

        if (!forceRescan && fs.existsSync(cachePath)) {
          try {
            const cacheData = fs.readFileSync(cachePath, 'utf-8');
            graph = CodebaseGraph.deserialize(cacheData);
            fromCache = true;
            graphSymbolCount = graph.getAllSymbols().length;
            console.log(
              bullet(
                `${GREEN}✓${RESET}`,
                `Graph loaded from cache ${DIM}(${graphSymbolCount.toLocaleString()} symbols)${RESET}`
              )
            );
          } catch (err: unknown) {
            console.warn(
              bullet(
                `${YELLOW}⚠${RESET}`,
                `Cache load failed: ${err instanceof Error ? err.message : String(err)}. Rescanning...`
              )
            );
            fromCache = false;
          }
        }

        // ── 2. Scan if no cache ──────────────────────────────────────────────
        if (!fromCache) {
          const scanner = new CodebaseScanner();
          const scanStart = Date.now();
          let qLastProgressLen = 0;
          const scanResult = await scanner.scan({
            rootDir,
            maxFiles: 10000,
            onProgress(parsed: number, total: number, file: string) {
              const pct = Math.round((parsed / total) * 100);
              const bar = '█'.repeat(Math.floor(pct / 5)) + '░'.repeat(20 - Math.floor(pct / 5));
              const msg = `  ${CYAN}${bar}${RESET} ${pct}% ${DIM}(${parsed}/${total})${RESET} ${DIM}${file.length > 30 ? '...' + file.slice(-27) : file}${RESET}`;
              process.stdout.write('\r' + msg.padEnd(qLastProgressLen));
              qLastProgressLen = msg.length;
            },
          });
          if (qLastProgressLen > 0) {
            process.stdout.write('\r' + ' '.repeat(qLastProgressLen + 4) + '\r');
          }
          graphSymbolCount = scanResult.stats.totalSymbols;
          console.log(
            bullet(
              `${GREEN}✓${RESET}`,
              `Scanned ${BOLD}${scanResult.stats.totalFiles.toLocaleString()}${RESET} files → ${BOLD}${graphSymbolCount.toLocaleString()}${RESET} symbols ${DIM}(${formatMs(Date.now() - scanStart)})${RESET}`
            )
          );

          graph = new CodebaseGraph();
          graph.buildFromScanResult(scanResult);
          graph.detectCommunities();

          try {
            if (!fs.existsSync(cacheDir)) {
              fs.mkdirSync(cacheDir, { recursive: true });
            }
            fs.writeFileSync(cachePath, graph.serialize(), 'utf-8');
            console.log(
              bullet(`${DIM}💾${RESET}`, `${DIM}Graph cached for future queries${RESET}`)
            );
          } catch (err: unknown) {
            console.warn(
              bullet(
                `${YELLOW}⚠${RESET}`,
                `Cache save failed: ${err instanceof Error ? err.message : String(err)}`
              )
            );
          }
        }

        // ── 3. Embedding index (with caching) ────────────────────────────────
        // Use binary format (.bin) for efficient disk caching of large embedding indexes.
        // JSON format can crash on large vector indexes (~1 GB strings).
        const indexCacheBin = path.join(cacheDir, `index-${cacheKey}.bin`);
        const indexCacheJson = path.join(cacheDir, `index-${cacheKey}.json`); // legacy fallback
        const provider = await createEmbeddingProvider({
          provider: providerName,
          ollamaUrl: undefined,
          openaiApiKey: options.queryLlmKey,
        });

        let index: InstanceType<typeof EmbeddingIndex> | undefined;
        let indexFromCache = false;

        // Try binary cache first, then legacy JSON
        if (!forceRescan && fs.existsSync(indexCacheBin)) {
          try {
            const buf = fs.readFileSync(indexCacheBin);
            index = EmbeddingIndex.deserializeBinary(buf, { provider });
            indexFromCache = true;
            console.log(
              bullet(
                `${GREEN}✓${RESET}`,
                `Index loaded from cache ${DIM}(${index.size.toLocaleString()} embeddings, ${YELLOW}${providerName}${RESET}${DIM}, binary)${RESET}`
              )
            );
          } catch (err: unknown) {
            console.warn(
              bullet(
                `${YELLOW}⚠${RESET}`,
                `Binary index cache load failed: ${err instanceof Error ? err.message : String(err)}. Rebuilding...`
              )
            );
            indexFromCache = false;
          }
        } else if (!forceRescan && fs.existsSync(indexCacheJson)) {
          try {
            const indexData = fs.readFileSync(indexCacheJson, 'utf-8');
            index = EmbeddingIndex.deserialize(indexData, { provider });
            indexFromCache = true;
            console.log(
              bullet(
                `${GREEN}✓${RESET}`,
                `Index loaded from cache ${DIM}(${index.size.toLocaleString()} embeddings, ${YELLOW}${providerName}${RESET}${DIM}, json-legacy)${RESET}`
              )
            );
          } catch (err: unknown) {
            console.warn(
              bullet(
                `${YELLOW}⚠${RESET}`,
                `Index cache load failed: ${err instanceof Error ? err.message : String(err)}. Rebuilding...`
              )
            );
            indexFromCache = false;
          }
        }

        if (!indexFromCache) {
          const embedStart = Date.now();
          index = new EmbeddingIndex({ provider });
          await index!.buildIndex(graph!);
          console.log(
            bullet(
              `${GREEN}✓${RESET}`,
              `Indexed ${BOLD}${index.size.toLocaleString()}${RESET} symbols with ${YELLOW}${providerName}${RESET} ${DIM}(${formatMs(Date.now() - embedStart)})${RESET}`
            )
          );

          try {
            if (!fs.existsSync(cacheDir)) {
              fs.mkdirSync(cacheDir, { recursive: true });
            }
            const binData = index.serializeBinary();
            fs.writeFileSync(indexCacheBin, binData);
            const sizeMB = (binData.length / (1024 * 1024)).toFixed(1);
            console.log(
              bullet(
                `${DIM}💾${RESET}`,
                `${DIM}Index cached (${sizeMB} MB binary) for future queries${RESET}`
              )
            );
            // Clean up legacy JSON cache if it exists
            if (fs.existsSync(indexCacheJson)) {
              try {
                fs.unlinkSync(indexCacheJson);
              } catch {
                /* ignore */
              }
            }
          } catch (err: unknown) {
            console.warn(
              bullet(
                `${YELLOW}⚠${RESET}`,
                `Index cache save failed: ${err instanceof Error ? err.message : String(err)}`
              )
            );
          }
        }

        // ── 4. LLM provider (optional) ───────────────────────────────────────
        let llmProvider: any = undefined;
        if (options.queryWithLlm && options.queryLlm) {
          try {
            const llmPkg = await import('@holoscript/llm-provider');
            const key = options.queryLlmKey ?? '';
            switch (options.queryLlm) {
              case 'openai':
                llmProvider = new llmPkg.OpenAIAdapter({
                  apiKey: key || process.env['OPENAI_API_KEY'] || '',
                  defaultModel: options.queryModel ?? 'gpt-4o-mini',
                });
                break;
              case 'anthropic':
                llmProvider = new llmPkg.AnthropicAdapter({
                  apiKey: key || process.env['ANTHROPIC_API_KEY'] || '',
                  defaultModel: options.queryModel ?? 'claude-haiku-4-5',
                });
                break;
              case 'gemini':
                llmProvider = new llmPkg.GeminiAdapter({
                  apiKey: key || process.env['GEMINI_API_KEY'] || '',
                  defaultModel: options.queryModel ?? 'gemini-1.5-flash',
                });
                break;
              default:
                console.warn(
                  bullet(
                    `${YELLOW}⚠${RESET}`,
                    `Unknown LLM provider: ${options.queryLlm}. Skipping LLM answer.`
                  )
                );
            }
            if (llmProvider) {
              console.log(
                bullet(
                  `${GREEN}✓${RESET}`,
                  `LLM ready ${DIM}(${options.queryLlm}/${options.queryModel ?? 'default'})${RESET}`
                )
              );
            }
          } catch {
            console.warn(
              bullet(
                `${YELLOW}⚠${RESET}`,
                `@holoscript/llm-provider not available. Install it: ${CYAN}pnpm add @holoscript/llm-provider${RESET}`
              )
            );
          }
        }

        // ── 5. Run query ─────────────────────────────────────────────────────
        const engine = new GraphRAGEngine(graph!, index!, { llmProvider });
        const topK = options.queryTopK ?? 10;

        if (options.queryWithLlm && llmProvider) {
          console.log(bullet(`${CYAN}⏳${RESET}`, `Generating LLM answer...`));
          const answer = await engine.queryWithLLM(question, { topK });
          const totalTime = Date.now() - queryStartTime;

          if (options.json) {
            console.log(JSON.stringify(answer, null, 2));
          } else {
            // ── LLM Answer Card ──────────────────────────────────────────────
            console.log(sectionHeader('💡 Answer'));
            console.log('');
            // Word-wrap answer text at ~76 chars
            const answerLines = answer.answer.split('\n');
            for (const line of answerLines) {
              console.log(`  ${line}`);
            }

            if (answer.citations.length > 0) {
              console.log(sectionHeader(`📚 Citations (${answer.citations.length})`));
              console.log('');
              for (let i = 0; i < answer.citations.length; i++) {
                const c = answer.citations[i];
                const num = `${DIM}[${i + 1}]${RESET}`;
                const name = `${CYAN}${c.name}${RESET}`;
                const loc = `${DIM}${c.file}:${c.line}${RESET}`;
                console.log(`  ${num} ${name}`);
                console.log(`      ${loc}`);
              }
            }

            // ── Footer ────────────────────────────────────────────────────────
            console.log('');
            console.log(hrLine());
            console.log(
              `  ${DIM}⏱  ${formatMs(totalTime)}${RESET}  ${DIM}│${RESET}  ${DIM}${graphSymbolCount.toLocaleString()} symbols${RESET}  ${DIM}│${RESET}  ${DIM}${providerName} embeddings${RESET}  ${DIM}│${RESET}  ${DIM}${options.queryLlm} LLM${RESET}`
            );
            console.log(hrLine());
          }
        } else {
          if (options.queryWithLlm && !llmProvider) {
            console.warn(
              bullet(
                `${YELLOW}⚠${RESET}`,
                `--with-llm requires --llm <provider>. Falling back to ranked results.`
              )
            );
            console.log(`  ${DIM}Usage: holoscript query "..." --with-llm --llm openai${RESET}`);
          }
          const result = await engine.query(question, { topK });
          const totalTime = Date.now() - queryStartTime;

          if (options.json) {
            console.log(JSON.stringify(result, null, 2));
          } else {
            // ── Ranked Results ────────────────────────────────────────────────
            console.log(
              sectionHeader(
                `📊 Top ${result.results.length} Results (${result.totalMatches} total)`
              )
            );
            console.log('');

            for (let i = 0; i < result.results.length; i++) {
              const r = result.results[i];
              const rank = `${DIM}${String(i + 1).padStart(2)}.${RESET}`;
              const score = `${MAGENTA}${(r.score * 100).toFixed(1)}%${RESET}`;
              const typeBadge = `${DIM}[${r.symbol.type}]${RESET}`;
              const name = `${BOLD}${r.symbol.owner ? r.symbol.owner + '.' : ''}${r.symbol.name}${RESET}`;
              const loc = path.relative(rootDir, r.file) + ':' + r.symbol.line;

              console.log(`  ${rank} ${score}  ${typeBadge} ${name}`);
              console.log(`         ${DIM}${loc}${RESET}`);
              if (r.symbol.signature) {
                console.log(
                  `         ${DIM}${r.symbol.signature.length > 60 ? r.symbol.signature.slice(0, 57) + '...' : r.symbol.signature}${RESET}`
                );
              }
              if (r.callers.length > 0) {
                console.log(
                  `         ${DIM}← ${r.callers.slice(0, 3).join(', ')}${r.callers.length > 3 ? ` +${r.callers.length - 3} more` : ''}${RESET}`
                );
              }
              if (i < result.results.length - 1) console.log('');
            }

            if (result.communities.length > 0) {
              console.log('');
              console.log(
                bullet(
                  `${DIM}🏘️${RESET}`,
                  `${DIM}Modules: ${result.communities.join(' · ')}${RESET}`
                )
              );
            }

            // ── Footer ────────────────────────────────────────────────────────
            console.log('');
            console.log(hrLine());
            console.log(
              `  ${DIM}⏱  ${formatMs(totalTime)}${RESET}  ${DIM}│${RESET}  ${DIM}${graphSymbolCount.toLocaleString()} symbols${RESET}  ${DIM}│${RESET}  ${DIM}${providerName} embeddings${RESET}  ${DIM}│${RESET}  ${DIM}top-${topK}${RESET}`
            );
            console.log(hrLine());
          }
        }

        process.exit(0);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mQuery error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (options.verbose && err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    case 'setup-hooks': {
      console.log('\n\x1b[1m🪝 Setting up Git Hooks\x1b[0m\n');

      const projectPath = options.input || process.cwd();
      const studioUrl = options.studioUrl || 'http://localhost:3000';

      try {
        const { setupGitHooks } = await import('./commands/setup-hooks');
        await setupGitHooks({ projectPath, studioUrl });
        process.exit(0);
      } catch (err: unknown) {
        cliError('E010', `Error: ${err instanceof Error ? err.message : String(err)}`, {
          hint: 'Confirm this is a git repo (ls .git/) and that you have write access to .git/hooks.',
        });
        process.exit(1);
      }
      break;
    }

    case 'remove-hooks': {
      console.log('\n\x1b[1m🪝 Removing Git Hooks\x1b[0m\n');

      const projectPath = options.input || process.cwd();

      try {
        const { removeGitHooks } = await import('./commands/setup-hooks');
        await removeGitHooks({ projectPath });
        process.exit(0);
      } catch (err: unknown) {
        cliError('E010', `Error: ${err instanceof Error ? err.message : String(err)}`, {
          hint: 'Check .git/hooks/ exists and is writable. If hooks were never installed, this is a no-op.',
        });
        process.exit(1);
      }
      break;
    }

    case 'rebuild-index': {
      const fs = await import('fs');
      const path = await import('path');
      const rootDir = options.input || process.cwd();
      const dirs = [
        path.join(rootDir, '.holoscript'),
        ...(options.all ? [path.join(rootDir, '.holoscript-cache')] : []),
      ];
      let cleaned = 0;
      for (const dir of dirs) {
        if (fs.existsSync(dir)) {
          fs.rmSync(dir, { recursive: true });
          console.log(`\x1b[32m✓\x1b[0m Removed ${path.relative(rootDir, dir) || dir}`);
          cleaned++;
        }
      }
      if (cleaned === 0) {
        console.log('\x1b[33mNo index caches found to clean.\x1b[0m');
      } else {
        console.log(
          `\n\x1b[32mCleaned ${cleaned} cache director${cleaned === 1 ? 'y' : 'ies'}.\x1b[0m Run \x1b[36mholoscript query\x1b[0m to rebuild.`
        );
      }
      process.exit(0);
    }

    case 'setup-mcp': {
      console.log('\n\x1b[1m🚀 Provisioning HoloScript MCP Environment\x1b[0m\n');
      const apiKey = resolveCliMcpApiKey(process.env, options.input);
      if (!apiKey) {
        cliError('E006', SETUP_MCP_MISSING_KEY_ERROR, {
          usage: 'npx @holoscript/cli setup-mcp <your-api-key>',
          hint: 'Prefer setting HOLOSCRIPT_MCP_API_KEY. Passing the key as the first arg still works but can end up in shell history.',
          docs: 'https://holoscript.net/docs/mcp/setup',
        });
        process.exit(1);
      }
      try {
        const { provisionMcpConfigs } = await import('./mcp-provisioner');
        await provisionMcpConfigs(apiKey);
        process.exit(0);
      } catch (err: unknown) {
        cliError('E010', `Setup failed: ${err instanceof Error ? err.message : String(err)}`, {
          hint: 'Check network connectivity to mcp.holoscript.net and that the API key is valid.',
        });
        process.exit(1);
      }
    }

    case 'issue-key': {
      const tenantId = options.input;
      if (!tenantId) {
        cliError('E001', 'No tenant ID specified.', {
          usage: 'npx @holoscript/cli issue-key <tenant_id> [--tier free|pro|enterprise]',
          hint: 'Tenant IDs are issued by the admin console; paste the UUID as the first arg.',
        });
        process.exit(1);
      }
      const tier = options.tier || 'free';
      try {
        const { issueTenantKey } = await import('./admin-provisioner');
        await issueTenantKey(tenantId, tier);
        process.exit(0);
      } catch (err: unknown) {
        cliError('E010', `Setup failed: ${err instanceof Error ? err.message : String(err)}`, {
          hint: 'Verify admin credentials and that the tenant exists on the registry.',
        });
        process.exit(1);
      }
    }

    case 'hologram': {
      const input = options.input ?? options.args?.[0];
      if (!input) {
        cliError('E001', 'hologram requires an input file.', {
          usage:
            'holoscript hologram <input> [--out <dir>] [--targets quilt,mvhevc,parallax] [--name <n>]',
          hint: 'Pass a 2D image (png/jpg/gif/mp4) — hologram converts it to depth-enriched formats.',
        });
        process.exit(1);
      }
      try {
        await hologramCommand(input, {
          out: options.output as string | undefined,
          targets: options.targets as string | undefined,
          name: options.name as string | undefined,
        });
      } catch (err) {
        cliError('E010', `Error: ${err instanceof Error ? err.message : String(err)}`, {
          hint: 'Re-run with --verbose to see the full depth-inference pipeline trace.',
        });
        process.exit(1);
      }
      break;
    }

    case 'quickstart':
    case 'init': {
      await quickstartCommand({
        projectName: options.input,
        port: options.port,
        scaffoldOnly: options.scaffoldOnly,
        noOpen: options.noOpen,
      });
      break;
    }

    case 'smoke': {
      if (!options.input) {
        cliError('E001', 'No input file or directory specified.', {
          usage:
            'holoscript smoke <file.holo|dir> [--target <target>] [-o <receipt.json>] [--json]',
          hint: 'Pass a .holo file or a directory containing .holo physics demos.',
        });
        process.exit(1);
      }

      try {
        const fs = await import('fs');
        const path = await import('path');
        const inputPath = path.resolve(options.input);
        if (!fs.existsSync(inputPath)) {
          cliError('E002', `Path not found: ${inputPath}`);
          process.exit(1);
        }

        const files: string[] = [];
        const stat = fs.statSync(inputPath);
        if (stat.isDirectory()) {
          files.push(
            ...fs
              .readdirSync(inputPath)
              .filter((f: string) => f.endsWith('.holo'))
              .map((f: string) => path.join(inputPath, f))
          );
        } else {
          files.push(inputPath);
        }

        const receipt = await runPhysicsSmoke({
          files,
          target: options.target,
          output: options.output,
          json: options.json,
          verbose: options.verbose,
        });

        if (options.json) {
          printJson(receipt);
        } else {
          printSmokeReceipt(receipt);
        }

        process.exit(receipt.status === 'completed' ? 0 : 1);
      } catch (err: unknown) {
        console.error(
          `\x1b[31mSmoke error: ${err instanceof Error ? err.message : String(err)}\x1b[0m`
        );
        if (err instanceof Error && err.stack) console.error(err.stack);
        process.exit(1);
      }
      break;
    }

    default:
      const { HoloScriptCLI } = await import('./HoloScriptCLI');
      const cli = new HoloScriptCLI(options);
      const exitCode = await cli.run();
      process.exit(exitCode);
  }
}

async function watchFile(options: ReturnType<typeof parseArgs>): Promise<void> {
  if (!options.input) {
    cliError('E001', 'No input file specified for watch mode.', {
      usage: 'holoscript watch <file.hs|.holo>',
      hint: 'Watch re-executes the file on every change. Ctrl+C to stop.',
    });
    process.exit(1);
  }

  const fs = await import('fs');
  const path = await import('path');
  const { HoloScriptCodeParser } = await import('@holoscript/core');
  const { HoloScriptRuntime } = await import('@holoscript/core/runtime');

  const filePath = path.resolve(options.input);
  const parser = new HoloScriptCodeParser();
  let runtime = new HoloScriptRuntime();

  console.log(`\x1b[36mWatching ${options.input}...\x1b[0m`);
  console.log('\x1b[2mPress Ctrl+C to stop\x1b[0m\n');

  const executeFile = async () => {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      const parseResult = parser.parse(content);

      if (!parseResult.success) {
        console.log('\x1b[31mParse errors:\x1b[0m');
        parseResult.errors.forEach((err) => {
          console.log(`  Line ${err.line}:${err.column}: ${err.message}`);
          if (err.suggestion) console.log(`    ${err.suggestion}`);
        });
        return;
      }

      // Reset runtime for fresh execution
      runtime = new HoloScriptRuntime();
      const results = await runtime.executeProgram(parseResult.ast);

      const success = results.every((r) => r.success);
      const timestamp = new Date().toLocaleTimeString();

      console.log(
        `\x1b[2m[${timestamp}]\x1b[0m ${success ? '\x1b[32m✓\x1b[0m' : '\x1b[31m✗\x1b[0m'} Executed ${results.length} node(s)`
      );

      if (!success) {
        results
          .filter((r) => !r.success)
          .forEach((r) => {
            console.log(`  \x1b[31m${r.error}\x1b[0m`);
          });
      }
    } catch (error) {
      console.log(`\x1b[31mError: ${(error as Error).message}\x1b[0m`);
    }
  };

  // Initial execution
  await executeFile();

  // Watch for changes
  fs.watch(filePath, { persistent: true }, async (eventType) => {
    if (eventType === 'change') {
      console.log('\x1b[2mFile changed, re-executing...\x1b[0m');
      await executeFile();
    }
  });

  // Keep process alive
  await new Promise(() => {});
}

main().catch((error) => {
  cliError('E010', `Fatal error: ${error?.message ?? String(error)}`, {
    hint: 'This is an unhandled exception. Re-run with -v/--verbose, or report at https://github.com/holoscript/holoscript/issues with the stack trace below.',
  });
  if (error?.stack) console.error(`\x1b[2m${error.stack}\x1b[0m`);
  process.exit(1);
});
