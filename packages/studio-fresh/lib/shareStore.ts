/**
 * shareStore: where shared scenes are kept (Job 1 step 4). Joseph's ruling A, 2026-12-22:
 * a small database of the new Studio's own, apart from old Studio's.
 *
 * Built switched off. Rules this file keeps (test/share-store.live.test.ts, on a real database):
 *   - Off unless STUDIO_FRESH_SHARE is exactly "on" and STUDIO_FRESH_SHARE_DATABASE_URL names
 *     a Postgres database that is not old Studio's (DATABASE_URL on the same server).
 *   - Off too until STUDIO_FRESH_SHARE_BACKUP_DAYS says how long the database's real backup
 *     settings keep a copy. The screens tell people that number, so it cannot be left blank.
 *   - A link record keeps the link's secret code hashed (SHA-256), which scene it points to,
 *     when it was made, and the sharer's GitHub account number, which is how only the sharer
 *     can list or delete it. No name, no email, no visitor counts.
 *   - The secret code is 128 random bits and is handed out once, when the link is made. A copy
 *     of the database holds no working link, and Studio itself cannot show one again.
 *   - The scene's text sits in its own table, because Studio saves scenes nowhere else: without
 *     this copy a link would have nothing to point to. It is locked (AES-256-GCM) with a key
 *     made from the link's secret code, which is not kept, so a copy of the database shows no
 *     scene, and the house cannot read one without its link (Joseph's ruling A, 2026-12-22).
 *     What still shows is how long the locked text is, and whose it is.
 *   - Delete removes the link record, and the scene with it.
 */
import { Pool } from 'pg';
import type { PoolClient } from 'pg';

export const SHARE_SWITCH_ENV = 'STUDIO_FRESH_SHARE';
export const SHARE_DATABASE_ENV = 'STUDIO_FRESH_SHARE_DATABASE_URL';
export const SHARE_BACKUP_DAYS_ENV = 'STUDIO_FRESH_SHARE_BACKUP_DAYS';
/** The most links one person can have at once, so one account cannot fill the store. */
export const MAX_LINKS = 200;

type Env = Record<string, string | undefined>;

/** `kept` says whether a store is set up, so a switched-off store is not mistaken for an empty one. */
export type ShareState = { on: true; url: string; backupDays: number } | { on: false; kept: boolean; reason: string };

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
  const days = env.STUDIO_FRESH_SHARE_BACKUP_DAYS?.trim() ?? '';
  if (!/^[1-9]\d{0,3}$/.test(days)) return { on: false, kept: true, reason: 'how long backups are kept is not set' };
  return { on: true, url, backupDays: Number(days) };
}

export type SharedLink = { id: string; created: string };

let open: { url: string; pool: Pool; ready: Promise<unknown> | null } | null = null;

/** The database, with its tables made on first use. A failed first try is tried again next time. */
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
      `CREATE TABLE IF NOT EXISTS studio_fresh_scenes (
         id text PRIMARY KEY,
         owner text NOT NULL,
         locked bytea NOT NULL
       );
       CREATE INDEX IF NOT EXISTS studio_fresh_scenes_owner ON studio_fresh_scenes (owner);
       CREATE TABLE IF NOT EXISTS studio_fresh_links (
         id text PRIMARY KEY,
         owner text NOT NULL,
         scene_id text NOT NULL REFERENCES studio_fresh_scenes (id),
         created_at timestamptz NOT NULL DEFAULT now()
       );
       CREATE INDEX IF NOT EXISTS studio_fresh_links_owner ON studio_fresh_links (owner, created_at DESC);
       CREATE INDEX IF NOT EXISTS studio_fresh_links_scene ON studio_fresh_links (scene_id);`
    )
    .catch((err: unknown) => {
      current.ready = null;
      throw err;
    });
  await current.ready;
  return current.pool;
}

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

/** 128 random bits: a link's secret code, or a scene's id. */
const newCode = (): string => hex(crypto.getRandomValues(new Uint8Array(16)));

