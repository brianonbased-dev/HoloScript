/**
 * Team messages live in two places on each server: the process-local
 * teamMessageStore and the copy inside the cached team. Either can hold a
 * message the other lacks, so reads and saves always use the union by id.
 * On PostgreSQL a save changes only the messages of the shared row.
 */
import { persistTeamDurable, teamMessageStore, teamStore } from './state';
import { TEAM_MESSAGE_CAP, mergeTeamMessagesById } from './team-message-union';
import type { TeamMessage } from './types';

export { TEAM_MESSAGE_CAP, mergeTeamMessagesById };

type TeamWithMessages = { messages?: TeamMessage[] };

export function hydrateTeamMessageStore(teamId: string): TeamMessage[] {
  const team = teamStore.get(teamId) as TeamWithMessages | undefined;
  const merged = mergeTeamMessagesById(teamMessageStore.get(teamId), team?.messages);
  teamMessageStore.set(teamId, merged);
  return merged;
}

export async function persistTeamMessages(
  teamId: string,
  messages: TeamMessage[]
): Promise<TeamMessage[]> {
  const capped = messages.slice(-TEAM_MESSAGE_CAP);
  teamMessageStore.set(teamId, capped);
  const team = teamStore.get(teamId) as TeamWithMessages | undefined;
  if (team) team.messages = capped;
  if (!teamStore.usesPostgres) {
    await persistTeamDurable(teamId);
    return capped;
  }
  const saved = await teamStore.saveMessages(teamId, capped);
  // Another request may have added a message while this one was saving.
  const current = mergeTeamMessagesById(saved, teamMessageStore.get(teamId));
  teamMessageStore.set(teamId, current);
  return current;
}

/** Add one message and save it, without saving the rest of the team. */
export async function addTeamMessage(teamId: string, message: TeamMessage): Promise<void> {
  await persistTeamMessages(teamId, [...hydrateTeamMessageStore(teamId), message]);
}
