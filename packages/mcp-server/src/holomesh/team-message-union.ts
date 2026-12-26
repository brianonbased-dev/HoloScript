/**
 * One rule for combining two copies of a team's messages. It is used where a
 * request reads messages and inside the locked save in team-store.ts, so a
 * message cannot survive one and be dropped by the other.
 */
import type { TeamMessage } from './types';

export const TEAM_MESSAGE_CAP = 500;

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
  return allTeamMessagesById(earlier, later).slice(-TEAM_MESSAGE_CAP);
}
