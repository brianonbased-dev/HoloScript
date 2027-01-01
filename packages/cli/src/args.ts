/**
 * CLI argument parsing
 */

const CLI_VERSION_FALLBACK = '7.0.0';

export function getCliVersionString(): string {
  if (process.env.npm_package_name === '@holoscript/cli' && process.env.npm_package_version) {
    return process.env.npm_package_version;
  }

  try {
    if (typeof require === 'function') {
      const manifest = require('../package.json') as { version?: string };
      return manifest.version ?? process.env.npm_package_version ?? CLI_VERSION_FALLBACK;
    }
  } catch {
    // Fall back to the package version baked into this CLI source.
  }

  return process.env.npm_package_version ?? CLI_VERSION_FALLBACK;
}

export type RuntimeProfileName = 'headless' | 'minimal' | 'standard' | 'vr';

export type EdgePlatform = 'linux-arm64' | 'linux-x64' | 'windows-x64' | 'wasm';

export type ExportFormat = 'gltf' | 'glb' | 'usdz' | 'babylon' | 'unity' | 'unreal';

export type ImportSource = 'unity' | 'godot' | 'gltf';

export interface CLIOptions {
  command:
    | 'parse'
    | 'validate'
    | 'run'
    | 'test'
    | 'ast'
    | 'repl'
    | 'watch'
    | 'node'
    | 'compile'
    | 'fmt'
    | 'build'
    | 'add'
    | 'remove'
    | 'list'
    | 'traits'
    | 'suggest'
    | 'generate'
    | 'templates'
    | 'pack'
    | 'unpack'
    | 'inspect'
    | 'diff'
    | 'wot-export'
    | 'headless'
    | 'package'
    | 'deploy'
    | 'monitor'
    | 'publish'
    | 'login'
    | 'logout'
    | 'whoami'
    | 'access'
    | 'org'
    | 'token'
    | 'export'
    | 'import'
    | 'visualize'
    | 'screenshot'
    | 'prerender'
    | 'pdf'
    | 'absorb'
    | 'holoabsorb'
    | 'absorb-manifest'
    | 'graph-status'
    | 'impact'
    | 'impact-analysis'
    | 'query'
    | 'world-model'
    | 'self-improve'
    | 'daemon'
    | 'setup-hooks'
    | 'remove-hooks'
    | 'setup-mcp'
    | 'issue-key'
    | 'quickstart'
    | 'twin-earth-status'
    | 'twin-earth-contract'
    | 'init'
    | 'serve'
    | 'rebuild-index'
    | 'hologram'
    | 'smoke'
    | 'help'
    | 'version';
  count?: number;
  all?: boolean;
  args?: string[];
  targets?: string[];
  name?: string;
  /** Scaffold project only (no server) — for quickstart command */
  scaffoldOnly?: boolean;
  /** Skip auto-opening browser — for quickstart command */
  noOpen?: boolean;
  /** First positional command token that did not match a known CLI command */
  unknownCommand?: string;
  input?: string;
  output?: string;
  /** `validate`: JSON file with the .hs render_likeness result (HS1011 consent rules) */
  consentRules?: string;
  /** `run` and `test` on typed .hs: engine steps allowed before a run is stopped */
  maxSteps?: number;
  /** `test`: only checks whose name contains this text */
  filter?: string;
  /** `test`: path to HoloTest, the native engine asked for a second opinion */
  secondEngine?: string;
  /** Check formatter conformance without writing changes */
  check?: boolean;
  /** Write formatter output back to source files */
  write?: boolean;
  /** Formatter config path */
  configPath?: string;
  /** Suppress formatter status output */
  quiet?: boolean;
  verbose: boolean;
  json: boolean;
  maxDepth: number;
  timeout: number;
  showAST: boolean;
  packages: string[];
  dev: boolean;
  /** Number of self-improvement cycles (default: 5) */
  cycles?: number;
  /** Enable JSONL training data capture for self-improve */
  harvest?: boolean;
  /** Auto-commit passing tests during self-improve */
  autoCommit?: boolean;
  /** Continuous daemon mode for self-improve */
  daemonMode?: boolean;
  /** Maximum consecutive failures before aborting self-improve (default: 3) */
  maxFailures?: number;
  /** Focus mode for daemon: typefix, coverage, lint, target-sweep, etc. */
  focus?: string;
  /** Enable provider rotation between cycles */
  providerRotation?: boolean;
  /** LLM provider for daemon: anthropic, openai, xai, ollama */
  daemonProvider?: string;
  /** Model ID for daemon (e.g., claude-sonnet-4-6, grok-3) */
  daemonModel?: string;
  /** Always-on daemon mode (runs until interrupted) */
  alwaysOn?: boolean;
  /** Interval between daemon cycles in seconds (default: 30) */
  cycleIntervalSec?: number;
  description?: string;
  brittneyUrl?: string;
  target?: string;
  projection?: string;
  /** `compile`: the folder where the 3D models a scene names are */
  assets?: string;
  watch: boolean;
  split: boolean;
  /** Runtime profile (headless, minimal, standard, vr) */
  profile?: RuntimeProfileName;
  /** Tick rate for headless runtime (Hz) */
  tickRate?: number;
  /** Duration to run headless runtime (ms), 0 = indefinite */
  duration?: number;
  /** Deterministic `.hs` schedule plan for a headless experiment */
  planPath?: string;
  /** Stateful `.hsplus` action/observation behavior for a headless experiment */
  behaviorPath?: string;
  /** Post-seal observer process toggle for deterministic headless experiments */
  observer?: 'off' | 'on';
  /** Edge deployment platform */
  platform?: EdgePlatform;
  /** Remote host for deploy/monitor */
  host?: string;
  /** SSH username for deploy */
  username?: string;
  /** SSH key path for deploy */
  keyPath?: string;
  /** SSH port for deploy */
  port?: number;
  /** Remote path for deploy */
  remotePath?: string;
  /** Service name for deploy */
  serviceName?: string;
  /** Dashboard mode for monitor */
  dashboard?: boolean;
  /** Refresh interval for monitor (ms) */
  interval?: number;
  /** Dry run mode for publish */
  dryRun?: boolean;
  /** Force publish even with warnings */
  force?: boolean;
  /** Registry URL for publish */
  registry?: string;
  /** Authentication token */
  authToken?: string;
  /** Version tag for publish (e.g., "latest", "beta") */
  tag?: string;
  /** Access level for publish */
  access?: 'public' | 'restricted';
  /** OTP code for 2FA */
  otp?: string;
  /** Subcommand for access/org/token commands */
  subcommand?: string;
  /** Role for org commands */
  role?: 'owner' | 'admin' | 'member';
  /** Permission level for access commands */
  permission?: 'read' | 'write' | 'admin';
  /** Token name */
  tokenName?: string;
  /** Read-only token flag */
  readonly?: boolean;
  /** Scopes for token */
  scopes?: string[];
  /** Expiration in days for token */
  expiresInDays?: number;
  /** Export format for export command */
  exportFormat?: ExportFormat;
  /** Pretty-print output (for gltf export) */
  prettyPrint?: boolean;
  /** Enable Draco compression (for gltf/glb export) */
  dracoCompression?: boolean;
  /** Import source format for import command */
  importSource?: ImportSource;
  /** Scene name override for import */
  sceneName?: string;
  /** Scene id for world-model replay commands */
  sceneId?: string;
  /** Deterministic seed for replayable commands */
  seed?: string;
  /** Expected trajectory id for deterministic replay validation */
  trajectoryId?: string;
  /** Path to adversarial trajectory report JSON for trajectory-replay */
  reportPath?: string;
  /** Count of trajectories for trajectory-generate command */
  trajectoryCount?: string;
  /** Board task id to bind into trajectory-generate report */
  taskId?: string;
  /** Screenshot/render width */
  width?: number;
  /** Screenshot/render height */
  height?: number;
  /** Screenshot format (png, jpeg, webp) */
  imageFormat?: 'png' | 'jpeg' | 'webp';
  /** Image quality (0-100) for jpeg/webp */
  quality?: number;
  /** Device scale factor for retina screenshots */
  scale?: number;
  /** Wait time for scene to stabilize (ms) */
  waitFor?: number;
  /** PDF page format */
  pageFormat?: 'A4' | 'Letter' | 'Legal' | 'Tabloid' | 'A3' | 'A5';
  /** PDF landscape mode */
  landscape?: boolean;
  /** Emit agent-optimized absorb output instead of 3D spatial .holo */
  forAgent?: boolean;
  /** Absorb detail depth: shallow=manifest+index only, medium=+public API, deep=full (default) */
  absorbDepth?: 'shallow' | 'medium' | 'deep';
  /** Git ref for scoped change impact in agent mode (e.g. "HEAD~1", "main") */
  absorbSince?: string;
  /** Maximum files to scan for bounded local absorb runs */
  absorbMaxFiles?: number;
  /** Local self-run embedding provider: holoembed (default), ollama, xenova, structural */
  selfRunEmbed?: string;
  /** Directory for self-run graph and embedding files */
  selfRunHome?: string;
  /** Ollama base URL for `absorb self-run --embed ollama` */
  ollamaUrl?: string;
  /** Comma-separated files for quick blast-radius query (relative to scan dir) */
  impactFiles?: string;
  /** impact --since: absorb (force:false) before reading the graph */
  impactRefresh?: boolean;
  /** impact --since: print only the plain-text reviewer brief */
  impactBrief?: boolean;
  // ── query command ────────────────────────────────────────────────────────
  /** Embedding provider for holoscript query (default: 'holoembed') */
  queryProvider?: 'holoembed' | 'structural';
  /** LLM provider name for queryWithLLM (e.g. 'openai', 'anthropic', 'gemini') */
  queryLlm?: string;
  /** Model name for the query LLM (e.g. 'gpt-4o-mini') */
  queryModel?: string;
  /** API key for query LLM (falls back to OPENAI_API_KEY / ANTHROPIC_API_KEY env vars) */
  queryLlmKey?: string;
  /** Number of top-K results to return from GraphRAG (default: 10) */
  queryTopK?: number;
  /** Use LLM to synthesise a natural language answer (default: false = ranked list only) */
  queryWithLlm?: boolean;
  /** Directory to scan for the query command (default: process.cwd()) */
  queryDir?: string;
  /** Studio URL for setup-hooks command (default: http://localhost:3000) */
  studioUrl?: string;
  /** Graph layout algorithm for visualize command */
  layout?: 'force' | 'layered';
  /** Tenant tier for issue-key command */
  tier?: 'free' | 'pro' | 'enterprise';
  /** Compile output format (e.g. react, html) */
  compileFormat?: string;
  /** Public deployment device profile or auto-detection request */
  device?: string;
  /**
   * Environment variable names a pipeline run may read (repeatable --allow-env NAME).
   * No variable is readable without being named, HOLOSCRIPT_MCP_URL included.
   * Board task task_1791176003202_obsc.
   */
  allowEnv?: string[];
}

