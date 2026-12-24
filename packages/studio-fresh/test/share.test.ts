/**
 * Job 1 step 4, the share page (/s#<code>): what a visitor with a link sees. The answers here
 * are scripted: these checks prove the page's half only (the server's half is in
 * test/share-route.test.ts).
 *
 *   1. "Not found" only when it is true; a broken or unreachable server says something else.
 *   2. A scene shows only when the server sent one.
 *   3. A link's code goes in the request's body, never in an address; a crafted one sends nothing.
 *   3b. A second link in the same tab replaces the first, and a late answer to the first is dropped.
 *   4. No sign-in is asked for and no cookies are sent.
 *   5. The page is look-only: no box, no button, one link home.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MSG_CANNOT_OPEN,
  MSG_NOT_FOUND,
  MSG_OFFLINE,
  linkId,
  openShared,
  MSG_OPENING,
  sharedOutcomeOf,
  watchLink,
} from '../lib/useShared';

const SCENE = { type: 'group', children: [{ type: 'mesh' }] };
const PAGE = readFileSync(path.resolve(__dirname, '../pages/s.tsx'), 'utf8');

function serverSays(status: number, body: string) {
  const spy = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status }));
  vi.stubGlobal('fetch', spy);
  return spy;
}

afterEach(() => vi.unstubAllGlobals());

describe('what the page says', () => {
  it('shows the scene the server sent', async () => {
    serverSays(200, JSON.stringify({ scene: SCENE }));
    expect(await openShared('#abc123')).toEqual({ message: '', scene: SCENE });
  });

  it('says not found for a missing (404) or deleted (410) scene, even with a web page as the answer', async () => {
    for (const status of [404, 410]) {
      serverSays(status, '<html>nothing here</html>');
      expect(await openShared('#abc123')).toEqual({ message: MSG_NOT_FOUND, scene: null });
    }
  });

  it('never shows a scene that came with "not found"', () => {
    expect(sharedOutcomeOf(false, 410, { scene: SCENE })).toEqual({ message: MSG_NOT_FOUND, scene: null });
  });

  it('does not call a scene missing when the server is broken', async () => {
    for (const status of [401, 429, 500, 503]) {
      serverSays(status, JSON.stringify({ scene: SCENE }));
      expect(await openShared('#abc123')).toEqual({ message: MSG_CANNOT_OPEN, scene: null });
    }
  });

  it('does not call a scene missing when the server cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('failed'))));
    expect(await openShared('#abc123')).toEqual({ message: MSG_OFFLINE, scene: null });
  });

  it('shows no scene when an answer holds none', async () => {
    for (const body of ['', 'null', '{}', '{"scene":null}', '{"scene":[]}', '{"scene":"text"}']) {
      serverSays(200, body);
      expect(await openShared('#abc123')).toEqual({ message: MSG_CANNOT_OPEN, scene: null });
    }
  });
});

describe('what the page asks for', () => {
  it('asks for exactly the scene in the link, without cookies or a cached copy', async () => {
    const spy = serverSays(404, '');
    await openShared('#aZ_9-x');
    expect(spy.mock.calls).toEqual([
      ['/api/shared', {
        method: 'POST', cache: 'no-store', credentials: 'omit',
        headers: { 'content-type': 'application/json' }, body: '{"code":"aZ_9-x"}',
      }],
    ]);
  });

  it('a crafted link says not found and sends nothing', async () => {
    const spy = serverSays(200, JSON.stringify({ scene: SCENE }));
    const crafted = ['', '#', '#..', '#..%2Fbuild', '#../build', '#a/b', '#a?x=1', '#a%00', '#a.b', '##abc', `#${'a'.repeat(65)}`];
    for (const link of crafted) {
      expect(linkId(link.replace(/^#/, '')), link).toBe('');
      expect(await openShared(link), link).toEqual({ message: MSG_NOT_FOUND, scene: null });
    }
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('a second link in the same tab', () => {
  it('clears the first scene at once, shows the second, and drops a late answer to the first', async () => {
    let changed = () => {};
    const page = { hash: '#first' };
    vi.stubGlobal('location', page);
    vi.stubGlobal('addEventListener', (name: string, run: () => void) => name === 'hashchange' && (changed = run));
    const removed = vi.fn();
    vi.stubGlobal('removeEventListener', removed);
    const answers: Record<string, (scene: unknown) => void> = {};
    const open = (hash: string) => new Promise<{ message: string; scene: unknown }>((done) => (answers[hash] = (scene) => done({ message: '', scene })));
    const shown: unknown[] = [];
    const settle = () => new Promise((r) => setTimeout(r, 0));
    const stop = watchLink(open, (outcome) => shown.push(outcome.scene ?? outcome.message));
    answers['#first']('first scene');
    await settle();
    page.hash = '#second';
    changed();
    page.hash = '#third';
    changed();
    answers['#third']?.('third scene');
    await settle();
    answers['#second']?.('second scene');
    await settle();
    expect(shown).toEqual([MSG_OPENING, 'first scene', MSG_OPENING, MSG_OPENING, 'third scene']);
    stop();
    expect(removed).toHaveBeenCalledWith('hashchange', changed);
  });
});

describe('the page itself', () => {
  it('is look-only, and is made from holo/share.holo', () => {
    expect(PAGE).toContain('@generated by HoloScript');
    expect(PAGE).toContain('<SceneWindow scene={scene} walk={walk} />');
    expect(PAGE).toContain('<NoIndex />');
    expect(PAGE).not.toMatch(/<(input|textarea|select|form)\b|contentEditable/);
    // Its only two buttons walk in the scene and stop walking (lib/useWalk.ts, which cannot send or keep).
    expect(PAGE.match(/<button\b/g)).toHaveLength(2);
    expect(PAGE.match(/onClick=\{[^}]*\}/g)).toEqual(['onClick={() => startWalking()}', 'onClick={() => stopWalking()}']);
    expect(readFileSync(path.join(__dirname, '../lib/useWalk.ts'), 'utf8')).not.toMatch(/fetch|Storage|sendBeacon|XMLHttp|WebSocket/);
    expect(PAGE.match(/href="[^"]*"/g)).toEqual(['href="/"']);
  });
});
