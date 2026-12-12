/**
 * Free local HoloAbsorb. Scan, graph, embed, and query on this machine.
 * Hosted absorb-service (server.ts) is a different program and still requires
 * DATABASE_URL and HOLOSCRIPT_MCP_API_KEY. This file never reads a flag that
 * server.ts honors, and it does not import credits or Stripe.
 */
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Request } from 'express';
import { FileGraphArtifactStore, type GraphArtifactStore, type GraphSymbol } from './self-run-store.js';

interface EmbeddingProvider {
  readonly name: string;
  getEmbeddings(texts: string[]): Promise<number[][]>;
}

interface ScannedGraph {
  buildFromScanResult(result: unknown): void;
  getAllSymbols(): Array<{ name: string; type: string; filePath: string }>;
  serialize(): string;
}

interface ScanResult {
  stats: { errors: unknown };
  files?: unknown[];
}

interface EngineModule {
  CodebaseScanner: new (adapter?: undefined, useWorkers?: boolean) => {
    scan(options: { rootDir: string; includeUntracked?: boolean }): Promise<ScanResult>;
    dispose(): Promise<void>;
  };
  CodebaseGraph: {
    new (): ScannedGraph;
    deserialize(json: string): ScannedGraph;
  };
  EmbeddingIndex: {
    new (options: { provider: EmbeddingProvider; useWorkers?: boolean }): {
      addSymbols(symbols: unknown[], graph?: unknown): Promise<void>;
      readonly size: number;
      serialize(): string;
    };
    deserialize(
      json: string,
      options: { provider: EmbeddingProvider; useWorkers?: boolean }
    ): {
      search(
        query: string,
        topK?: number
      ): Promise<Array<{ symbol: { name: string }; score: number; file: string; type: string }>>;
    };
  };
  createEmbeddingProvider(opts?: {
    provider?: string;
    ollamaUrl?: string;
  }): Promise<EmbeddingProvider>;
}

function engineSpecifier(): string {
  return new URL('../../../packages/absorb-service/src/engine/index.ts', import.meta.url).href;
}

async function loadEngine(): Promise<EngineModule> {
  const specifier = engineSpecifier();
  return (await import(specifier)) as EngineModule;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1']);
const EMBED_PROVIDERS = ['holoembed', 'ollama', 'xenova', 'structural'] as const;
type SelfRunEmbed = (typeof EMBED_PROVIDERS)[number];

const EXACT_BLOCKED = ['DATABASE_URL', 'HOLOSCRIPT_MCP_API_KEY', 'ABSORB_API_KEY'] as const;

export class SelfRunRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SelfRunRefusal';
  }
}

export interface SelfRunOptions {
  embed?: string;
  host?: string;
  port?: number;
  home?: string;
  ollamaUrl?: string;
  /** Directories a scan may read. Empty means the current working directory. */
  roots?: string[];
  env?: NodeJS.ProcessEnv;
}

export interface RunningSelfRun {
  url: string;
  embed: SelfRunEmbed;
  /** Per-run secret. Send as `Authorization: Bearer <token>` on /api routes. */
  token: string;
  close: () => Promise<void>;
}

export function assertSelfRunEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  const present: string[] = [];
  const nodeEnv = (env.NODE_ENV ?? '').trim();
  if (nodeEnv.toLowerCase() === 'production') present.push(`NODE_ENV=${nodeEnv}`);
  for (const key of Object.keys(env)) {
    if (!(env[key] ?? '').trim()) continue;
    if (/^RAILWAY_/.test(key) || /^STRIPE_/.test(key) || (EXACT_BLOCKED as readonly string[]).includes(key)) {
      present.push(key);
    }
  }
  if (present.length === 0) return;
  throw new SelfRunRefusal(
    `HoloAbsorb self-run refuses to start because these hosted settings are present: ${present.join(', ')}. ` +
      'The hosted service keeps credits and auth. Run self-run on a machine without those settings.'
  );
}

