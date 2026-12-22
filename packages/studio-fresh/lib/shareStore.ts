/**
 * shareStore: where shared scenes are kept (Job 1 step 4). Joseph's ruling A, 2026-12-22:
 * a small database of the new Studio's own, apart from old Studio's.
 *
 * Built switched off. Rules this file keeps (test/share-store.live.test.ts, on a real database):
 *   - Off unless STUDIO_FRESH_SHARE is exactly "on" and STUDIO_FRESH_SHARE_DATABASE_URL names
 *     a Postgres database that is not old Studio's (DATABASE_URL on the same server).
 *   - It keeps the scene's text, when it was shared, and the sharer's GitHub account number,
 *     which is how only the sharer can list or delete it. No name, no email, no visitor counts.
 *   - A link's id is 128 random bits, so a link cannot be guessed or counted up to.
 *   - Delete removes the row. Nothing is kept behind it.
 */
import { Pool } from 'pg';

export const SHARE_SWITCH_ENV = 'STUDIO_FRESH_SHARE';
export const SHARE_DATABASE_ENV = 'STUDIO_FRESH_SHARE_DATABASE_URL';
/** The most links one person can have at once, so one account cannot fill the store. */
export const MAX_LINKS = 200;

type Env = Record<string, string | undefined>;

/** `kept` says whether a store is set up, so a switched-off store is not mistaken for an empty one. */
export type ShareState = { on: true; url: string } | { on: false; kept: boolean; reason: string };

/** Which database an address means, whoever signs in to it. '' when it is not a Postgres address. */
function databaseOf(address: string | undefined): string {
  try {
    const url = new URL(address?.trim() ?? '');
    if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') return '';
    const name = url.pathname.replace(/^\//, '');
    return url.hostname && name ? `${url.hostname.toLowerCase()}:${url.port || '5432'}/${name}` : '';
  } catch {
    return '';
  }
}

export function shareState(env: Env = process.env): ShareState {
  // Setting names are spelled out: the fence scan refuses property names built at run time.
  const url = env.STUDIO_FRESH_SHARE_DATABASE_URL?.trim() ?? '';
  const database = databaseOf(url);
  if (!database) return { on: false, kept: false, reason: 'no share database is set' };
  if (database === databaseOf(env.DATABASE_URL)) {
    return { on: false, kept: false, reason: "the share database must not be old Studio's" };
  }
  if (env.STUDIO_FRESH_SHARE?.trim() !== 'on') return { on: false, kept: true, reason: 'not switched on' };
  return { on: true, url };
}

export type SharedLink = { id: string; created: string };

let open: { url: string; pool: Pool; ready: Promise<unknown> | null } | null = null;

/** The database, with its one table made on first use. A failed first try is tried again next time. */
async function database(url: string): Promise<Pool> {
  if (!open || open.url !== url) {
    const pool = new Pool({
      connectionString: url,
      max: 5,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 30_000,
      statement_timeout: 5_000,
      query_timeout: 6_000,
    });
    // An idle connection that drops must not stop the server; the next request opens a new one.
    pool.on('error', () => console.warn('[studio-fresh] the share database dropped an idle connection'));
    open = { url, pool, ready: null };
  }
  const current = open;
  current.ready ??= current.pool
    .query(
      `CREATE TABLE IF NOT EXISTS studio_fresh_shares (
         id text PRIMARY KEY,
         owner text NOT NULL,
         code text NOT NULL,
         created_at timestamptz NOT NULL DEFAULT now()
       );
       CREATE INDEX IF NOT EXISTS studio_fresh_shares_owner ON studio_fresh_shares (owner, created_at DESC);`
    )
    .catch((err: unknown) => {
      current.ready = null;
      throw err;
    });
  await current.ready;
  return current.pool;
}

function newId(): string {
  let id = '';
  crypto.getRandomValues(new Uint8Array(16)).forEach((byte) => {
    id += byte.toString(16).padStart(2, '0');
  });
  return id;
}

/** Keep a scene. The same scene shared twice by one person gives the same link. Null when they have too many. */
export async function addShare(url: string, owner: string, code: string): Promise<string | null> {
  const db = await database(url);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // One at a time per person, so two presses at once cannot make two links or pass the limit.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`studio-fresh-share:${owner}`]);
    const same = await client.query<{ id: string }>('SELECT id FROM studio_fresh_shares WHERE owner = $1 AND code = $2 LIMIT 1', [owner, code]);
    let id: string | null = same.rows[0]?.id ?? null;
    if (!id) {
      const made = await client.query<{ id: string }>(
        `INSERT INTO studio_fresh_shares (id, owner, code)
         SELECT $1, $2, $3 WHERE (SELECT count(*) FROM studio_fresh_shares WHERE owner = $2) < $4
         RETURNING id`,
        [newId(), owner, code, MAX_LINKS]
      );
      id = made.rows[0]?.id ?? null;
    }
    await client.query('COMMIT');
    return id;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** The text of a shared scene, or null when there is none. */
export async function readShare(url: string, id: string): Promise<string | null> {
  const db = await database(url);
  const found = await db.query<{ code: string }>('SELECT code FROM studio_fresh_shares WHERE id = $1', [id]);
  return found.rows[0]?.code ?? null;
}

/** One person's links, newest first. */
export async function listShares(url: string, owner: string): Promise<SharedLink[]> {
  const db = await database(url);
  const found = await db.query<{ id: string; created_at: Date }>(
    'SELECT id, created_at FROM studio_fresh_shares WHERE owner = $1 ORDER BY created_at DESC, id LIMIT $2',
    [owner, MAX_LINKS]
  );
  return found.rows.map((row) => ({ id: row.id, created: row.created_at.toISOString() }));
}

/** Delete a link. False when this person has no such link (including when it is someone else's). */
export async function deleteShare(url: string, owner: string, id: string): Promise<boolean> {
  const db = await database(url);
  const gone = await db.query('DELETE FROM studio_fresh_shares WHERE id = $1 AND owner = $2', [id, owner]);
  return gone.rowCount === 1;
}

/** Close the database (used by tests). */
export async function closeShares(): Promise<void> {
  const closing = open;
  open = null;
  await closing?.pool.end();
}
