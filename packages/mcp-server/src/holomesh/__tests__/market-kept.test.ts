import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type * as http from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KnowledgeListing, StoredEntry } from '@holoscript/framework';

/** What is listed and sold in a team's marketplace stays: after a restart, and with two servers. */

vi.mock('../team-room', () => ({
  broadcastToTeam: vi.fn(),
  broadcastToRoom: vi.fn(),
  handleTeamRoomConnection: vi.fn(),
}));

import { handleHoloMeshRoute } from '../http-routes';
import { marketplaceOf } from '../marketplace';
import { getClient } from '../orchestrator-client';
import { agentKeyStore, teamStore } from '../state';
import { PostgresTeamStoreBackend, TeamStore } from '../team-store';
import type { Team } from '../types';
import { FakeDatabase, withTeamDatabase } from './fake-team-database';

const TEAM = 'team_market';
const API = '/api/holomesh/marketplace';
/** What every version before this one saved for a team with a listing. */
const EMPTY_SAVE = { listings: {}, purchases: {}, nextId: 2, pricingFactors: {} };

let fake = new FakeDatabase();
const seed = (extra: object = {}) =>
  fake.rows.set(
    TEAM,
    JSON.stringify({
      id: TEAM,
      name: TEAM,
      visibility: 'public',
      ownerId: 'ann',
      members: ['ann', 'bob'].map((agentId) => ({ agentId, agentName: agentId, role: 'owner' })),
      maxSlots: 5,
      taskBoard: [],
      doneLog: [],
      ...extra,
    })
  );
const saved = () => JSON.parse(fake.rows.get(TEAM)!) as Team;
const server = () => new TeamStore(new PostgresTeamStoreBackend(fake.pool()), true);
const entry = (id: string) =>
  ({ id, type: 'wisdom', content: 'text', domain: 'general' }) as unknown as StoredEntry;

const send = async (method: string, path: string, body?: object) => {
  const req = Object.assign(new PassThrough(), {
    headers: { authorization: 'Bearer key-ann' },
    method,
    url: path,
  });
  req.end(body ? JSON.stringify(body) : undefined);
  const res = { status: 0, body: {} as Record<string, any>, headersSent: false };
  const out = Object.assign(res, {
    setHeader: () => undefined,
    writeHead: (code: number) => ((res.status = code), out),
    end: (text?: string) => ((res.body = text ? JSON.parse(text) : {}), out),
  });
  await handleHoloMeshRoute(req as unknown as http.IncomingMessage, out as never, path);
  return res;
};
const list = (entryId: string) =>
  send('POST', `${API}/list`, { teamId: TEAM, entryId, price: 2, currency: 'credits' });

