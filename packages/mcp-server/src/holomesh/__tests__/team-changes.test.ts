import { randomUUID } from 'node:crypto';
import { PassThrough } from 'node:stream';
import type * as http from 'node:http';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Two servers, or two requests on one server, change one team at the same time.
 * The scenarios run on a stand-in database, and also on a real PostgreSQL when
 * HOLOMESH_TEAM_POSTGRES_TEST_URL names a disposable one.
 */

vi.mock('../team-room', () => ({ broadcastToTeam: vi.fn(), broadcastToRoom: vi.fn() }));

import { handleBoardTool } from '../board-tools';
import { handleHoloMeshRoute } from '../http-routes';
import { agentKeyStore } from '../state';
import { TeamChangedError, combine, sameJson } from '../team-changes';
import {
  PostgresTeamStoreBackend,
  TeamStore,
  createTeamStorePostgresPoolOptions,
} from '../team-store';
import type { Team, TeamMessage, TeamTask } from '../types';
import { FakeDatabase, withTeamDatabase } from './fake-team-database';

type Stored = Team & { messages?: TeamMessage[] };
const databaseUrl = process.env.HOLOMESH_TEAM_POSTGRES_TEST_URL;

const DONE_WHEN = '## Done when:\n- it works';
const task = (id: string, extra: Partial<TeamTask> = {}) =>
  ({
    id,
    title: `Title ${id}`,
    description: DONE_WHEN,
    status: 'open',
    priority: 5,
    ...extra,
  }) as TeamTask;
const member = (agentId: string, role = 'member') => ({ agentId, agentName: agentId, role });
const claim = (team: Team, id: string, who: string) =>
  Object.assign(
    team.taskBoard!.find((t) => t.id === id)!,
    {
      status: 'claimed',
      claimedBy: who,
      claimedByName: who,
    }
  );
const finish = (team: Team, id: string) => {
  team.taskBoard = team.taskBoard!.filter((t) => t.id !== id);
  team.doneLog!.push({ taskId: id, title: id, completedBy: 'x', timestamp: '', summary: '' });
};

let fake = new FakeDatabase();
const pools: Pool[] = [];
const databases: [string, boolean, () => Pool][] = [
  ['the stand-in database', true, () => fake.pool()],
  [
    'a real PostgreSQL',
    Boolean(databaseUrl),
    () => {
      const pool = new Pool(createTeamStorePostgresPoolOptions(databaseUrl!));
      pools.push(pool);
      return pool;
    },
  ],
];

