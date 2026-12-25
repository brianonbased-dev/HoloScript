/**
 * The team-message-loss scenarios against a real PostgreSQL server.
 * Runs only when HOLOMESH_TEAM_POSTGRES_TEST_URL names a disposable database.
 */
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  PostgresTeamStoreBackend,
  TeamStore,
  createTeamStorePostgresPoolOptions,
} from '../team-store';
import { checkRoomRecord } from '../room-record';
import type { Team, TeamMessage } from '../types';

type Stored = Team & { messages?: TeamMessage[] };
const databaseUrl = process.env.HOLOMESH_TEAM_POSTGRES_TEST_URL;

describe.skipIf(!databaseUrl)('two servers and one team on PostgreSQL', () => {
  const pools: Pool[] = [];
  let teamId = '';
  let a: TeamStore;
  let b: TeamStore;

  const message = (id: string, second = 0, readBy?: string[]): TeamMessage => ({
    id,
    teamId,
    fromAgentId: 'a',
    fromAgentName: 'a',
    content: `it's "${id}" \\ ${'\u00e9'}`,
    messageType: 'text',
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
    ...(readBy ? { readBy } : {}),
  });
  const row = async () => {
    const { rows } = await pools[0].query('SELECT data FROM holomesh_teams WHERE id = $1', [
      teamId,
    ]);
    return rows[0]?.data as Stored | undefined;
  };
  const ids = async () => (await row())?.messages?.map((m) => m.id);

  beforeAll(() => {
    const server = () => {
      const pool = new Pool(createTeamStorePostgresPoolOptions(databaseUrl!));
      pools.push(pool);
      return new TeamStore(new PostgresTeamStoreBackend(pool), true);
    };
    a = server();
    b = server();
  });
  beforeEach(async () => {
    teamId = `team_loss_${randomUUID()}`;
    a.set(teamId, { id: teamId, name: 'T', members: [], taskBoard: [], messages: [] } as never);
    await a.persist(teamId);
  });
  afterEach(async () => {
    // Whatever a scenario did, each saved message has its line and the chain holds.
    const entries = await a.readRecord(teamId, 0, 1000);
    const messages = (await row())?.messages ?? [];
    expect(checkRoomRecord(entries, { messages }).errors).toEqual([]);
    expect(entries.map((entry) => entry.messageId).sort()).toEqual(
      messages.map((m) => m.id).sort()
    );
  });
  afterAll(async () => {
    await pools[0]?.query(`DELETE FROM holomesh_room_record WHERE team_id LIKE 'team_loss_%'`);
    await pools[0]?.query(`DELETE FROM holomesh_teams WHERE id LIKE 'team_loss_%'`);
    await Promise.all(pools.map((pool) => pool.end()));
  });

  it('keeps both messages when two servers save the whole team', async () => {
    const teamA = (await a.getFresh(teamId)) as Stored;
    const teamB = (await b.getFresh(teamId)) as Stored;
    teamA.messages!.push(message('from-a', 1));
    teamB.messages!.push(message('from-b', 2));
    await Promise.all([a.persist(teamId), b.persist(teamId)]);
    expect(await ids()).toEqual(['from-a', 'from-b']);
  });

  it('keeps 100 messages sent by two servers while both also save the whole team', async () => {
    await b.getFresh(teamId);
    await Promise.all(
      Array.from({ length: 100 }, async (_, n) => {
        const store = n % 2 ? a : b;
        await store.saveMessages(teamId, [message(`m${n}`, n)]);
        if (n % 10 === 0) await store.persist(teamId);
      })
    );
    expect(await ids()).toEqual(Array.from({ length: 100 }, (_, n) => `m${n}`));
  });

  it('sending a message leaves a task another server just added alone', async () => {
    const teamB = (await b.getFresh(teamId)) as Stored;
    teamB.taskBoard!.push({ id: 'task-b' } as never);
    await b.persist(teamId);
    await a.saveMessages(teamId, [message('from-a')]);
    expect((await row())!.taskBoard).toEqual([{ id: 'task-b' }]);
    expect((await row())!.messages![0].content).toBe(message('from-a').content);
  });

  it('keeps both readers when two servers mark one message read', async () => {
    await a.saveMessages(teamId, [message('m')]);
    await Promise.all([
      a.saveMessages(teamId, [message('m', 0, ['ann'])]),
      b.saveMessages(teamId, [message('m', 0, ['bob'])]),
    ]);
    expect((await row())!.messages![0].readBy!.sort()).toEqual(['ann', 'bob']);
  });

  it('two servers creating the same team keep both messages', async () => {
    await pools[0].query('DELETE FROM holomesh_teams WHERE id = $1', [teamId]);
    const base = { id: teamId, name: 'T', members: [] };
    a.set(teamId, { ...base, messages: [message('from-a', 1)] } as never);
    b.set(teamId, { ...base, messages: [message('from-b', 2)] } as never);
    await Promise.all([a.persist(teamId), b.persist(teamId)]);
    expect(await ids()).toEqual(['from-a', 'from-b']);
  });

  it('refuses a message for a team the database does not hold, and creates no row', async () => {
    await pools[0].query('DELETE FROM holomesh_teams WHERE id = $1', [teamId]);
    await expect(a.saveMessages(teamId, [message('m')])).rejects.toThrow('not saved');
    expect(await row()).toBeUndefined();
  });
});
