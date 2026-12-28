/**
 * The first visit (Joseph's ruling, 2026-12-22): every new person starts in a ready-made
 * workspace, with nothing to set up.
 *
 *   1. It is there on arrival: the page's first state holds it, before any request or sign-in.
 *   2. It says what it is. It is Studio's own, never passed off as something the AI made.
 *   3. The window shows all of it: its data is what Studio reads from its text, nothing missing.
 *   4. A failed build still shows no scene, and never brings the starter back by itself: that
 *      would look like an answer. The way back is a button the visitor presses.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MSG_BUILT, MSG_CHANGED, MSG_STARTER, homeOf, outcomeOf, useBuild } from '../lib/useBuild';
import { readScene } from '../lib/sceneFromCode';
import { STARTER_CODE, STARTER_SCENE } from '../lib/starterWorkspace';

const PAGE = readFileSync(path.join(__dirname, '../pages/index.tsx'), 'utf8');

/** What the page's logic says before anything is pressed or answered. */
function onArrival() {
  let seen: ReturnType<typeof useBuild> | undefined;
  const Probe = () => {
    seen = useBuild();
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  return seen!;
}

describe('the first visit', () => {
  it('opens in the starter workspace, ready to change, with no sign-in asked', () => {
    const { view, code, scene, signin, home } = onArrival();
    expect({ view, code, scene, signin, home }).toEqual({
      view: 'scene',
      code: STARTER_CODE,
      scene: STARTER_SCENE,
      signin: '',
      home: '',
    });
  });

  it('comes first on the page, above the boxes, so a phone shows it without scrolling', () => {
    const [win, build, change] = ['data-holo-slot="SceneWindow">', 'Describe your scene', 'Say what to change"'].map((t) => PAGE.indexOf(t));
    expect(win).toBeGreaterThan(0);
    expect(win).toBeLessThan(build);
    expect(win).toBeLessThan(change);
  });

  it('says it is a starter, not something the AI built, and promises nothing about saving', () => {
    const { message, status } = onArrival();
    expect(status).toBe('idle');
    expect(message).toBe(MSG_STARTER);
    expect(message).toMatch(/starter workspace/);
    expect(message).not.toMatch(/save/);
    expect([MSG_BUILT, MSG_CHANGED]).not.toContain(message);
    expect(PAGE).not.toMatch(/the AI made/);
  });

  it('is shown whole: its data is what Studio reads from its text, with nothing missing', () => {
    expect(readScene(STARTER_CODE)).toEqual({ ok: true, scene: STARTER_SCENE, missing: [] });
  });
});

describe('a failed build is still never covered up', () => {
  it('shows no scene, not the starter', () => {
    for (const [ok, status] of [[false, 503], [false, 401], [false, 500], [true, 200]] as const) {
      const out = outcomeOf(ok, status, {});
      expect([out.code, out.scene]).toEqual(['', null]);
    }
  });

  it('offers the way back only when there is no scene and nothing is being made', () => {
    expect(homeOf('error', '')).toBe('yes');
    expect(homeOf('unavailable', '')).toBe('yes');
    expect(homeOf('signin', '')).toBe('yes');
    expect(homeOf('idle', '')).toBe('yes');
    expect(homeOf('building', '')).toBe('');
    expect(homeOf('built', 'scene')).toBe('');
    expect(homeOf('building', 'scene')).toBe('');
  });

  it('the page has that button, and it opens the starter', () => {
    expect(PAGE).toMatch(/\(home\) === "yes"[\s\S]{0,300}openStarter\(\)[\s\S]{0,200}Open the starter workspace/);
  });
});
