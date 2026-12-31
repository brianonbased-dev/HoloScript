import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import colors from 'tailwindcss/colors';
import { describe, expect, it } from 'vitest';
import { DOC_LINKS, REPO_DOCS } from '../docLinks';

// Two faults of the holoscript.net home page that these tests keep from coming back.
//
// Links that led nowhere. server.ts answers every address it does not know with the home page
// itself, and /docs with "410 retired". So "Docs", "Quick Start", "Examples" and "Traits"
// (/guides, /guides/quick-start, /examples, /traits) only showed the home page again.
//
// Ink nobody could read. The lower half of the page was written for a white page
// (text-gray-900, text-gray-800, text-red-800 …) and sits on a near-black one: 1.1 to 1 where
// 4.5 to 1 is the usual floor. Its cards carried a 40% white wash that turns mid-grey on black,
// where neither dark nor light ink reads well. And the "Generate" button put a white label on a
// purple-to-cyan fill bright enough that the label measured 3.0 to 1.

const SRC = fileURLToPath(new URL('../', import.meta.url));
const REPO = fileURLToPath(new URL('../../../../', import.meta.url));

function pageFiles(dir: string = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : pageFiles(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });
}
const nameOf = (file: string) => relative(SRC, file).replace(/\\/g, '/');

describe('home page links lead somewhere', () => {
  it('every documentation link opens a file that is in this repository', () => {
    const entries = Object.entries(DOC_LINKS);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    for (const [name, url] of entries) {
      expect(url.startsWith(`${REPO_DOCS}/`), `${name} is a repository docs link`).toBe(true);
      const file = join(REPO, 'docs', url.slice(REPO_DOCS.length + 1));
      expect(existsSync(file), `${name} points at docs/${url.slice(REPO_DOCS.length + 1)}, which does not exist`).toBe(true);
    }
    expect(REPO_DOCS).toBe('https://github.com/brianonbased-dev/HoloScript/blob/main/docs');
  });

  it('the four header links are the documentation links', () => {
    const app = readFileSync(join(SRC, 'App.tsx'), 'utf8');
    for (const [label, link] of [
      ['Docs', 'DOC_LINKS.docs'],
      ['Quick Start', 'DOC_LINKS.quickStart'],
      ['Examples', 'DOC_LINKS.examples'],
      ['Traits', 'DOC_LINKS.traits'],
    ]) {
      const anchor = new RegExp(`<a\\s+href=\\{${link.replace('.', '\\.')}\\}[^>]*>\\s*${label}\\s*</a>`);
      expect(anchor.test(app), `the page has a "${label}" link to ${link}`).toBe(true);
    }
  });

  it('no page link points at an address the server only answers with the home page', () => {
    const files = pageFiles();
    expect(files.map(nameOf)).toEqual(expect.arrayContaining(['App.tsx', 'components/LiveEvidenceStrip.tsx']));

    const bad: string[] = [];
    let seen = 0;
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/href=(?:"([^"]*)"|\{\s*['"`]([^'"`]*)['"`]\s*\})/g)) {
        const href = match[1] ?? match[2] ?? '';
        seen++;
        if (href === '/' || href.startsWith('#')) continue;
        if (href.startsWith('/')) {
          bad.push(`${nameOf(file)}: "${href}" is not a page; the server shows the home page for it`);
        } else if (/^https?:\/\/(www\.)?holoscript\.net\/(docs|guides|examples|traits)\b/.test(href)) {
          bad.push(`${nameOf(file)}: "${href}" is a retired or missing page on this site`);
        } else if (!/^https:\/\//.test(href)) {
          bad.push(`${nameOf(file)}: "${href}" is neither the home page, a place on this page, nor a full https address`);
        }
      }
    }
    // Control: the scan found the page's literal links (logo, GitHub, Studio, X).
    expect(seen).toBeGreaterThanOrEqual(5);
    expect(bad).toEqual([]);
  });
});

const DARK_INK =
  /(?<![\w:-])text-(?:black|(?:gray|slate|zinc|neutral|stone)-(?:600|700|800|900|950)|(?:red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:700|800|900|950))(?![\w/-])/;
