import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';
import { teamMessageStore, teamStore } from '../state';
import { PostgresTeamStoreBackend } from '../team-store';

/**
 * Stand-in for the one table team-store.ts uses. Rows are text, so two servers
 * never share an object by accident, and `FOR UPDATE` makes a second locker
 * wait for COMMIT as PostgreSQL does.
 */
export class FakeDatabase {
  rows = new Map<string, string>();
  down = false;
  failUpdate = false;
  destroyed = 0;
  private lockTail = Promise.resolve();

  private run(sql: string, args: unknown[], staged: Map<string, string>) {
    const id = args[0] as string;
    const current = () => staged.get(id) ?? this.rows.get(id);
    if (/^INSERT/.test(sql) && /DO NOTHING/.test(sql)) {
      if (current() === undefined) staged.set(id, '{}');
    } else if (/^INSERT/.test(sql)) {
      staged.set(id, args[1] as string);
    } else if (/^UPDATE/.test(sql)) {
      if (this.failUpdate) throw new Error('update failed');
      const next = /jsonb_set/.test(sql)
        ? { ...JSON.parse(current()!), messages: JSON.parse(args[1] as string) }
        : JSON.parse(args[1] as string);
      staged.set(id, JSON.stringify(next));
    } else if (/^DELETE/.test(sql)) {
      this.rows.delete(id);
    } else if (/^SELECT id, data/.test(sql)) {
      return { rows: [...this.rows].map(([key, data]) => ({ id: key, data: JSON.parse(data) })) };
    } else if (/^SELECT/.test(sql)) {
      const text = current();
      if (text === undefined) return { rows: [] };
      const data = JSON.parse(text);
      return { rows: [{ data, messages: data.messages ?? null }] };
    }
    return { rows: [] };
  }

  pool(): Pool {
    const query = async (sql: string, args: unknown[] = []) => {
      await new Promise((resolve) => setImmediate(resolve));
      if (this.down) throw new Error('postgres unavailable');
      const staged = new Map<string, string>();
      const result = this.run(sql.trim(), args, staged);
      for (const [key, value] of staged) this.rows.set(key, value);
      return result;
    };
    const connect = async () => {
      if (this.down) throw new Error('postgres unavailable');
      let unlock: (() => void) | undefined;
      let staged = new Map<string, string>();
      const client = Object.assign(new EventEmitter(), {
        query: async (sql: string, args: unknown[] = []) => {
          await new Promise((resolve) => setImmediate(resolve));
          const text = sql.trim();
          if (/FOR UPDATE/.test(text) && !unlock) {
            const previous = this.lockTail;
            this.lockTail = new Promise((resolve) => (unlock = resolve));
            await previous;
          }
          if (text === 'COMMIT') {
            for (const [key, value] of staged) this.rows.set(key, value);
            staged = new Map();
            unlock?.();
            unlock = undefined;
          }
          return this.run(text, args, staged);
        },
        release: (destroy?: boolean) => {
          if (destroy) this.destroyed += 1;
          unlock?.();
          unlock = undefined;
        },
      });
      return client;
    };
    return { query, connect, end: async () => undefined } as unknown as Pool;
  }
}

/** Point the process-wide team store at `database` while `run` executes. */
export async function withTeamDatabase(
  database: FakeDatabase,
  run: () => Promise<void>
): Promise<void> {
  const internals = teamStore as unknown as { backend: unknown; usePostgres: boolean };
  const before = { backend: internals.backend, usePostgres: internals.usePostgres };
  Object.assign(internals, {
    backend: new PostgresTeamStoreBackend(database.pool()),
    usePostgres: true,
  });
  try {
    await run();
  } finally {
    teamStore.clear();
    teamMessageStore.clear();
    Object.assign(internals, before);
  }
}
