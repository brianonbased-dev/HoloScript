/**
 * The screen rulebook, checked on every screen in holo/. Each check is also shown a screen with
 * the fault planted in it, and has to find it.
 *
 *   spacing-token    no size or colour is typed into a screen; each is a token that exists
 *   touch-target     whatever is pressed or typed into is as tall as a finger needs
 *   border-contrast  words 4.5 to 1, edges and focus rings 3 to 1, on every surface
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLOUR, CORNER, LINE, SPACE, TEXT, TOKENS_CSS, TOUCH, WINDOW } from '../lib/screenTokens';

const here = path.join(__dirname, '..', 'holo');
const screens = readdirSync(here)
  .map((name) => ({ name, text: readFileSync(path.join(here, name), 'utf8') }))
  .filter(({ text }) => text.includes('@theme { tag: "style" }'));
const build = screens.find(({ name }) => name === 'build.holo')!.text;

const stylesOf = (screen: string) =>
  [...screen.matchAll(/tag: "style" \}\n\s*@text \{ content: "([^"\n]*)"/g)].map((m) => m[1]).join(' ');

function spacingFaults(screen: string): string[] {
  const css = stylesOf(screen);
  const typed = css
    .replace(/@media [^{]*/g, '')
    // Lines, rings and the walk across a phone's full width are not gaps.
    .replace(/\b(border[a-z-]*|outline):[134]px solid/g, '$1:solid')
    .replace(/outline-offset:2px/g, '')
    .replace('calc(50% - 50vw)', '')
    .replace(/calc\(var\(--line\)\*1em\)/g, '');
  const inside = [...screen.matchAll(/@layout \{([^}]*)\}/g)].flatMap((m) =>
    [...m[1].matchAll(/([\d.]+)px/g)].filter((n) => !SPACE.includes(+n[1])).map((n) => `@layout ${n[0]}`)
  );
  const colours = [...css.matchAll(/[;{]((?:background|color|[a-z]+-color)(?:-[a-z]+)?):([^;}]*)/g)]
    .filter((m) => !/^var\(--color-[a-z-]+\)$/.test(m[2]))
    .map((m) => `${m[1]}:${m[2]}`);
  const sizes = typed.match(/[a-z-]+:[^;}]*?\d(?:px|em|rem|pt|[sdl]?v[hw]|vmin|vmax)\b/g) ?? [];
  const noUnit = typed.match(/line-height:[\d.]+/g) ?? [];
  const unknown = [...css.matchAll(/var\((--[a-z0-9-]+)\)/g)]
    .filter((m) => !TOKENS_CSS.includes(`${m[1]}:`))
    .map((m) => m[1]);
  return [...inside, ...colours, ...sizes, ...noUnit, ...(typed.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) ?? []), ...unknown];
}

/** The names of everything pressed or typed into that has no class with the least height. */
function touchFaults(screen: string): string[] {
  const tall = [...stylesOf(screen).matchAll(/\.([a-z-]+)\{([^}]*)\}/g)]
    .filter((m) => m[2].includes('min-height:var(--touch)'))
    .map((m) => m[1]);
  return screen
    .split(/\n\s*object "/)
    .filter((o) => /@button|@input|@link|tag: "(button|input|textarea|select|a)"/.test(o))
    .filter((o) => !/className: "([^"]*)"/.exec(o)?.[1].split(' ').some((c) => tall.includes(c)))
    .map((o) => o.slice(0, o.indexOf('"')));
}

