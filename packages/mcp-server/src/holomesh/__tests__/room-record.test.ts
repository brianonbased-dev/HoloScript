import * as fs from 'node:fs';
import type * as http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleRecordRoutes } from '../routes/record-routes';
import {
  RoomFolders,
  appendToRoomFolder,
  canonical,
  checkRoomRecord,
  copyRoom,
  nextEntries,
  openRoom,
  sha256,
  type RoomEntry,
} from '../room-record';
import { agentKeyStore, reloadTeam } from '../state';
import { addTeamMessage } from '../team-message-merge';
import { PostgresTeamStoreBackend, TeamStore } from '../team-store';
import type { Team, TeamMessage } from '../types';
import { FakeDatabase, withTeamDatabase } from './fake-team-database';

const ROOM = 'team-record';
const message = (id: string, more: Partial<TeamMessage> = {}): TeamMessage => ({
  id,
  teamId: ROOM,
  fromAgentId: 'agent-alice',
  fromAgentName: 'alice',
  content: `text of ${id}`,
  messageType: 'text',
  createdAt: '2026-12-25T10:00:00.000Z',
  ...more,
});
const mail = (id: string) =>
  message(id, { messageType: 'dm', toAgentId: 'agent-bob', toAgentName: 'bob' });
const room = () => nextEntries(ROOM, undefined, [message('m1'), mail('m2'), message('m3')]);
const errorsOf = (entries: Pick<RoomEntry, 'event' | 'artifact'>[], known = {}) =>
  checkRoomRecord(entries, known).errors;

/** Rewrite one event and give it a correct hash of its own, as a careful forger would. */
const forge = (event: string, change: Record<string, unknown>) => {
  const { event_hash: _old, ...body } = { ...JSON.parse(event), ...change };
  return canonical({ ...body, event_hash: sha256(canonical(body)) });
};