export function assertLoopbackHost(host: string): void {
  if (LOOPBACK_HOSTS.has(host)) return;
  throw new SelfRunRefusal(
    `Refusing to bind ${host}. Self-run listens on 127.0.0.1 or ::1 only.`
  );
}

function parseEmbed(value: string | undefined): SelfRunEmbed {
  const name = (value ?? 'holoembed').trim().toLowerCase();
  if ((EMBED_PROVIDERS as readonly string[]).includes(name)) return name as SelfRunEmbed;
  throw new SelfRunRefusal(
    `Unknown --embed ${value}. Choose holoembed, ollama, xenova, or structural. ` +
      'The offline default is --embed holoembed.'
  );
}

async function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(label)), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function loadProvider(
  engine: EngineModule,
  embed: SelfRunEmbed,
  ollamaUrl: string
): Promise<EmbeddingProvider> {
  if (embed === 'ollama') {
    try {
      const provider = await engine.createEmbeddingProvider({ provider: 'ollama', ollamaUrl });
      await withTimeout(
        provider.getEmbeddings(['ping']),
        4_000,
        `Ollama is unreachable at ${ollamaUrl}`
      );
      return provider;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new SelfRunRefusal(
        `Ollama is unreachable at ${ollamaUrl}. ${detail} Rerun with --embed holoembed for offline embeddings.`
      );
    }
  }
  if (embed === 'xenova') {
    try {
      const provider = await engine.createEmbeddingProvider({ provider: 'xenova' });
      await provider.getEmbeddings(['ping']);
      return provider;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new SelfRunRefusal(
        `Xenova failed to load. ${detail} Rerun with --embed holoembed for offline embeddings.`
      );
    }
  }
  const provider = await engine.createEmbeddingProvider({ provider: embed });
  await provider.getEmbeddings(['ping']);
  return provider;
}

const LOOPBACK_NAMES = ['127.0.0.1', 'localhost', '[::1]', '::1'];

/** Host must be loopback, with or without the port this process bound. */
export function hostAllowed(header: string | undefined, port: number): boolean {
  if (!header) return false;
  const value = header.trim().toLowerCase();
  if (LOOPBACK_NAMES.includes(value)) return true;
  return LOOPBACK_NAMES.some((name) => value === `${name}:${port}`);
}

/** A missing Origin is allowed (CLI). A present Origin must be loopback on this port. */
export function originAllowed(origin: string | undefined, port: number): boolean {
  if (origin === undefined || origin.trim() === '') return true;
  const value = origin.trim().toLowerCase().replace(/\/$/, '');
  return [
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
    `http://[::1]:${port}`,
  ].includes(value);
}

export function bearerOk(header: string | undefined, token: string): boolean {
  if (!header?.startsWith('Bearer ')) return false;
  const presented = Buffer.from(header.slice('Bearer '.length));
  const expected = Buffer.from(token);
  if (presented.length !== expected.length || presented.length === 0) return false;
  return timingSafeEqual(presented, expected);
}

export function resolveScanRoots(roots: readonly string[] | undefined, cwd = process.cwd()): string[] {
  const requested = roots && roots.length > 0 ? roots : [cwd];
  return requested.map((root) => {
    let real: string;
    try {
      real = fs.realpathSync(root);
    } catch {
      throw new SelfRunRefusal(`Scan root does not exist: ${root}`);
    }
    if (!fs.statSync(real).isDirectory()) {
      throw new SelfRunRefusal(`Scan root is not a directory: ${root}`);
    }
    return real;
  });
}

/** Null when the real path sits inside a startup root. Symlinks are resolved first. */
export function scanPathRefusal(requested: string, roots: readonly string[]): string | null {
  let real: string;
  try {
    real = fs.realpathSync(requested);
  } catch {
    return 'path does not exist';
  }
  if (!fs.statSync(real).isDirectory()) return 'path is not a directory';
  const inside = roots.some((root) => {
    const relative = path.relative(root, real);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  });
  return inside ? null : 'path is outside the self-run scan roots';
}