const DEFAULT_OPTIONS: CLIOptions = {
  command: 'help',
  verbose: false,
  json: false,
  maxDepth: 10,
  timeout: 5000,
  showAST: false,
  packages: [],
  dev: false,
  brittneyUrl: process.env.BRITTNEY_SERVICE_URL,
  watch: false,
  split: false,
  tickRate: 10,
  duration: 0,
};

export function parseArgs(args: string[]): CLIOptions {
  const options: CLIOptions = { ...DEFAULT_OPTIONS };

  let i = 0;
  while (i < args.length) {
    const arg = args[i];

    // Commands
    if (!arg.startsWith('-')) {
      if (options.command === 'node' && !options.subcommand) {
        options.subcommand = arg;
      } else if (arg === 'test' && i === 0) {
        // Only as the first word: `test` is also an ordinary file, folder, or package name.
        options.command = 'test';
      } else if (options.command === 'test' && !options.input) {
        // Any name is a file or folder here, even one that is also a command, such as `build`.
        options.input = arg;
      } else if (
        [
          'parse',
          'validate',
          'run',
          'ast',
          'repl',
          'watch',
          'node',
          'compile',
          'fmt',
          'build',
          'add',
          'remove',
          'list',
          'traits',
          'suggest',
          'generate',
          'templates',
          'pack',
          'unpack',
          'inspect',
          'diff',
          'wot-export',
          'headless',
          'package',
          'deploy',
          'monitor',
          'publish',
          'login',
          'logout',
          'whoami',
          'access',
          'org',
          'token',
          'export',
          'import',
          'visualize',
          'absorb',
          'holoabsorb',
          'absorb-manifest',
          'graph-status',
          'impact',
          'impact-analysis',
          'query',
          'world-model',
          'smoke',
          'self-improve',
          'daemon',
          'screenshot',
          'pdf',
          'prerender',
          'setup-hooks',
          'remove-hooks',
          'setup-mcp',
          'issue-key',
          'quickstart',
          'twin-earth-status',
          'twin-earth-contract',
          'init',
          'serve',
          'rebuild-index',
          'hologram',
          'help',
          'version',
        ].includes(arg)
      ) {
        options.command = arg as CLIOptions['command'];
      } else if (['access', 'org', 'token'].includes(options.command) && !options.subcommand) {
        // Subcommands for access/org/token
        options.subcommand = arg;
      } else if (options.command === 'absorb' && arg === 'self-run' && !options.subcommand) {
        options.subcommand = 'self-run';
      } else if (options.command === 'world-model' && !options.subcommand) {
        // Subcommands for world-model: replay, trajectory-replay, trajectory-generate
        options.subcommand = arg;
      } else if (['add', 'remove'].includes(options.command)) {
        // Collect package names for add/remove commands
        options.packages.push(arg);
      } else if (['suggest', 'generate'].includes(options.command) && !options.description) {
        // Collect description for suggest/generate commands
        options.description = arg;
      } else if (options.command === 'fmt') {
        // Collect every formatter path, preserving the first as input for legacy callers.
        if (!options.args) options.args = [];
        options.args.push(arg);
        if (!options.input) options.input = arg;
      } else if (options.command === 'help' && !options.input) {
        options.unknownCommand = arg;
        options.input = arg;
      } else if (!options.input) {
        options.input = arg;
      }
      i++;
      continue;
    }

    // Flags
    switch (arg) {
      case '-v':
      case '--verbose':
        options.verbose = true;
        break;
      case '-j':
      case '--json':
        options.json = true;
        break;
      case '-c':
      case '--check':
        if (options.command === 'fmt') {
          options.check = true;
        }
        break;
      case '--write':
        if (options.command === 'fmt') {
          options.write = true;
        }
        break;
      case '--config':
        if (options.command === 'fmt') {
          options.configPath = args[++i];
        }
        break;
      case '-q':
      case '--quiet':
        if (options.command === 'fmt') {
          options.quiet = true;
        }
        break;
      case '--consent-rules':
        options.consentRules = args[++i];
        break;
      case '--filter':
        options.filter = args[++i];
        break;
      case '--second-engine':
        options.secondEngine = args[++i];
        break;
      case '--max-steps':
        options.maxSteps = parseInt(args[++i], 10);
        break;
      case '-o':
      case '--output':
        options.output = args[++i];
        break;
      case '--max-depth':
        options.maxDepth = parseInt(args[++i], 10) || 10;
        break;
      case '--timeout':
        options.timeout = parseInt(args[++i], 10) || 5000;
        break;
      case '--show-ast':
        options.showAST = true;
        break;
      case '-D':
      case '--dev':
        options.dev = true;
        break;
      case '-h':
      case '--help':
        options.command = 'help';
        break;
      case '-V':
      case '--version':
        options.command = 'version';
        break;
      case '--brittney-url':
        options.brittneyUrl = args[++i];
        break;
      case '-t':
      case '--target':
        options.target = args[++i];
        break;
      case '--assets':
        options.assets = args[++i];
        break;
      case '--projection':
        options.projection = args[++i];
        break;
      case '-w':
        if (options.command === 'fmt') {
          options.write = true;
        } else {
          options.watch = true;
        }
        break;
      case '--watch':
        options.watch = true;
        break;
      case '--split':
        options.split = true;
        break;
      case '-p':
      case '--profile':
        options.profile = args[++i] as RuntimeProfileName;
        break;
      case '--tick-rate':
        options.tickRate = parseInt(args[++i], 10) || 10;
        break;
      case '--duration':
        options.duration = parseInt(args[++i], 10) || 0;
        break;
      case '--plan':
        options.planPath = args[++i];
        if (!options.planPath || options.planPath.startsWith('-')) {
          throw new Error('--plan requires a .hs path value');
        }
        break;
      case '--behavior':
        options.behaviorPath = args[++i];
        if (!options.behaviorPath || options.behaviorPath.startsWith('-')) {
          throw new Error('--behavior requires a .hsplus path value');
        }
        break;
      case '--observer': {
        const observer = args[++i];
        if (observer !== 'off' && observer !== 'on') {
          throw new Error('--observer expects exactly "off" or "on"');
        }
        options.observer = observer;
        break;
      }
      case '--platform':
        options.platform = args[++i] as EdgePlatform;
        break;
      case '--device':
        options.device = args[++i];
        if (!options.device || options.device.startsWith('-')) {
          throw new Error('--device requires a device profile or "auto"');
        }
        break;
      case '--host':
        options.host = args[++i];
        break;
      case '--allow-env': {
        const name = args[++i];
        if (!name || name.startsWith('-')) {
          throw new Error(
            '--allow-env requires an environment variable name, e.g. --allow-env API_URL'
          );
        }
        (options.allowEnv ??= []).push(name);
        break;
      }
      case '-u':
      case '--username':
        options.username = args[++i];
        break;
      case '-k':
      case '--key':
        options.keyPath = args[++i];
        break;
      case '--port':
        options.port = parseInt(args[++i], 10) || 22;
        break;
      case '--remote-path':
        options.remotePath = args[++i];
        break;
      case '--service-name':
        options.serviceName = args[++i];
        break;
      case '--dashboard':
        options.dashboard = true;
        break;
      case '--interval':
        options.interval = parseInt(args[++i], 10) || 2000;
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '-f':
      case '--force':
        options.force = true;
        break;
      case '--registry':
        options.registry = args[++i];
        break;
      case '--token':
        options.authToken = args[++i];
        break;
      case '--tag':
        options.tag = args[++i];
        break;
      case '--access':
        options.access = args[++i] as 'public' | 'restricted';
        break;
      case '--otp':
        options.otp = args[++i];
        break;
      case '--role':
        options.role = args[++i] as 'owner' | 'admin' | 'member';
        break;
      case '--permission':
        options.permission = args[++i] as 'read' | 'write' | 'admin';
        break;
      case '--name':
        options.tokenName = args[++i];
        break;
      case '--readonly':
        options.readonly = true;
        break;
      case '--scope':
        if (!options.scopes) options.scopes = [];
        options.scopes.push(args[++i]);
        break;
      case '--expires':
        options.expiresInDays = parseInt(args[++i], 10) || 30;
        break;
      case '--from':
        options.importSource = args[++i] as ImportSource;
        break;
      case '--scene-name':
        options.sceneName = args[++i];
        break;
      case '--scene':
        options.sceneId = args[++i];
        break;
      case '--seed':
        options.seed = args[++i];
        break;
      case '--trajectory':
        options.trajectoryId = args[++i];
        break;
      case '--report':
        options.reportPath = args[++i];
        break;
      case '--task':
        options.taskId = args[++i];
        break;
      case '--count':
        if (options.command === 'world-model') {
          options.trajectoryCount = args[++i];
        } else {
          options.count = parseInt(args[++i], 10) || 10;
        }
        break;
      // Screenshot/render options
      case '--width':
        options.width = parseInt(args[++i], 10) || 1920;
        break;
      case '--height':
        options.height = parseInt(args[++i], 10) || 1080;
        break;
      case '--format':
        options.imageFormat = args[++i] as 'png' | 'jpeg' | 'webp';
        break;
      case '--quality':
        options.quality = parseInt(args[++i], 10) || 90;
        break;
      case '--scale':
        options.scale = parseFloat(args[++i]) || 1;
        break;
      case '--wait-for':
        options.waitFor = parseInt(args[++i], 10) || 2000;
        break;
      case '--page-format':
        options.pageFormat = args[++i] as 'A4' | 'Letter' | 'Legal' | 'Tabloid' | 'A3' | 'A5';
        break;
      case '--landscape':
        options.landscape = true;
        break;
      // Self-improve flags
      case '--cycles':
        options.cycles = parseInt(args[++i], 10) || 5;
        break;
      case '--harvest':
        options.harvest = true;
        break;
      case '--commit':
        options.autoCommit = true;
        break;
      case '--daemon':
        options.daemonMode = true;
        break;
      case '--max-failures':
        options.maxFailures = parseInt(args[++i], 10) || 3;
        break;
      case '--focus':
        options.focus = args[++i];
        break;
      case '--provider-rotation':
        options.providerRotation = true;
        break;
      case '--embed': {
        const embed = args[++i];
        if (!embed || embed.startsWith('-')) {
          throw new Error('--embed requires holoembed, ollama, xenova, or structural');
        }
        options.selfRunEmbed = embed;
        break;
      }
      case '--home': {
        const home = args[++i];
        if (!home || home.startsWith('-')) throw new Error('--home requires a directory');
        options.selfRunHome = home;
        break;
      }
      case '--ollama-url': {
        const ollamaUrl = args[++i];
        if (!ollamaUrl || ollamaUrl.startsWith('-')) {
          throw new Error('--ollama-url requires a URL');
        }
        options.ollamaUrl = ollamaUrl;
        break;
      }
      case '--provider': {
        const providerArg = args[++i];
        options.daemonProvider = providerArg;
        options.queryProvider = providerArg as CLIOptions['queryProvider'];
        break;
      }
      case '--model': {
        const modelArg = args[++i];
        options.daemonModel = modelArg;
        options.queryModel = modelArg;
        break;
      }
      case '--always-on':
        options.alwaysOn = true;
        break;
      case '--scaffold-only':
        options.scaffoldOnly = true;
        break;
      case '--no-open':
        options.noOpen = true;
        break;
      case '--cycle-interval-sec':
        options.cycleIntervalSec = parseInt(args[++i], 10) || 30;
        break;
      case '--for-agent':
        options.forAgent = true;
        break;
      case '--depth':
        options.absorbDepth = args[++i] as 'shallow' | 'medium' | 'deep';
        break;
      case '--since':
        options.absorbSince = args[++i];
        break;
      case '--max-files':
        options.absorbMaxFiles = parseInt(args[++i], 10) || undefined;
        break;
      case '--impact':
        options.impactFiles = args[++i];
        break;
      case '--refresh':
        options.impactRefresh = true;
        break;
      case '--brief':
        options.impactBrief = true;
        break;
      // ── query flags ──────────────────────────────────────────────────────
      case '--llm':
        options.queryLlm = args[++i];
        break;
      case '--llm-key':
        options.queryLlmKey = args[++i];
        break;
      case '--top-k':
        options.queryTopK = parseInt(args[++i], 10) || 10;
        break;
      case '--with-llm':
        options.queryWithLlm = true;
        break;
      case '--dir':
        options.queryDir = args[++i];
        break;
      case '--studio-url':
        options.studioUrl = args[++i];
        break;
      case '--layout':
        options.layout = args[++i] as 'force' | 'layered';
        break;
      case '--tier':
        options.tier = args[++i] as 'free' | 'pro' | 'enterprise';
        break;
    }
    i++;
  }

  return options;
}

