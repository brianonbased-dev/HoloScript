import { createElement } from 'react';

/**
 * screenTokens: every size and colour Studio's screens may use (the screen rulebook). Each screen in
 * holo/ puts these on its page and names them, as in `padding:var(--space-12)`; a number or a colour
 * typed into a screen is a fault, and test/screen-rulebook.test.ts finds it.
 *
 * Colours are named for what they are for, never for what they look like, so another set (a dark
 * one, say) can be put in their place here and nowhere else.
 */

/** Gaps and padding, in pixels. */
export const SPACE = [4, 8, 12, 16, 24, 32, 48];
/** The least height of whatever is pressed, in pixels: under a finger, and under a mouse. */
export const TOUCH = { finger: 48, mouse: 44 };
/** Text, in pixels, and how far apart its lines are. */
export const TEXT = { caption: 14, body: 16, heading: 20, title: 28 };
export const LINE = 1.4;
/** Corners, in pixels. */
export const CORNER = { control: 8, panel: 12 };
export const COLOUR = {
  text: '#18181b',
  'text-muted': '#52525b',
  surface: '#ffffff',
  'surface-raised': '#f4f4f5',
  border: '#71717a',
  accent: '#2563eb',
  'on-accent': '#ffffff',
  danger: '#b91c1c',
  focus: '#1d4ed8',
};
/** The 3D window: its least height, the share of the screen it has while somebody walks, and one of two side by side. */
export const WINDOW = { least: '420px', walking: '72dvh', 'walking-low': '94dvh', compared: '300px' };
/** The widest a page gets, in pixels. */
export const PAGE = 760;

/** The tokens, for the top of each page. No quotes or brackets in it: it goes through as plain text. */
export const TOKENS_CSS =
  `:root{color-scheme:light;${SPACE.map((n) => `--space-${n}:${n}px;`).join('')}` +
  `--size-caption:${TEXT.caption}px;--size-body:${TEXT.body}px;--size-heading:${TEXT.heading}px;` +
  `--size-title:${TEXT.title}px;--line:${LINE};` +
  `--corner-control:${CORNER.control}px;--corner-panel:${CORNER.panel}px;` +
  `--color-text:${COLOUR.text};--color-text-muted:${COLOUR['text-muted']};` +
  `--color-surface:${COLOUR.surface};--color-surface-raised:${COLOUR['surface-raised']};` +
  `--color-border:${COLOUR.border};--color-accent:${COLOUR.accent};--color-on-accent:${COLOUR['on-accent']};` +
  `--color-danger:${COLOUR.danger};--color-focus:${COLOUR.focus};` +
  `--window-least:${WINDOW.least};--window-walking:${WINDOW.walking};` +
  `--window-walking-low:${WINDOW['walking-low']};--window-compared:${WINDOW.compared};` +
  `--page:${PAGE}px;--touch:${TOUCH.finger}px} ` +
  `@media (hover:hover) and (pointer:fine){:root{--touch:${TOUCH.mouse}px}}`;

/** Puts them on a page: each screen has this in a @slot. */
export function ScreenTokens() {
  return createElement('style', null, TOKENS_CSS);
}
