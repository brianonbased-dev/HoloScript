/**
 * The share store on a real Postgres database: `pnpm test:share`, left out of `pnpm test`.
 *
 * Needs STUDIO_FRESH_TEST_DATABASE_URL, naming an empty throwaway database. Without it this
 * file fails rather than skips: a skip would read as a pass. It refuses a database that
 * already holds a share table, and removes its own table afterwards.
 */
import { connect, createServer, type AddressInfo } from 'node:net';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { MAX_LINKS, addShare, closeShares, deleteShare, listShares, readShare } from '../lib/shareStore';

const URL_ = process.env.STUDIO_FRESH_TEST_DATABASE_URL ?? '';
let db: Pool;
let mine = false;

beforeAll(async () => {
  if (!URL_) throw new Error('Set STUDIO_FRESH_TEST_DATABASE_URL to an empty throwaway Postgres database.');
  db = new Pool({ connectionString: URL_ });
  const { rows } = await db.query("SELECT to_regclass('studio_fresh_shares') AS found");
  if (rows[0].found) throw new Error('This database already holds shared scenes. Use an empty one.');
  mine = true;
  // First use by many visitors at once must still make one table.
  await Promise.all(Array.from({ length: 8 }, () => listShares(URL_, '1')));
});
afterAll(async () => {
  await closeShares();
  if (mine) await db.query('DROP TABLE IF EXISTS studio_fresh_shares');
  await db?.end();
});
beforeEach(() => db.query('TRUNCATE studio_fresh_shares'));

describe('the share store', () => {
  it('keeps a scene exactly, and opens it by its link', async () => {
    const code = `composition "Ünï 'quoted'; DROP TABLE x" { }\n\t"$1"`;
    const id = await addShare(URL_, '1', code);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(await readShare(URL_, id!)).toBe(code);
    expect(await readShare(URL_, 'f'.repeat(32))).toBeNull();
  });

  it('keeps only the scene, the time, the account number and the id', async () => {
    await addShare(URL_, '1', 'a');
    const { rows } = await db.query('SELECT * FROM studio_fresh_shares');
    expect(Object.keys(rows[0]).sort()).toEqual(['code', 'created_at', 'id', 'owner']);
  });

  it('delete really removes the row, and only for its owner', async () => {
    const id = (await addShare(URL_, '1', 'a'))!;
    expect(await deleteShare(URL_, '2', id)).toBe(false);
    expect(await readShare(URL_, id)).toBe('a');
    expect(await deleteShare(URL_, '1', id)).toBe(true);
    expect(await readShare(URL_, id)).toBeNull();
    expect((await db.query('SELECT 1 FROM studio_fresh_shares')).rowCount).toBe(0);
    expect(await deleteShare(URL_, '1', id)).toBe(false);
  });

  it("lists one person's links, newest first", async () => {
    const a = await addShare(URL_, '1', 'a');
    const b = await addShare(URL_, '1', 'b');
    await addShare(URL_, '2', 'c');
    expect((await listShares(URL_, '1')).map((l) => l.id)).toEqual([b, a]);
  });

  it('two presses at once give one link; another person gets their own', async () => {
    const ids = await Promise.all(Array.from({ length: 10 }, () => addShare(URL_, '1', 'a')));
    expect(new Set(ids).size).toBe(1);
    expect(await addShare(URL_, '2', 'a')).not.toBe(ids[0]);
  });

  it('stops at the limit, even with many presses at once, and frees a place on delete', async () => {
    await db.query("INSERT INTO studio_fresh_shares (id, owner, code) SELECT 'n' || g, '1', 'n' || g FROM generate_series(1, $1::int) g", [MAX_LINKS - 1]);
    const tries = await Promise.all(Array.from({ length: 6 }, (_, i) => addShare(URL_, '1', `new${i}`)));
    expect(tries.filter(Boolean)).toHaveLength(1);
    expect(await addShare(URL_, '2', 'x')).not.toBeNull();
    await deleteShare(URL_, '1', 'n1');
    expect(await addShare(URL_, '1', 'again')).not.toBeNull();
  });
});

describe('when the database is not there', () => {
  it('fails, and the same address works again once the database is back', async () => {
    const real = new URL(URL_);
    // A door in front of the real database that is shut at first.
    const door = createServer((from) => {
      const to = connect(Number(real.port || 5432), real.hostname);
      from.pipe(to).pipe(from);
      from.on('error', () => to.destroy());
      to.on('error', () => from.destroy());
    });
    await new Promise<void>((done) => door.listen(0, '127.0.0.1', done));
    const { port } = door.address() as AddressInfo;
    await new Promise<void>((done) => door.close(() => done()));
    const address = new URL(URL_);
    address.hostname = '127.0.0.1';
    address.port = String(port);
    await expect(readShare(address.href, 'a')).rejects.toThrow();
    await new Promise<void>((done) => door.listen(port, '127.0.0.1', done));
    try {
      expect(await readShare(address.href, 'a')).toBeNull();
    } finally {
      await closeShares();
      door.close();
    }
  });
});