const DARK_INK_ON_HOVER = new RegExp(`hover:${DARK_INK.source.replace('(?<![\\w:-])', '')}`);
/** A background a dark ink can sit on: solid white, or a solid 300-500 tint. */
const LIGHT_GROUND = /(?<![\w:-])bg-(?:white|[a-z]+-(?:50|100|200|300|400|500))(?![\w/-])/;
/** A white wash between 20% and 80%: mid-grey on this page. */
const GREY_WASH = /(?<![\w:-])bg-white\/(?:[2-7]\d|80)(?![\w-])/;

/** Every quoted run of class names in a file, with its line number. */
function classRuns(source: string): Array<{ line: number; classes: string }> {
  const runs: Array<{ line: number; classes: string }> = [];
  source.split('\n').forEach((text, index) => {
    for (const match of text.matchAll(/(["'`])((?:(?!\1).)*)\1/g)) {
      if (/(?:^|\s)(?:hover:)?(?:text|bg)-[a-z]/.test(match[2])) runs.push({ line: index + 1, classes: match[2] });
    }
  });
  return runs;
}

describe('home page ink can be read on its dark page', () => {
  const app = readFileSync(join(SRC, 'App.tsx'), 'utf8');
  const runs = classRuns(app);

  it('the page really is dark, and the scan reads its class names', () => {
    expect(app).toContain('holoscript-v6-root w-full relative min-h-screen bg-[#050505] text-white');
    expect(runs.length).toBeGreaterThan(150);
    // The rules below do fire on the classes that were there.
    expect(DARK_INK.test('text-4xl font-bold mb-6 text-gray-900 leading-tight')).toBe(true);
    expect(DARK_INK.test('text-xl font-bold text-red-800 mb-2')).toBe(true);
    expect(DARK_INK.test('text-xl text-gray-800 mb-8 font-medium')).toBe(true);
    expect(DARK_INK.test('text-gray-300')).toBe(false);
    expect(DARK_INK.test('hover:text-cyan-800 transition-colors')).toBe(false);
    expect(DARK_INK_ON_HOVER.test('hover:text-cyan-800 transition-colors')).toBe(true);
    expect(GREY_WASH.test('bg-white/40 border border-black/10 p-6')).toBe(true);
    expect(GREY_WASH.test('lift-card bg-white/5 border border-white/10')).toBe(false);
    expect(GREY_WASH.test('hover:bg-white/10')).toBe(false);
  });

  it('uses dark ink only on a light button or badge', () => {
    const bad = runs
      .filter(({ classes }) => DARK_INK.test(classes) && !LIGHT_GROUND.test(classes))
      .map(({ line, classes }) => `App.tsx:${line} dark ink on the dark page: ${classes.slice(0, 90)}`);
    expect(bad).toEqual([]);
  });

  it('does not turn links dark when they are pointed at', () => {
    const bad = runs
      .filter(({ classes }) => DARK_INK_ON_HOVER.test(classes))
      .map(({ line, classes }) => `App.tsx:${line} goes dark on hover: ${classes.slice(0, 90)}`);
    expect(bad).toEqual([]);
  });

  it('dims the bright 3D backdrop behind every block of the lower half', () => {
    // The backdrop's centre shape glows pink (about #f722e6) behind the lower half. Light ink on
    // it measured 2.2 to 1. Behind a 70% dark layer the same ink is above 4.5 to 1 even where
    // the shape is pure white.
    const scrim = app.match(/const LOWER_HALF_SCRIM = 'bg-\[#([0-9a-fA-F]{6})\]\/(\d+)';/);
    expect(scrim, 'App.tsx names its lower-half layer LOWER_HALF_SCRIM').not.toBeNull();
    const [red, green, blue] = [0, 2, 4].map((at) => parseInt(scrim![1].slice(at, at + 2), 16));
    expect(Math.max(red, green, blue), 'the layer is near black').toBeLessThanOrEqual(0x20);
    expect(Number(scrim![2]), 'the layer hides at least 70% of the backdrop').toBeGreaterThanOrEqual(70);

    const lowerHalf = app.slice(app.indexOf('{/* Claim 1: Build Physics-Aware Worlds */}'));
    expect(lowerHalf.length).toBeGreaterThan(5000);
    const blocks = [...lowerHalf.matchAll(/<(section|footer)\s+className=(\{`[^`]*`\}|"[^"]*")/g)];
    // Seven blocks today: five claims, the verticals, the footer.
    expect(blocks.length).toBeGreaterThanOrEqual(7);
    const bare = blocks.filter((block) => !block[2].includes('${LOWER_HALF_SCRIM}')).map((block) => block[0].slice(0, 90));
    expect(bare).toEqual([]);
  });

  it('puts a white label in the lower half only on a fill dark enough to read', () => {
    const palette = colors as unknown as Record<string, Record<string, string> | string>;
    const whiteOn = (hex: string) => {
      const channel = (at: number) => {
        const value = parseInt(hex.slice(at, at + 2), 16) / 255;
        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      };
      return 1.05 / (0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5) + 0.05);
    };
    // Controls: the fill that was there fails, the one that replaced it passes.
    expect(whiteOn((palette.cyan as Record<string, string>)['500'])).toBeLessThan(3);
    expect(whiteOn((palette.cyan as Record<string, string>)['700'])).toBeGreaterThan(4.5);

    const firstLowerLine = app.slice(0, app.indexOf('{/* Claim 1: Build Physics-Aware Worlds */}')).split('\n').length;
    const fills = runs.filter(
      ({ line, classes }) => line >= firstLowerLine && /(?<![\w:-])text-white(?![\w/-])/.test(classes) && /(?<![\w:-])bg-/.test(classes),
    );
    // Control: the scan found the Generate button.
    expect(fills.some(({ classes }) => classes.includes('bg-gradient-to-r'))).toBe(true);

    const bad: string[] = [];
    for (const { line, classes } of fills) {
      // Stops of a gradient, and a solid fill with no see-through suffix.
      const named = [...classes.matchAll(/(?<![\w:-])(?:from|via|to|bg)-([a-z]+)-(\d{2,3})(?![\w/-])/g)];
      for (const [stop, colour, shade] of named) {
        const family = palette[colour];
        const hex = typeof family === 'object' ? family[shade] : undefined;
        if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) {
          bad.push(`App.tsx:${line} ${stop} is not a colour this test can read`);
        } else if (whiteOn(hex) < 4.5) {
          bad.push(`App.tsx:${line} white on ${stop} (${hex}) is ${whiteOn(hex).toFixed(2)} to 1; 4.5 is the floor`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('lets the lower half\u2019s text column shrink below its code sample, so a phone does not cut its lines', () => {
    // A grid column is at least as wide as its longest unbreakable line. The code sample under
    // "Build Physics-Aware Worlds" is 378px wide on a 390px phone with 318px to give, so the
    // heading and the text above it lost the ends of their lines. min-w-0 lets the column
    // shrink; the sample then scrolls inside its own box (overflow-x-auto).
    const lowerHalf = app.slice(app.indexOf('{/* Claim 1: Build Physics-Aware Worlds */}'));
    const samples = [...lowerHalf.matchAll(/<pre\b[^>]*>/g)];
    // Control: the scan found the code sample.
    expect(samples.length).toBeGreaterThanOrEqual(1);
    const bad: string[] = [];
    for (const sample of samples) {
      if (!sample[0].includes('overflow-x-auto')) bad.push(`${sample[0]} does not scroll inside its box`);
      // The grid this sample sits in, and the first column of that grid, which holds it.
      const before = lowerHalf.slice(0, sample.index);
      const grid = before.slice(before.lastIndexOf('<div className="grid '));
      const column = grid.match(/^<div className="grid [^"]*">\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<div\b([^>]*)>/);
      if (!column || !/(?<![\w:-])min-w-0(?![\w-])/.test(column[1])) {
        bad.push(`the column that holds ${sample[0]} cannot shrink (no min-w-0)`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('has no mid-grey wash behind text', () => {
    const bad = runs
      .filter(({ classes }) => GREY_WASH.test(classes))
      .map(({ line, classes }) => `App.tsx:${line} grey wash: ${classes.slice(0, 90)}`);
    expect(bad).toEqual([]);
  });
});
