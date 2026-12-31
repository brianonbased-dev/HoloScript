import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The "Try the wizard" overlay on holoscript.net told visitors two things that were not true.
// Its "Share" step ran a fake progress bar, called an address the server does not have, and
// then always printed "Your scene is live. Anyone with the link can view it." under a link the
// page had made up. Its last step, "Enter Studio", sent the visitor to an address on a
// developer's own computer. Both steps are gone. These tests walk every step that is left.

const { Null } = vi.hoisted(() => {
  // The wizard's store remembers "finished" in localStorage; give Node one.
  const kept = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, String(value)),
    removeItem: (key: string) => void kept.delete(key),
  };
  return { Null: () => null };
});

// The live 3D preview needs a graphics card; the compiler is not what is under test.
vi.mock('../MagicMomentPreview', () => ({ MagicMomentPreview: Null }));
vi.mock('../../hooks/useScenePipeline', () => ({
  useScenePipeline: () => ({ r3fTree: null, errors: [] }),
}));

import { MagicMomentWizard } from '../MagicMomentWizard';
import {
  MAGIC_MOMENT_LAST_STEP,
  useMagicMoment,
  type MagicMomentStep,
} from '../../hooks/useMagicMoment';

const FALSE_PROMISES: Array<[string, RegExp]> = [
  ['a claim that the scene is live', /scene is live/i],
  ['a deploy button', /Deploy Now/i],
  ['a deploy in progress', /Deploying/i],
  ['a made-up scene address', /holoscript\.app\/scene/i],
  ['an "Enter Studio" button', /Enter Studio/i],
  ['a "start building now" shortcut', /start building now/i],
  ['a claim that the scene is loaded in Studio', /loaded in the full Studio/i],
  ['an address on a developer’s computer', /localhost|127\.0\.0\.1/i],
];

/** What the wizard draws on one step, as text a visitor could read plus its buttons. */
function screenAt(step: MagicMomentStep) {
  useMagicMoment.setState({ currentStep: step });
  // react-dom/server draws the store's first state, not its current one. Put the step in both.
  Object.assign(useMagicMoment.getInitialState?.() ?? {}, { currentStep: step });
  const html = renderToStaticMarkup(<MagicMomentWizard onClose={() => undefined} />);
  const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((match) =>
    match[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
  );
  const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((match) => match[1]);
  const dots = html.match(/h-1\.5 rounded-full transition-all/g)?.length ?? 0;
  return { html, buttons, links, dots };
}

const stepsAfterHello = Array.from({ length: MAGIC_MOMENT_LAST_STEP }, (_, i) => (i + 1) as MagicMomentStep);

beforeEach(() => {
  useMagicMoment.getState().reset();
});

describe('the wizard makes no false promises', () => {
  it('has three steps after the hello screen and ends on the compile targets', () => {
    expect(MAGIC_MOMENT_LAST_STEP).toBe(3);
    expect(stepsAfterHello).toEqual([1, 2, 3]);
    expect(screenAt(1).html).toContain('Type code. See it');
    expect(screenAt(2).html).toContain('superpowers');
    expect(screenAt(3).html).toContain('One more thing.');
  });

  it.each(stepsAfterHello)('step %i shows no fake deploy, no made-up link and no way to a developer’s computer', (step) => {
    const screen = screenAt(step);
    // Control: the screen is really drawn (a blank render would pass every check below).
    expect(screen.html.length).toBeGreaterThan(500);
    expect(screen.buttons).toContain('Skip');
    for (const [what, pattern] of FALSE_PROMISES) {
      expect(pattern.test(screen.html), `step ${step} shows ${what}`).toBe(false);
    }
    // The wizard links nowhere: it has no page to send a visitor to.
    expect(screen.links).toEqual([]);
  });

  it('moves forward with Next and More, and ends with Done', () => {
    expect(screenAt(1).buttons).toEqual(['Skip', 'Next']);
    expect(screenAt(2).buttons).toEqual(expect.arrayContaining(['Skip', 'Back', 'More']));
    expect(screenAt(2).buttons).not.toContain('Done');

    const last = screenAt(MAGIC_MOMENT_LAST_STEP);
    expect(last.buttons).toEqual(['Skip', 'Back', 'Done']);
  });

  it.each([1, 2] as MagicMomentStep[])('step %i shows the code as it is, with no markup showing', (step) => {
    const { html } = screenAt(step);
    const copy = html.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/)?.[1] ?? '';
    const read = copy.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
    expect(read).toBe(`${useMagicMoment.getState().code}\n`);
  });

  it('claims no number of targets, and keeps the list inside its own space', () => {
    const { html } = screenAt(MAGIC_MOMENT_LAST_STEP);
    expect(html.replace(/<[^>]+>/g, ' ')).not.toMatch(/\d+\s+(targets|native)/i);
    expect(html).toMatch(/class="[^"]*\bh-full\b[^"]*\boverflow-y-auto\b[^"]*"><div[^>]*><div[^>]*><p[^>]*>One more thing/);
  });

  it('shows one dot for each step', () => {
    for (const step of stepsAfterHello) expect(screenAt(step).dots).toBe(MAGIC_MOMENT_LAST_STEP);
  });

  it('cannot be pushed past its last step', () => {
    const { nextStep } = useMagicMoment.getState();
    expect(useMagicMoment.getState().currentStep).toBe(0);
    const visited: number[] = [];
    for (let press = 0; press < 8; press++) {
      nextStep();
      visited.push(useMagicMoment.getState().currentStep);
    }
    expect(visited).toEqual([1, 2, 3, 3, 3, 3, 3, 3]);
  });

  it('keeps no "deployed address" anywhere', () => {
    const state = useMagicMoment.getState() as unknown as Record<string, unknown>;
    expect('deployedUrl' in state).toBe(false);
    expect('setDeployedUrl' in state).toBe(false);
  });

  it('rewinds when finished, so a second try starts at the beginning', () => {
    useMagicMoment.setState({ currentStep: MAGIC_MOMENT_LAST_STEP });
    useMagicMoment.getState().completeWizard();
    expect(useMagicMoment.getState().currentStep).toBe(0);
    expect(useMagicMoment.getState().isComplete).toBe(true);
  });

  it('has no code that leaves the site or calls a deploy address', () => {
    const source = readFileSync(fileURLToPath(new URL('../MagicMomentWizard.tsx', import.meta.url)), 'utf8');
    // Control: this is the wizard's file.
    expect(source).toContain('export function MagicMomentWizard');
    for (const [what, pattern] of [
      ['a page redirect', /window\.location|location\.href|location\.assign|location\.replace|window\.open/],
      ['a developer-machine address', /localhost|127\.0\.0\.1/],
      ['a Studio address read from the build', /VITE_STUDIO_URL/],
      ['a deploy call', /\/api\/deploy/],
      ['a made-up scene address', /holoscript\.app/],
    ] as Array<[string, RegExp]>) {
      expect(pattern.test(source), `the wizard's code has ${what}`).toBe(false);
    }
  });
});