/** What the database keeps in place of a link's secret code. The code cannot be worked back from it. */
async function hashOf(secret: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
}

/** The key to one link's scene. The label keeps it apart from hashOf, whose answer is kept. */
async function keyOf(secret: string): Promise<CryptoKey> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`studio-fresh scene key:${secret}`));
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** 12 random bytes, then the locked text. */
async function lock(secret: string, code: string): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const text = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyOf(secret), new TextEncoder().encode(code)));
  const locked = new Uint8Array(iv.length + text.length);
  locked.set(iv);
  locked.set(text, iv.length);
  return locked;
}

/** Throws when the text was changed or belongs to another link. */
async function unlock(secret: string, locked: Uint8Array): Promise<string> {
  const bytes = Uint8Array.from(locked);
  const text = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, await keyOf(secret), bytes.slice(12));
  return new TextDecoder().decode(text);
}

/** Do some work as one step, one at a time per person, so presses at once cannot cross. */
async function forOwner<T>(url: string, owner: string, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const db = await database(url);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`studio-fresh-share:${owner}`]);
    const done = await work(client);
    await client.query('COMMIT');
    return done;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** `id` names the link in its owner's list and opens nothing; `secret` opens the scene and is never kept. */
export type NewLink = { id: string; secret: string };

/** Make a link to a scene. Null when this person has too many. */
export async function addShare(url: string, owner: string, code: string): Promise<NewLink | null> {
  const secret = newCode();
  const [id, locked, sceneId] = [await hashOf(secret), await lock(secret, code), newCode()];
  return forOwner(url, owner, async (client) => {
    const count = await client.query<{ n: number }>('SELECT count(*)::int AS n FROM studio_fresh_links WHERE owner = $1', [owner]);
    if (count.rows[0].n >= MAX_LINKS) return null;
    await client.query('INSERT INTO studio_fresh_scenes (id, owner, locked) VALUES ($1, $2, $3)', [sceneId, owner, locked]);
    await client.query('INSERT INTO studio_fresh_links (id, owner, scene_id) VALUES ($1, $2, $3)', [id, owner, sceneId]);
    return { id, secret };
  });
}

/** The text of the scene a link's secret code opens, or null when there is none. */
export async function readShare(url: string, secret: string): Promise<string | null> {
  const db = await database(url);
  const found = await db.query<{ locked: Uint8Array }>(
    'SELECT s.locked FROM studio_fresh_links l JOIN studio_fresh_scenes s ON s.id = l.scene_id WHERE l.id = $1',
    [await hashOf(secret)]
  );
  return found.rows[0] ? unlock(secret, found.rows[0].locked) : null;
}

/** One person's links, newest first. */
export async function listShares(url: string, owner: string): Promise<SharedLink[]> {
  const db = await database(url);
  const found = await db.query<{ id: string; created_at: Date }>(
    'SELECT id, created_at FROM studio_fresh_links WHERE owner = $1 ORDER BY created_at DESC, id LIMIT $2',
    [owner, MAX_LINKS]
  );
  return found.rows.map((row) => ({ id: row.id, created: row.created_at.toISOString() }));
}

/** Delete a link. False when this person has no such link (including when it is someone else's). */
export async function deleteShare(url: string, owner: string, id: string): Promise<boolean> {
  return forOwner(url, owner, async (client) => {
    const gone = await client.query('DELETE FROM studio_fresh_links WHERE id = $1 AND owner = $2', [id, owner]);
    await client.query(
      'DELETE FROM studio_fresh_scenes s WHERE s.owner = $1 AND NOT EXISTS (SELECT 1 FROM studio_fresh_links l WHERE l.scene_id = s.id)',
      [owner]
    );
    return gone.rowCount === 1;
  });
}

/** Close the database (used by tests). */
export async function closeShares(): Promise<void> {
  const closing = open;
  open = null;
  await closing?.pool.end();
}
