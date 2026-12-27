/**
 * Sharing from the creator's own Google Drive (Joseph's ruling C, 2026-12-22), switched off.
 * Google is a stand-in here: these are Studio's rules, not proof of how Google behaves.
 *
 *   1. Off unless switched on with the house's own Google app.
 *   2. The server asks Google's Drive address only, for a checked file id, and puts neither its
 *      key nor anything about the visitor in an address.
 *   3. "Not found" only when there is no such file, or it is in the trash.
 *   4. The creator's permission covers only Studio's own files, counts only when it answers this
 *      page, and goes to Google only.
 *   5. A link is live only when both steps worked; a file that can't be shared is taken out.
 *   6. The screens say what is true.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { driveState, fileFromHash } from '../lib/drive';
import {
  DRIVE_SCOPE, MSG_DRIVE_LEFT, MSG_DRIVE_NOT_ALLOWED, askAddress, deleteDrive, listDrive, saveToDrive, tokenFrom,
} from '../lib/useDrive';
import { openFromDrive } from '../lib/useDriveScene';
import { MSG_CANNOT_OPEN, MSG_NOT_FOUND } from '../lib/useShared';
import route from '../pages/api/drive';

const PKG = path.resolve(__dirname, '..');
const ID = '1AbC_dEf-GhIjKlMnOpQrStUvWxYz012345';
const CLIENT = '123-abc.apps.googleusercontent.com';
const ON = { STUDIO_FRESH_DRIVE: 'on', STUDIO_FRESH_GOOGLE_CLIENT_ID: CLIENT, STUDIO_FRESH_GOOGLE_API_KEY: 'test-api-key' };
const BALL = 'composition "Ball" {\n  object "Ball" {\n    geometry: "sphere"\n    color: "#ff0000"\n  }\n}';
const FILES = 'composition "P" {\n  object "P" {\n    geometry: "cube"\n    texture: "https://elsewhere.example/a.png"\n  }\n}';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const google = vi.fn<(address: string, init: RequestInit) => Promise<Response>>();
/** Google with one file in it. */
const holding = (text: string, about: Record<string, unknown> = {}) =>
  google.mockImplementation(async (address) =>
    address.includes('alt=media') ? new Response(text) : json({ trashed: false, size: String(text.length), ...about })
  );

async function call(method: string, body?: unknown) {
  const out: { status: number; body?: any; headers: Record<string, string> } = { status: 0, headers: {} };
  const res: any = {
    status: (code: number) => ((out.status = code), res),
    json: (b: unknown) => ((out.body = b), res),
    setHeader: (k: string, v: string) => ((out.headers[k] = v), res),
  };
  await route({ method, body, headers: { cookie: 'studio-fresh.session=someone' } } as any, res);
  return out;
}

