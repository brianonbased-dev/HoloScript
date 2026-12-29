import { persistTeamDurable, reloadTeam } from './state';
import { TeamChangedError } from './team-changes';

/**
 * Save routine upkeep of a board (expired claims, missing priorities). False when
 * someone changed one of those tasks first: their change stands, the upkeep is
 * dropped, and whoever only wanted to read the board is not refused.
 */
export async function persistBoardUpkeep(teamId: string): Promise<boolean> {
  try {
    await persistTeamDurable(teamId);
    return true;
  } catch (error) {
    if (!(error instanceof TeamChangedError)) throw error;
    await reloadTeam(teamId);
    return false;
  }
}
