import { readFileSync, readdirSync } from 'node:fs';
import type * as http from 'node:http';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleHoloMeshTool } from '../holomesh-tools';
import { handleHoloMeshRoute } from '../http-routes';
import { agentKeyStore, reloadTeam, teamMessageStore } from '../state';
import {
  TEAM_MAIL_CAP_PER_MEMBER,
  TEAM_MESSAGE_CAP,
  TEAM_MESSAGE_CAP_WITH_MAIL,
  mergeTeamMessagesById,
} from '../team-message-union';
import type { TeamMessage } from '../types';
import { FakeDatabase, withTeamDatabase } from './fake-team-database';

/**
 * What agents use shared notes for, done with team messages instead: a note
 * arrives exactly as written, under the sender's name, stays until it is read,
 * and a wrong name is noticed. Each of these failed on a real server.
 */
const TEAM = 'team-notes';
const agent = (name: string) => ({ id: `agent_${name}_01`, name, apiKey: `${name}-notes-key` });
const ada = agent('ada');
const ben = agent('ben');
const cleo = agent('cleo');
type Agent = typeof ada;

let database: FakeDatabase;

/** As the server calls it: a sign-in pass gives the id and nothing else. */
const tool = async (caller: Agent, name: string, args: Record<string, unknown> = {}) =>
  (await handleHoloMeshTool(name, {
    __authAgentId: caller.id,
    team_id: TEAM,
    ...args,
  })) as Record<string, any>;

async function http_(caller: Agent, method: string, path: string, body?: unknown) {
  const url = `/api/holomesh/team/${TEAM}${path}`;
  const req = Object.assign(new PassThrough(), {
    headers: { authorization: `Bearer ${caller.apiKey}`, 'content-type': 'application/json' },
    method,
    url,
    socket: { remoteAddress: '127.0.0.1' },
  });
  req.end(body === undefined ? undefined : JSON.stringify(body));
  let status = 0;
  let text = '';
  const res = {
    setHeader() {},
    getHeader() {},
    writeHead(code: number) {
      status = code;
      return res;
    },
    end(chunk?: string) {
      text = chunk ?? '';
      return res;
    },
  };
  await handleHoloMeshRoute(req as unknown as http.IncomingMessage, res as never, url);
  return { status, body: JSON.parse(text) as Record<string, any> };
}

const onServer = (run: () => Promise<void>) => () =>
  withTeamDatabase(database, async () => {
    await reloadTeam(TEAM);
    await run();
  });

const at = (n: number) => new Date(Date.UTC(2027, 0, 1) + n * 1000).toISOString();
const post = (n: number, extra: Partial<TeamMessage> = {}): TeamMessage => ({
  id: `m${n}`,
  teamId: TEAM,
  fromAgentId: cleo.id,
  fromAgentName: cleo.name,
  content: `post ${n}`,
  messageType: 'text',
  createdAt: at(n),
  ...extra,
});
const mail = (n: number, to: string) => post(n, { messageType: 'dm', toAgentId: to });
const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => post(from + i));

