import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type * as http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bounty } from '@holoscript/framework';

/** A bounty stays what it was: after a restart, and when two servers change it. */

vi.mock('../team-room', () => ({
  broadcastToTeam: vi.fn(),
  broadcastToRoom: vi.fn(),
  handleTeamRoomConnection: vi.fn(),
}));

import { handleHoloMeshRoute } from '../http-routes';
import {
  agentKeyStore,
  agentTeamIndex,
  bountyGovernanceStore,
  bountySubmissionStore,
  teamStore,
} from '../state';
import { PostgresTeamStoreBackend, TeamStore } from '../team-store';
import type { Team } from '../types';
import { FakeDatabase, withTeamDatabase } from './fake-team-database';

const TEAM = 'team_bounties';
const API = '/api/holomesh/bounties';
/** What every version before this one saved for a team with two bounties. */
const EMPTY_SAVE = { bounties: {}, nextId: 3, config: {} };

let fake = new FakeDatabase();
const seed = (id = TEAM, extra: object = {}) =>
  fake.rows.set(
    id,
    JSON.stringify({
      id,
      name: id,
      visibility: 'public',
      ownerId: 'ann',
      members: ['ann', 'bob'].map((agentId) => ({ agentId, agentName: agentId, role: 'owner' })),
      maxSlots: 5,
      taskBoard: [{ id: 't1', title: 'Work', status: 'open', priority: 3 }],
      doneLog: [],
      ...extra,
    })
  );
const saved = (id = TEAM) => JSON.parse(fake.rows.get(id)!).bounties as Bounty[];
const restart = async () => {
  teamStore.clear();
  await teamStore.loadAll();
};

const send = async (method: string, path: string, body?: object, who = 'ann') => {
  const req = Object.assign(new PassThrough(), {
    headers: { authorization: `Bearer key-${who}` },
    method,
    url: path,
  });
  req.end(body ? JSON.stringify(body) : undefined);
  const res = { status: 0, body: {} as Record<string, any>, headersSent: false };
  const out = Object.assign(res, {
    setHeader: () => undefined,
    writeHead: (code: number) => ((res.status = code), out),
    end: (text?: string) => ((res.body = text ? JSON.parse(text) : {}), out),
  });
  await handleHoloMeshRoute(req as unknown as http.IncomingMessage, out as never, path);
  return res;
};
const create = async (teamId = TEAM) => {
  const made = await send('POST', API, { teamId, taskId: 't1', amount: 5, currency: 'credits' });
  expect(made.status).toBe(201);
  return made.body.bounty.id as string;
};
/** Another server, changing the bounty with its own copy of the team. */
const otherServer = () =>
  new TeamStore(new PostgresTeamStoreBackend(fake.pool()), true) as TeamStore;
const elsewhere = async (change: (team: Team) => void) => {
  const other = otherServer();
  change((await other.getFresh(TEAM))!);
  await other.persist(TEAM);
};
/** Let `change` land on the other server right before this server's next save. */
const beforeNextSave = (change: (team: Team) => void) => {
  const real = PostgresTeamStoreBackend.prototype.set;
  const spy = vi.spyOn(PostgresTeamStoreBackend.prototype, 'set');
  spy.mockImplementationOnce(async function (this: PostgresTeamStoreBackend, ...args) {
    spy.mockRestore();
    await elsewhere(change);
    return real.apply(this, args);
  });
};
const pay = (team: Team) =>
  Object.assign((team.bounties as Bounty[])[0], {
    status: 'completed',
    completedAt: '2026-01-01T00:00:00.000Z',
  });
const onDatabase = (name: string, run: () => Promise<void>) =>
  it(name, () =>
    withTeamDatabase(fake, async () => {
      await restart();
      await run();
    })
  );

beforeEach(() => {
  fake = new FakeDatabase();
  seed();
  vi.stubEnv('HOLOMESH_SIGNING_GRACE', '1');
  for (const id of ['ann', 'bob']) {
    const agent = { id, apiKey: `key-${id}`, name: id, walletAddress: '0x1' };
    agentKeyStore.set(`key-${id}`, agent as never);
    agentTeamIndex.set(id, [TEAM]);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const store of [agentKeyStore, agentTeamIndex, bountyGovernanceStore, bountySubmissionStore])
    (store as Map<string, unknown>).clear();
});

