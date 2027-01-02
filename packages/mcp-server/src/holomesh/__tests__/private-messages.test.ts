import { readFileSync, readdirSync } from 'node:fs';
import type * as http from 'node:http';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleHoloMeshRoute } from '../http-routes';
import { handleMessagingTool } from '../messaging';
import { agentKeyStore, reloadTeam, teamMessageStore } from '../state';
import * as room from '../team-room';
import type { TeamMessage } from '../types';
import { FakeDatabase, withTeamDatabase } from './fake-team-database';

/**
 * A message with a recipient is mail: only its sender and its addressee may
 * read it. Every way a team member can read messages is tried here, so a new
 * view that forgets the filter fails this file.
 */
const TEAM = 'team-private';
const PRIVATE = 'only-for-bob';
const PUBLIC = 'for-the-whole-room';
const agent = (name: string) => ({ id: `agent-${name}`, name, apiKey: `${name}-test-key` });
const alice = agent('alice');
const bob = agent('bob');
const carol = agent('carol');

/** Every GET view of one team, read from the route files. */
const views = readdirSync(join(__dirname, '../routes'))
  .filter((file) => file.endsWith('.ts'))
  .flatMap((file) => [
    ...readFileSync(join(__dirname, '../routes', file), 'utf8').matchAll(
      /\/\^\\\/api\\\/holomesh\\\/team\\\/\[\^\/\]\+(\S*?)\$\/\)\s*&&\s*method === 'GET'/g
    ),
  ])
  .map(([, rest]) => rest.replace(/\\\//g, '/').replace('[^/]+', 'task-1'));

const database = new FakeDatabase();

async function view(caller: typeof alice, path: string) {
  const url = `/api/holomesh/team/${TEAM}${path}`;
  const req = Object.assign(new PassThrough(), {
    headers: { authorization: `Bearer ${caller.apiKey}` },
    method: 'GET',
    url,
    socket: { remoteAddress: '127.0.0.1' },
  });
  req.end();
  let status = 0;
  let body = '';
  const res = {
    setHeader() {},
    getHeader() {},
    writeHead(code: number) {
      status = code;
      return res;
    },
    end(chunk?: string) {
      body = chunk ?? '';
      return res;
    },
  };
  await handleHoloMeshRoute(req as unknown as http.IncomingMessage, res as never, url);
  return { status, body };
}

const tool = async (caller: typeof alice, name: string, args: Record<string, unknown> = {}) =>
  JSON.stringify(
    await handleMessagingTool(name, { __authAgentId: caller.id, team_id: TEAM, ...args })
  );

describe('private team messages', () => {
  beforeEach(() => {
    const at = (minute: number) => `2026-12-25T10:0${minute}:00.000Z`;
    const post = { teamId: TEAM, fromAgentId: alice.id, fromAgentName: alice.name };
    const messages: TeamMessage[] = [
      { ...post, id: 'm-room', content: PUBLIC, messageType: 'text', createdAt: at(1) },
      {
        ...post,
        id: 'm-private',
        content: PRIVATE,
        messageType: 'dm',
        createdAt: at(2),
        toAgentId: bob.id,
        toAgentName: bob.name,
        threadId: 'thread-1',
      },
      {
        ...post,
        id: 'm-open-reply',
        content: PUBLIC,
        messageType: 'text',
        createdAt: at(3),
        threadId: 'thread-1',
      },
    ];
    for (const a of [alice, bob, carol]) agentKeyStore.set(a.apiKey, a as never);
    // Views read either copy of the messages, so both hold them.
    teamMessageStore.set(TEAM, [...messages]);
    database.rows.set(
      TEAM,
      JSON.stringify({
        id: TEAM,
        name: 'Private',
        description: '',
        type: 'dev',
        visibility: 'private',
        ownerId: alice.id,
        ownerName: alice.name,
        members: [alice, bob, carol].map((a) => ({
          agentId: a.id,
          agentName: a.name,
          role: a === alice ? 'owner' : 'member',
          joinedAt: at(0),
        })),
        waitlist: [],
        createdAt: at(0),
        taskBoard: [],
        doneLog: [],
        messages,
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const a of [alice, bob, carol]) agentKeyStore.delete(a.apiKey);
    teamMessageStore.delete(TEAM);
  });

  it('found the team views', () => {
    expect(views).toEqual(expect.arrayContaining(['', '/messages', '/mobile-brief', '/trace']));
  });

  it.each(views)('a third member does not see one in the view "%s"', async (path) => {
    await withTeamDatabase(database, async () => {
      await reloadTeam(TEAM);
      const { status, body } = await view(carol, path);
      expect(status).toBeGreaterThan(0);
      expect(body).not.toContain(PRIVATE);
    });
  });

  it.each(['/messages', '/trace'])('%s still shows it to both sides', async (path) => {
    await withTeamDatabase(database, async () => {
      await reloadTeam(TEAM);
      for (const side of [alice, bob]) expect((await view(side, path)).body).toContain(PRIVATE);
      expect((await view(carol, path)).body).toContain(PUBLIC);
    });
  });

  it('reading a thread shows a third member only its open messages', async () => {
    await withTeamDatabase(database, async () => {
      await reloadTeam(TEAM);
      for (const thread_id of ['thread-1', 'm-private']) {
        const args = { thread_id };
        expect(await tool(carol, 'holomesh_read_thread', args)).not.toContain(PRIVATE);
        for (const side of [alice, bob]) {
          expect(await tool(side, 'holomesh_read_thread', args)).toContain(PRIVATE);
        }
      }
      const open = await tool(carol, 'holomesh_read_thread', { thread_id: 'thread-1' });
      expect(open).toContain(PUBLIC);
      expect(await tool(carol, 'holomesh_inbox')).not.toContain(PRIVATE);
    });
  });

  it('sending one announces it to the room without its text', async () => {
    const announced = vi.spyOn(room, 'broadcastToTeam').mockImplementation(() => undefined);
    // Only an admin room takes mail for someone who is no member.
    const team = JSON.parse(database.rows.get(TEAM)!);
    database.rows.set(TEAM, JSON.stringify({ ...team, adminRoom: true }));
    await withTeamDatabase(database, async () => {
      await reloadTeam(TEAM);
      for (const to of [bob.name, 'someone-outside']) {
        const sent = await tool(alice, 'holomesh_send_message', { to, content: `${PRIVATE} 2` });
        expect(sent).toContain('"success":true');
      }
      expect(announced).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(announced.mock.calls)).not.toContain(PRIVATE);
      expect(JSON.stringify(announced.mock.calls)).toContain('"directed":true');
    });
  });
});