for (const [name, available, connect] of databases) {
  describe.skipIf(!available)(`two servers on ${name}`, () => {
    let id = '';
    let a: TeamStore;
    let b: TeamStore;
    let teamA: Stored;
    let teamB: Stored;
    const server = () => new TeamStore(new PostgresTeamStoreBackend(connect()), true);
    const row = async () => (await a.getFresh(id)) as Stored;
    const tasks = async () => (await row()).taskBoard!.map((t) => t.id);
    const both = () => Promise.all([a.persist(id), b.persist(id)]);

    beforeEach(async () => {
      fake = new FakeDatabase();
      id = `team_changes_${randomUUID()}`;
      a = server();
      b = server();
      a.set(id, {
        id,
        name: 'T',
        maxSlots: 4,
        members: [member('ann', 'owner'), member('bob')],
        taskBoard: [task('t1'), task('t2'), task('t3')],
        doneLog: [],
        roomConfig: { objective: 'o', slotRoles: ['coder', 'tester'] },
      } as never);
      await a.persist(id);
      teamA = (await a.getFresh(id)) as Stored;
      teamB = (await b.getFresh(id)) as Stored;
    });
    afterAll(async () => {
      await pools[0]?.query(`DELETE FROM holomesh_teams WHERE id LIKE 'team_changes_%'`);
      await Promise.all(pools.splice(0).map((pool) => pool.end()));
    });

    it('keep both new tasks, in the order they were added', async () => {
      teamA.taskBoard!.push(task('a1'), task('a2'));
      teamB.taskBoard!.push(task('b1'));
      await a.persist(id);
      await b.persist(id);
      expect(await tasks()).toEqual(['t1', 't2', 't3', 'a1', 'a2', 'b1']);
      // The server that saved sees the other one's task without asking again.
      expect(teamB.taskBoard!.map((t) => t.id)).toContain('a1');
    });

    it('keep 60 tasks added at the same time', async () => {
      await Promise.all(
        Array.from({ length: 60 }, async (_, n) => {
          const [store, team] = n % 2 ? [a, teamA] : [b, teamB];
          if (n % 7 === 0) await store.getFresh(id);
          team.taskBoard!.push(task(`n${n}`));
          await store.persist(id);
        })
      );
      expect((await tasks()).length).toBe(63);
    });

    it('keep two members who join at once, a new role, and a removal', async () => {
      teamA.members.push(member('cat') as never);
      teamA.members[1].role = 'lead' as never;
      teamB.members.push(member('dan') as never);
      await both();
      expect((await row()).members.map((m) => `${m.agentId}:${m.role}`).sort()).toEqual([
        'ann:owner',
        'bob:lead',
        'cat:member',
        'dan:member',
      ]);

      await b.getFresh(id);
      teamA.members = teamA.members.filter((m) => m.agentId !== 'bob');
      await a.persist(id);
      // This server has not heard of the removal. Its save must not undo it.
      teamB.members.find((m) => m.agentId === 'bob')!.role = 'owner' as never;
      teamB.name = 'New name';
      await b.persist(id);
      expect((await row()).members.map((m) => m.agentId)).not.toContain('bob');
      expect((await row()).name).toBe('New name');
    });

    it('keep different fields of one task and one setting', async () => {
      teamA.taskBoard![0].title = 'New title';
      teamB.taskBoard![0].priority = 1;
      teamA.roomConfig!.objective = 'new';
      teamB.roomConfig!.slotRoles = ['tester', 'coder'];
      await both();
      const saved = await row();
      expect(saved.taskBoard![0]).toMatchObject({ title: 'New title', priority: 1 });
      expect(saved.roomConfig).toEqual({ objective: 'new', slotRoles: ['tester', 'coder'] });
    });

    it('give one task to one of two agents, and tell the other', async () => {
      claim(teamA, 't1', 'ann');
      claim(teamB, 't1', 'bob');
      teamB.doneLog!.push({ taskId: 'side', title: 'side' } as never);
      await a.persist(id);
      await expect(b.persist(id)).rejects.toThrow(/Title t1.*changed to claimed by ann/);
      expect((await row()).taskBoard![0].claimedBy).toBe('ann');

      // Nothing of the refused change is left to slip in with a later save.
      await b.getFresh(id);
      teamB.name = 'Later';
      await b.persist(id);
      const saved = await row();
      expect(saved).toMatchObject({ name: 'Later', doneLog: [] });
      expect(teamB.taskBoard![0].claimedBy).toBe('ann');
    });

    it('refuse work on a task that is gone, and finishing one that changed hands', async () => {
      finish(teamA, 't1');
      claim(teamA, 't2', 'ann');
      await a.persist(id);
      claim(teamB, 't1', 'bob');
      await expect(b.persist(id)).rejects.toThrow(TeamChangedError);
      finish(teamB, 't2');
      await expect(b.persist(id)).rejects.toThrow(/changed to claimed by ann/);
      const saved = await row();
      expect(saved.taskBoard!.map((t) => t.id)).toEqual(['t2', 't3']);
      expect(saved.doneLog!.map((d) => d.taskId)).toEqual(['t1']);
    });

    it('list a task once when both finish it', async () => {
      finish(teamA, 't1');
      finish(teamB, 't1');
      await both();
      expect(await tasks()).toEqual(['t2', 't3']);
      expect((await row()).doneLog!.map((d) => d.taskId)).toEqual(['t1']);
    });

    it('do not let two agents take the last place', async () => {
      teamA.members.push(member('cat') as never);
      await a.persist(id);
      await b.getFresh(id);
      teamA.members.push(member('dan') as never);
      teamB.members.push(member('eve') as never);
      await a.persist(id);
      await expect(b.persist(id)).rejects.toThrow('last place');
      expect((await row()).members.map((m) => m.agentId)).toEqual(['ann', 'bob', 'cat', 'dan']);
      // A team that is already over its limit can still be changed.
      teamA.maxSlots = 2;
      await a.persist(id);
      teamB.name = 'Still works';
      await b.persist(id);
      expect((await row()).name).toBe('Still works');
    });
  });
}

