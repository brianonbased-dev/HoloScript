import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * One failed database call must not turn the shared state store into private
 * process memory. When it did, the daily generation budget read zero rows and
 * reopened in full, and every later audit row was lost at the next restart
 * while the write reported success.
 */
const { db, pool } = vi.hoisted(() => {
  type Row = { ns: string; handle: string; seq: number; data: unknown };
  const db = { down: false, rows: [] as Row[] };
  const query = async (sql: string, [ns, handle, json]: string[] = []) => {
    if (db.down) throw new Error('postgres unavailable');
    const mine = db.rows.filter((r) => r.ns === ns && r.handle === handle);
    if (sql.includes('CREATE TABLE')) return { rows: [] };
    if (sql.includes('MAX(seq)')) {
      const seq = Math.max(0, ...mine.map((r) => r.seq)) + 1;
      db.rows.push({ ns, handle, seq, data: JSON.parse(json) });
      return { rows: [] };
    }
    if (sql.startsWith('INSERT') || sql.startsWith('DELETE')) {
      const replacing = sql.startsWith('INSERT');
      db.rows = db.rows.filter((r) => !mine.includes(r) || (replacing && r.seq !== 0));
      if (replacing) db.rows.push({ ns, handle, seq: 0, data: JSON.parse(json) });
      return { rows: [] };
    }
    if (sql.includes('DISTINCT handle')) return { rows: db.rows.filter((r) => r.ns === ns) };
    if (sql.includes('seq = 0')) return { rows: mine.filter((r) => r.seq === 0) };
    if (sql.includes('ORDER BY seq')) return { rows: mine };
    throw new Error(`fake pool does not know: ${sql}`);
  };
  return { db, pool: { query, connect: async () => ({ query, release: () => undefined }) } };
});

vi.mock('../holomesh/state', async (original) => {
  const { PostgresStateStoreBackend } = await import('../holomesh/state-store');
  return {
    ...(await original<object>()),
    stateStore: new PostgresStateStoreBackend(pool as never),
  };
});

import { stateStore } from '../holomesh/state';
import { PostgresStateStoreBackend } from '../holomesh/state-store';
import {
  checkConsumerGlobalSpendCap,
  recordConsumerGeneration,
} from '../security/consumer-spend-guard';

describe('state store during a database outage', () => {
  beforeEach(() => {
    db.down = false;
    db.rows = [];
    process.env.HOLOSCRIPT_CONSUMER_GLOBAL_DAILY_CALL_CAP = '2';
  });

  it('keeps a spent daily budget closed during and after one failed read', async () => {
    await recordConsumerGeneration();
    await recordConsumerGeneration();
    expect((await checkConsumerGlobalSpendCap()).allowed).toBe(false);

    db.down = true;
    expect((await checkConsumerGlobalSpendCap()).allowed).toBe(false);

    db.down = false;
    const after = await checkConsumerGlobalSpendCap();
    expect(after).toMatchObject({ allowed: false, remaining: 0 });
  });

  it('writes to the database again once it is back', async () => {
    db.down = true;
    await expect(stateStore.append('audit', 'agent', { n: 1 })).rejects.toThrow(
      'postgres unavailable'
    );

    db.down = false;
    await stateStore.append('audit', 'agent', { n: 2 });
    expect(db.rows.map((r) => r.data)).toEqual([{ n: 2 }]);
  });

  it('recovers when the database was unreachable at startup', async () => {
    const store = new PostgresStateStoreBackend(pool as never);
    db.down = true;
    await expect(store.getAll('audit', 'agent')).rejects.toThrow('postgres unavailable');

    db.down = false;
    await expect(store.getAll('audit', 'agent')).resolves.toEqual([]);
  });

  it('still reports database storage to the health page after a failure', async () => {
    db.down = true;
    await expect(stateStore.getAll('audit', 'agent')).rejects.toThrow();
    expect((stateStore as PostgresStateStoreBackend).usesPostgres).toBe(true);
  });

  it.each([
    ['get', () => stateStore.get('audit', 'agent')],
    ['set', () => stateStore.set('audit', 'agent', {})],
    ['getAll', () => stateStore.getAll('audit', 'agent')],
    ['listHandles', () => stateStore.listHandles('audit')],
    ['delete', () => stateStore.delete('audit', 'agent')],
  ])('%s reports the failure instead of answering from memory', async (_name, call) => {
    db.down = true;
    await expect(call()).rejects.toThrow('postgres unavailable');
  });
});