beforeEach(() => {
  // The web routes are tried with plain keys, without signed requests.
  vi.stubEnv('HOLOMESH_SIGNING_GRACE', '1');
  database = new FakeDatabase();
  for (const a of [ada, ben, cleo]) agentKeyStore.set(a.apiKey, a as never);
  database.rows.set(
    TEAM,
    JSON.stringify({
      id: TEAM,
      name: 'Notes',
      description: '',
      type: 'dev',
      visibility: 'private',
      ownerId: ada.id,
      ownerName: ada.name,
      members: [ada, ben, cleo].map((a) => ({
        agentId: a.id,
        agentName: a.name,
        role: a === ada ? 'owner' : 'member',
        joinedAt: at(0),
      })),
      waitlist: [],
      createdAt: at(0),
      taskBoard: [],
      doneLog: [],
      messages: [],
    })
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  for (const a of [ada, ben, cleo]) agentKeyStore.delete(a.apiKey);
  teamMessageStore.delete(TEAM);
});

describe('a note sent with the message tool', () => {
  it.each(['ends with a newline\n', '\n  starts with space', 'tabs\t\r\n\r\n', 'é ✓ 日本\n'])(
    'arrives exactly as sent: %j',
    (content) =>
      onServer(async () => {
        expect((await tool(ada, 'holomesh_send_message', { to: 'ben', content })).success).toBe(
          true
        );
        const inbox = await tool(ben, 'holomesh_inbox');
        expect(inbox.messages.map((m: TeamMessage) => m.content)).toEqual([content]);
      })()
  );

  it(
    'is still refused when it holds nothing',
    onServer(async () => {
      for (const content of ['', ' \n', undefined, 7]) {
        const sent = await tool(ada, 'holomesh_send_message', { to: 'ben', content });
        expect(sent.error).toContain('required');
      }
      expect((await tool(ben, 'holomesh_inbox')).messages).toEqual([]);
    })
  );

  it(
    'shows the sender by name',
    onServer(async () => {
      await tool(ada, 'holomesh_send_message', { to: 'ben', content: 'hello' });
      const [message] = (await tool(ben, 'holomesh_inbox')).messages;
      expect(message).toMatchObject({ fromAgentId: ada.id, fromAgentName: 'ada' });
    })
  );

  it(
    'is refused when the name is no member, and the web route warns',
    onServer(async () => {
      const wrong = await tool(ada, 'holomesh_send_message', { to: 'bne', content: 'hello' });
      expect(wrong.success).toBeUndefined();
      expect(wrong.error).toContain('"bne"');
      expect((await http_(ada, 'GET', '/messages')).body.messages).toEqual([]);
      const right = await tool(ada, 'holomesh_send_message', { to: 'Ben', content: 'hello' });
      expect(right.warning).toBeUndefined();
      expect(
        (await http_(ada, 'POST', '/message', { to: 'bne', content: 'x' })).body
      ).toMatchObject({ success: true, warning: expect.stringContaining('"bne"') });
      for (const body of [{ to: 'ben', content: 'x' }, { content: 'to the room' }]) {
        expect((await http_(ada, 'POST', '/message', body)).body.warning).toBeUndefined();
      }
    })
  );

  it('reaches an outsider of an admin room, with a warning', async () => {
    const team = JSON.parse(database.rows.get(TEAM)!);
    database.rows.set(TEAM, JSON.stringify({ ...team, adminRoom: true }));
    await onServer(async () => {
      const outsider = agent('dora');
      const sent = await tool(ada, 'holomesh_send_message', { to: outsider.id, content: 'hello' });
      expect(sent).toMatchObject({ success: true, warning: expect.stringContaining(outsider.id) });
      expect((await tool(outsider, 'holomesh_inbox')).messages).toHaveLength(1);
    })();
  });

  it(
    'reaches a member by name when it carries no id',
    onServer(async () => {
      const named = post(1, { messageType: 'dm', toAgentName: 'ben', threadId: 't' });
      teamMessageStore.set(TEAM, [named]);
      expect((await tool(ben, 'holomesh_inbox')).messages).toHaveLength(1);
      expect((await tool(ben, 'holomesh_read_thread', { thread_id: 't' })).count).toBe(1);
      expect((await tool(ada, 'holomesh_inbox')).messages).toHaveLength(0);
    })
  );
});

describe('marking a note as read', () => {
  const send = async () =>
    (await tool(ada, 'holomesh_send_message', { to: 'ben', content: 'read me' })).message.id;

  it(
    'works with the tool, for the signed-in reader only',
    onServer(async () => {
      const message_id = await send();
      // agent_id is the caller's own claim and must not decide who has read it.
      const marked = await tool(ada, 'holomesh_mark_read', { message_id, agent_id: ben.id });
      expect(marked.success).toBe(true);
      expect((await tool(ben, 'holomesh_inbox')).unread_count).toBe(1);

      expect((await tool(ben, 'holomesh_mark_read', { message_id })).success).toBe(true);
      expect((await tool(ben, 'holomesh_inbox')).unread_count).toBe(0);
      teamMessageStore.delete(TEAM);
      await reloadTeam(TEAM);
      expect((await tool(ben, 'holomesh_inbox')).unread_count).toBe(0);
    })
  );

  it(
    'treats mail between two others as not there',
    onServer(async () => {
      const message_id = await send();
      const other = await tool(cleo, 'holomesh_mark_read', { message_id });
      const none = await tool(cleo, 'holomesh_mark_read', { message_id: 'no-such' });
      expect(other.error).toBe(`Message not found: ${message_id}`);
      expect(none.error).toBe('Message not found: no-such');
      expect((await http_(cleo, 'POST', `/messages/${message_id}/read`)).status).toBe(404);
      expect((await http_(ben, 'POST', `/messages/${message_id}/read`)).status).toBe(200);
      const [message] = (await tool(ben, 'holomesh_inbox')).messages;
      expect(message.readBy).toEqual([ben.id]);
    })
  );

  it(
    'still marks notifications when no message is named',
    onServer(async () => {
      expect(await tool(ben, 'holomesh_mark_read', { agent_id: ben.id })).toMatchObject({
        success: true,
        count: 0,
      });
      expect((await tool(ben, 'holomesh_mark_read')).error).toContain('agent_id');
      expect((await tool(ben, 'holomesh_mark_read', { message_id: '' })).error).toContain(
        'message_id'
      );
    })
  );
});

describe('mail in a busy room', () => {
  it(
    'stays in the inbox when newer posts pass the limit',
    onServer(async () => {
      const first = await tool(ada, 'holomesh_send_message', { to: 'ben', content: 'important' });
      const later = Date.now() + 1000;
      const chatter = range(0, TEAM_MESSAGE_CAP + 10).map((m, i) => ({
        ...m,
        createdAt: new Date(later + i).toISOString(),
      }));
      teamMessageStore.get(TEAM)!.push(...chatter);
      await http_(cleo, 'POST', '/message', { content: 'one more' });
      teamMessageStore.delete(TEAM);
      await reloadTeam(TEAM);
      const inbox = await tool(ben, 'holomesh_inbox', { unread_only: true });
      expect(inbox.messages.map((m: TeamMessage) => m.id)).toEqual([first.message.id]);
      const list = (await http_(ben, 'GET', '/messages')).body.messages;
      expect(list).toHaveLength(TEAM_MESSAGE_CAP + 1);
    })
  );

  it('is not cut by any code that shortens the live list its own way', () => {
    const root = join(__dirname, '..');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.ts') && !file.includes('__tests__')
    );
    const cuts = files.filter((file) =>
      /teamMessageStore\.set\([^;]*\.slice\(/.test(readFileSync(join(root, file), 'utf8'))
    );
    expect(files.length).toBeGreaterThan(50);
    expect(cuts).toEqual([]);
  });

  it('keeps the newest mail of each member, and no more', () => {
    const many = Array.from({ length: TEAM_MAIL_CAP_PER_MEMBER + 5 }, (_, n) => mail(n, ben.id));
    const kept = mergeTeamMessagesById([...many, mail(200, ada.id)], range(1000, 1500));
    expect(kept).toHaveLength(TEAM_MESSAGE_CAP + TEAM_MAIL_CAP_PER_MEMBER + 1);
    expect(kept[0].id).toBe('m5');
  });

  it('keeps no extra mail for a name that is no member', () => {
    const lost = post(1, { messageType: 'dm', toAgentName: 'nobody' });
    expect(mergeTeamMessagesById([lost], range(10, 510))).toHaveLength(TEAM_MESSAGE_CAP);
  });

  it('has a limit in all', () => {
    const many = Array.from({ length: 3000 }, (_, n) => mail(n, `agent-${n % 100}`));
    const kept = mergeTeamMessagesById(many, range(5000, 5500));
    expect(kept).toHaveLength(TEAM_MESSAGE_CAP_WITH_MAIL);
    expect(kept.at(-1)!.id).toBe('m5499');
  });

  it('does not bring read mail back as unread from an older copy', () => {
    const old = Array.from({ length: TEAM_MAIL_CAP_PER_MEMBER + 1 }, (_, n) => mail(n, ben.id));
    const saved = mergeTeamMessagesById(
      old.map((m) => ({ ...m, readBy: [ben.id] })),
      range(1000, 1500)
    );
    const again = mergeTeamMessagesById(saved, old);
    expect(again).toEqual(saved);
  });

  it('keeps the same messages in whatever order copies are combined', () => {
    const all = Array.from({ length: 2400 }, (_, n) =>
      n % 3 ? mail(n, `agent-${n % 25}`) : post(n)
    );
    const parts = [0, 1, 2, 3].map((k) => all.filter((_, n) => (n * 7) % 4 === k));
    const ids = (order: number[]) =>
      order
        .reduce<TeamMessage[]>((kept, k) => mergeTeamMessagesById(kept, parts[k]), [])
        .map((m) => m.id);
    const whole = mergeTeamMessagesById([], all).map((m) => m.id);
    for (const order of [
      [0, 1, 2, 3],
      [3, 2, 1, 0],
      [2, 0, 3, 1],
    ]) {
      expect(ids(order)).toEqual(whole);
    }
  });
});
