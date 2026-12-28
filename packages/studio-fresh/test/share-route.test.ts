/**
 * Sharing, the server's rules (Job 1 step 4). The store is a stand-in here; the real one is
 * checked on a real database by test/share-store.live.test.ts (pnpm test:share).
 *
 *   1. Off unless switched on with a database of its own; while off, nothing is stored.
 *   2. On a server, only the new Studio's own sign-in counts, and every store call is made
 *      for that person's account number, whatever the request says.
 *   3. A scene must read cleanly, and name no files, before it is kept and each time it is opened.
 *   4. Anyone can open a link; the answer holds the scene data and nothing about the sharer.
 *   5. "Not found" is never said for a store that is off or broken.
 *   6. Before a link is made or deleted, the screen says what that means, in the house's words,
 *      and the number of days backups are kept is never blank or made up.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ addShare: vi.fn(), readShare: vi.fn(), listShares: vi.fn(), deleteShare: vi.fn() }));
vi.mock('../lib/shareStore', async (original) => ({ ...(await original<typeof import('../lib/shareStore')>()), ...store }));

import { shareState } from '../lib/shareStore';
import { SESSION_COOKIE } from '../lib/session';
import { DELETE_ASK, DELETING_NOTE, withDays } from '../lib/shareNote';
import { rowsOf } from '../lib/useShare';
import shareRoute from '../pages/api/share';
import sharedRoute from '../pages/api/shared';

const PKG = path.resolve(__dirname, '..');
const { encode } = createRequire(path.join(PKG, 'package.json'))('next-auth/jwt') as {
  encode: (args: { token: Record<string, unknown>; secret: string }) => Promise<string>;
};
const SECRET = 'new-studio-test-secret-fedcba9876543210';
const OLD_SECRET = 'old-studio-test-secret-0123456789abcdef';
const URL_ = 'postgres://u:p@share-host:5432/shares';
const SHARE_ON = { STUDIO_FRESH_SHARE: 'on', STUDIO_FRESH_SHARE_DATABASE_URL: URL_, STUDIO_FRESH_SHARE_BACKUP_DAYS: '9' };
const MADE = { id: 'aa11', secret: 'cc33' };
const SERVER = {
  NODE_ENV: 'production',
  STUDIO_FRESH_SIGNIN: 'on',
  STUDIO_FRESH_GITHUB_ID: 'id',
  STUDIO_FRESH_GITHUB_SECRET: 'secret',
  STUDIO_FRESH_AUTH_SECRET: SECRET,
};
const BALL = 'composition "Ball" {\n  object "Ball" {\n    geometry: "sphere"\n    color: "#ff0000"\n  }\n}';
const FILES = 'composition "P" {\n  object "P" {\n    geometry: "cube"\n    texture: "https://elsewhere.example/a.png"\n  }\n}';

function env(...sets: Array<Record<string, string>>) {
  for (const set of sets) for (const [k, v] of Object.entries(set)) vi.stubEnv(k, v);
}

async function call(route: (rq: any, rs: any) => unknown, rq: Record<string, unknown>) {
  const out: { status: number; body?: any; headers: Record<string, string> } = { status: 0, headers: {} };
  const res = {
    status: (code: number) => ((out.status = code), res),
    json: (body: unknown) => ((out.body = body), res),
    setHeader: (k: string, v: string) => ((out.headers[k] = v), res),
  };
  await route({ headers: { 'content-type': 'application/json' }, cookies: {}, query: {}, ...rq }, res);
  return out;
}
const share = (method: string, body?: unknown, more: Record<string, unknown> = {}) => call(shareRoute, { method, body, ...more });
const visit = (id: unknown, more: Record<string, unknown> = {}) => call(sharedRoute, { method: 'POST', body: { code: id }, ...more });

async function signedIn(githubId: string, secret = SECRET, name = SESSION_COOKIE) {
  const token = await encode({ token: { sub: githubId, githubId, githubLogin: `user${githubId}` }, secret });
  return { cookies: { [name]: token }, headers: { 'content-type': 'application/json', cookie: `${name}=${token}` } };
}
const noStoreCalls = () => Object.values(store).every((f) => f.mock.calls.length === 0);

beforeEach(() => {
  for (const k of [...Object.keys(SHARE_ON), ...Object.keys(SERVER), 'DATABASE_URL', 'NEXTAUTH_SECRET', 'AUTH_SECRET']) {
    vi.stubEnv(k, k === 'NODE_ENV' ? 'development' : '');
  }
  for (const f of Object.values(store)) f.mockReset();
  store.addShare.mockResolvedValue(MADE);
  store.listShares.mockResolvedValue([{ id: 'aa11', created: '2026-12-22T00:00:00.000Z' }]);
  store.deleteShare.mockResolvedValue(true);
  store.readShare.mockResolvedValue(BALL);
});
afterEach(() => vi.unstubAllEnvs());

describe('sharing rule 1: switched off unless switched on with its own database', () => {
  it('reads its settings strictly', () => {
    expect(shareState({}).on).toBe(false);
    expect(shareState({ STUDIO_FRESH_SHARE: 'on' })).toMatchObject({ on: false, kept: false });
    expect(shareState({ STUDIO_FRESH_SHARE_DATABASE_URL: URL_ })).toMatchObject({ on: false, kept: true });
    for (const s of ['ON', 'true', '1', 'yes']) expect(shareState({ ...SHARE_ON, STUDIO_FRESH_SHARE: s }).on, s).toBe(false);
    for (const u of ['share-host', 'https://share-host/shares', 'postgres://u:p@share-host']) {
      expect(shareState({ ...SHARE_ON, STUDIO_FRESH_SHARE_DATABASE_URL: u }).on, u).toBe(false);
    }
    expect(shareState(SHARE_ON)).toEqual({ on: true, url: URL_, backupDays: 9 });
  });

  it('stays off until the real number of backup days is set', () => {
    for (const days of ['', '[N]', '0', '-1', '7.5', 'thirty', '30 days', '99999']) {
      expect(shareState({ ...SHARE_ON, STUDIO_FRESH_SHARE_BACKUP_DAYS: days }), days).toMatchObject({ on: false, kept: true });
    }
  });

  it("refuses old Studio's database, however its address is written", () => {
    for (const old of [URL_, 'postgresql://other:login@SHARE-HOST/shares?sslmode=require']) {
      expect(shareState({ ...SHARE_ON, DATABASE_URL: old }), old).toMatchObject({ on: false });
    }
    expect(shareState({ ...SHARE_ON, DATABASE_URL: 'postgres://u:p@share-host:5432/oldstudio' }).on).toBe(true);
  });

  it('stores nothing and shows nothing while off', async () => {
    expect((await share('GET')).body).toEqual({ on: false, links: [] });
    expect((await share('POST', { code: BALL })).status).toBe(503);
    expect((await share('DELETE', { id: 'aa11' })).status).toBe(503);
    expect((await visit('aa11')).status).toBe(404);
    expect(noStoreCalls()).toBe(true);
  });

  it('stays off on a server while sign-in is off, even with sharing on', async () => {
    env(SHARE_ON, SERVER, { STUDIO_FRESH_SIGNIN: '' });
    expect((await share('GET')).body).toEqual({ on: false, links: [] });
    expect((await share('POST', { code: BALL })).status).toBe(503);
    expect(noStoreCalls()).toBe(true);
  });
});

describe('sharing rule 2: only the signed-in creator, only their own links', () => {
  it("refuses no sign-in, old Studio's sign-in and a forged one", async () => {
    env(SHARE_ON, SERVER, { NEXTAUTH_SECRET: OLD_SECRET });
    const tries = [{}, await signedIn('7', OLD_SECRET), await signedIn('7', OLD_SECRET, 'next-auth.session-token'), await signedIn('7', SECRET, 'next-auth.session-token')];
    for (const who of tries) {
      expect((await share('POST', { code: BALL }, who)).status).toBe(401);
      expect((await share('DELETE', { id: 'aa11' }, who)).status).toBe(401);
      expect((await share('GET', undefined, who)).body).toEqual({ on: false, links: [], backupDays: 9 });
    }
    expect(noStoreCalls()).toBe(true);
  });

  it("uses the account number from the sign-in, never one from the request", async () => {
    env(SHARE_ON, SERVER);
    const me = await signedIn('42');
    expect(await share('POST', { code: BALL, owner: '7' }, me)).toMatchObject({ status: 201, body: MADE });
    await share('DELETE', { id: 'aa11', owner: '7' }, me);
    expect((await share('GET', undefined, { ...me, query: { owner: '7' } })).body).toEqual({
      on: true,
      backupDays: 9,
      links: [{ id: 'aa11', created: '2026-12-22T00:00:00.000Z' }],
    });
    expect(store.addShare.mock.calls).toEqual([[URL_, '42', BALL]]);
    expect(store.deleteShare.mock.calls).toEqual([[URL_, '42', 'aa11']]);
    expect(store.listShares.mock.calls).toEqual([[URL_, '42']]);
  });

  it('a form on another site cannot share or delete', async () => {
    env(SHARE_ON, SERVER);
    const me = await signedIn('42');
    for (const type of ['application/x-www-form-urlencoded', 'text/plain', undefined]) {
      const headers = { ...me.headers, 'content-type': type };
      expect((await share('POST', { code: BALL }, { ...me, headers })).status).toBe(415);
      expect((await share('DELETE', { id: 'aa11' }, { ...me, headers })).status).toBe(415);
    }
    expect(noStoreCalls()).toBe(true);
  });

  it('needs no sign-in on your own computer (development)', async () => {
    env(SHARE_ON);
    expect((await share('POST', { code: BALL })).status).toBe(201);
    expect(store.addShare.mock.calls[0][1]).toBe('local');
    expect((await share('GET')).body).toMatchObject({ on: true, home: true });
  });

  it("says so when the link is not theirs, or can't be a link", async () => {
    env(SHARE_ON);
    store.deleteShare.mockResolvedValue(false);
    expect((await share('DELETE', { id: 'bb22' })).status).toBe(404);
    store.deleteShare.mockClear();
    for (const id of ['../x', '', 5, undefined]) expect((await share('DELETE', { id })).status).toBe(404);
    expect(store.deleteShare).not.toHaveBeenCalled();
  });
});

describe('sharing rule 3: only scenes Studio can show', () => {
  it('does not keep a broken, empty or file-naming scene', async () => {
    env(SHARE_ON);
    for (const code of ['', 'hello', 'composition "E" {}', FILES, BALL.slice(0, -4), 5]) {
      expect((await share('POST', { code })).status, String(code)).toBe(400);
    }
    expect(store.addShare).not.toHaveBeenCalled();
  });

  it('reads the kept scene again on every visit, and does not send one it would refuse', async () => {
    env(SHARE_ON);
    for (const kept of [FILES, 'hello']) {
      store.readShare.mockResolvedValue(kept);
      const got = await visit('aa11');
      expect(got.status).toBe(503);
      expect(JSON.stringify(got.body)).not.toContain('elsewhere');
    }
  });

  it('says when a person has too many links', async () => {
    env(SHARE_ON);
    store.addShare.mockResolvedValue(null);
    expect(await share('POST', { code: BALL })).toMatchObject({ status: 409, body: { message: expect.stringContaining('Nothing was shared') } });
  });
});

describe('sharing rules 4 and 5: opening a link', () => {
  it('anyone gets the scene data and nothing else, never cached', async () => {
    env(SHARE_ON, SERVER);
    const got = await visit('aa11');
    expect(got.status).toBe(200);
    expect(Object.keys(got.body)).toEqual(['scene']);
    expect(JSON.stringify(got.body)).toContain('"mesh"');
    expect(got.headers['Cache-Control']).toBe('no-store');
  });

  it('not found only for a link with no scene', async () => {
    env(SHARE_ON);
    store.readShare.mockResolvedValue(null);
    expect((await visit('bb22')).status).toBe(404);
    store.readShare.mockClear();
    for (const id of ['../build', ['a', 'b'], undefined]) expect((await visit(id)).status).toBe(404);
    expect(store.readShare).not.toHaveBeenCalled();
  });

  it('a store that is broken, or switched off after use, is not "not found"', async () => {
    env(SHARE_ON);
    for (const f of Object.values(store)) f.mockRejectedValue(new Error('connect ECONNREFUSED share-host password=p'));
    const all = [await visit('aa11'), await share('GET'), await share('POST', { code: BALL }), await share('DELETE', { id: 'aa11' })];
    for (const got of all) {
      expect(got.status).toBe(503);
      expect(JSON.stringify(got.body)).not.toMatch(/ECONN|share-host|password/);
    }
    env({ STUDIO_FRESH_SHARE: '' });
    expect((await visit('aa11')).status).toBe(503);
  });

  it('refuses other methods', async () => {
    env(SHARE_ON);
    expect((await visit('aa11', { method: 'DELETE' })).status).toBe(405);
    // A code in the address opens nothing, and is not read.
    expect((await visit(undefined, { method: 'GET', query: { id: 'aa11', code: 'aa11' } })).status).toBe(405);
    expect((await visit(undefined, { query: { id: 'aa11', code: 'aa11' }, headers: { 'x-code': 'aa11' } })).status).toBe(404);
    expect((await share('PUT', { code: BALL })).status).toBe(405);
    expect(noStoreCalls()).toBe(true);
  });
});

describe('the build screen', () => {
  const PAGE = readFileSync(path.join(PKG, 'pages/index.tsx'), 'utf8');

  it('shows Share and the links only while sharing is on', () => {
    expect(PAGE).toMatch(/\(shareReady\) === "yes" && \(\s*<button[^\n]*askToShare\(\)/);
    expect(PAGE).toMatch(/\(listed\) === "yes" && \(\s*<div>\s*\{\(links \?\? \[\]\)\.map/);
  });

  it('says who can see a shared scene and what is kept', () => {
    expect(PAGE).toContain('Anyone with the link can see this scene, without signing in. Studio keeps a copy of the scene, scrambled so only the link opens it, and your GitHub account number until you delete the link.');
    expect(readFileSync(path.join(PKG, 'pages/signin.tsx'), 'utf8')).toContain('Studio keeps a copy of that scene, scrambled so only the link opens it, and your GitHub account number on the server until you delete the link.');
  });

  it('says nothing about an account number at home, where none is kept, and says it everywhere else', () => {
    const home = 'Studio keeps a copy of the scene, scrambled so only the link opens it, until you delete the link.';
    expect(PAGE).toMatch(new RegExp(`\\(keeps\\) === "scene" && \\([^&]*${home}`));
    expect(PAGE).toMatch(/\(keeps\) === "account" && \([^&]*and your GitHub account number until/);
    const hook = readFileSync(path.join(PKG, 'lib/useShare.ts'), 'utf8');
    expect(hook).toContain("keeps: on ? (home ? 'scene' : 'account') : ''");
    expect(hook).toContain('setHome(answer.body.home === true)');
  });

  it('asks before sharing, word for word, and shares only from that question', () => {
    const words =
      "Share this scene? Anyone with this link can open and see the scene — no account needed. They can pass the link on. Deleting the link later stops it working, but it can't un-show the scene to people who already opened it. Check the scene for anything private before you share.";
    const ask = /\(asking\) === "yes" && \(([\s\S]*?)<\/div>/.exec(PAGE)?.[1] ?? '';
    expect(ask).toContain(`{\`${words}\`}`);
    expect(ask.match(/onClick=\{[^}]*\}/g)).toEqual(['onClick={() => dontShare()}', 'onClick={() => shareScene(code)}']);
    expect(PAGE.match(/shareScene\(/g)).toHaveLength(1);
  });

  it('captions a new link word for word', () => {
    expect(PAGE).toMatch(/\(made\) === "yes" && \([\s\S]{0,120}\{`Link live — anyone with it can view\. Delete it any time from your links list\.`\}/);
  });

  it('lists dates only, and drops anything that is not a link', () => {
    const rows = rowsOf([{ id: 'aa11', created: '2026-12-22T00:00:00.000Z' }, null, { id: 5 }, { id: 'x' }]);
    expect(rows).toEqual([{ id: 'aa11', made: expect.stringMatching(/^Shared .*2026/) }]);
    expect(rowsOf('nope')).toEqual([]);
    const row = PAGE.slice(PAGE.indexOf('(links ?? []).map'));
    expect(row.slice(0, row.indexOf('</div>')).match(/item\??\.\w+/g)).toEqual(['item?.made', 'item.id']);
  });

  it('says what deleting means word for word, and never with the number blank', () => {
    expect(DELETE_ASK).toBe('Delete this link? It stops working now. Backup copies fade out within [N] days.');
    expect(DELETING_NOTE).toBe(
      "Deleting a link. Press delete twice and the link stops working right away — anyone who opens it sees 'Scene not found,' and it leaves your list and the live store. Studio's backups still hold the old link record for up to [N] days (backups exist so a broken database can be repaired). A backup never makes a deleted link work again on its own; the record is gone for good when the last backup containing it ages out."
    );
    expect(withDays(DELETE_ASK, 9)).toContain('within 9 days');
    for (const days of [undefined, null, 0, -1, 1.5, NaN, '9', '[N]']) expect(withDays(DELETE_ASK, days), String(days)).toBe('');
  });
});