let folder = '';
beforeEach(() => {
  folder = fs.mkdtempSync(join(tmpdir(), 'room-record-'));
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('the format', () => {
  it('hashes an event exactly as the House protocol verifier does', () => {
    // From Knowledge Home protocol/verifier.py at b77139b: digest(event) in Python.
    const event = { type: 'message', seq: 2, private: true, z: 'é "q" \\ \u007f\n 😀', a: ['x'] };
    expect(canonical(event)).toBe(
      '{"a":["x"],"private":true,"seq":2,"type":"message","z":"\\u00e9 \\"q\\" \\\\ \\u007f\\n \\ud83d\\ude00"}'
    );
    expect(sha256(canonical(event))).toBe(
      'e4dda1da4bece4b3d2f3cd1bf1484521f91493cb0bdf56cc2bc1e23d8210de91'
    );
  });

  it('accepts a whole room and says what it covers', () => {
    const entries = room();
    const tip = entries[2].hash;
    expect(checkRoomRecord(entries, { tip })).toEqual({
      ok: true,
      from: 1,
      count: 3,
      tip,
      withheld: 0,
      errors: [],
    });
  });

  it('keeps text and message ids out of the log', () => {
    const log = room()
      .map((entry) => entry.event)
      .join();
    expect(log).not.toMatch(/text of|"m\d"|bob/);
  });

  it('gives equal private texts different hashes', () => {
    const [a, b] = [room(), room()].map((r) => JSON.parse(r[1].event).artifact_sha256);
    expect(a).not.toBe(b);
  });
});

describe('a changed room is refused', () => {
  it.each<[string, (entries: RoomEntry[]) => Pick<RoomEntry, 'event' | 'artifact'>[], string]>([
    [
      'text changed',
      ([a, ...rest]) => [{ ...a, artifact: a.artifact!.replace('text of', 'other') }, ...rest],
      'line 1: message changed',
    ],
    [
      'line changed',
      ([a, ...rest]) => [{ ...a, event: a.event.replace('alice', 'carol') }, ...rest],
      'line 1: bad hash',
    ],
    [
      'line changed and hashed again',
      ([a, ...rest]) => [{ ...a, event: forge(a.event, { actor_id: 'agent-carol' }) }, ...rest],
      'line 2: broken chain',
    ],
    ['line removed', ([a, , c]) => [a, c], 'line 2: broken chain'],
    ['first line removed', ([, b, c]) => [b, c], 'line 1: broken chain'],
    ['lines swapped', ([a, b, c]) => [b, a, c], 'line 1: broken chain'],
    ['line repeated', ([a, b, c]) => [a, a, b, c], 'line 2: broken chain'],
    ['line unreadable', ([a, b, c]) => [a, { event: '{' }, b, c], 'line 2: not readable'],
    [
      'public text left out',
      ([a, ...rest]) => [{ event: a.event }, ...rest],
      'line 1: message missing',
    ],
    [
      'same content written differently',
      ([a, ...rest]) => [{ ...a, event: a.event.replace('{', '{ ') }, ...rest],
      'line 1: bad hash',
    ],
    [
      'last line numbered wrong',
      ([a, b, c]) => [a, b, { ...c, event: forge(c.event, { seq: 9 }) }],
      'line 3: wrong number',
    ],
    [
      'last line from another room',
      ([a, b, c]) => [a, b, { ...c, event: forge(c.event, { room: 'x' }) }],
      'line 3: another room',
    ],
    [
      'last line of another kind',
      ([a, b, c]) => [a, b, { ...c, event: forge(c.event, { type: 'landing' }) }],
      'line 3: unknown type',
    ],
  ])('%s', (_name, change, error) => {
    expect(errorsOf(change(room()))).toContain(error);
  });

  it('newest lines cut off, when the tip was kept elsewhere', () => {
    const entries = room();
    expect(errorsOf(entries.slice(0, 2))).toEqual([]);
    expect(errorsOf(entries.slice(0, 2), { tip: entries[2].hash })).toEqual([
      'the end is not the expected one',
    ]);
  });

  it('a live message that no longer matches its record, but not a new read mark', () => {
    const entries = room();
    const read = { ...message('m1'), readBy: ['agent-bob'], readAt: 'now', archivedBy: ['x'] };
    expect(errorsOf(entries, { messages: [read] })).toEqual([]);
    expect(errorsOf(entries, { messages: [message('m1', { content: 'new' })] })).toEqual([
      'line 1: the live message differs from the record',
    ]);
  });
});

describe('carriers', () => {
  const open = (place: string) => {
    const { entries, known } = openRoom(place);
    return checkRoomRecord(entries, known);
  };

  it('a room moved to an ordinary folder still opens', () => {
    const rooms = new RoomFolders(join(folder, 'server'));
    rooms.record(ROOM, [message('m1'), mail('m2')]);
    fs.renameSync(rooms.folder(ROOM), join(folder, 'elsewhere'));
    expect(open(join(folder, 'elsewhere'))).toMatchObject({ ok: true, count: 2, withheld: 0 });

    const log = join(folder, 'elsewhere/events.ndjson');
    fs.writeFileSync(log, fs.readFileSync(log, 'utf8').replace('alice', 'carol'));
    expect(open(join(folder, 'elsewhere')).ok).toBe(false);
  });

  it('a one-file copy leaves out private text and still opens', () => {
    const copy = copyRoom(ROOM, room(), () => false);
    const file = join(folder, 'room.json');
    fs.writeFileSync(file, JSON.stringify(copy, null, 2));
    expect(fs.readFileSync(file, 'utf8')).not.toContain('text of m2');
    expect(open(file)).toMatchObject({ ok: true, from: 1, count: 3, withheld: 1 });

    fs.writeFileSync(file, JSON.stringify({ ...copy, events: copy.events.slice(0, 2) }));
    expect(open(file).ok).toBe(false);
    fs.writeFileSync(file, JSON.stringify({ ...copy, format: 'other' }));
    expect(() => open(file)).toThrow('not a room copy');
  });

  it('a later part of a room says that it is one', () => {
    const file = join(folder, 'part.json');
    fs.writeFileSync(file, JSON.stringify(copyRoom(ROOM, room().slice(1), () => true)));
    expect(open(file)).toMatchObject({ ok: true, from: 2, count: 2 });
  });

  it('never follows a line to a file outside the folder', () => {
    const [entry] = room();
    appendToRoomFolder(folder, [entry]);
    const event = forge(entry.event, { artifact_sha256: '../events.ndjson' });
    fs.writeFileSync(join(folder, 'events.ndjson'), `${event}\n`);
    expect(openRoom(folder).entries[0].artifact).toBeUndefined();
  });
});

describe('a server without a database', () => {
  it('records each message once and goes on after a restart', () => {
    const first = new RoomFolders(folder);
    first.record(ROOM, [message('m1')]);
    first.record(ROOM, [message('m1'), mail('m2')]);
    const second = new RoomFolders(folder);
    second.record(ROOM, [mail('m2'), message('m3')]);
    const entries = second.read(ROOM, 0, 10);
    expect(entries.map((entry) => entry.messageId)).toEqual(['m1', 'm2', 'm3']);
    expect(errorsOf(entries)).toEqual([]);
    expect(second.read(ROOM, 1, 1).map((entry) => entry.seq)).toEqual([2]);
    expect(second.read('no-such-room', 0, 10)).toEqual([]);
  });

  it('drops a line cut short by a crash and writes it again', () => {
    const rooms = new RoomFolders(folder);
    rooms.record(ROOM, [message('m1'), message('m2')]);
    const log = join(rooms.folder(ROOM), 'events.ndjson');
    fs.writeFileSync(log, fs.readFileSync(log, 'utf8').slice(0, -20));
    const again = new RoomFolders(folder);
    again.record(ROOM, [message('m1'), message('m2')]);
    expect(again.read(ROOM, 0, 10).map((entry) => entry.messageId)).toEqual(['m1', 'm2']);
    expect(errorsOf(again.read(ROOM, 0, 10))).toEqual([]);
  });

  it('writes the record next to its other files', async () => {
    vi.stubEnv('HOLOMESH_DATA_DIR', folder);
    vi.stubEnv('DATABASE_URL', '');
    vi.resetModules();
    try {
      const state = await import('../state');
      const { addTeamMessage: add } = await import('../team-message-merge');
      state.teamStore.set(ROOM, { id: ROOM, members: [], taskBoard: [] } as never);
      await add(ROOM, message('m1'));
      const entries = await state.readRoomRecord(ROOM, 0, 10);
      expect(entries.map((entry) => entry.messageId)).toEqual(['m1']);
      expect(openRoom(join(folder, 'rooms', ROOM)).entries).toHaveLength(1);
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });

  it.each(['..', '../../x', 'a/b'])('keeps the room %s inside its own root', (name) => {
    const inside = new RoomFolders(folder).folder(name).slice(folder.length + 1);
    expect(inside).not.toMatch(/[/.]/);
  });
});

describe('servers sharing a database', () => {
  let database: FakeDatabase;
  const server = () => new TeamStore(new PostgresTeamStoreBackend(database.pool()), true);
  const lines = () => database.record.map((line) => String(line.message_id));
  const seed = (messages: TeamMessage[] = []) =>
    database.rows.set(
      ROOM,
      JSON.stringify({
        id: ROOM,
        name: 'R',
        ownerId: 'agent-alice',
        members: ['alice', 'bob', 'carol'].map((name) => ({
          agentId: `agent-${name}`,
          agentName: name,
          role: 'member',
        })),
        taskBoard: [],
        messages,
      })
    );
  beforeEach(() => {
    database = new FakeDatabase();
    seed();
  });

  it('two servers continue one log', async () => {
    const [a, b] = [server(), server()];
    await Promise.all(
      Array.from({ length: 20 }, (_, n) => (n % 2 ? a : b).saveMessages(ROOM, [message(`m${n}`)]))
    );
    const entries = await a.readRecord(ROOM, 0, 100);
    expect(entries).toHaveLength(20);
    expect(errorsOf(entries)).toEqual([]);
  });

  it('a whole-team save records messages too', async () => {
    const a = server();
    const team = (await a.getFresh(ROOM)) as Team & { messages: TeamMessage[] };
    team.messages.push(message('review'));
    await a.persist(ROOM);
    expect(lines()).toEqual(['review']);
  });

  it('refuses the message when it cannot be recorded', async () => {
    database.failRecord = true;
    await expect(server().saveMessages(ROOM, [message('m1')])).rejects.toThrow('record failed');
    expect(JSON.parse(database.rows.get(ROOM)!).messages).toEqual([]);
    database.failRecord = false;
    database.failUpdate = true;
    await expect(server().saveMessages(ROOM, [message('m1')])).rejects.toThrow('update failed');
    expect(lines()).toEqual([]);
  });

  it('marks messages that were saved before they were recorded', async () => {
    seed([message('old')]);
    await server().saveMessages(ROOM, [message('new')]);
    const late = database.record.map((line) => JSON.parse(String(line.event)).late);
    expect(lines()).toEqual(['old', 'new']);
    expect(late).toEqual([true, undefined]);
  });

  it('keeps messages the live list has no room for', async () => {
    const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();
    const many = Array.from({ length: 600 }, (_, n) => message(`m${n}`, { createdAt: at(n) }));
    const a = server();
    expect(await a.saveMessages(ROOM, many)).toHaveLength(500);
    const entries = await a.readRecord(ROOM, 0, 1000);
    expect(entries).toHaveLength(600);
    expect(errorsOf(entries)).toEqual([]);
  });

  describe('GET /record', () => {
    const get = async (name: string, query = '') => {
      const url = `/api/holomesh/team/${ROOM}/record`;
      const req = Object.assign(new PassThrough(), {
        headers: { authorization: `Bearer ${name}-test-key` },
      });
      let status = 0;
      let text = '';
      const res = {
        setHeader() {},
        writeHead(code: number) {
          status = code;
          return res;
        },
        end(chunk: string) {
          text = chunk;
        },
      };
      await handleRecordRoutes(
        req as unknown as http.IncomingMessage,
        res as never,
        url,
        'GET',
        url + query
      );
      return { status, text, body: JSON.parse(text) };
    };
    const names = ['alice', 'bob', 'carol', 'outsider'];
    beforeEach(() => {
      for (const name of names) {
        const agent = { id: `agent-${name}`, name, apiKey: `${name}-test-key` };
        agentKeyStore.set(agent.apiKey, agent as never);
      }
    });
    afterEach(() => names.forEach((name) => agentKeyStore.delete(`${name}-test-key`)));

    it('gives every member the whole chain, and private text only to its two sides', async () => {
      await withTeamDatabase(database, async () => {
        await reloadTeam(ROOM);
        await addTeamMessage(ROOM, message('m1'));
        await addTeamMessage(ROOM, mail('m2'));
        for (const name of ['alice', 'bob']) {
          const { body, text } = await get(name);
          expect(text).toContain('text of m2');
          expect(body).toMatchObject({ withheld: 0, check: { ok: true } });
        }
        const { status, text, body } = await get('carol');
        expect(status).toBe(200);
        expect(text).toContain('text of m1');
        expect(text).not.toMatch(/text of m2|"m2"/);
        expect(body).toMatchObject({ withheld: 1, check: { ok: true } });

        const file = join(folder, 'saved.json');
        fs.writeFileSync(file, text);
        const { entries, known } = openRoom(file);
        expect(checkRoomRecord(entries, known)).toMatchObject({ ok: true, count: 2, withheld: 1 });
      });
    });

    it('turns away someone outside the team', async () => {
      await withTeamDatabase(database, async () => {
        await addTeamMessage(ROOM, message('m1')).catch(() => undefined);
        const { status, text } = await get('outsider');
        expect(status).toBe(403);
        expect(text).not.toContain('text of');
      });
    });

    it('pages through a long room', async () => {
      await withTeamDatabase(database, async () => {
        await reloadTeam(ROOM);
        for (const id of ['m1', 'm2', 'm3']) await addTeamMessage(ROOM, message(id));
        const first = (await get('carol', '?limit=2')).body;
        expect(first).toMatchObject({ next_after: 2, check: { ok: true } });
        const second = (await get('carol', `?limit=2&after=${first.next_after}`)).body;
        expect(second.events).toHaveLength(1);
        expect(second.prev_hash).toBe(first.tip);
        expect(second).not.toHaveProperty('next_after');
      });
    });

    it('says when saved messages are not on the record yet', async () => {
      seed([message('old')]);
      await withTeamDatabase(database, async () => {
        expect((await get('carol')).body).toMatchObject({ events: [], not_recorded_yet: 1 });
        await addTeamMessage(ROOM, message('new'));
        const { body } = await get('carol');
        expect(body.events).toHaveLength(2);
        expect(body).not.toHaveProperty('not_recorded_yet');
      });
    });

    it('reports an old message that was changed in the database', async () => {
      await withTeamDatabase(database, async () => {
        await reloadTeam(ROOM);
        await addTeamMessage(ROOM, message('m1'));
        await addTeamMessage(ROOM, message('m2'));
        const { event } = database.record[0];
        database.record[0].event = String(event).replace('alice', 'carol');
        const { body } = await get('carol');
        expect(body.check).toEqual({ ok: false, errors: ['line 1: bad hash'] });
      });
    });
  });
});
