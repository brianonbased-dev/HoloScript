/**
 * The workspace is kept between visits (Joseph's yes, 2026-12-22), in the visitor's own browser.
 *
 *   1. What was made comes back whole, with what the window could not show still named.
 *   2. Saved is said only when it is saved. A browser that refuses is said too.
 *   3. Anything there that is not a workspace is not opened, and is not an error.
 *   4. A saved scene that breaks the page cannot lock the visitor out: after two openings that
 *      never finished, it is not opened again until something new is saved.
 *   5. Nothing goes to the server, and removing it asks first.
 * What the page does with these is checked in a real browser; the pull request says how.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { KEPT_KEY, OPENING_KEY, forgetKept, keep, openKept, settled } from '../lib/keepWorkspace';
import { MSG_BUILT, MSG_CHANGED, MSG_KEPT, MSG_NOT_KEPT, noteIn } from '../lib/useBuild';

const read = (file: string) => readFileSync(path.join(__dirname, '..', file), 'utf8');
const MADE = { code: 'composition "A" { }', scene: { type: 'group', children: [] }, note: " Studio can't show this yet: rain." };

function browser(full = false) {
  const held = new Map<string, string>();
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (full) throw new Error('QuotaExceededError');
      held.set(key, value);
    },
    removeItem: (key: string) => void held.delete(key),
  };
}
const refuses = {
  getItem: () => { throw new Error('SecurityError'); },
  setItem: () => { throw new Error('SecurityError'); },
  removeItem: () => { throw new Error('SecurityError'); },
};

describe('rule 1: it comes back', () => {
  it('whole, visit after visit', () => {
    const store = browser();
    expect(openKept(store)).toEqual({ found: 'none' });
    expect(keep(store, MADE)).toBe(true);
    for (let visit = 0; visit < 5; visit++) {
      expect(openKept(store)).toEqual({ found: 'kept', workspace: MADE });
      settled(store);
    }
  });
  it('the newest replaces the one before', () => {
    const store = browser();
    keep(store, MADE);
    keep(store, { ...MADE, code: 'composition "B" { }' });
    expect(openKept(store)).toMatchObject({ workspace: { code: 'composition "B" { }' } });
  });
  it('what could not be shown is taken from the message, and nothing else is', () => {
    expect(noteIn(MSG_BUILT + MADE.note)).toBe(MADE.note);
    expect(noteIn(MSG_CHANGED + MADE.note)).toBe(MADE.note);
    expect(noteIn(MSG_BUILT)).toBe('');
  });
});

describe('rule 2: saved is said only when it is saved', () => {
  it('a full browser, a browser that refuses, and no storage at all', () => {
    for (const store of [browser(true), refuses, null]) expect(keep(store, MADE)).toBe(false);
  });
  it('a full browser still holds the one before', () => {
    const store = browser();
    keep(store, MADE);
    store.setItem = () => { throw new Error('QuotaExceededError'); };
    expect(keep(store, { ...MADE, code: 'composition "Big" { }' })).toBe(false);
    expect(JSON.parse(store.held.get(KEPT_KEY)!)).toMatchObject({ code: MADE.code });
  });
  it('the words say where it is, who can see it, and when it is not there', () => {
    expect(MSG_KEPT).toMatch(/in this browser only.*Anyone who uses this browser/);
    expect(MSG_NOT_KEPT).toMatch(/couldn't save.*gone when you leave/);
  });
});

describe('rule 3: only a workspace is opened', () => {
  it('anything else counts as nothing there', () => {
    for (const said of ['', 'not json', 'null', '7', '[]', '{}', '{"v":2}', ...[
      { code: '' }, { code: 7 }, { scene: null }, { scene: [] }, { scene: 'x' }, { note: 7 }, { v: 2 },
    ].map((wrong) => JSON.stringify({ v: 1, ...MADE, ...wrong }))]) {
      const store = browser();
      store.held.set(KEPT_KEY, said);
      expect(openKept(store), said).toEqual({ found: 'none' });
      expect(store.held.has(OPENING_KEY), said).toBe(false);
    }
    expect(openKept(refuses)).toEqual({ found: 'none' });
    expect(openKept(null)).toEqual({ found: 'none' });
  });
});

describe('rule 4: a saved scene that breaks the page', () => {
  it('is tried twice, then left alone until something new is saved', () => {
    const store = browser();
    keep(store, MADE);
    expect([1, 2, 3, 4].map(() => openKept(store).found)).toEqual(['kept', 'kept', 'broken', 'broken']);
    expect(store.held.has(KEPT_KEY), 'their work is not thrown away').toBe(true);
    keep(store, MADE);
    expect(openKept(store).found).toBe('kept');
  });
  it('one opening cut short, by a flat battery say, costs nothing', () => {
    const store = browser();
    keep(store, MADE);
    openKept(store);
    for (let visit = 0; visit < 3; visit++) {
      expect(openKept(store).found).toBe('kept');
      settled(store);
    }
  });
  it('still opens when the browser cannot count the tries', () => {
    const store = browser();
    keep(store, MADE);
    store.setItem = () => { throw new Error('QuotaExceededError'); };
    expect(openKept(store).found).toBe('kept');
  });
});

describe('rule 5: it stays here, and goes when asked', () => {
  it('forgetting leaves nothing', () => {
    const store = browser();
    keep(store, MADE);
    openKept(store);
    forgetKept(store);
    expect([...store.held.keys()]).toEqual([]);
    expect(() => [forgetKept(refuses), forgetKept(null), settled(refuses), settled(null)]).not.toThrow();
  });
  it('the keeping code has no way to send anything', () => {
    expect(read('lib/keepWorkspace.ts')).not.toMatch(/fetch|import .* from|XMLHttp|sendBeacon|cookie/);
  });
  it('Start over asks before it removes', () => {
    const page = read('pages/index.tsx');
    expect(page).toMatch(/onClick=\{[^}]*askStartOver\(\)[^}]*\}[\s\S]{0,200}Start over/);
    expect(page).toMatch(/removes the scene saved in this browser[\s\S]*dontStartOver\(\)[\s\S]*startOver\(\)/);
  });
});
