/**
 * One rule for combining two copies of a team's messages. It is used where a
 * request reads messages and inside the locked save in team-store.ts, so a
 * message cannot survive one and be dropped by the other.
 */
import { normalizeAgentRef } from './message-addressing';
import type { TeamMessage } from './types';

export const TEAM_MESSAGE_CAP = 500;
/** Mail kept for each member beyond the newest messages, so room chatter cannot push it out. */
export const TEAM_MAIL_CAP_PER_MEMBER = 100;
/** Most messages kept in all. It bounds the team row when many members come and go. */
export const TEAM_MESSAGE_CAP_WITH_MAIL = 1500;

/**
 * The messages a team keeps in its live list, from `messages` oldest first: the
 * newest ones, and the newest mail of each member. Older ones stay on the room
 * record.
 *
 * Read marks do not count. If read mail were dropped first, a server with an
 * older copy would put it back as unread. Going by age alone, every server
 * keeps the same messages in whatever order the copies are combined. Mail to a
 * name that is no member has no `toAgentId` and is not kept longer.
 */
export function keepTeamMessages(messages: readonly TeamMessage[]): TeamMessage[] {
  if (messages.length <= TEAM_MESSAGE_CAP) return [...messages];
  const mail = new Map<string, number>();
  const kept: TeamMessage[] = [];
  for (let i = messages.length - 1; i >= 0 && kept.length < TEAM_MESSAGE_CAP_WITH_MAIL; i -= 1) {
    const to = normalizeAgentRef(messages[i].toAgentId);
    const nth = to ? (mail.get(to) ?? 0) + 1 : 0;
    if (to) mail.set(to, nth);
    const recent = messages.length - i <= TEAM_MESSAGE_CAP;
    if (recent || (to && nth <= TEAM_MAIL_CAP_PER_MEMBER)) kept.push(messages[i]);
  }
  return kept.reverse();
}

function combine(earlier: TeamMessage | undefined, later: TeamMessage): TeamMessage {
  if (!earlier) return later;
  // Read marks only ever grow. Replacing the message would drop a reader.
  const readBy = [...new Set([...(earlier.readBy || []), ...(later.readBy || [])])];
  if (readBy.length === 0) return later;
  const readAt = [earlier.readAt, later.readAt].filter(Boolean).sort().at(-1);
  return { ...later, readBy, ...(readAt ? { readAt } : {}) };
}

/** Union by id, oldest first, without the limit. The room record needs every message. */
export function allTeamMessagesById(
  earlier: TeamMessage[] | undefined,
  later: TeamMessage[] | undefined
): TeamMessage[] {
  const byId = new Map<string, TeamMessage>();
  for (const msg of [...(earlier || []), ...(later || [])]) {
    if (msg && typeof msg.id === 'string' && msg.id) {
      byId.set(msg.id, combine(byId.get(msg.id), msg));
    }
  }
  return [...byId.values()].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

/** Union by id, oldest first. For the same id, `later` wins except for read marks. */
export function mergeTeamMessagesById(
  earlier: TeamMessage[] | undefined,
  later: TeamMessage[] | undefined
): TeamMessage[] {
  return keepTeamMessages(allTeamMessagesById(earlier, later));
}
