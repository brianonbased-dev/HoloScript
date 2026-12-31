/**
 * GET /api/holomesh/team/:id/record — the team's room record as a one-file copy.
 *
 * The answer can be saved as it is and opened anywhere (see room-record.ts).
 * Private messages the caller may not read stay in the chain, without their text.
 * `after` and `limit` page through long rooms; `check` covers the returned part.
 */
import type http from 'http';
import { visibleTeamMessagesFor } from '../message-addressing';
import { checkRoomRecord, copyRoom } from '../room-record';
import { readRoomRecord } from '../state';
import { hydrateTeamMessageStore } from '../team-message-merge';
import { json, requireTeamAccessFresh } from '../utils';

const MAX_LINES = 1000;

export async function handleRecordRoutes(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  pathname: string,
  method: string,
  url: string
): Promise<boolean> {
  if (pathname.match(/^\/api\/holomesh\/team\/[^/]+\/record$/) && method === 'GET') {
    const access = await requireTeamAccessFresh(req, res, url, 'messages:read');
    if (!access) return true;
    const { teamId, caller } = access;
    const query = new URL(url, 'http://localhost').searchParams;
    const whole = (name: string, fallback: number) => {
      const value = Number(query.get(name) ?? fallback);
      return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
    };
    const after = whole('after', 0);
    const limit = Math.min(MAX_LINES, Math.max(1, whole('limit', MAX_LINES)));

    const lines = await readRoomRecord(teamId, after, limit + 1);
    const entries = lines.slice(0, limit);
    const copy = copyRoom(
      teamId,
      entries,
      (message) => visibleTeamMessagesFor([message], caller).length === 1
    );
    const messages = hydrateTeamMessageStore(teamId);
    const check = checkRoomRecord(entries, { previous: copy.prev_hash, messages });
    // Messages from before this record existed are added at the team's next save.
    const recorded = new Set(entries.map((entry) => entry.messageId));
    const wholeRoom = after === 0 && lines.length <= limit;
    const unrecorded = messages.filter((message) => !recorded.has(message.id)).length;
    json(res, 200, {
      ...copy,
      ...(lines.length > limit ? { next_after: after + limit } : {}),
      withheld: entries.length - Object.keys(copy.artifacts).length,
      ...(wholeRoom && unrecorded ? { not_recorded_yet: unrecorded } : {}),
      check: { ok: check.ok, errors: check.errors },
    });
    return true;
  }
  return false;
}
