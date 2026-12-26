import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Team messages must survive a second server and a restart.
 *
 * Two servers share one team row. `FakeDatabase` keeps that row as text, so no
 * object is shared by accident, and it honours `FOR UPDATE`. The first group also
 * runs against a real server in team-message-loss.postgres.test.ts.
 */

vi.mock('../team-room', () => ({ broadcastToTeam: vi.fn(), broadcastToRoom: vi.fn() }));

import { createHmac } from 'node:crypto';
import { PassThrough } from 'node:stream';
import type * as http from 'node:http';
import {
  agentKeyStore,
  persistTeamDurable,
  persistTeamStore,
  reloadTeam,
  teamMessageStore,
} from '../state';
import { addTeamMessage } from '../team-message-merge';
import { mergeTeamMessagesById } from '../team-message-union';
import { PostgresTeamStoreBackend, TeamStore } from '../team-store';
import { FakeDatabase, withTeamDatabase } from './fake-team-database';
import type { Team, TeamMessage } from '../types';

type Stored = Team & { messages?: TeamMessage[] };
const TEAM = 'team_loss';
const database = { current: new FakeDatabase() };

function message(id: string, second = 0, extra: Partial<TeamMessage> = {}): TeamMessage {
  return {
    id,
    teamId: TEAM,
    fromAgentId: 'a',
    fromAgentName: 'a',
    content: id,
    messageType: 'text',
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString(),
    ...extra,
  };
}

function team(extra: Partial<Stored> = {}): Stored {
  return { id: TEAM, name: 'T', members: [], taskBoard: [], messages: [], ...extra } as never;
}

const server = () => new TeamStore(new PostgresTeamStoreBackend(database.current.pool()), true);
const row = () => JSON.parse(database.current.rows.get(TEAM)!) as Stored;
const ids = () => (row().messages ?? []).map((m) => m.id);

afterEach(() => vi.unstubAllEnvs());