beforeEach(() => {
  fake = new FakeDatabase();
  seed();
  vi.stubEnv('HOLOMESH_SIGNING_GRACE', '1');
  const ann = { id: 'ann', apiKey: 'key-ann', name: 'ann', walletAddress: '0x1' };
  agentKeyStore.set('key-ann', ann as never);
  vi.spyOn(getClient(), 'queryKnowledge').mockImplementation(
    async (id: string) => [{ ...entry(id), authorId: 'ann', authorName: 'ann' }] as never
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  agentKeyStore.clear();
});

const onDatabase = (name: string, run: () => Promise<void>) =>
  it(name, () =>
    withTeamDatabase(fake, async () => {
      await restart();
      await run();
    })
  );
const restart = async () => {
  teamStore.clear();
  await teamStore.loadAll();
};

describe('a marketplace after a restart', () => {
  onDatabase('still has its listings, and no number is used again', async () => {
    const first = (await list('e1')).body.listing.listingId as string;
    await restart();
    for (const path of [`${API}/listings`, `${API}/listings?teamId=${TEAM}`]) {
      expect((await send('GET', path)).body.listings).toMatchObject([
        { id: first, entryId: 'e1', seller: 'ann', price: 2, currency: 'credits' },
      ]);
    }
    expect((await list('e1')).body.listing).toMatchObject({ success: false, listingId: first });
    const second = (await list('e2')).body.listing.listingId as string;
    expect(second).not.toBe(first);
    expect(saved().knowledgeListings!.map((l) => l.id)).toEqual([first, second]);
    // Buying is refused until payments can be checked. The listing is found.
    const buy = await send('POST', `${API}/buy`, { teamId: TEAM, listingId: first });
    expect([buy.status, buy.body.entryId]).toEqual([402, 'e1']);
  });

  onDatabase('still knows what was sold and to whom', async () => {
    const team = teamStore.get(TEAM)!;
    const { listingId } = marketplaceOf(team).sellKnowledge(entry('e1'), 2, 'ann', 'credits');
    expect(marketplaceOf(team).buyKnowledge(listingId, 'bob').success).toBe(true);
    await teamStore.persist(TEAM);
    await restart();
    const market = marketplaceOf(teamStore.get(TEAM)!);
    expect(market.purchaseHistory('bob')).toMatchObject([{ listingId, entryId: 'e1', price: 2 }]);
    expect([market.sellerRevenue('ann'), market.activeListings()]).toEqual([2, []]);
    expect(market.buyKnowledge(listingId, 'cat')).toMatchObject({
      success: false,
      error: 'Listing is sold',
    });
  });

  onDatabase('takes new listings when it was saved empty before', async () => {
    seed({ knowledgeMarketplace: EMPTY_SAVE });
    await restart();
    expect((await send('GET', `${API}/listings`)).body).toMatchObject({ success: true, count: 0 });
    expect((await list('e1')).status).toBe(201);
    expect(saved().knowledgeListings).toHaveLength(1);
    // The only trace of what was lost is left alone.
    expect((saved() as unknown as Record<string, unknown>).knowledgeMarketplace).toEqual(
      EMPTY_SAVE
    );
  });

  it('is kept by a server without a database too', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'holomesh-market-'));
    vi.stubEnv('HOLOMESH_DATA_DIR', folder);
    vi.stubEnv('DATABASE_URL', '');
    const start = async () => {
      vi.resetModules();
      return { ...(await import('../state')), ...(await import('../marketplace')) };
    };
    try {
      let one = await start();
      const old = { id: TEAM, members: [], knowledgeMarketplace: EMPTY_SAVE };
      one.teamStore.set(TEAM, old as never);
      const market = one.marketplaceOf(one.teamStore.get(TEAM)!);
      market.sellKnowledge(entry('e1'), 2, 'ann');
      market.buyKnowledge(market.sellKnowledge(entry('e2'), 3, 'ann').listingId, 'bob');
      one.persistTeamStore();
      one = await start();
      await one.initStores();
      const team = one.teamStore.get(TEAM)!;
      expect(one.activeListings(team).map((l) => l.entryId)).toEqual(['e1']);
      expect(one.marketplaceOf(team).purchaseHistory('bob')).toHaveLength(1);
    } finally {
      vi.resetModules();
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe('two servers and one marketplace', () => {
  it('keep both new listings, and sell each once', async () => {
    const [a, b] = [server(), server()];
    const [teamA, teamB] = [(await a.getFresh(TEAM))!, (await b.getFresh(TEAM))!];
    const { listingId } = marketplaceOf(teamA).sellKnowledge(entry('e1'), 2, 'ann');
    marketplaceOf(teamB).sellKnowledge(entry('e2'), 2, 'ann');
    await a.persist(TEAM);
    await b.persist(TEAM);
    await a.getFresh(TEAM);
    const entries = (team: Team) => team.knowledgeListings!.map((l: KnowledgeListing) => l.entryId);
    expect(entries(saved())).toEqual(['e1', 'e2']);

    expect(marketplaceOf(teamA).buyKnowledge(listingId, 'bob').success).toBe(true);
    expect(marketplaceOf(teamB).buyKnowledge(listingId, 'cat').success).toBe(true);
    await a.persist(TEAM);
    await expect(b.persist(TEAM)).rejects.toThrow(/Listing .* changed to sold by someone else/);
    expect(saved().knowledgePurchases!.map((p) => p.buyer)).toEqual(['bob']);
    expect(marketplaceOf(teamB).purchaseHistory('cat')).toEqual([]);
  });
});