describe('requests on one server', () => {
  const TEAM = 'team_one_server';
  const seed = (extra: Partial<Stored> = {}) =>
    fake.rows.set(
      TEAM,
      JSON.stringify({
        id: TEAM,
        name: 'T',
        ownerId: 'agent_a',
        members: [member('agent_a', 'owner'), member('agent_b')],
        maxSlots: 5,
        taskBoard: [task('t1'), task('t2')],
        doneLog: [],
        ...extra,
      })
    );
  const row = () => JSON.parse(fake.rows.get(TEAM)!) as Stored;
  /** Another server, whose change lands between this server's read and its save. */
  const elsewhere = async (change: (team: Stored) => void) => {
    const other = new TeamStore(new PostgresTeamStoreBackend(fake.pool()), true);
    change((await other.getFresh(TEAM)) as Stored);
    await other.persist(TEAM);
  };
  const store = () =>
    new TeamStore(new PostgresTeamStoreBackend(fake.pool()), true) as unknown as TeamStore & {
      backend: PostgresTeamStoreBackend;
    };

  beforeEach(() => {
    fake = new FakeDatabase();
    seed();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    agentKeyStore.clear();
  });

  it('a request still holding the team keeps its change when another one reloads', async () => {
    const s = store();
    const team = (await s.getFresh(TEAM))!;
    const held = team.taskBoard![0];
    await elsewhere((theirs) => theirs.taskBoard!.push(task('theirs')));
    const again = await s.getFresh(TEAM);
    expect(again).toBe(team);
    expect(team.taskBoard![0]).toBe(held);
    held.title = 'Held';
    team.members.push(member('late') as never);
    await s.getFresh(TEAM);
    await s.persist(TEAM);
    expect(row().taskBoard!.map((t) => t.title)).toEqual(['Held', 'Title t2', 'Title theirs']);
    expect(row().members.map((m) => m.agentId)).toContain('late');
  });

  it('a read asked for after a save shows that save, and waiting reads share one query', async () => {
    const s = store();
    const team = (await s.getFresh(TEAM))!;
    const get = vi.spyOn(s.backend, 'get');
    team.name = 'Saved';
    const saving = s.persist(TEAM);
    const reads = Promise.all([s.getFresh(TEAM), s.getFresh(TEAM), s.getFresh(TEAM)]);
    await elsewhere((theirs) => (theirs.description = 'theirs'));
    await saving;
    await reads;
    expect(get).toHaveBeenCalledTimes(1);
    await s.getFresh(TEAM);
    expect(team).toMatchObject({ name: 'Saved', description: 'theirs' });
  });

  it('a slow read does not bring back what was there before a save', async () => {
    const s = store();
    const team = (await s.getFresh(TEAM))!;
    const get = s.backend.get.bind(s.backend);
    vi.spyOn(s.backend, 'get').mockImplementationOnce(async (id) => {
      const old = await get(id);
      await new Promise((resolve) => setTimeout(resolve, 50));
      return old;
    });
    const reading = s.getFresh(TEAM);
    await new Promise((resolve) => setTimeout(resolve, 10));
    team.name = 'Saved';
    await Promise.all([reading, s.persist(TEAM)]);
    expect(team.name).toBe('Saved');
  });

  it('a save that fails is taken back, and the one after it is not', async () => {
    const s = store();
    const team = (await s.getFresh(TEAM))!;
    fake.failUpdate = true;
    claim(team, 't1', 'agent_a');
    const failing = s.persist(TEAM);
    team.name = 'Kept';
    await expect(failing).rejects.toThrow('update failed');
    fake.failUpdate = false;
    expect(team.taskBoard![0].status).toBe('open');
    await s.persist(TEAM);
    expect(row()).toMatchObject({ name: 'Kept', taskBoard: [{ status: 'open' }, {}] });
  });

  it('a team whose first save failed is saved by the next one', async () => {
    const s = store();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    fake.failUpdate = true;
    s.set('team_new', { id: 'team_new', name: 'N', members: [member('x')] } as never);
    await expect(s.persist('team_new')).rejects.toThrow();
    fake.failUpdate = false;
    // Another server created it in the meantime.
    fake.rows.set('team_new', JSON.stringify({ id: 'team_new', members: [member('y')] }));
    await s.persist('team_new');
    expect(JSON.parse(fake.rows.get('team_new')!)).toMatchObject({
      name: 'N',
      members: [{ agentId: 'y' }, { agentId: 'x' }],
    });
  });

  it('the servers load every team at the start, and then save only changes', async () => {
    const s = store();
    await s.loadAll();
    await elsewhere((theirs) => {
      finish(theirs, 't1');
      theirs.taskBoard!.push(task('theirs'));
    });
    s.get(TEAM)!.name = 'After start';
    await s.persist(TEAM);
    expect(row().name).toBe('After start');
    expect(row().taskBoard!.map((t) => t.id)).toEqual(['t2', 'theirs']);
  });

  // ── What an agent sees ──

  const agent = (id: string) => {
    vi.stubEnv('HOLOMESH_SIGNING_GRACE', '1');
    agentKeyStore.set(`key-${id}`, {
      id,
      apiKey: `key-${id}`,
      name: id,
      walletAddress: '0x1',
    } as never);
  };
  const send = async (method: string, path: string, body?: object) => {
    const req = Object.assign(new PassThrough(), {
      headers: { authorization: 'Bearer key-agent_a' },
      method,
      url: path,
    });
    req.end(body ? JSON.stringify(body) : undefined);
    const res = { status: 0, body: {} as Record<string, unknown>, headersSent: false };
    const out = Object.assign(res, {
      setHeader: () => undefined,
      writeHead: (code: number) => ((res.status = code), out),
      end: (text?: string) => ((res.body = text ? JSON.parse(text) : {}), out),
    });
    await handleHoloMeshRoute(req as unknown as http.IncomingMessage, out as never, path);
    return res;
  };
  /** Let `change` land on another server right before this server's next save. */
  const beforeNextSave = (change: (team: Stored) => void) => {
    const real = PostgresTeamStoreBackend.prototype.set;
    const spy = vi.spyOn(PostgresTeamStoreBackend.prototype, 'set');
    spy.mockImplementationOnce(async function (this: PostgresTeamStoreBackend, ...args) {
      spy.mockRestore();
      await elsewhere(change);
      return real.apply(this, args);
    });
  };

  it('a web edit that loses gets 409 and a reason', async () => {
    await withTeamDatabase(fake, async () => {
      agent('agent_a');
      beforeNextSave((theirs) => finish(theirs, 't1'));
      const path = `/api/holomesh/team/${TEAM}/board/t1`;
      const { status, body } = await send('PATCH', path, { action: 'update', title: 'Mine' });
      expect([status, body.code]).toEqual([409, 'team_changed']);
      expect(body.error).toMatch(/Title t1.*finished or removed/);
      expect(row().taskBoard!.map((t) => t.id)).toEqual(['t2']);
    });
  });

  it('a tool claim that loses says who has the task', async () => {
    await withTeamDatabase(fake, async () => {
      agent('agent_a');
      beforeNextSave((theirs) => claim(theirs, 't1', 'agent_b'));
      const answer = await handleBoardTool('holomesh_board_claim', {
        team_id: TEAM,
        task_id: 't1',
        agent_id: 'agent_a',
        agent_name: 'agent_a',
      });
      expect(answer).toEqual({ error: expect.stringMatching(/claimed by agent_b/) });
      expect(row().taskBoard![0].claimedBy).toBe('agent_b');
    });
  });

  it('reading a board is never refused because its upkeep came second', async () => {
    const old = { status: 'claimed', claimedBy: 'agent_b', claimedAt: '2020-01-01T00:00:00.000Z' };
    for (const read of ['web', 'tool']) {
      seed({ taskBoard: [task('t1', old as never), task('t2')] });
      await withTeamDatabase(fake, async () => {
        agent('agent_a');
        beforeNextSave((theirs) => finish(theirs, 't1'));
        const answer =
          read === 'web'
            ? (await send('GET', `/api/holomesh/team/${TEAM}/board`)).body
            : ((await handleBoardTool('holomesh_board_list', { team_id: TEAM })) as object);
        expect(answer).toMatchObject({ success: true });
        expect(JSON.stringify(answer)).toContain('Title t2');
        expect(JSON.stringify(answer)).not.toContain('Title t1"');
        expect(row().taskBoard!.map((t) => t.id)).toEqual(['t2']);
      });
    }
  });
});