describe('two servers and one team', () => {
  beforeEach(() => {
    database.current = new FakeDatabase();
    database.current.rows.set(TEAM, JSON.stringify(team()));
  });

  it('keeps both messages when two servers save the whole team', async () => {
    const [a, b] = [server(), server()];
    const teamA = (await a.getFresh(TEAM)) as Stored;
    const teamB = (await b.getFresh(TEAM)) as Stored;
    teamA.messages!.push(message('from-a', 1));
    teamB.messages!.push(message('from-b', 2));
    await Promise.all([a.persist(TEAM), b.persist(TEAM)]);
    expect(ids()).toEqual(['from-a', 'from-b']);
  });

  it('keeps every message when two servers send at the same time', async () => {
    const [a, b] = [server(), server()];
    await Promise.all(
      Array.from({ length: 20 }, (_, n) =>
        (n % 2 ? a : b).saveMessages(TEAM, [message(`m${n}`, n)])
      )
    );
    expect(ids()).toEqual(Array.from({ length: 20 }, (_, n) => `m${n}`));
  });

  it('sending a message leaves a task another server just added alone', async () => {
    const [a, b] = [server(), server()];
    await a.getFresh(TEAM);
    const teamB = (await b.getFresh(TEAM)) as Stored;
    teamB.taskBoard!.push({ id: 'task-b' } as never);
    await b.persist(TEAM);
    await a.saveMessages(TEAM, [message('from-a')]);
    expect(row().taskBoard).toEqual([{ id: 'task-b' }]);
    expect(ids()).toEqual(['from-a']);
  });

  it('keeps both readers when two servers mark one message read', async () => {
    const [a, b] = [server(), server()];
    await a.saveMessages(TEAM, [message('m')]);
    await Promise.all([
      a.saveMessages(TEAM, [message('m', 0, { readBy: ['ann'], readAt: '2026-01-02' })]),
      b.saveMessages(TEAM, [message('m', 0, { readBy: ['bob'], readAt: '2026-01-03' })]),
    ]);
    expect(row().messages![0].readBy!.sort()).toEqual(['ann', 'bob']);
    expect(row().messages![0].readAt).toBe('2026-01-03');
  });

  it('two servers creating the same team keep both messages', async () => {
    database.current.rows.clear();
    const [a, b] = [server(), server()];
    a.set(TEAM, team({ messages: [message('from-a', 1)] }));
    b.set(TEAM, team({ messages: [message('from-b', 2)] }));
    await Promise.all([a.persist(TEAM), b.persist(TEAM)]);
    expect(ids()).toEqual(['from-a', 'from-b']);
  });

  it('refuses a message for a team the database does not hold', async () => {
    database.current.rows.clear();
    await expect(server().saveMessages(TEAM, [message('m')])).rejects.toThrow('not saved');
  });

  it('a failed save reports the failure, changes nothing and drops the connection', async () => {
    const a = server();
    await a.getFresh(TEAM);
    database.current.failUpdate = true;
    await expect(a.saveMessages(TEAM, [message('m')])).rejects.toThrow('update failed');
    expect(ids()).toEqual([]);
    expect(database.current.destroyed).toBe(1);
    database.current.failUpdate = false;
    await a.saveMessages(TEAM, [message('m')]);
    expect(ids()).toEqual(['m']);
  });

  it('writes from one server land in order, so a delete is not undone', async () => {
    const a = server();
    a.set(TEAM, team({ name: 'first' }));
    a.set(TEAM, team({ name: 'second' }));
    await a.persist(TEAM);
    expect(row().name).toBe('second');
    a.set(TEAM, team());
    a.delete(TEAM);
    await vi.waitFor(() => expect(database.current.rows.has(TEAM)).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(database.current.rows.has(TEAM)).toBe(false);
  });
});

it('keeps the newest 500 messages', () => {
  const many = Array.from({ length: 510 }, (_, n) => message(`m${n}`, n));
  const kept = mergeTeamMessagesById(many.slice(0, 300), many.slice(300));
  expect(kept).toHaveLength(500);
  expect(kept[0].id).toBe('m10');
});

describe('this server, sharing its team with another one', () => {
  beforeEach(() => {
    database.current = new FakeDatabase();
    database.current.rows.set(TEAM, JSON.stringify(team()));
  });

  class Res {
    status = 0;
    body = '';
    setHeader() {}
    writeHead(code: number) {
      this.status = code;
      return this;
    }
    end(chunk?: string) {
      this.body = chunk ?? '';
      return this;
    }
  }
  const request = (body: string, headers: Record<string, string>) => {
    const stream = Object.assign(new PassThrough(), { headers, method: 'POST' });
    stream.end(body);
    return stream as unknown as http.IncomingMessage;
  };

  it.each([
    ['persistTeamDurable', () => persistTeamDurable(TEAM)],
    ['persistTeamStore', async () => persistTeamStore()],
  ])('%s saves messages held only in the side list', async (_name, save) => {
    await withTeamDatabase(database.current, async () => {
      await reloadTeam(TEAM);
      teamMessageStore.set(TEAM, [message('review-request')]);
      await save();
      await vi.waitFor(() => expect(ids()).toEqual(['review-request']));
    });
  });

  it('sending does not write back an old task board', async () => {
    await withTeamDatabase(database.current, async () => {
      await reloadTeam(TEAM);
      const elsewhere = server();
      const theirs = (await elsewhere.getFresh(TEAM)) as Stored;
      theirs.taskBoard!.push({ id: 'task-b' } as never);
      await elsewhere.persist(TEAM);
      await addTeamMessage(TEAM, message('mine'));
      expect(row().taskBoard).toEqual([{ id: 'task-b' }]);
      expect(ids()).toEqual(['mine']);
    });
  });

  it('marks a message read that another server received', async () => {
    const { handleBoardRoutes } = await import('../routes/board-routes');
    const reader = { id: 'agent-reader', name: 'reader', apiKey: 'reader-test-key' };
    agentKeyStore.set(reader.apiKey, reader as never);
    database.current.rows.set(
      TEAM,
      JSON.stringify(
        team({
          members: [{ agentId: reader.id, agentName: reader.name, role: 'member' }] as never,
          messages: [message('elsewhere')],
        })
      )
    );
    try {
      await withTeamDatabase(database.current, async () => {
        const res = new Res();
        const path = `/api/holomesh/team/${TEAM}/messages/elsewhere/read`;
        const req = request('', { authorization: `Bearer ${reader.apiKey}` });
        await handleBoardRoutes(req, res as never, path, 'POST', path);
        expect(res.body).toContain('"read":true');
        expect(row().messages![0].readBy).toEqual([reader.id]);
      });
    } finally {
      agentKeyStore.delete(reader.apiKey);
    }
  });

  it('saves a Railway notice', async () => {
    vi.stubEnv('RAILWAY_WEBHOOK_SECRET', 'railway-test');
    vi.resetModules();
    const { withTeamDatabase: withFreshState } = await import('./fake-team-database');
    const { handleWebhookRoutes } = await import('../routes/webhook-routes');
    const { reloadTeam: reload } = await import('../state');
    await withFreshState(database.current, async () => {
      await reload(TEAM);
      const url = `/webhook/railway?token=railway-test&team=${TEAM}`;
      const res = new Res();
      const body = JSON.stringify({ type: 'MONITOR', status: 'TRIGGERED' });
      await handleWebhookRoutes(request(body, {}), res as never, '/webhook/railway', 'POST', url);
      expect(res.status).toBe(200);
      expect(row().messages![0]).toMatchObject({ fromAgentId: 'railway-webhook' });
    });
  });

  it('saves a GitHub notice', async () => {
    vi.stubEnv('HOLOMESH_TEAM_ID', TEAM);
    vi.stubEnv('GITHUB_WEBHOOK_SECRET', 'github-test');
    vi.stubEnv('HOLOCI_WEBHOOK_SECRETS', undefined);
    vi.resetModules();
    const { withTeamDatabase: withFreshState } = await import('./fake-team-database');
    const { handleGithubWebhookRoutes } = await import('../routes/github-webhook-routes');
    const { reloadTeam: reload } = await import('../state');
    const { connectHoloMesh } = await import('../connections');
    connectHoloMesh({
      checkRunner: {
        build: () => ({ workload: { id: 'w', jobs: [] }, contexts: ['holo-ci/type-check'] }),
        postStatuses: async () => undefined,
        submit: async () => ({ ok: true, workloadId: 'w', jobIdToGate: {} }),
        pollAndReport: async () => undefined,
      },
    });
    await withFreshState(database.current, async () => {
      await reload(TEAM);
      const body = JSON.stringify({
        ref: 'refs/heads/main',
        after: '0123456789abcdef0123456789abcdef01234567',
        repository: { full_name: 'brianonbased-dev/HoloScript' },
        pusher: { name: 'agent' },
        head_commit: { message: 'push' },
      });
      const signature = createHmac('sha256', 'github-test').update(body).digest('hex');
      const req = request(body, {
        'x-github-event': 'push',
        'x-hub-signature-256': `sha256=${signature}`,
      });
      await handleGithubWebhookRoutes(req, new Res() as never, '/webhook/github', 'POST');
      await vi.waitFor(() =>
        expect(row().messages![0]).toMatchObject({ fromAgentId: 'github-webhook' })
      );
    });
  });
});
