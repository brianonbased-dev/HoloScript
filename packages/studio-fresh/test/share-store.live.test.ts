/**
 * The share store on a real Postgres database: `pnpm test:share`, left out of `pnpm test`.
 *
 * Needs STUDIO_FRESH_TEST_DATABASE_URL, naming an empty throwaway database. Without it this
 * file fails rather than skips: a skip would read as a pass. It refuses a database that
 * already holds share tables, and removes its own afterwards.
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
  const { rows } = await db.query("SELECT coalesce(to_regclass('studio_fresh_links'), to_regclass('studio_fresh_scenes')) AS found");
  if (rows[0].found) throw new Error('This database already holds shared scenes. Use an empty one.');
  mine = true;
  // First use by many visitors at once must still make the tables once.
  await Promise.all(Array.from({ length: 8 }, () => listShares(URL_, '1')));
});
afterAll(async () => {
  await closeShares();
  if (mine) await db.query('DROP TABLE IF EXISTS studio_fresh_links, studio_fresh_scenes');
  await db?.end();
});
beforeEach(() => db.query('TRUNCATE studio_fresh_links, studio_fresh_scenes'));

const count = async (table: 'links' | 'scenes') => (await db.query(`SELECT 1 FROM studio_fresh_${table}`)).rowCount;

describe('the share store', () => {
  it('keeps a scene exactly, and opens it by its link', async () => {
    const code = `composition "Ünï 'quoted'; DROP TABLE x" { }\n\t"$1"`;
    const made = (await addShare(URL_, '1', code))!;
    expect(made.secret).toMatch(/^[0-9a-f]{32}$/);
    expect(await readShare(URL_, made.secret)).toBe(code);
    expect(await readShare(URL_, 'f'.repeat(32))).toBeNull();
  });

  it('nothing read out of the database opens a scene', async () => {
    const made = (await addShare(URL_, '1', 'a'))!;
    const links = (await db.query('SELECT * FROM studio_fresh_links')).rows;
    const scenes = (await db.query('SELECT * FROM studio_fresh_scenes')).rows;
    const values = [...links, ...scenes].flatMap((row) => Object.values(row).map(String));
    expect(values).toHaveLength(7);
    for (const value of values) expect(await readShare(URL_, value), value).toBeNull();
    expect(values.join('\n')).not.toContain(made.secret);
    // The control: the link itself does open it.
    expect(await readShare(URL_, made.secret)).toBe('a');
  });

  it("nothing read out of the database shows the scene's text, or whether two are the same", async () => {
    const code = 'composition "Secret Garden" { object "Rose" { color: "#ff0000" } }';
    const made = [(await addShare(URL_, '1', code))!, (await addShare(URL_, '1', code))!];
    const { rows } = await db.query('SELECT * FROM studio_fresh_scenes');
    const { rows: links } = await db.query('SELECT * FROM studio_fresh_links');
    const kept = rows.map((row) => row.locked as Buffer);
    for (const bytes of kept) {
      for (const as of ['latin1', 'hex', 'base64'] as const) {
        expect(bytes.toString(as)).not.toContain(Buffer.from('Secret Garden').toString(as).replace(/=+$/, '').slice(0, 12));
      }
    }
    expect(kept[0].equals(kept[1])).toBe(false);
    expect(kept[0].subarray(0, 12).equals(kept[1].subarray(0, 12))).toBe(false);
    // Someone who knows how Studio works, but has only the rows, tries every value in them as the code.
    const digest = async (text: string) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    const tries = [...rows, ...links].flatMap((row) => Object.values(row).filter((v) => typeof v === 'string') as string[]);
    const open = async (raw: ArrayBuffer | Uint8Array<ArrayBuffer>, bytes: Buffer) => {
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
      const b = Uint8Array.from(bytes);
      return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12)));
    };
    for (const bytes of kept) {
      for (const value of tries) {
        const keys = [await digest(`studio-fresh scene key:${value}`), await digest(value)];
        if (/^[0-9a-f]{64}$/.test(value)) keys.push(Uint8Array.from(Buffer.from(value, 'hex')).buffer);
        for (const key of keys) await expect(open(key, bytes)).rejects.toThrow();
      }
    }
    // The control: the same steps with the link's own code do open its scene, and only its own.
    const right = await digest(`studio-fresh scene key:${made[0].secret}`);
    const opened = await Promise.all(kept.map((bytes) => open(right, bytes).catch(() => 'refused')));
    expect(opened.sort()).toEqual([code, 'refused'].sort());
  });

  it('a kept scene that was changed or swapped fails; it is never shown and never called missing', async () => {
    const a = (await addShare(URL_, '1', 'a'))!;
    const b = (await addShare(URL_, '1', 'b'))!;
    await db.query('UPDATE studio_fresh_links SET scene_id = (SELECT scene_id FROM studio_fresh_links WHERE id = $1) WHERE id = $2', [b.id, a.id]);
    await expect(readShare(URL_, a.secret)).rejects.toThrow();
    expect(await readShare(URL_, b.secret)).toBe('b');
    await db.query("UPDATE studio_fresh_scenes SET locked = set_byte(locked, 12, get_byte(locked, 12) # 1)");
    await expect(readShare(URL_, b.secret)).rejects.toThrow();
  });

  it("a link record points to its scene and does not hold the scene's text", async () => {
    await addShare(URL_, '1', 'the scene text');
    const [link] = (await db.query('SELECT * FROM studio_fresh_links')).rows;
    const [scene] = (await db.query('SELECT * FROM studio_fresh_scenes')).rows;
    expect(Object.keys(link).sort()).toEqual(['created_at', 'id', 'owner', 'scene_id']);
    expect(Object.keys(scene).sort()).toEqual(['id', 'locked', 'owner']);
    expect(link.scene_id).toBe(scene.id);
    expect(JSON.stringify(link)).not.toContain('the scene text');
  });

  it('the same scene shared twice makes two links, each with its own copy', async () => {
    const [a, b] = [(await addShare(URL_, '1', 'a'))!, (await addShare(URL_, '1', 'a'))!];
    const theirs = (await addShare(URL_, '2', 'a'))!;
    expect(new Set([a.secret, b.secret, theirs.secret]).size).toBe(3);
    expect([await count('links'), await count('scenes')]).toEqual([3, 3]);
    await deleteShare(URL_, '1', a.id);
    expect([await readShare(URL_, a.secret), await readShare(URL_, b.secret)]).toEqual([null, 'a']);
    expect(await count('scenes')).toBe(2);
    await deleteShare(URL_, '1', b.id);
    expect(await count('scenes')).toBe(1);
    expect(await readShare(URL_, theirs.secret)).toBe('a');
  });

  it('delete really removes the link and the scene, and only for its owner', async () => {
    const { id, secret } = (await addShare(URL_, '1', 'a'))!;
    expect(await deleteShare(URL_, '2', id)).toBe(false);
    expect(await readShare(URL_, secret)).toBe('a');
    expect(await deleteShare(URL_, '1', id)).toBe(true);
    expect(await readShare(URL_, secret)).toBeNull();
    expect([await count('links'), await count('scenes')]).toEqual([0, 0]);
    expect(await deleteShare(URL_, '1', id)).toBe(false);
  });

  it("lists one person's links, newest first, with nothing that opens them", async () => {
    const a = (await addShare(URL_, '1', 'a'))!;
    const b = (await addShare(URL_, '1', 'b'))!;
    await addShare(URL_, '2', 'c');
    const listed = await listShares(URL_, '1');
    expect(listed.map((l) => l.id)).toEqual([b.id, a.id]);
    expect(listed.map((l) => Object.keys(l).sort())).toEqual([['created', 'id'], ['created', 'id']]);
    for (const { id } of listed) expect(await readShare(URL_, id)).toBeNull();
  });

  it('many shares and deletes of one scene at once lose nothing', async () => {
    const first = (await Promise.all(Array.from({ length: 5 }, () => addShare(URL_, '1', 'a')))).map((m) => m!);
    const [again] = await Promise.all([addShare(URL_, '1', 'a'), ...first.map((m) => deleteShare(URL_, '1', m.id))]);
    expect(await readShare(URL_, again!.secret)).toBe('a');
    expect([await count('links'), await count('scenes')]).toEqual([1, 1]);
  });

  it('stops at the limit, even with many presses at once, and frees a place on delete', async () => {
    await db.query("INSERT INTO studio_fresh_scenes (id, owner, locked) VALUES ('s', '1', 's')");
    await db.query("INSERT INTO studio_fresh_links (id, owner, scene_id) SELECT 'n' || g, '1', 's' FROM generate_series(1, $1::int) g", [MAX_LINKS - 1]);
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
