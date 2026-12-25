import { PassThrough } from 'node:stream';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GeoAnchorStore, PostgresGeoAnchorStoreBackend } from '../geo-anchor-store';
import { InviteStore, PostgresInviteStoreBackend } from '../invite-store';
import { PlayerStore, PostgresPlayerStoreBackend } from '../player-store';

/**
 * Invites, players and geo anchors keep PostgreSQL as their only home when
 * DATABASE_URL selects it. One failed call used to move a store to process
 * memory for good: a claimed invite could be claimed again, a revoked player
 * came back, and everything written afterwards was gone at the next restart.
 */
class Database {
  down = false;
  readonly rows = new Map<string, unknown>();
  private query = async (sql: string, args: unknown[] = []) => {
    if (this.down) throw new Error('postgres unavailable');
    const text = sql.trim();
    const id = args[0] as string;
    if (/^INSERT/.test(text)) this.rows.set(id, JSON.parse(args[1] as string));
    else if (/^DELETE/.test(text)) args.length ? this.rows.delete(id) : this.rows.clear();
    else if (/WHERE data->>'agentId'/.test(text)) {
      return { rows: [...this.rows.values()].map((data) => ({ data })) };
    } else if (/WHERE/.test(text)) {
      return { rows: this.rows.has(id) ? [{ data: this.rows.get(id) }] : [] };
    } else if (/^SELECT id/.test(text)) {
      return { rows: [...this.rows].map(([key, data]) => ({ id: key, data })) };
    }
    return { rows: [] };
  };
  readonly pool = {
    query: this.query,
    connect: async () => {
      if (this.down) throw new Error('postgres unavailable');
      return { query: this.query, release: () => undefined };
    },
  } as unknown as Pool;
}

const record = (id: string) => ({ id, token: id, agentId: 'a', persistent: true }) as never;

const stores = {
  invite: (db: Database) => {
    const store = new InviteStore(new PostgresInviteStoreBackend(db.pool), true);
    return {
      store,
      read: () => store.get('x'),
      write: () => store.set(record('x')),
      list: async () => (await store.listByAgent('a')).length,
    };
  },
  player: (db: Database) => {
    const store = new PlayerStore(new PostgresPlayerStoreBackend(db.pool), true);
    return {
      store,
      read: () => store.getFresh('x'),
      write: () => store.setDurable('x', record('x')),
      list: () => store.loadAll().then(() => store.size),
    };
  },
  geoAnchor: (db: Database) => {
    const store = new GeoAnchorStore(new PostgresGeoAnchorStoreBackend(db.pool), true);
    return {
      store,
      read: () => store.getFresh('x'),
      write: () => store.setDurable('x', record('x')),
      list: () => store.loadAll().then(() => store.size),
    };
  },
};

describe.each(Object.entries(stores))('%s store during a database outage', (_name, open) => {
  it.each(['read', 'write', 'list'] as const)(
    '%s reports the failure, then uses the database again',
    async (call) => {
      const db = new Database();
      const target = open(db);
      await target.write();

      db.down = true;
      await expect(target[call]()).rejects.toThrow('postgres unavailable');
      expect(target.store.usesPostgres).toBe(true);

      db.down = false;
      db.rows.set('y', record('y'));
      expect(await target.read()).toBeDefined();
      expect(await target.list()).toBe(2);
    }
  );

  it('recovers when the database was down as the server started', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const db = new Database();
    db.down = true;
    const target = open(db);
    await new Promise((resolve) => setTimeout(resolve, 10));
    await expect(target.read()).rejects.toThrow('postgres unavailable');
    db.down = false;
    await target.write();
    expect(await target.list()).toBe(1);
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});

describe('unsaved changes', () => {
  it('a player or anchor that could not be saved is not shown as saved', async () => {
    const db = new Database();
    db.down = true;
    for (const open of [stores.player, stores.geoAnchor]) {
      const { store, write } = open(db);
      await expect(write()).rejects.toThrow('postgres unavailable');
      expect(store.get('x')).toBeUndefined();
    }
  });

  it('a failed background write keeps the database as the home', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const db = new Database();
    const player = stores.player(db).store;
    const anchor = stores.geoAnchor(db).store;
    await player.loadAll();
    await anchor.loadAll();
    db.down = true;
    player.set('x', record('x'));
    player.delete('x');
    anchor.delete('x');
    anchor.clear();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect([player.usesPostgres, anchor.usesPostgres]).toEqual([true, true]);
  });
});

describe('server start', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it.each([
    ['does not write a new founder over a player list it could not read', true, 0],
    ['adds the founder to a player list that is really empty', false, 1],
  ])('%s', async (_name, fails, writes) => {
    vi.stubEnv('DATABASE_URL', 'postgres://unit-test/outage');
    vi.resetModules();
    const state = await import('../state');
    vi.spyOn(state.teamStore, 'loadAll').mockResolvedValue(undefined);
    vi.spyOn(state.playerStore, 'loadAll').mockImplementation(async () => {
      if (fails) throw new Error('postgres unavailable');
    });
    const set = vi.spyOn(state.playerStore, 'set').mockReturnValue(state.playerStore);
    await state.initStores();
    expect(set).toHaveBeenCalledTimes(writes);
  });
});

describe('answers while a player cannot be saved', () => {
  afterEach(() => vi.restoreAllMocks());

  it('claiming, adding and revoking a player fail instead of reporting success', async () => {
    const { inviteStore, playerStore } = await import('../state');
    const { handleInviteRoutes } = await import('../routes/invite-routes');
    const { handleHololandMcpTool } = await import('../../hololand-mcp-tools');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const db = new Database();
    const { store } = stores.player(db);
    await store.setDurable('p', { id: 'p', status: 'active' } as never);
    db.down = true;
    vi.spyOn(playerStore, 'set').mockImplementation((id, player) => {
      store.set(id, player);
      return playerStore;
    });
    vi.spyOn(playerStore, 'setDurable').mockImplementation(async (id, player) => {
      await store.setDurable(id, player);
      return playerStore;
    });
    vi.spyOn(playerStore, 'getFresh').mockResolvedValue({ id: 'p', status: 'active' } as never);
    vi.spyOn(inviteStore, 'get').mockResolvedValue({
      token: 't',
      agentId: 'a',
      expiresAt: '2999-01-01T00:00:00Z',
    } as never);
    const claimed = vi.spyOn(inviteStore, 'set').mockResolvedValue(undefined);

    const req = Object.assign(new PassThrough(), { headers: {}, method: 'POST' });
    req.end(JSON.stringify({ name: 'New Player', playerName: 'New Player' }));
    const res = { setHeader() {}, writeHead() {}, end() {} };
    await expect(
      handleInviteRoutes(req as never, res as never, '/api/hololand/invite/t/claim', 'POST')
    ).rejects.toThrow('postgres unavailable');
    expect(claimed).not.toHaveBeenCalled();
    await expect(
      handleHololandMcpTool('hololand_provision_player', { name: 'New Player' })
    ).rejects.toThrow('postgres unavailable');
    await expect(
      handleHololandMcpTool('hololand_revoke_player', { playerId: 'p' })
    ).rejects.toThrow('postgres unavailable');
  });
});