function light(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
function contrastFaults(c: typeof COLOUR): string[] {
  const faults: string[] = [];
  const need = (least: number, name: string, a: string, b: string) => {
    if (contrast(a, b) < least) faults.push(`${name} ${contrast(a, b).toFixed(2)}`);
  };
  need(4.5, 'on-accent on accent', c['on-accent'], c.accent);
  for (const ground of [c.surface, c['surface-raised']]) {
    need(4.5, 'text', c.text, ground);
    need(4.5, 'text-muted', c['text-muted'], ground);
    need(4.5, 'accent', c.accent, ground);
    need(4.5, 'danger', c.danger, ground);
    need(3, 'border', c.border, ground);
    need(3, 'focus', c.focus, ground);
  }
  return faults;
}

describe('the screen rulebook', () => {
  it('the tokens are the ones in the rulebook', () => {
    expect(SPACE).toEqual([4, 8, 12, 16, 24, 32, 48]);
    expect(TOUCH).toEqual({ finger: 48, mouse: 44 });
    expect(TEXT).toEqual({ caption: 14, body: 16, heading: 20, title: 28 });
    expect([LINE, CORNER]).toEqual([1.4, { control: 8, panel: 12 }]);
    expect(Object.keys(COLOUR).sort()).toEqual(
      ['accent', 'border', 'danger', 'focus', 'on-accent', 'surface', 'surface-raised', 'text', 'text-muted']
    );
    expect(parseInt(WINDOW.least)).toBeGreaterThanOrEqual(420);
    expect(parseInt(WINDOW.walking)).toBeGreaterThanOrEqual(60);
    for (const [name, value] of Object.entries(COLOUR)) expect(TOKENS_CSS).toContain(`--color-${name}:${value};`);
    for (const [name, value] of Object.entries(TEXT)) expect(TOKENS_CSS).toContain(`--size-${name}:${value}px;`);
    // It is put in the page as plain text, where these would be changed on the way.
    expect(TOKENS_CSS).not.toMatch(/["'<>&]/);
  });

  it('there are five screens, and each puts the tokens on its page', () => {
    expect(screens).toHaveLength(5);
    for (const { name, text } of screens)
      expect(text, name).toContain('@slot { name: "ScreenTokens", import: "../lib/screenTokens" }');
  });

  it.each(screens)('spacing-token: $name', ({ text }) => expect(spacingFaults(text)).toEqual([]));
  it.each([
    ['a 13 px gap', 'gap:var(--space-8)', 'gap:13px'],
    ['a gap that is on the scale but typed', 'gap:var(--space-8)', 'gap:8px'],
    ['a typed text size', 'font-size:var(--size-body)', 'font-size:18px'],
    ['a typed line height', 'line-height:var(--line)', 'line-height:1.2'],
    ['a typed corner', 'border-radius:var(--corner-panel)', 'border-radius:10px'],
    ['a typed colour', 'var(--color-border)', '#a1a1aa'],
    ['a colour by its name', 'color:var(--color-text)', 'color:black'],
    ['a token nobody made', 'var(--space-8)', 'var(--space-10)'],
    ['a layout gap off the scale', 'gap: "16px"', 'gap: "14px"'],
  ])('spacing-token finds %s', (_, good, bad) => {
    expect(build).toContain(good);
    expect(spacingFaults(build.replace(good, bad))).not.toEqual([]);
  });

  it.each(screens)('touch-target: $name', ({ text }) => expect(touchFaults(text)).toEqual([]));
  it.each(['fresh-button', 'fresh-small', 'fresh-input', 'fresh-link'])(
    'touch-target finds a %s that may be any height',
    (name) => {
      const bad = build.replace(new RegExp(`(\\.${name}\\{[^}]*?)min-height:var\\(--touch\\);`), '$1');
      expect(bad).not.toBe(build);
      expect(touchFaults(bad)).not.toEqual([]);
    }
  );
  it('touch-target finds a button with no class of its own', () => {
    expect(touchFaults(build.replaceAll('className: "fresh-button"', 'className: "fresh-note"'))).not.toEqual([]);
  });

  it('border-contrast', () => expect(contrastFaults(COLOUR)).toEqual([]));
  it.each([
    ['border', '#a1a1aa'],
    ['focus', '#93c5fd'],
    ['text-muted', '#a1a1aa'],
    ['danger', '#f87171'],
    ['on-accent', '#93c5fd'],
    ['accent', '#60a5fa'],
  ])('border-contrast finds a pale %s', (role, pale) => {
    expect(contrastFaults({ ...COLOUR, [role]: pale })).not.toEqual([]);
  });
});
