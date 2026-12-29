import { BountyManager, type Bounty } from '@holoscript/framework';
import { agentTeamIndex, reloadTeam, teamStore } from './state';
import type { Team } from './types';

/**
 * A team's bounties. They are plain records on the team, so they are saved and
 * loaded with it, and two servers' changes to them are combined like any other.
 *
 * Teams saved before 2026-12-29 hold `{ bounties: {}, nextId }` instead: the
 * records were lost when they were saved. Those teams have no bounties here.
 */
export function bountiesOf(team: Team): BountyManager {
  return new BountyManager({}, Array.isArray(team.bounties) ? team.bounties : []);
}

/** The same, on a team that is about to get a bounty. */
export function bountiesToAddTo(team: Team): BountyManager {
  if (!Array.isArray(team.bounties)) {
    // This removes the only trace of how many were lost, so it is logged.
    const lost = Number((team.bounties as { nextId?: number } | undefined)?.nextId) - 1;
    if (lost > 0) {
      console.warn(`[HoloMesh] team ${team.id}: ${lost} earlier bounties were never saved`);
    }
    team.bounties = [];
  }
  return bountiesOf(team);
}

function search(bountyId: string): { team: Team; bounty: Bounty } | undefined {
  for (const team of teamStore.values()) {
    const bounty = bountiesOf(team).getBounty(bountyId);
    if (bounty) return { team, bounty };
  }
  return undefined;
}

/**
 * A bounty as it is saved now, whichever server changed it last. One this server
 * has not seen yet is looked for in the teams of `callerId`.
 */
export async function findBounty(bountyId: string, callerId?: string) {
  const known = search(bountyId);
  const teams = known ? [known.team.id] : (callerId && agentTeamIndex.get(callerId)) || [];
  for (const teamId of teams) await reloadTeam(teamId);
  return search(bountyId);
}
