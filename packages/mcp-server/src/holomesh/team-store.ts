/**
 * TeamStore — Shared backend for team state across Railway instances.
 *
 * Problem: Railway deploys multiple ephemeral containers. Each has its own
 * filesystem, so `teams.json` written by Instance A is invisible to Instance B.
 * Board claims (and all team mutations) appear to vanish when a request lands on
 * a different instance.
 *
 * Solution: When `DATABASE_URL` is present, store team state in PostgreSQL
 * JSONB. Each instance reads/writes the same row, so mutations are visible
 * everywhere immediately. When `DATABASE_URL` is absent, fall back to the
 * legacy in-memory Map (local dev / single-instance).
 *
 * Pattern mirrors `auth/postgres-token-store.ts` — pluggable backend with
 * auto-migration on first connection.
 */

import type { Pool, PoolClient } from 'pg';
import type { Team, TeamMessage } from './types';
import { nextEntries, type RoomEntry } from './room-record';
import { allTeamMessagesById, mergeTeamMessagesById } from './team-message-union';
import { guardPostgresPool } from '../postgres-pool-options';
import {
  createHoloMeshPostgresPoolOptions,
  type HoloMeshPostgresPoolOptions,
} from './postgres-pool-options';

const POSTGRES_CONNECTION_TIMEOUT_MS = 5_000;
const POSTGRES_STATEMENT_TIMEOUT_MS = 5_000;
const POSTGRES_QUERY_TIMEOUT_MS = 6_000;
const DEFAULT_LOAD_ATTEMPT_TIMEOUT_MS = 20_000;

export type TeamStorePostgresPoolOptions = HoloMeshPostgresPoolOptions & {
  connectionTimeoutMillis: number;
  statement_timeout: number;
  query_timeout: number;
};

export function createTeamStorePostgresPoolOptions(
  databaseUrl: string
): TeamStorePostgresPoolOptions {
  return {
    ...createHoloMeshPostgresPoolOptions(databaseUrl),
    connectionTimeoutMillis: POSTGRES_CONNECTION_TIMEOUT_MS,
    statement_timeout: POSTGRES_STATEMENT_TIMEOUT_MS,
    query_timeout: POSTGRES_QUERY_TIMEOUT_MS,
  };
}