export function printHelp(): void {
  console.log(`
\x1b[36mHoloScript CLI v${getCliVersionString()}\x1b[0m

Usage: holoscript <command> [options] [input]

\x1b[1mCommands:\x1b[0m
  parse <file>      Parse a HoloScript file and validate syntax
  run <file>        Execute a HoloScript file. A typed .hs file runs its main()
                    Use --max-steps to allow a longer run
  test [path]       Run the checks in .test.hs files and name each result:
                    passed, failed, or could not run. Clean only if all passed
                    Use --filter <text>, --json, or --max-steps
                    Use --second-engine <holotest> to ask the native engine too
  compile <file>    Compile to target platform (threejs, unity, vrchat)
  node plan <file>  Plan a gated public device package from HoloScript source
  node materialize  Compile and materialize a selectable device package source bundle
  node build <file> Build reproducible APK/AAB or OCI/systemd device artifacts
  fmt <paths...>    Format .hs, .hsplus, and .holo source files
                    Use --check to verify or --write to update files
  build <input>     Unified build/pack command (detects file vs dir)
                    Use -w or --watch for continuous build
  ast <file>        Output the AST as JSON
  repl              Start interactive REPL mode
  watch <file>      Watch file and re-execute on changes

  \x1b[33mTraits & Generation:\x1b[0m
  traits [name]     List all VR traits, or explain a specific trait
  suggest <desc>    Suggest appropriate traits for an object
  generate <desc>   Generate HoloScript from natural language
  templates         List available object templates

  \x1b[33mPackage Management:\x1b[0m
  add <pkg...>      Add HoloScript packages to current project
  remove <pkg...>   Remove HoloScript packages from current project
  list              List installed HoloScript packages
  publish           Publish package to HoloScript registry
                    Use --dry-run to preview without publishing

  \x1b[33mAuthentication:\x1b[0m
  login             Log in to HoloScript registry
  logout            Log out from HoloScript registry
  whoami            Display current logged-in user

  \x1b[33mAccess Control:\x1b[0m
  access grant <pkg> <user>     Grant access to a package
  access revoke <pkg> <user>    Revoke access from a package
  access list <pkg>             List access for a package
  org create <name>             Create an organization
  org add-member <org> <user>   Add member to organization
  org remove-member <org> <user> Remove member from organization
  org list-members <org>        List organization members
  token create                  Create authentication token
  token revoke <id>             Revoke authentication token
  token list                    List your tokens

  \x1b[33mDiff & Analysis:\x1b[0m
  diff <a> <b>      Compare two HoloScript files (semantic diff)
                    Use --json for machine-readable output
  smoke <file>      Smoke-test physics demos — validate, detect traits, compile
                    Use --target to set compile target (default: threejs)
                    Use -o for JSON receipt output

  \x1b[33mIoT & Ecosystem:\x1b[0m
  wot-export <file> Generate W3C Thing Description from @wot_thing objects
                    Use --json for JSON output, -o for output file
  headless <file>   Run HoloScript in headless mode (no rendering)
                    Ideal for IoT, edge computing, testing
                    Use --profile to select runtime profile
                    Use --plan <schedule.hs> --behavior <actions.hsplus>
                    for deterministic cross-format execution receipts
                    Use --observer off|on for isolated post-seal equivalence

  \x1b[33mEdge Deployment:\x1b[0m
  package <source>  Package HoloScript for edge deployment
                    Supports linux-arm64, linux-x64, windows-x64, wasm
  deploy <package>  Deploy package to remote device via SSH
                    Includes systemd service setup and OTA updates
  monitor <host>    Monitor deployed HoloScript on remote device
                    Live dashboard with CPU, memory, and metrics

  \x1b[33mHeadless Rendering:\x1b[0m
  screenshot <file> Capture PNG/JPEG/WebP screenshot of scene
                    Uses Puppeteer for headless Chrome rendering
  pdf <file>        Generate PDF document of scene
                    Supports A4, Letter, and other page formats
  prerender <file>  Pre-render HTML for SEO/social sharing
                    Outputs fully rendered HTML with meta tags

  \x1b[33mCodebase Intelligence:\x1b[0m
  holoabsorb       Print the official HoloAbsorb capability, ownership,
                    compatibility, paper-evidence, and workstream manifest
                    Alias: absorb-manifest. Use --json for the full receipt
  absorb <dir>      Scan a codebase and emit a spatial .holo knowledge graph
                    Use --for-agent for agent-optimized manifest output
                    Use --depth shallow|medium|deep to control detail
                    Use --since <ref> for git-scoped change analysis
                    Use --impact <files> for blast-radius queries
  absorb self-run   Free local scan, graph, embed, and query on 127.0.0.1 or ::1
                    Use --embed holoembed (default) | ollama | xenova | structural
                    Ollama and Xenova exit if they cannot load. They do not switch to holoembed.
                    Use --host 127.0.0.1 or ::1, --port, --home, and --ollama-url
                    Repeat --root <dir> to confine scans (default: the current directory)
                    /api routes need Authorization: Bearer <token> printed at startup
                    /health does not need the token
  graph-status      Print the local Absorb graph cache status
  impact <files>    Alias for impact-analysis
  impact-analysis <files>
                    Run Absorb then report blast radius for comma-separated files
                    Use --dir <root> to set scan root (default: cwd)
                    Use --since <ref|a..b> for a HoloCI change report: tests the
                    change can reach, untouched callers of changed exports, and
                    a reviewer brief (--brief). Reads the cached graph only;
                    --refresh absorbs first. No graph = all package tests.
  query <question>  Semantic GraphRAG search over an absorbed codebase
                    Use --provider holoembed (default). structural is a legacy alias; external embedding providers are rejected for project GraphRAG.
                    Use --with-llm to get an LLM-synthesised answer
                    Use --llm openai|anthropic|gemini to select LLM backend
                    Use --model <name> to override default model
                    Use --top-k <n> to control result count (default: 10)
                    Use --json for machine-readable output
  world-model replay
                    Replay the deterministic contact failure-discovery scene
                    Use --scene deterministic-contact-v1 and --seed <integer>
                    Use --trajectory <id> to validate an expected replay handle
                    Use --json for machine-readable replay evidence
  world-model trajectory-replay
                    Replay an adversarial trajectory from a report file with predicate deltas
                    Use --trajectory <id> (required) and --report <path> (required)
                    Use --json for machine-readable output
  world-model trajectory-generate
                    Generate an adversarial trajectory report with replay handles
                    Use --count <n> to set trajectory count (default: 20)
                    Use --seed <string> for deterministic generation
                    Use --task <task-id> to bind a board task id
                    Use -o <path> to write the report to a file
                    Use --json for machine-readable output

  \x1b[33mSelf-Improvement:\x1b[0m
  quickstart [name] Scaffold a working .holo project and open in browser
                    Alias: init. Under 5 minutes, zero prior knowledge assumed
                    Use --port <n> to set the dev server port (default: 3030)
                    Use --scaffold-only to create files without serving
                    Use --no-open to skip auto-opening the browser

  self-improve      Run autonomous self-improvement pipeline
                    Absorbs codebase, finds untested code via GraphRAG,
                    generates tests, validates, and optionally commits
                    Use --cycles N to set iteration count (default: 5)
                    Use --harvest to capture JSONL training data
                    Use --commit to auto-commit passing tests
                    Use --daemon for continuous mode
                    Use --max-failures N to set failure threshold

  help              Show this help message
  version           Show version information

\x1b[1mOptions:\x1b[0m
  -v, --verbose       Enable verbose output
  -j, --json          Output results as JSON
  -o, --output        Write output to file
  --consent-rules     validate: JSON { "<grant>": ["face","voice","body"] }, the .hs
                      render_likeness result. Without it @face_mesh, @voice_print
                      and @body_scan fail with HS1011
  -t, --target        Compile target (node, threejs, unity, vrchat, babylon, wasm, glb, gltf, usdz)
  --assets <dir>      Folder with the 3D models a scene names (compile to glb, gltf or usdz)
  -p, --profile       Runtime profile (headless, minimal, standard, vr)
  --tick-rate <hz>    Tick rate for headless runtime (default: 10)
  --duration <ms>     Duration to run headless (0 = indefinite)
  --max-depth <n>     Max execution depth (default: 10)
  --timeout <ms>      Execution timeout in ms (default: 5000)
  --show-ast          Show AST during REPL execution
  -D, --dev           Install as dev dependency (for add command)
  --brittney-url      Brittney AI service URL (optional, enhances generation)
  -w, --watch         Enable watch mode for continuous execution/build

  \x1b[2m# Formatter Options (fmt)\x1b[0m
  -c, --check         Check formatting and exit nonzero if changes are needed
  --write, -w         Write formatted output back to files when command is fmt
  --config <path>     Use a formatter config file
  -q, --quiet         Suppress formatter status output

  \x1b[2m# Edge Deployment Options\x1b[0m
  --platform <plat>   Target platform (linux-arm64, linux-x64, windows-x64, wasm)
  --host <host>       Remote host IP or hostname
  -u, --username      SSH username (default: holoscript)
  -k, --key <path>    SSH private key path
  --port <port>       SSH port (default: 22)
  --remote-path       Remote installation path (default: /opt/holoscript)
  --service-name      Systemd service name
  --dashboard         Enable real-time dashboard for monitor
  --interval <ms>     Refresh interval for monitor (default: 2000)

  \x1b[2m# Package Publishing Options\x1b[0m
  --dry-run           Preview publish without uploading
  -f, --force         Publish even with warnings
  --registry <url>    Registry URL (default: https://registry.holoscript.net)
  --token <token>     Authentication token
  --tag <tag>         Version tag (default: "latest")
  --access <level>    Access level: public or restricted
  --otp <code>        One-time password for 2FA

  \x1b[2m# Access Control Options\x1b[0m
  --permission <perm> Permission level: read, write, or admin
  --role <role>       Organization role: owner, admin, or member
  --name <name>       Token name
  --readonly          Create read-only token
  --scope <scope>     Token scope (can be repeated)
  --expires <days>    Token expiration in days

  \x1b[2m# Headless Rendering Options\x1b[0m
  --width <px>        Screenshot width (default: 1920)
  --height <px>       Screenshot height (default: 1080)
  --format <fmt>      Image format: png, jpeg, webp (default: png)
  --quality <n>       JPEG/WebP quality 0-100 (default: 90)
  --scale <n>         Device scale factor for retina (default: 1)
  --wait-for <ms>     Wait time for scene to stabilize (default: 2000)
  --page-format       PDF page format: A4, Letter, Legal, etc.
  --landscape         PDF landscape orientation

  \x1b[2m# Self-Improvement Options\x1b[0m
  --cycles <n>        Number of improvement cycles (default: 5)
  --harvest           Enable JSONL training data capture
  --commit            Auto-commit passing tests to git
  --daemon            Continuous improvement mode (runs until converged)
  --max-failures <n>  Max consecutive failures before aborting (default: 3)

  \x1b[2m# Codebase Intelligence Options (absorb / query)\x1b[0m
  --for-agent         Emit agent-optimized manifest instead of spatial .holo
  --depth <level>     Absorb detail: shallow | medium | deep (default: deep)
  --since <ref>       Limit absorb to files changed since git ref/date
  --max-files <n>     Bound absorb scan size for large local workspaces
  --impact <files>    Comma-separated files to compute blast-radius for
  --refresh           impact --since: refresh the graph (incremental absorb) first
  --brief             impact --since: print only the plain-text reviewer brief
  --provider <b>      GraphRAG embedding backend: holoembed (default) | structural alias. External embedding providers are rejected.
  --dir <path>        Directory to scan for query (default: cwd)
  --with-llm          Synthesise a natural-language answer from GraphRAG context
  --llm <adapter>     LLM backend for --with-llm: openai | anthropic | gemini
  --llm-key <key>     API key for the LLM backend (overrides env vars)
  --model <name>      Model name override for LLM backend
  --top-k <n>         Number of GraphRAG results to return (default: 10)

\x1b[1mExamples:\x1b[0m
  holoscript parse world.hs
  holoscript run world.hs --verbose
  holoscript compile world.holo --target threejs
  holoscript compile world.holo --target unity -o output/
  holo fmt src --check
  holo fmt world.hs --write
  holoscript ast world.hs -o ast.json
  holoscript repl
  holoscript watch world.hs
  
  holoscript build world.holo --target threejs
  holoscript build components/glowing_orb/

  \x1b[2m# Traits & Generation\x1b[0m
  holoscript traits                    # List all available traits
  holoscript traits grabbable          # Explain @grabbable trait
  holoscript suggest "glowing orb"     # Suggest traits for object
  holoscript generate "red button"     # Generate HoloScript code
  holoscript templates                 # List object templates

  \x1b[2m# Package Management\x1b[0m
  holoscript add @holoscript/std @holoscript/runtime
  holoscript add @holoscript/linter --dev
  holoscript remove @holoscript/runtime
  holoscript list

  \x1b[2m# Publishing Packages\x1b[0m
  holoscript publish                    # Publish current package
  holoscript publish --dry-run          # Preview without publishing
  holoscript publish --tag beta         # Publish as beta version
  holoscript login                      # Log in to registry
  holoscript whoami                     # Show current user

  \x1b[2m# Access Control\x1b[0m
  holoscript org create mycompany       # Create organization
  holoscript org add-member mycompany user1 --role admin
  holoscript access grant @mycompany/pkg user2 --permission write
  holoscript token create --name "CI Token" --readonly
  holoscript token list                 # List your tokens

  \x1b[2m# Diff & Analysis\x1b[0m
  holoscript diff old.holo new.holo       # Semantic diff
  holoscript diff old.holo new.holo --json # Machine-readable output

  \x1b[2m# IoT & WoT Integration\x1b[0m
  holoscript wot-export scene.holo        # Generate W3C Thing Descriptions
  holoscript wot-export scene.holo -o td/ # Output to directory

  \x1b[2m# Headless Runtime (IoT, Edge, Testing)\x1b[0m
  holoscript headless device.holo              # Run without rendering
  holoscript headless device.holo --tick-rate 60  # 60Hz update rate
  holoscript headless device.holo --duration 5000 # Run for 5 seconds
  holoscript run scene.holo --profile minimal     # Use minimal profile

  \x1b[2m# WebAssembly Compilation\x1b[0m
  holoscript compile scene.holo --target wasm      # Generate WAT + bindings
  holoscript compile scene.holo --target wasm -o output.wat
  holoscript compile scene.holo --target glb -o scene.glb

  \x1b[2m# Edge Deployment\x1b[0m
  holoscript package scene.holo --platform linux-arm64   # Package for Raspberry Pi
  holoscript package . -o dist/edge                      # Package current directory
  holoscript deploy dist/edge --host edge.local          # Deploy via SSH
  holoscript deploy dist/edge --host pi.local -u pi      # Deploy with username
  holoscript monitor edge.local                          # Live monitoring
  holoscript monitor edge.local --dashboard              # Real-time dashboard

  \x1b[2m# Headless Chrome Rendering (Puppeteer)\x1b[0m
  holoscript screenshot scene.holo                       # Capture PNG screenshot
  holoscript screenshot scene.holo -o preview.png        # Custom output path
  holoscript screenshot scene.holo --width 1920 --height 1080
  holoscript screenshot scene.holo --format jpeg --quality 85
  holoscript pdf scene.holo                              # Generate PDF
  holoscript pdf scene.holo --page-format A4 --landscape
  holoscript prerender scene.holo                        # SEO-ready HTML

  \x1b[2m# Self-Improvement\x1b[0m
  holoscript self-improve                     # Run 5 cycles (default)
  holoscript graph-status --json              # Machine-readable graph cache status
  holoscript impact "src/cli.ts" --dir packages/cli/src --json
  holoscript impact-analysis "src/cli.ts" --dir packages/cli/src --json
  holoscript impact --since origin/main --dir . --brief   # HoloCI change report
  holoscript self-improve --cycles 10         # Run 10 improvement cycles
  holoscript self-improve --harvest --commit  # Harvest training data + auto-commit
  holoscript self-improve --daemon            # Continuous mode until convergence
  holoscript self-improve --daemon --verbose  # Continuous with detailed output
  holoscript self-improve --max-failures 5    # Allow more retries

  \x1b[2m# Codebase Intelligence\x1b[0m
  holoscript quickstart                         # Scaffold + serve + open browser
  holoscript quickstart my-scene                # Named project
  holoscript quickstart --scaffold-only         # Files only, no server
  holoscript init                               # Alias for quickstart

  holoscript absorb .                           # Scan current directory
  holoscript absorb packages/core --json        # Emit JSON graph
  holoscript absorb . --for-agent               # Agent-optimized manifest
  holoscript absorb . --depth shallow           # Fast manifest-only scan
  holoscript absorb . --since HEAD~5            # Only files changed in last 5 commits
  holoscript query "what calls buildIndex"                         # HoloEmbed GraphRAG search (default)
  holoscript query "how does the parser work" --dir packages/core  # Scan specific directory
  holoscript query "find auth handlers" --provider holoembed --dir . # Explicit native provider
  holoscript query "explain the compiler pipeline" --with-llm --llm openai
  holoscript query "trace call chain from absorb" --with-llm --llm anthropic
  holoscript query "list error handlers" --top-k 20 --json         # Machine-readable output
  holoscript world-model replay --scene deterministic-contact-v1 --seed 1337 --json
  holoscript world-model replay --scene deterministic-contact-v1 --trajectory fnv1a-... --seed 1337
  holoscript world-model trajectory-replay --trajectory traj_001_abc12345 --report report.json --json
  holoscript world-model trajectory-generate --count 20 --seed my-seed -o report.json

\x1b[1mAliases:\x1b[0m
  holo            Short alias for holoscript
  hs              Short alias for holoscript

\x1b[2mBrittney AI: Set BRITTNEY_SERVICE_URL for enhanced generation.\x1b[0m
`);
}
