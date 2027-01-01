import express from 'express';
import type { Server } from 'node:http';
import { realpathSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import cors from 'cors';
import { writeHealthResponse } from './health.js';
import { hydrateServiceSecrets } from './boot-secrets.js';
import { ensureMoltbookSchema } from './db/ensureMoltbookSchema.js';
import { ensureCreditLedgerIndex } from './db/ensureCreditLedgerIndex.js';
import { getDb, closeDb } from './db/client.js';
import { authMiddleware } from './middleware/auth.js';
import { touchedByMiddleware } from './middleware/touched-by.js';
import { absorbRouter } from './routes/absorb.js';
import { creditsRouter } from './routes/credits.js';
import { creditsWebhookRouter } from './routes/creditsWebhook.js';
import { holodaemonRouter } from './routes/holodaemon.js';
import { pipelineRouter } from './routes/pipeline.js';
import { moltbookRouter } from './routes/moltbook.js';
import { adminRouter } from './routes/admin.js';
import { router as emergentSpacetimeRouter } from './routes/emergent-spacetime.js';
import {
  mountMcpTransports,
  handleMcpDiscovery,
  getActiveSessionCount,
  getRegisteredToolCount,
  assertMcpToolInventoryReady,
} from './mcp-handler.js';

const app = express();
const PORT = process.env.PORT || 3005;
/** Default 8000ms — Railway/private Postgres often exceeds 2.5s on cold start or cross-region latency. */
const HEALTH_DB_TIMEOUT_MS = Math.max(100, Number(process.env.HEALTH_DB_TIMEOUT_MS || 8000));

/** True if PostgreSQL accepts a trivial query within the health timeout (core connectivity). */
async function pingPostgresWithTimeout(db: NonNullable<ReturnType<typeof getDb>>): Promise<boolean> {
  const p = (async () => {
    try {
      const { sql } = await import('drizzle-orm');
      await db.execute(sql`SELECT 1`);
      return true;
    } catch {
      return false;
    }
  })();
  const timeoutProbe = new Promise<boolean>((resolve) => {
    setTimeout(() => resolve(false), HEALTH_DB_TIMEOUT_MS);
  });
  return Promise.race([p, timeoutProbe]);
}

type MoltbookProbeResult =
  | { status: 'ok'; count: number }
  | { status: 'timeout' }
  | { status: 'error'; message: string };

/**
 * Last observed error message from the moltbook probe.
 * Surfaced in /health diagnostics so operators can tell WHY the probe failed
 * (table missing, schema drift, permission, etc.) without tailing Railway logs.
 * Silent-swallow previously made this invisible — observed 2026-04-23: live
 * /health reported `moltbookAgentCountProbe: "error"` with no other signal.
 */
let _lastMoltbookProbeError: string | null = null;
let _loggedMoltbookProbeErrorOnce = false;

async function fetchActiveMoltbookAgentsWithTimeout(
  db: NonNullable<ReturnType<typeof getDb>>,
): Promise<MoltbookProbeResult> {
  const dbProbe = (async (): Promise<MoltbookProbeResult> => {
    try {
      const { moltbookAgents } = await import('./db/schema.js');
      const { eq, sql } = await import('drizzle-orm');
      // Fallback from FILTER aggregate: the parenthesized form
      //   (count(*) filter (where heartbeat_enabled = true))::int
      // works in PostgreSQL 9.4+, but drizzle-orm's tagged-template sql``
      // may not emit the parens correctly in all driver versions.
      // Use a WHERE clause instead — functionally identical for a single-table count.
      const [row] = await db
        .select({ count: sql<number>`cast(count(*) as int)` })
        .from(moltbookAgents)
        .where(eq(moltbookAgents.heartbeatEnabled, true));
      _lastMoltbookProbeError = null;
      return { status: 'ok', count: row?.count ?? 0 };
    } catch (err) {
      // Table missing or query failed — not the same as Postgres being down.
      // Capture the error message so /health diagnostics can surface it.
      // Include cause chain for richer diagnostics (relation "X" does not exist, etc.)
      const message = err instanceof Error
        ? `${err.message}${err.cause ? ` | cause: ${err.cause instanceof Error ? err.cause.message : String(err.cause)}` : ''}`
        : String(err);
      _lastMoltbookProbeError = message;
      if (!_loggedMoltbookProbeErrorOnce) {
        _loggedMoltbookProbeErrorOnce = true;
        // One-time stderr log so Railway captures it; subsequent occurrences
        // update _lastMoltbookProbeError silently to avoid log flooding.
        console.error('[absorb] moltbook probe first-failure:', message);
      }
      return { status: 'error', message };
    }
  })();

  const timeoutProbe = new Promise<MoltbookProbeResult>((resolve) => {
    setTimeout(() => resolve({ status: 'timeout' }), HEALTH_DB_TIMEOUT_MS);
  });

  return Promise.race([dbProbe, timeoutProbe]);
}

// --- Middleware ---
app.use(cors());
app.use(touchedByMiddleware);

// --- Webhooks (must come before express.json to preserve raw Buffer) ---
app.use('/api/credits/webhook', express.raw({ type: 'application/json' }), creditsWebhookRouter);

// --- Standard JSON Middleware ---
app.use(express.json({ limit: '50mb' }));

// --- UI Redirect (absorb.holoscript.net -> Studio Frontend) ---
app.get('/', (req, res) => {
  // If users navigate to the raw absorb-service Railway URL in their browser,
  // we gracefully bounce them back to the HoloScript Studio frontend where the Absorb UI lives.
  res.send(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>HoloScript Absorb Service</title>
        <meta http-equiv="refresh" content="2;url=https://holoscript.net/studio/absorb" />
        <style>
          body { font-family: system-ui, sans-serif; background: #09090b; color: #ededed; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0; }
          a { color: #3b82f6; text-decoration: none; padding: 10px 20px; border: 1px solid #3b82f6; border-radius: 6px; margin-top: 20px; transition: all 0.2s; }
          a:hover { background: #3b82f6; color: white; }
        </style>
      </head>
      <body>
        <h2>📡 Absorb Mesh Service Running</h2>
        <p>This is the headless microservice API.</p>
        <p>Redirecting you to the Studio UI...</p>
        <a href="https://holoscript.net/studio/absorb">Go to Studio Dashboard</a>
      </body>
    </html>
  `);
});

// --- Background Health Sampling ---
let _cachedMoltbookAgentCount: number | null = null;
/** PostgreSQL connectivity (SELECT 1). Kept separate from optional Moltbook table probe. */
let _cachedDatabaseStatus: 'connected' | 'degraded' | 'not configured' = 'not configured';
/** Why moltbookActiveAgents may be null: ok = count present; timeout/error = probe issue, not necessarily DB down. */
let _cachedMoltbookProbeStatus: 'ok' | 'timeout' | 'error' | 'unavailable' = 'unavailable';

async function backgroundHealthProbe() {
  const db = getDb();
  if (!db) {
    _cachedDatabaseStatus = 'not configured';
    _cachedMoltbookAgentCount = null;
    _cachedMoltbookProbeStatus = 'unavailable';
    return;
  }

  try {
    let pgOk = await pingPostgresWithTimeout(db);
    if (!pgOk) {
      await new Promise((r) => setTimeout(r, 600));
      pgOk = await pingPostgresWithTimeout(db);
    }
    _cachedDatabaseStatus = pgOk ? 'connected' : 'degraded';
    if (!pgOk) {
      _cachedMoltbookAgentCount = null;
      _cachedMoltbookProbeStatus = 'unavailable';
      return;
    }

    const molt = await fetchActiveMoltbookAgentsWithTimeout(db);
    _cachedMoltbookProbeStatus = molt.status;
    if (molt.status === 'ok') {
      _cachedMoltbookAgentCount = molt.count;
    } else {
      _cachedMoltbookAgentCount = null;
    }
  } catch {
    _cachedDatabaseStatus = 'degraded';
    _cachedMoltbookAgentCount = null;
    _cachedMoltbookProbeStatus = 'error';
  }
}

function startBackgroundHealthProbes() {
  // Probe every 15 seconds, don't keep process alive just for this
  setInterval(backgroundHealthProbe, 15000).unref();
  // Initial async refresh after the listener starts
  setTimeout(backgroundHealthProbe, 0).unref();
}

// --- Public endpoints (no auth) ---
app.get('/health', (req, res) => {
  writeHealthResponse(req, res, {
    database: _cachedDatabaseStatus,
    // Secondary probe: COUNT on moltbook table (slow/missing table ≠ Postgres down).
    moltbookAgentCountProbe: _cachedMoltbookProbeStatus,
    mcpSessions: getActiveSessionCount(),
    mcpTools: getRegisteredToolCount(),
    moltbookActiveAgents: _cachedMoltbookAgentCount,
    moltbookProbeLastError: _lastMoltbookProbeError,
  });
});

app.get('/.well-known/mcp', handleMcpDiscovery);
app.get('/.well-known/mcp.json', handleMcpDiscovery);

// --- MCP transports ---
// Streamable HTTP is the canonical, stateless Railway-safe path. The legacy SSE
// routes remain as a compatibility fallback for older MCP clients. Mounting
// lives in mcp-handler so the auth wiring is testable (mcp-transport-auth.test.ts).
mountMcpTransports(app);

// --- Auth middleware for API routes ---
app.use('/api', authMiddleware);

// --- API routes ---
app.use('/api/absorb', absorbRouter);
app.use('/api/credits', creditsRouter);
app.use('/api/pipeline', pipelineRouter);
app.use('/api/holodaemon', holodaemonRouter);
// Flat mount (sibling convention) — the studio [...path] proxy forwards
// studio `/api/absorb/moltbook` to `absorb/api/moltbook`, so the router must
// live at /api/moltbook, NOT the double-nested /api/absorb/moltbook (which
// 404'd every Absorb-tab agent-list call and is also shadowed by absorbRouter
// on /api/absorb). task_1777164270247_5m8f.
app.use('/api/moltbook', moltbookRouter);
app.use('/api/admin', adminRouter);
app.use('/api/emergent-spacetime', emergentSpacetimeRouter);

// --- Global error handler ---
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[absorb-service] Unhandled error:', err.message);
  if (!res.headersSent) {
    res.status(500).json({
      error: 'Internal server error',
      message: process.env.NODE_ENV === 'production' ? 'An unexpected error occurred' : err.message,
    });
  }
});

// --- Initialize credit system DB provider ---
async function initializeCreditSystem(): Promise<void> {
  // Production must have a database: the in-memory import claims have no
  // ledger check and no billing (Treasurer, #617). Refuse to start instead.
  const { databaseRequiredRefusal } = await import('./lib/absorb/importClaims.js');
  const refusal = databaseRequiredRefusal();
  if (refusal) throw new Error(refusal);
  const db = getDb();
  if (db) {
    try {
      const creditsModule = await import('@holoscript/absorb-service/credits');
      const { setDbProvider } = (creditsModule as any).default || creditsModule;
      setDbProvider(() => db);
      console.log('[absorb-service] Credit system initialized with database');
    } catch (e: any) {
      console.warn('[absorb-service] Credit system init skipped:', e.message);
    }
  } else {
    console.warn('[absorb-service] No DATABASE_URL configured — credit system disabled');
  }
}

// --- Start server ---
import { requireConfig, REQUIRED_VARS } from '@holoscript/config';

export async function start(): Promise<Server> {
  requireConfig([...REQUIRED_VARS.ABSORB_SERVICE], 'absorb-service');
  // HoloKey Phase 2: hydrate LLM/config secrets from the shared vault before any provider is built.
  // Fail-safe — never throws; keys absent from the vault are left as their process.env values.
  await hydrateServiceSecrets([
    'ANTHROPIC_API_KEY',
    'OPENAI_API_KEY',
    'OPENROUTER_API_KEY',
    'XAI_API_KEY',
  ]);
  const mcpTools = await assertMcpToolInventoryReady();
  console.log(`[absorb-service] HoloAbsorb MCP inventory ready: ${mcpTools} tools`);
  await ensureMoltbookSchema();
  // Lane-independent: the migration that ships this index is not guaranteed to
  // run on every deployment (see the module docblock), and a missing index means
  // a redelivered Stripe webhook can credit an account twice. Logs its presence
  // either way, so the boot log answers whether the backstop is actually there.
  await ensureCreditLedgerIndex();
  await backgroundHealthProbe();
  startBackgroundHealthProbes();
  await initializeCreditSystem();

  const server = await new Promise<Server>((resolve, reject) => {
    const s = app.listen(PORT, () => {
      console.log(`[absorb-service] Running on http://localhost:${PORT}`);
      console.log(`[absorb-service] MCP endpoint: http://localhost:${PORT}/mcp`);
      console.log(`[absorb-service] Discovery: http://localhost:${PORT}/.well-known/mcp`);
      console.log(`[absorb-service] Health: http://localhost:${PORT}/health`);
      resolve(s);
    });
    s.on('error', reject);
  });

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    console.log(`[absorb-service] ${signal} received, shutting down...`);
    server.close(() => {
      closeDb();
      console.log('[absorb-service] Shut down complete');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    console.error('[absorb-service] Unhandled rejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[absorb-service] Uncaught exception:', err);
    shutdown('uncaughtException');
  });

  return server;
}

// Production entry (node dist/server.js / docker-entrypoint). Vitest imports must not auto-boot.
// Compare realpaths so a symlink argv (or relative path) still matches import.meta.url.
function isDirectRun(): boolean {
  if (typeof process.argv[1] !== 'string') return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    try {
      return pathToFileURL(process.argv[1]).href === import.meta.url;
    } catch {
      return false;
    }
  }
}

if (isDirectRun()) {
  start().catch((err) => {
    console.error('[absorb-service] Failed to start:', err);
    process.exit(1);
  });
}