// ── Schema DDL ───────────────────────────────────────────────────────────────

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS holomesh_teams (
  id          TEXT PRIMARY KEY,
  data        JSONB NOT NULL,
  updated_at  TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_holomesh_teams_updated ON holomesh_teams (updated_at);
CREATE TABLE IF NOT EXISTS holomesh_room_record (
  team_id     TEXT NOT NULL,
  seq         INTEGER NOT NULL,
  message_id  TEXT NOT NULL,
  event_hash  TEXT NOT NULL,
  event       TEXT NOT NULL,
  artifact    TEXT NOT NULL,
  PRIMARY KEY (team_id, seq),
  UNIQUE (team_id, message_id)
);
`;

// ── TeamStoreBackend Interface ────────────────────────────────────────────────

export interface TeamStoreBackend {
  get(teamId: string): Promise<Team | undefined>;
  set(teamId: string, team: Team): Promise<void>;
  /** Add or update messages without touching the rest of the team. Returns the saved list. */
  mergeMessages(teamId: string, messages: TeamMessage[]): Promise<TeamMessage[]>;
  /** The room record after line `after`. Absent when the record is kept elsewhere. */
  readRecord?(teamId: string, after: number, limit: number): Promise<RoomEntry[]>;
  delete(teamId: string): Promise<void>;
  getAll(): Promise<Map<string, Team>>;
  close?(): Promise<void>;
}

export interface TeamStoreLoadOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  attemptTimeoutMs?: number;
  sleep?: (delayMs: number) => Promise<void>;
}

function finiteIntegerOption(
  value: number | undefined,
  fallback: number,
  name: string,
  minimum: number
): number {
  const resolved = value ?? fallback;
  if (!Number.isFinite(resolved)) {
    throw new RangeError(`${name} must be finite`);
  }
  const normalized = Math.trunc(resolved);
  if (normalized < minimum) {
    throw new RangeError(`${name} must be at least ${minimum}`);
  }
  return normalized;
}

class TeamStoreLoadTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`durable team load timed out after ${timeoutMs}ms`);
    this.name = 'TeamStoreLoadTimeoutError';
  }
}

async function withTimeout<T>(operation: Promise<T>, timeoutMs: number): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => {
          reject(new TeamStoreLoadTimeoutError(timeoutMs));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

type TeamWithMessages = Team & { messages?: TeamMessage[] };

class TeamMessagesNotSavedError extends Error {
  constructor(teamId: string) {
    super(`messages not saved: team ${teamId} is not in the team store`);
    this.name = 'TeamMessagesNotSavedError';
  }
}

// ── In-Memory Backend (legacy, local dev) ───────────────────────────────────

export class InMemoryTeamStoreBackend implements TeamStoreBackend {
  private store = new Map<string, Team>();

  async get(teamId: string): Promise<Team | undefined> {
    return this.store.get(teamId);
  }

  async set(teamId: string, team: Team): Promise<void> {
    this.store.set(teamId, team);
  }

  async mergeMessages(teamId: string, messages: TeamMessage[]): Promise<TeamMessage[]> {
    const team = this.store.get(teamId) as TeamWithMessages | undefined;
    if (!team) throw new TeamMessagesNotSavedError(teamId);
    team.messages = mergeTeamMessagesById(team.messages, messages);
    return team.messages;
  }

  async delete(teamId: string): Promise<void> {
    this.store.delete(teamId);
  }

  async getAll(): Promise<Map<string, Team>> {
    return new Map(this.store);
  }
}

// ── PostgreSQL Backend (production, multi-instance) ─────────────────────────

export class PostgresTeamStoreBackend implements TeamStoreBackend {
  private pool: Pool;
  private ready: Promise<void> | null = null;
  /** Last pending write per team, so this server's writes land in the order they were made. */
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor(pool: Pool) {
    this.pool = pool;
  }

  private async ensureSchema(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(SCHEMA_SQL);
    } finally {
      client.release();
    }
  }

  /**
   * Schema initialization is intentionally re-armable. Railway private DNS can
   * return a transient EAI_AGAIN while a container is starting; retaining the
   * rejected Promise would make every later retry fail without reconnecting.
   */
  private ensureReady(): Promise<void> {
    if (!this.ready) {
      this.ready = this.ensureSchema().catch((error: unknown) => {
        this.ready = null;
        throw error;
      });
    }
    return this.ready;
  }

  async get(teamId: string): Promise<Team | undefined> {
    await this.ensureReady();
    const result = await this.pool.query('SELECT data FROM holomesh_teams WHERE id = $1', [teamId]);
    if (result.rows.length === 0) return undefined;
    return result.rows[0].data as Team;
  }

  async set(teamId: string, team: Team): Promise<void> {
    await this.inOrder(teamId, () =>
      this.withLockedRow(teamId, true, async (client, stored) => {
        const own = (team as TeamWithMessages).messages;
        await this.record(client, teamId, stored, own);
        const messages = mergeTeamMessagesById(stored, own);
        const data = messages.length > 0 ? { ...team, messages } : team;
        await client.query(
          'UPDATE holomesh_teams SET data = $2::jsonb, updated_at = NOW() WHERE id = $1',
          [teamId, JSON.stringify(data)]
        );
      })
    );
  }

  async mergeMessages(teamId: string, messages: TeamMessage[]): Promise<TeamMessage[]> {
    return this.inOrder(teamId, () =>
      this.withLockedRow(teamId, false, async (client, stored) => {
        await this.record(client, teamId, stored, messages);
        const merged = mergeTeamMessagesById(stored, messages);
        await client.query(
          `UPDATE holomesh_teams
           SET data = jsonb_set(data, '{messages}', $2::jsonb, true), updated_at = NOW()
           WHERE id = $1`,
          [teamId, JSON.stringify(merged)]
        );
        return merged;
      })
    );
  }

  /**
   * Add every message the record does not have yet. It runs in the transaction
   * that saves the messages, under the row lock, so a message and its line are
   * saved together or not at all, and two servers cannot continue the same line.
   */
  private async record(
    client: PoolClient,
    teamId: string,
    stored: TeamMessage[] | undefined,
    own: TeamMessage[] | undefined
  ): Promise<void> {
    const messages = allTeamMessagesById(stored, own);
    if (messages.length === 0) return;
    const known = await client.query(
      'SELECT message_id FROM holomesh_room_record WHERE team_id = $1 AND message_id = ANY($2)',
      [teamId, messages.map((message) => message.id)]
    );
    const recorded = new Set(known.rows.map((row) => row.message_id));
    const fresh = messages.filter((message) => !recorded.has(message.id));
    if (fresh.length === 0) return;
    const last = await client.query(
      `SELECT seq, event_hash AS hash FROM holomesh_room_record
       WHERE team_id = $1 ORDER BY seq DESC LIMIT 1`,
      [teamId]
    );
    // Already saved but not recorded: older than the record, or from an older server.
    const saved = new Set((stored ?? []).map((message) => message.id));
    const entries = nextEntries(teamId, last.rows[0], fresh, (message) => saved.has(message.id));
    await client.query(
      `INSERT INTO holomesh_room_record (team_id, seq, message_id, event_hash, event, artifact)
       SELECT $1, * FROM unnest($2::int[], $3::text[], $4::text[], $5::text[], $6::text[])`,
      [
        teamId,
        entries.map((entry) => entry.seq),
        entries.map((entry) => entry.messageId),
        entries.map((entry) => entry.hash),
        entries.map((entry) => entry.event),
        entries.map((entry) => entry.artifact),
      ]
    );
  }

  async readRecord(teamId: string, after: number, limit: number): Promise<RoomEntry[]> {
    await this.ensureReady();
    const { rows } = await this.pool.query(
      `SELECT seq, message_id AS "messageId", event_hash AS hash, event, artifact
       FROM holomesh_room_record WHERE team_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
      [teamId, after, limit]
    );
    return rows as RoomEntry[];
  }

  /** The room record stays: it is what shows that a team existed and what it said. */
  async delete(teamId: string): Promise<void> {
    await this.inOrder(teamId, async () => {
      await this.ensureReady();
      await this.pool.query('DELETE FROM holomesh_teams WHERE id = $1', [teamId]);
    });
  }

  private inOrder<T>(teamId: string, write: () => Promise<T>): Promise<T> {
    const result = (this.pending.get(teamId) ?? Promise.resolve()).then(write);
    const settled = result
      .catch(() => undefined)
      .then(() => {
        if (this.pending.get(teamId) === settled) this.pending.delete(teamId);
      });
    this.pending.set(teamId, settled);
    return result;
  }

  /**
   * Run one change while holding the team's row lock. Every server saves the
   * whole team from its own cached copy, so without the lock the last save
   * silently removes messages another server stored in between.
   */
  private async withLockedRow<T>(
    teamId: string,
    createIfMissing: boolean,
    change: (client: PoolClient, storedMessages: TeamMessage[] | undefined) => Promise<T>
  ): Promise<T> {
    await this.ensureReady();
    const client = await this.pool.connect();
    // A connection lost between two queries is reported here as well as by the
    // next query. Unhandled, it would end the process.
    const ignore = () => undefined;
    client.on('error', ignore);
    let failed = true;
    try {
      await client.query('BEGIN');
      if (createIfMissing) {
        // Gives two servers creating the same team one row to queue on.
        await client.query(
          `INSERT INTO holomesh_teams (id, data) VALUES ($1, '{}'::jsonb) ON CONFLICT (id) DO NOTHING`,
          [teamId]
        );
      }
      const { rows } = await client.query(
        `SELECT data->'messages' AS messages FROM holomesh_teams WHERE id = $1 FOR UPDATE`,
        [teamId]
      );
      if (rows.length === 0) throw new TeamMessagesNotSavedError(teamId);
      const stored = Array.isArray(rows[0].messages) ? rows[0].messages : undefined;
      const result = await change(client, stored);
      await client.query('COMMIT');
      failed = false;
      return result;
    } finally {
      client.removeListener('error', ignore);
      // Closing the connection rolls back, even when it can no longer take a ROLLBACK.
      client.release(failed);
    }
  }

  async getAll(): Promise<Map<string, Team>> {
    await this.ensureReady();
    const result = await this.pool.query('SELECT id, data FROM holomesh_teams');
    const map = new Map<string, Team>();
    for (const row of result.rows) {
      map.set(row.id, row.data as Team);
    }
    return map;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

// ── TeamStore Wrapper (Map-compatible interface) ──────────────────────────────

/**
 * TeamStore wraps a backend and presents a Map-like interface so existing
 * code (`teamStore.get(id)`, `teamStore.set(id, team)`, etc.) works without
 * modification.
 *
 * For performance, we keep an in-memory cache (`local`) and write-through to
 * the backend on mutation. On read, we always consult the backend FIRST when
 * Postgres is active, so cross-instance writes are visible immediately.
 *
 * Trade-off: one DB round-trip per `get()`. At the current scale
 * (≈1 team, <300 tasks) this is negligible (<5ms).
 */
export class TeamStore {
  readonly [Symbol.toStringTag] = 'TeamStore';
  private backend: TeamStoreBackend;
  private local: Map<string, Team> = new Map();
  private readonly usePostgres: boolean;

  constructor(backend: TeamStoreBackend, usePostgres: boolean) {
    this.backend = backend;
    this.usePostgres = usePostgres;
  }

  get usesPostgres(): boolean {
    return this.usePostgres;
  }

  // Internal: sync local cache after backend read
  private async syncFromBackend(teamId: string): Promise<Team | undefined> {
    const team = await this.backend.get(teamId);
    if (team) {
      this.local.set(teamId, team);
    } else {
      this.local.delete(teamId);
    }
    return team;
  }

  // Map interface methods
  get size(): number {
    return this.local.size;
  }

  get(teamId: string): Team | undefined {
    if (this.usePostgres) {
      // Postgres path: always hit backend for freshness.
      // This is synchronous-looking but the returned value may be from cache
      // if the caller previously awaited a mutation in the same tick.
      // For correctness in multi-instance, we re-fetch on next tick via
      // the async path exposed by reloadTeam().
      //
      // NOTE: existing code reads teamStore synchronously. To avoid a
      // massive refactor, we return the cached value here and rely on
      // reloadTeam() being called at request boundaries (see board-routes.ts).
      return this.local.get(teamId);
    }
    return this.local.get(teamId);
  }

  /** Async get that hits the backend every time. Use at request boundaries. */
  async getFresh(teamId: string): Promise<Team | undefined> {
    return this.syncFromBackend(teamId);
  }

  set(teamId: string, team: Team): this {
    this.local.set(teamId, team);
    // Fire-and-forget write-through to backend
    this.backend.set(teamId, team).catch((e) => {
      console.error('[TeamStore] backend write failed:', e);
    });
    return this;
  }

  has(teamId: string): boolean {
    return this.local.has(teamId);
  }

  delete(teamId: string): boolean {
    const had = this.local.delete(teamId);
    this.backend.delete(teamId).catch((e) => {
      console.error('[TeamStore] backend delete failed:', e);
    });
    return had;
  }

  clear(): void {
    this.local.clear();
    // We don't clear the backend — that's a separate explicit operation.
  }

  forEach(
    callbackfn: (value: Team, key: string, map: Map<string, Team>) => void,
    thisArg?: any
  ): void {
    this.local.forEach(callbackfn, thisArg);
  }

  keys(): IterableIterator<string> {
    return this.local.keys();
  }

  values(): IterableIterator<Team> {
    return this.local.values();
  }

  entries(): IterableIterator<[string, Team]> {
    return this.local.entries();
  }

  [Symbol.iterator](): IterableIterator<[string, Team]> {
    return this.local[Symbol.iterator]();
  }

  /**
   * Load all teams from the durable backend into the local cache.
   *
   * PostgreSQL startup gets a bounded retry window because Railway private DNS
   * can briefly return EAI_AGAIN while service networking converges. The store
   * never demotes itself to writable memory when DATABASE_URL selected durable
   * custody: exhausting the window rejects startup instead of presenting an
   * empty split-brain board as healthy.
   */
  async loadAll(options: TeamStoreLoadOptions = {}): Promise<void> {
    const requestedMaxAttempts = finiteIntegerOption(options.maxAttempts, 8, 'maxAttempts', 1);
    const maxAttempts = this.usePostgres ? requestedMaxAttempts : 1;
    const baseDelayMs = finiteIntegerOption(options.baseDelayMs, 250, 'baseDelayMs', 0);
    const requestedMaxDelayMs = finiteIntegerOption(options.maxDelayMs, 4_000, 'maxDelayMs', 0);
    const maxDelayMs = Math.max(baseDelayMs, requestedMaxDelayMs);
    const attemptTimeoutMs = finiteIntegerOption(
      options.attemptTimeoutMs,
      DEFAULT_LOAD_ATTEMPT_TIMEOUT_MS,
      'attemptTimeoutMs',
      1
    );
    const sleep =
      options.sleep ??
      ((delayMs: number) => new Promise((resolve) => setTimeout(resolve, delayMs)));

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        const load = this.backend.getAll();
        const all = this.usePostgres ? await withTimeout(load, attemptTimeoutMs) : await load;
        this.local = all;
        return;
      } catch (error) {
        // The wrapper cannot cancel an arbitrary backend Promise. Treat its
        // deadline as terminal so a second load never fans out while the first
        // is still pending. PostgreSQL operations have their own connection,
        // server statement, and client query deadlines above.
        if (error instanceof TeamStoreLoadTimeoutError) throw error;
        if (attempt === maxAttempts) throw error;
        const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
        const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        console.warn(
          `[TeamStore] durable load attempt ${attempt}/${maxAttempts} failed; retrying in ${delayMs}ms: ${detail}`
        );
        await sleep(delayMs);
      }
    }
  }

  /** Save messages only. The rest of the shared team row is left as it is. */
  async saveMessages(teamId: string, messages: TeamMessage[]): Promise<TeamMessage[]> {
    const saved = await this.backend.mergeMessages(teamId, messages);
    const team = this.local.get(teamId) as TeamWithMessages | undefined;
    if (team) team.messages = mergeTeamMessagesById(saved, team.messages);
    return saved;
  }

  async readRecord(teamId: string, after: number, limit: number): Promise<RoomEntry[]> {
    if (!this.backend.readRecord) throw new Error('this team store keeps no room record');
    return this.backend.readRecord(teamId, after, limit);
  }

  /** Persist a single team immediately (awaitable) */
  async persist(teamId: string): Promise<void> {
    const team = this.local.get(teamId);
    if (team) {
      await this.backend.set(teamId, team);
    }
  }
}

// ── Factory ───────────────────────────────────────────────────────────────────

export function createTeamStore(): TeamStore {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) {
    try {
      // Lazy-import pg so local dev without DATABASE_URL doesn't crash
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { Pool } = require('pg');
      const pool = guardPostgresPool(
        new Pool(createTeamStorePostgresPoolOptions(databaseUrl)),
        'TeamStore'
      );
      const backend = new PostgresTeamStoreBackend(pool);
      console.error('[TeamStore] PostgreSQL backend active (multi-instance)');
      return new TeamStore(backend, true);
    } catch (e) {
      console.error('[TeamStore] DATABASE_URL set but PostgreSQL backend failed to initialize:', e);
      throw e;
    }
  }
  console.error('[TeamStore] In-memory backend (single-instance / dev)');
  return new TeamStore(new InMemoryTeamStoreBackend(), false);
}