function listenUrl(host: string, port: number): string {
  const shown = host.includes(':') ? `[${host}]` : host;
  return `http://${shown}:${port}`;
}

function readJson(req: Request): Record<string, unknown> {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return {};
  return req.body as Record<string, unknown>;
}

function symbolsOf(graph: ScannedGraph): GraphSymbol[] {
  return graph.getAllSymbols().map((symbol) => ({
    name: symbol.name,
    type: String(symbol.type),
    filePath: symbol.filePath,
  }));
}

export async function startSelfRun(options: SelfRunOptions = {}): Promise<RunningSelfRun> {
  const env = options.env ?? process.env;
  assertSelfRunEnvironment(env);
  const host = options.host ?? '127.0.0.1';
  assertLoopbackHost(host);
  const embed = parseEmbed(options.embed);
  const ollamaUrl = options.ollamaUrl?.trim() || 'http://localhost:11434';
  const scanRoots = resolveScanRoots(options.roots);
  const engine = await loadEngine();
  const provider = await loadProvider(engine, embed, ollamaUrl);
  const home = path.resolve(options.home ?? path.join(process.cwd(), '.holoabsorb'));
  const store: GraphArtifactStore = new FileGraphArtifactStore(home);
  const token = randomBytes(32).toString('hex');
  const app = express();
  const bound = { port: options.port ?? 8787 };
  app.use((req, res, next) => {
    if (!hostAllowed(req.headers.host, bound.port)) {
      res.status(403).json({ error: 'host_not_allowed' });
      return;
    }
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    if (!originAllowed(origin, bound.port)) {
      res.status(403).json({ error: 'origin_not_allowed' });
      return;
    }
    // /health is exempt from the token so a local probe can see the process is up.
    // It still has to present a loopback Host. Every other route needs the token.
    if (req.path !== '/health' && !bearerOk(req.headers.authorization, token)) {
      res.status(401).json({
        error: 'token_required',
        message: 'Send Authorization: Bearer <token>. The token is printed at startup. /health does not require it.',
      });
      return;
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'holoabsorb-self-run',
      database: 'not used',
      embed,
    });
  });

  app.post('/api/absorb/scan', async (req, res) => {
    try {
      const body = readJson(req);
      const rawPath = body.path;
      if (typeof rawPath !== 'string' || rawPath.trim() === '') {
        res.status(400).json({ error: 'path is required' });
        return;
      }
      const refusal = scanPathRefusal(rawPath, scanRoots);
      if (refusal) {
        res.status(403).json({ error: 'scan_root_refused', message: refusal });
        return;
      }
      const rootDir = fs.realpathSync(rawPath);
      const scanner = new engine.CodebaseScanner(undefined, false);
      let scanResult;
      try {
        scanResult = await scanner.scan({ rootDir, includeUntracked: true });
      } finally {
        await scanner.dispose();
      }
      const graph = new engine.CodebaseGraph();
      graph.buildFromScanResult(scanResult);
      const id = randomUUID();
      const symbols = symbolsOf(graph);
      await store.putGraph({
        id,
        path: rootDir,
        stats: scanResult.stats,
        symbols,
        graphJson: graph.serialize(),
        createdAt: new Date().toISOString(),
      });
      res.json({
        graphId: id,
        stats: scanResult.stats,
        symbols,
        fileCount: scanResult.files?.length ?? 0,
        errors: scanResult.stats.errors,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: 'Scan failed', message });
    }
  });

  app.get('/api/absorb/graphs', async (_req, res) => {
    res.json({ graphs: await store.listGraphs() });
  });

  app.get('/api/absorb/graphs/:id', async (req, res) => {
    const record = await store.getGraph(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Graph not found', graphId: req.params.id });
      return;
    }
    res.json({
      id: record.id,
      path: record.path,
      stats: record.stats,
      symbols: record.symbols,
      createdAt: record.createdAt,
    });
  });

  app.post('/api/absorb/embed', async (req, res) => {
    try {
      const graphId = readJson(req).graphId;
      if (typeof graphId !== 'string') {
        res.status(400).json({ error: 'graphId is required' });
        return;
      }
      const record = await store.getGraph(graphId);
      if (!record) {
        res.status(404).json({ error: 'Graph not found', graphId });
        return;
      }
      const graph = engine.CodebaseGraph.deserialize(record.graphJson);
      const index = new engine.EmbeddingIndex({ provider, useWorkers: false });
      await index.addSymbols(graph.getAllSymbols(), graph);
      await store.putEmbedding({
        graphId,
        provider: provider.name,
        vectors: index.size,
        indexJson: index.serialize(),
      });
      res.json({ graphId, provider: provider.name, vectors: index.size });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: 'Embed failed', message });
    }
  });

  app.post('/api/absorb/query', async (req, res) => {
    try {
      const body = readJson(req);
      const graphId = body.graphId;
      const query = body.query;
      const maxResults = typeof body.maxResults === 'number' ? body.maxResults : 10;
      if (typeof graphId !== 'string' || typeof query !== 'string' || query.trim() === '') {
        res.status(400).json({ error: 'graphId and query are required' });
        return;
      }
      const saved = await store.getEmbedding(graphId);
      if (!saved) {
        res.status(404).json({ error: 'Embedding not found. Embed this graph first.', graphId });
        return;
      }
      if (saved.provider !== provider.name) {
        res.status(409).json({
          error: 'Embedding provider does not match this self-run process',
          saved: saved.provider,
          active: provider.name,
        });
        return;
      }
      const index = engine.EmbeddingIndex.deserialize(saved.indexJson, { provider, useWorkers: false });
      const results = await index.search(query, maxResults);
      res.json({
        query,
        graphId,
        provider: provider.name,
        results: results.map((result) => ({
          name: result.symbol.name,
          type: result.type,
          file: result.file,
          score: result.score,
        })),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      res.status(500).json({ error: 'Query failed', message });
    }
  });

  const port = options.port ?? 8787;
  const server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const address = server.address();
  const boundPort = address && typeof address === 'object' ? address.port : port;
  const url = listenUrl(host, boundPort);
  bound.port = boundPort;
  return {
    url,
    embed,
    token,
    close: () => closeServer(server),
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

export function parseSelfRunArgv(argv: string[]): SelfRunOptions {
  const options: SelfRunOptions = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--embed' && next) {
      options.embed = next;
      i++;
    } else if (arg === '--host' && next) {
      options.host = next;
      i++;
    } else if (arg === '--port' && next) {
      options.port = Number(next);
      i++;
    } else if (arg === '--home' && next) {
      options.home = next;
      i++;
    } else if (arg === '--ollama-url' && next) {
      options.ollamaUrl = next;
      i++;
    } else if (arg === '--root' && next) {
      (options.roots ??= []).push(next);
      i++;
    }
  }
  if (options.port !== undefined && !Number.isInteger(options.port)) {
    throw new SelfRunRefusal(`--port must be an integer, received ${String(options.port)}`);
  }
  return options;
}

async function main(): Promise<void> {
  const options = parseSelfRunArgv(process.argv.slice(2));
  const running = await startSelfRun(options);
  console.log(`[holoabsorb] self-run listening on ${running.url} (embed ${running.embed})`);
  console.log(
    '[holoabsorb] Send Authorization: Bearer <token> on /api routes. /health does not require the token. Host must be 127.0.0.1, ::1, or localhost on this port.'
  );
  console.log(`SELF_RUN_TOKEN=${running.token}`);
  console.log(`SELF_RUN_URL=${running.url}`);
}

function isDirectRun(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(entry) === fileURLToPath(import.meta.url);
}

if (isDirectRun()) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(message);
    process.exit(1);
  });
}
