import { KnowledgeMarketplace, type KnowledgeListing } from '@holoscript/framework';
import type { Team } from './types';

/** What a team has for sale now. */
export function activeListings(team: Team | undefined): KnowledgeListing[] {
  return new KnowledgeMarketplace({}, team?.knowledgeListings ?? []).activeListings();
}

/**
 * A team's marketplace, to list, look up or buy. Its records are plain lists on
 * the team, so they are saved and loaded with it, and two servers' changes to
 * them are combined like any other.
 *
 * Teams saved before 2026-12-29 may still hold `knowledgeMarketplace` with empty
 * lists: those records were lost when they were saved. It is not used any more.
 */
export function marketplaceOf(team: Team): KnowledgeMarketplace {
  team.knowledgeListings ??= [];
  team.knowledgePurchases ??= [];
  return new KnowledgeMarketplace({}, team.knowledgeListings, team.knowledgePurchases);
}