describe('after a restart', () => {
  onDatabase('a bounty is still there, and can be claimed, handed in and paid once', async () => {
    const id = await create();
    const other = await create();
    await restart();
    expect((await send('GET', `${API}?teamId=${TEAM}`)).body.count).toBe(2);
    expect((await send('POST', `${API}/${id}/claim`, {}, 'bob')).status).toBe(200);
    await restart();
    const claimed = await send('GET', `${API}/${id}/lifecycle`);
    expect(claimed.body.bounty).toMatchObject({
      status: 'claimed',
      claimedBy: 'bob',
      createdBy: 'ann',
      taskId: 't1',
      reward: { amount: 5, currency: 'credits' },
    });
    // Not up for grabs again.
    expect((await send('POST', `${API}/${id}/claim`, {}, 'ann')).status).toBe(400);
    expect((await send('POST', `${API}/${id}/submit`, { solution: 's' }, 'bob')).status).toBe(201);
    expect((await send('POST', `${API}/${id}/payout`, {})).body.payout.amount).toBe(5);
    await restart();
    expect((await send('POST', `${API}/${id}/submit`, { solution: 'x' }, 'bob')).status).toBe(201);
    const again = await send('POST', `${API}/${id}/payout`, {});
    expect([again.status, again.body.error]).toEqual([400, 'Bounty is completed, not claimed']);
    expect(saved().map((b) => [b.id, b.status])).toEqual([
      [id, 'completed'],
      [other, 'open'],
    ]);
  });

  onDatabase('a new bounty does not get the number, votes or work of an old one', async () => {
    seed('team_two');
    await restart();
    const ids = [await create(), await create('team_two')];
    await restart();
    ids.push(await create(), await create('team_two'));
    expect(new Set(ids).size).toBe(4);
  });

  onDatabase('a team saved without its bounties loads, and takes new ones', async () => {
    seed(TEAM, { bounties: EMPTY_SAVE });
    seed('team_two');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await restart();
    for (const path of [API, `${API}?teamId=${TEAM}`]) {
      expect((await send('GET', path)).body).toMatchObject({ success: true, count: 0 });
    }
    for (const page of ['discover', 'guilds']) {
      expect((await send('GET', `/api/holomesh/${page}`)).body.guilds.length).toBe(2);
    }
    expect((await send('GET', `${API}/none/lifecycle`)).status).toBe(404);
    // Only reading leaves the trace of the loss alone.
    expect(saved()).toEqual(EMPTY_SAVE);
    const inOther = await create('team_two');
    expect((await send('POST', `${API}/${inOther}/claim`, {})).status).toBe(200);
    const id = await create();
    expect(saved().map((b) => b.id)).toEqual([id]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('2 earlier bounties were never'));
  });

  it('a server without a database keeps them too', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'holomesh-bounties-'));
    vi.stubEnv('HOLOMESH_DATA_DIR', folder);
    vi.stubEnv('DATABASE_URL', '');
    const start = async () => {
      vi.resetModules();
      const state = await import('../state');
      const { bountiesOf, bountiesToAddTo } = await import('../bounties');
      return { ...state, bountiesOf, bountiesToAddTo };
    };
    try {
      let server = await start();
      server.teamStore.set(TEAM, { id: TEAM, members: [], bounties: EMPTY_SAVE } as never);
      const reward = { amount: 5, currency: 'credits' } as const;
      const made = server
        .bountiesToAddTo(server.teamStore.get(TEAM)!)
        .createBounty('t1', reward, 'ann');
      server.bountiesOf(server.teamStore.get(TEAM)!).claimBounty(made.id, 'bob');
      server.persistTeamStore();
      server = await start();
      await server.initStores();
      expect(server.bountiesOf(server.teamStore.get(TEAM)!).list()).toEqual([
        { ...made, status: 'claimed', claimedBy: 'bob' },
      ]);
    } finally {
      vi.resetModules();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('two servers', () => {
  onDatabase('keep both new bounties', async () => {
    beforeNextSave((team) => {
      team.bounties = [{ id: 'bounty_theirs', taskId: 't1', status: 'open' } as Bounty];
    });
    const id = await create();
    expect(
      saved()
        .map((b) => b.id)
        .sort()
    ).toEqual([id, 'bounty_theirs'].sort());
  });

  onDatabase('see what the other one did before they act', async () => {
    const id = await create();
    await elsewhere((team) => {
      Object.assign(team.bounties![0], { status: 'claimed', claimedBy: 'bob' });
      team.bounties!.push({ id: 'bounty_theirs', taskId: 't1', status: 'open' } as Bounty);
    });
    expect((await send('POST', `${API}/${id}/claim`, {})).status).toBe(400);
    expect((await send('GET', `${API}/${id}/lifecycle`)).body.lifecycle.claimedBy).toBe('bob');
    // One this server has never heard of.
    teamStore.clear();
    await teamStore.getFresh('other');
    expect((await send('POST', `${API}/bounty_theirs/claim`, {})).status).toBe(200);
  });

  onDatabase('give a bounty to one agent, and record no work for the other', async () => {
    const id = await create();
    beforeNextSave((team) =>
      Object.assign(team.bounties![0], { status: 'claimed', claimedBy: 'bob' })
    );
    const lost = await send('POST', `${API}/${id}/submit`, { solution: 'mine' });
    expect([lost.status, lost.body.code]).toEqual([409, 'team_changed']);
    expect(saved()[0].claimedBy).toBe('bob');
    expect(bountySubmissionStore.get(id)).toBeUndefined();
  });

  onDatabase('pay a bounty once', async () => {
    const id = await create();
    await send('POST', `${API}/${id}/submit`, { solution: 'done' }, 'bob');
    beforeNextSave(pay);
    const second = await send('POST', `${API}/${id}/payout`, {});
    expect([second.status, second.body.code]).toEqual([409, 'team_changed']);
    expect(second.body.error).toContain('completed by someone else');
    expect(saved()[0].completedAt).toBe('2026-01-01T00:00:00.000Z');
  });

  onDatabase('a payout that was not saved is not marked as paid', async () => {
    const id = await create();
    await send('POST', `${API}/${id}/submit`, { solution: 'done' }, 'bob');
    fake.failUpdate = true;
    await expect(send('POST', `${API}/${id}/payout`, {})).rejects.toThrow('update failed');
    fake.failUpdate = false;
    expect(bountySubmissionStore.get(id)![0].status).toBe('submitted');
    expect((await send('POST', `${API}/${id}/payout`, {})).status).toBe(200);
  });
});