beforeEach(() => {
  for (const [k, v] of Object.entries(ON)) vi.stubEnv(k, v);
  google.mockReset();
  vi.stubGlobal('fetch', google);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('rule 1: switched off unless deliberately switched on', () => {
  it('is off without the switch, the app id or the key, and then never asks Google', async () => {
    expect(driveState(ON)).toEqual({ on: true, clientId: CLIENT, apiKey: 'test-api-key' });
    for (const less of [{ STUDIO_FRESH_DRIVE: '' }, { STUDIO_FRESH_DRIVE: 'true' }, { STUDIO_FRESH_GOOGLE_CLIENT_ID: '' },
      { STUDIO_FRESH_GOOGLE_CLIENT_ID: 'x" onload' }, { STUDIO_FRESH_GOOGLE_API_KEY: ' ' }]) {
      expect(driveState({ ...ON, ...less })).toEqual({ on: false });
      for (const [k, v] of Object.entries({ ...ON, ...less })) vi.stubEnv(k, v);
      expect((await call('GET')).body).toEqual({ on: false });
      expect((await call('POST', { file: ID })).status).toBe(503);
    }
    expect(google).not.toHaveBeenCalled();
  });

  it('never hands out the key', async () => {
    expect((await call('GET')).body).toEqual({ on: true, clientId: CLIENT });
  });
});

describe('rules 2 and 3: opening a link', () => {
  it("asks Google's Drive address only, with the key in a header and nothing about the visitor", async () => {
    holding(BALL);
    const got = await call('POST', { file: ID });
    expect(got.status).toBe(200);
    expect(Object.keys(got.body)).toEqual(['scene']);
    expect(JSON.stringify(got.body)).toContain('#ff0000');
    expect(got.headers['Cache-Control']).toBe('no-store');
    expect(google.mock.calls.map(([address]) => address)).toEqual([
      `${FILES_URL}/${ID}?fields=trashed,size`, `${FILES_URL}/${ID}?alt=media`,
    ]);
    for (const [, init] of google.mock.calls) {
      expect(init.headers).toEqual({ 'x-goog-api-key': 'test-api-key' });
      expect(init.redirect).toBe('error');
    }
  });

  it('a file id that could steer the request is not found and asks nothing', async () => {
    for (const file of ['', 'short', '../../../oauth2/v1/x', `${ID}/permissions`, `${ID}?alt=media`, `${ID}#x`, 'a'.repeat(129), ID + '\n', 7, null, [ID]]) {
      expect((await call('POST', { file })).status, String(file)).toBe(404);
    }
    expect(google).not.toHaveBeenCalled();
    expect(fileFromHash(`#${ID}`)).toBe(ID);
  });

  it('says not found for a missing or trashed file, and only then', async () => {
    google.mockResolvedValue(json({}, 404));
    expect((await call('POST', { file: ID })).status).toBe(404);
    holding(BALL, { trashed: true });
    expect((await call('POST', { file: ID })).status).toBe(404);
    for (const status of [400, 401, 403, 429, 500]) {
      google.mockResolvedValue(json({}, status));
      expect((await call('POST', { file: ID })).status, String(status)).toBe(503);
    }
    google.mockRejectedValue(new TypeError('fetch failed'));
    expect((await call('POST', { file: ID })).status).toBe(503);
  });

  it('does not fetch a file too big to be a scene, and shows none that names files or is not a scene', async () => {
    for (const size of ['80001', undefined]) {
      google.mockReset();
      holding(BALL, { size });
      expect((await call('POST', { file: ID })).status).toBe(503);
      expect(google).toHaveBeenCalledTimes(1);
    }
    for (const text of [FILES, 'dear diary', '']) {
      holding(text);
      expect((await call('POST', { file: ID })).status).toBe(503);
    }
  });

  it("the link's page asks Studio's server, never Google, and says only what is true", async () => {
    google.mockResolvedValue(json({ scene: { a: 1 } }));
    expect(await openFromDrive(`#${ID}`)).toEqual({ message: '', scene: { a: 1 } });
    expect(google.mock.calls[0][0]).toBe('/api/drive');
    expect(google.mock.calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', body: JSON.stringify({ file: ID }) });
    google.mockResolvedValue(json({}, 404));
    expect((await openFromDrive(`#${ID}`)).message).toBe(MSG_NOT_FOUND);
    google.mockResolvedValue(json({}, 503));
    expect((await openFromDrive(`#${ID}`)).message).toBe(MSG_CANNOT_OPEN);
    google.mockReset();
    expect((await openFromDrive('#../x')).message).toBe(MSG_NOT_FOUND);
    expect(google).not.toHaveBeenCalled();
  });
});

describe("rule 4: the creator's permission", () => {
  it('asks for the files Studio makes and nothing else', () => {
    const url = new URL(askAddress(CLIENT, 'https://studio.example', 'abc'));
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: CLIENT, redirect_uri: 'https://studio.example/drive', response_type: 'token',
      scope: 'https://www.googleapis.com/auth/drive.file', state: 'abc',
    });
  });

  it('takes only an answer to this page that grants that permission', () => {
    const said = (o: Record<string, string>) => `#${new URLSearchParams(o)}`;
    expect(tokenFrom(said({ state: 's1', scope: DRIVE_SCOPE, access_token: 't' }), 's1')).toBe('t');
    expect(tokenFrom(said({ state: 's2', scope: DRIVE_SCOPE, access_token: 't' }), 's1')).toBeNull();
    expect(tokenFrom(said({ scope: DRIVE_SCOPE, access_token: 't' }), '')).toBeNull();
    expect(tokenFrom({ access_token: 't' }, 's1')).toBeNull();
    expect(tokenFrom(said({ state: 's1', error: 'access_denied' }), 's1')).toBe('');
    // Google lets people untick a permission and still answers with a token.
    expect(tokenFrom(said({ state: 's1', scope: 'openid', access_token: 't' }), 's1')).toBe('');
  });
});

describe('rule 5: saving, listing and deleting', () => {
  const steps = () => google.mock.calls.map(([address, init]) => `${init.method} ${address.replace(/\?.*/, '')}`);

  it('saves the scene as a file, lets anyone with the link read it, and nothing more', async () => {
    google.mockImplementation(async () => json({ id: ID }));
    expect(await saveToDrive('tok', BALL, new Date('2026-12-22T04:30:00Z'))).toBe('live');
    expect(steps()).toEqual(['POST https://www.googleapis.com/upload/drive/v3/files', `POST ${FILES_URL}/${ID}/permissions`]);
    const [upload, permit] = google.mock.calls;
    expect(String(upload[1].body)).toContain(BALL);
    expect(String(upload[1].body)).toContain('"name":"Studio scene 2026-12-22 04.30.holo"');
    expect(JSON.parse(String(permit[1].body))).toEqual({ role: 'reader', type: 'anyone' });
    for (const [address, init] of google.mock.calls) {
      expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
      expect(address).not.toContain('tok');
    }
  });

  it("takes the file out again when Google won't share it, and says so if it can't", async () => {
    google.mockImplementation(async (address, init) =>
      address.endsWith('/permissions') ? json({}, 403) : init.method === 'DELETE' ? new Response(null, { status: 204 }) : json({ id: ID }));
    expect(await saveToDrive('tok', BALL, new Date())).toBe(MSG_DRIVE_NOT_ALLOWED);
    expect(steps().at(-1)).toBe(`DELETE ${FILES_URL}/${ID}`);
    google.mockImplementation(async (address) => (address.includes('/upload/') ? json({ id: ID }) : json({}, 403)));
    expect(await saveToDrive('tok', BALL, new Date())).toBe(MSG_DRIVE_LEFT);
    google.mockResolvedValue(json({}, 500));
    await expect(saveToDrive('tok', BALL, new Date())).rejects.toThrow();
  });

  it("lists only Studio's own files that a link opens", async () => {
    google.mockResolvedValue(json({ files: [
      { id: ID, createdTime: '2026-12-22T04:30:00Z', shared: true }, { id: 'private-one', createdTime: '2026-12-22T04:30:00Z', shared: false }, { id: 5 },
    ] }));
    const links = await listDrive('tok', 'https://studio.example');
    expect(links.map((l) => l.address)).toEqual([`https://studio.example/d#${ID}`]);
    const q = new URL(google.mock.calls[0][0]).searchParams.get('q');
    expect(q).toBe("appProperties has { key='studioFresh' and value='scene' } and trashed = false");
  });

  it('deletes for good; already gone counts, a refusal does not', async () => {
    google.mockResolvedValue(new Response(null, { status: 204 }));
    await deleteDrive('tok', ID);
    expect(steps()).toEqual([`DELETE ${FILES_URL}/${ID}`]);
    google.mockResolvedValue(json({}, 404));
    await deleteDrive('tok', ID);
    google.mockResolvedValue(json({}, 403));
    await expect(deleteDrive('tok', ID)).rejects.toThrow();
  });
});

describe('rule 6: the screens and the code agree', () => {
  const read = (file: string) => readFileSync(path.join(PKG, file), 'utf8');

  it('says on both screens that Studio keeps no copy, and shows it only where it is on', () => {
    expect(read('pages/index.tsx')).toContain('Studio keeps no copy; Google holds the file for you.');
    expect(read('pages/index.tsx')).toMatch(/\(driveOn\) === "yes" && \(/);
    const signin = read('pages/signin.tsx');
    expect(signin).toMatch(/\(drive\) === "yes" && \(\s*<p className="fresh-privacy">\s*\{`Google Drive\./);
    for (const claim of ['Studio then keeps no copy and no record of it.', 'only the files Studio itself makes there', "is never sent to Studio's server", 'so Google does not see who they are']) {
      expect(signin).toContain(claim);
    }
  });

  it('the Drive files reach no store, and the permission is never stored', () => {
    for (const file of ['lib/drive.ts', 'lib/useDrive.ts', 'lib/useDriveScene.ts', 'lib/useDriveConnected.ts', 'pages/api/drive.ts']) {
      expect(read(file), file).not.toMatch(/shareStore|localStorage|sessionStorage|indexedDB|\bcookie|console\./i);
    }
  });

  it("only the Drive code names an address on Google's servers", () => {
    const named = ['lib', 'pages/api'].flatMap((dir) => readdirSync(path.join(PKG, dir)).filter((f) => f.endsWith('.ts')).map((f) => `${dir}/${f}`))
      .filter((f) => /https:\/\/[\w.]*google/.test(read(f)));
    expect(named).toEqual(['lib/drive.ts', 'lib/useDrive.ts']);
  });

  it('both Drive pages tell search engines not to list them', () => {
    for (const page of ['pages/d.tsx', 'pages/drive.tsx']) expect(read(page), page).toContain('<NoIndex');
  });
});