describe('combining two changes', () => {
  it('leaves every change of either side in place, whatever the shapes', () => {
    // Small random teams. Each side edits its own keys and items, so nothing may be lost.
    let state = 7;
    const random = (n: number) => (state = (state * 48271) % 2147483647) % n;
    for (let round = 0; round < 400; round += 1) {
      const size = random(6);
      const before = {
        list: Array.from({ length: size }, (_, n) => ({ id: `i${n}`, x: 0, y: 0 })),
        tags: Array.from({ length: random(4) }, (_, n) => `t${n}`),
        log: Array.from({ length: random(3) }, () => ({ note: 'same' })),
      };
      const [ours, theirs] = [structuredClone(before), structuredClone(before)];
      const gone = new Set<string>();
      const edited: [string, 'x' | 'y'][] = [];
      before.list.forEach((item, n) => {
        const side = n % 2 ? ours : theirs;
        const at = side.list.findIndex((i) => i.id === item.id);
        const act = random(3);
        if (act === 0) gone.add(side.list.splice(at, 1)[0].id);
        if (act === 1) {
          ours.list.find((i) => i.id === item.id)!.x = 1;
          theirs.list.find((i) => i.id === item.id)!.y = 1;
          edited.push([item.id, 'x'], [item.id, 'y']);
        }
      });
      ours.list.splice(random(ours.list.length + 1), 0, { id: 'ours', x: 0, y: 0 });
      theirs.list.splice(random(theirs.list.length + 1), 0, { id: 'theirs', x: 0, y: 0 });
      ours.tags.push('o');
      theirs.tags.push('t');
      ours.log.push({ note: 'same' });
      const all = combine(before, ours, theirs) as typeof before;
      expect(all.list.map((i) => i.id).sort()).toEqual(
        ['ours', 'theirs', ...before.list.map((i) => i.id).filter((i) => !gone.has(i))].sort()
      );
      for (const [id, field] of edited) expect(all.list.find((i) => i.id === id)![field]).toBe(1);
      expect([...all.tags].sort()).toEqual([...before.tags, 'o', 't'].sort());
      expect(all.log.length).toBe(before.log.length + 1);
      const originals = all.list.map((i) => i.id).filter((i) => i.startsWith('i'));
      expect(originals).toEqual([...originals].sort());
    }
  });

  it('takes a list of slots from one side as a whole', () => {
    const slots = (...slotRoles: string[]) => ({ slotRoles });
    expect(combine(slots('a', 'b'), slots('c', 'b'), slots('a', 'd'))).toEqual(slots('c', 'b'));
  });

  it('treats a missing key, undefined and another key order as no change', () => {
    expect(sameJson({ a: 1, b: undefined }, { a: 1 })).toBe(true);
    expect(sameJson({ a: 1 }, { a: 1, b: null })).toBe(false);
    expect(combine([{ p: 1, q: 2 }], [{ q: 2, p: 1 }, 'n'], [])).toEqual(['n']);
    expect(combine({ a: 1, b: 2 }, { b: 2 }, { a: 1, b: 3 })).toEqual({ b: 3 });
  });

  it('keeps a new sort order and what the other side added', () => {
    const list = (...ids: string[]) => ids.map((id) => ({ id }));
    expect(combine(list('a', 'b', 'c'), list('c', 'b', 'a'), list('n', 'a', 'b', 'c'))).toEqual(
      list('c', 'b', 'n', 'a')
    );
  });
});
