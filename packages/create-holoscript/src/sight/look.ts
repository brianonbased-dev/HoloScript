/**
 * Sight check: does the picture show what the scene promises?
 *
 * For every promise read from the scene (promises.ts), two things are judged:
 *   record  — what the simulation says (an object exists, is at rest, has a trait)
 *   picture — what a person would see, read from screenshot pixels at points
 *             the page reports on the object's surface (main.js surfaceLook)
 * A promise holds only when both agree. A record-only receipt would stop at the
 * first; the gap between the two is what this check exists to catch.
 *
 * Measurements are taken from still photos: the simulation is held still while
 * the page renders and is photographed, then released.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { PNG } from 'pngjs';
import { hexToRgb, median, medianHueError, toHsv, type RGB } from './colour';
import type { CheckedScene, DerivedPromises, SightPromise } from './promises';
import type { Thresholds } from './thresholds';
import type { StarterSite } from './serve';

export type Verdict = 'pass' | 'fail' | 'not judged';
type SampleState = 'visible' | 'hidden' | 'displaced' | 'missing';

interface Sample {
  x: number;
  y: number;
  state: SampleState;
  by?: string;
}
interface Look {
  id: string;
  name: string;
  traits: string[];
  record: [number, number, number];
  samples: Sample[];
}
interface PageObject {
  id: string;
  name: string;
  position: [number, number, number];
  traits: string[];
}

export interface PromiseResult {
  id: string;
  kind: SightPromise['kind'];
  object: string;
  line?: number;
  says: string;
  record: { verdict: 'pass' | 'fail'; detail: string };
  picture: {
    verdict: Verdict;
    judged: 'colour' | 'presence' | 'change' | 'none';
    detail: string;
    measured?: Record<string, number>;
  };
  verdict: Verdict;
}

export interface SightReceipt {
  schema: 'holoscript.sight-receipt/v1';
  scene: { name: string; sha256: string };
  page: { files: Record<string, string> };
  browser: { name: 'chromium'; version: string; executable: string };
  viewport: { width: number; height: number; deviceScaleFactor: 1 };
  thresholds: Thresholds;
  measuredWithTimePaused: true;
  promises: PromiseResult[];
  unchecked: string[];
  pageErrors: string[];
  photos: { step: string; sha256: string }[];
  /** What a receipt built from the simulation's record alone would have said. */
  recordOnlyVerdict: 'pass' | 'fail';
  verdict: 'pass' | 'fail' | 'incomplete';
  plain: string[];
}

const VIEWPORT = { width: 1280, height: 720 } as const;
/** A canvas corner with nothing interactive under it: where the pointer rests between steps. */
const AWAY = { x: VIEWPORT.width - 3, y: 3 };
const GRAVITY = 9.81;
const ENV_KEYS = ['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH', 'CHROMIUM_BIN', 'CHROME_BIN'] as const;

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;
/** Perceived brightness (Rec. 709 luma), 0–255. */
const luma = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Starts Chromium. Never skips: a sight check without a browser cannot see, so
 * a missing browser is an error that says how to provide one.
 */
export async function launchBrowser(): Promise<{ browser: Browser; executable: string }> {
  for (const key of ENV_KEYS) {
    const value = process.env[key]?.trim();
    if (!value) continue;
    if (!existsSync(value)) throw new Error(`${key}=${value}: no browser there.`);
    return { browser: await chromium.launch({ executablePath: value }), executable: value };
  }
  const own = chromium.executablePath();
  if (!existsSync(own)) {
    throw new Error(
      `No Chromium for the sight check: Playwright looks for ${own}. Set ` +
        `${ENV_KEYS.join(' or ')} to a Chromium binary, or run "npx playwright install chromium". ` +
        'The sight check does not skip: without a browser it cannot see.'
    );
  }
  return { browser: await chromium.launch(), executable: own };
}

/*
 * Code that runs in the page is sent as text: TypeScript runners rename functions
 * as they load them, and a renamed function cannot be rebuilt inside the page.
 */
const HOLO = 'window.__holoscript';

function holo<T>(page: Page, call: string, arg?: unknown): Promise<T> {
  return page.evaluate(
    `${HOLO}.${call}(...${JSON.stringify(arg === undefined ? [] : [arg].flat())})`
  ) as Promise<T>;
}

const frames = (page: Page, n = 2) =>
  page.evaluate(
    `new Promise((resolve) => { let left = ${n}; const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick)); requestAnimationFrame(tick); })`
  );

/** Reads the colour at each point (CSS pixels) of a screenshot. */
function readPixels(png: Buffer, points: { x: number; y: number }[]): RGB[] {
  const image = PNG.sync.read(png);
  const scale = image.width / VIEWPORT.width;
  return points.map((p) => {
    const x = Math.min(image.width - 1, Math.max(0, Math.round(p.x * scale)));
    const y = Math.min(image.height - 1, Math.max(0, Math.round(p.y * scale)));
    const i = (y * image.width + x) * 4;
    return [image.data[i], image.data[i + 1], image.data[i + 2]];
  });
}

interface Context {
  page: Page;
  scene: CheckedScene;
  t: Thresholds;
  photos: { step: string; sha256: string }[];
  photosDir?: string;
}

async function photo(ctx: Context, step: string): Promise<Buffer> {
  const png = await ctx.page.screenshot({ type: 'png' });
  ctx.photos.push({ step, sha256: sha256(png) });
  if (ctx.photosDir) {
    mkdirSync(ctx.photosDir, { recursive: true });
    writeFileSync(
      path.join(ctx.photosDir, `${String(ctx.photos.length).padStart(2, '0')}-${step}.png`),
      png
    );
  }
  return png;
}

const look = (ctx: Context, id: string) => holo<Look | null>(ctx.page, 'lookAt', id);
const objects = (ctx: Context) => holo<PageObject[]>(ctx.page, 'objects');
const pause = (ctx: Context, on: boolean) => holo<void>(ctx.page, 'pause', on);
const visibleOf = (l: Look | null) => (l ? l.samples.filter((s) => s.state === 'visible') : []);

function counts(l: Look) {
  const c = { visible: 0, hidden: 0, displaced: 0, missing: 0 };
  for (const s of l.samples) c[s.state] += 1;
  return c;
}

/** RGB distance, 0–441. */
const rgbDistance = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

interface Appearance {
  look: Look;
  pixels: RGB[];
  /** Median colour change at the visible points when the object is left out of the picture. */
  presence: number;
}

/** Looks at one object in a still photo, and again with the object left out. */
async function appearanceOf(ctx: Context, id: string, still: Buffer): Promise<Appearance | null> {
  const l = await look(ctx, id);
  if (!l) return null;
  const vis = visibleOf(l);
  const pixels = readPixels(still, vis);
  if (!vis.length) return { look: l, pixels, presence: 0 };
  await holo(ctx.page, 'hide', [id, true]);
  await frames(ctx.page, 3);
  const without = readPixels(await photo(ctx, `${id}-left-out`), vis);
  await holo(ctx.page, 'hide', [id, false]);
  await frames(ctx.page, 3);
  return { look: l, pixels, presence: median(pixels.map((p, i) => rgbDistance(p, without[i]))) };
}

/**
 * Is the object drawn where the record puts it (surface points), does it make a
 * difference a person can see (left-out photo), and is it in the colour the scene
 * gives it (hue and strength, when the colour is bright and saturated enough)?
 */
function judgeAppearance(a: Appearance, color: string, t: Thresholds): PromiseResult['picture'] {
  const l = a.look;
  const c = counts(l);
  const considered = c.visible + c.displaced + c.missing;
  if (considered + c.hidden === 0) {
    return { verdict: 'not judged', judged: 'none', detail: 'out of view of the camera' };
  }
  const wrong = c.displaced + c.missing;
  if (considered > 0 && wrong / considered > t.missingMax) {
    return {
      verdict: 'fail',
      judged: 'presence',
      detail:
        `the record puts it at [${l.record.join(', ')}], but at ${wrong} of ${considered} points ` +
        `where its surface should be, ${c.missing >= c.displaced ? 'nothing of it is drawn' : 'it is drawn at the wrong depth'}`,
      measured: { ...c },
    };
  }
  if (c.visible < t.minVisible) {
    const by = [...new Set(l.samples.filter((s) => s.by).map((s) => s.by))].join(', ');
    return {
      verdict: 'not judged',
      judged: 'none',
      detail: c.hidden ? `hidden behind ${by}` : 'too small on screen to judge',
      measured: { ...c },
    };
  }
  const expected = toHsv(hexToRgb(color));
  const hueError = medianHueError(a.pixels, expected.h);
  const satRatio = expected.s > 0 ? median(a.pixels.map((p) => toHsv(p).s)) / expected.s : 0;
  const measured = {
    ...c,
    presence: round(a.presence, 1),
    hueError: round(hueError, 2),
    satRatio: round(satRatio, 3),
  };
  if (a.presence < t.presenceMin) {
    return {
      verdict: 'fail',
      judged: 'presence',
      detail:
        `the record says it is there, but leaving it out of the picture changes almost nothing ` +
        `(colour change ${round(a.presence)}, needs ${t.presenceMin}): a person cannot see it`,
      measured,
    };
  }
  if (expected.s < t.judgeMinSat || expected.v / 255 < t.judgeMinValue) {
    return {
      verdict: 'pass',
      judged: 'presence',
      detail: `drawn where the record says (${c.visible} points); its colour ${color} is too dark or grey to judge by hue`,
      measured,
    };
  }
  const ok = hueError <= t.hueTolDeg && satRatio >= t.satRatioMin;
  return {
    verdict: ok ? 'pass' : 'fail',
    judged: 'colour',
    detail: ok
      ? `seen in its colour at ${c.visible} points (hue off by ${round(hueError)}°)`
      : `drawn at ${c.visible} points, but not in ${color}: hue off by ${round(hueError)}° ` +
        `(limit ${t.hueTolDeg}°), colour strength ${round(satRatio * 100, 0)}% of expected ` +
        `(limit ${round(t.satRatioMin * 100, 0)}%)`,
    measured,
  };
}

function predictedSettleMs(scene: CheckedScene, t: Thresholds): number {
  let longest = 0;
  for (const o of scene.objects) {
    if (!('physics' in o.traits && 'collidable' in o.traits)) continue;
    const e = Math.min(0.99, Number(o.traits.physics.restitution ?? 0.5));
    const y = Array.isArray(o.props.position) ? Number(o.props.position[1]) : 1;
    const fall = Math.sqrt((2 * Math.max(0.1, y)) / GRAVITY);
    longest = Math.max(longest, fall * (1 + (2 * e) / (1 - e)) * 1000 + 2000);
  }
  return Math.min(t.settleMaxMs, Math.max(t.settleMinMs, longest));
}

/** Waits until the named objects stop moving; returns which came to rest. */
async function settle(
  ctx: Context,
  ids: string[],
  timeoutMs: number
): Promise<Map<string, boolean>> {
  const history = new Map<string, { at: number; p: [number, number, number] }[]>();
  const atRest = new Map(ids.map((id) => [id, false]));
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const now = Date.now();
    for (const o of await objects(ctx)) {
      if (!atRest.has(o.id)) continue;
      const h = history.get(o.id) ?? [];
      h.push({ at: now, p: o.position });
      while (h.length && now - h[0].at > ctx.t.settleWindowMs) h.shift();
      history.set(o.id, h);
      const spanned = h.length > 1 && now - h[0].at >= ctx.t.settleWindowMs * 0.8;
      const moved = Math.max(...h.map((e) => Math.hypot(...e.p.map((v, i) => v - h[0].p[i]))));
      atRest.set(o.id, spanned && moved < ctx.t.settleEps);
    }
    if ([...atRest.values()].every(Boolean)) break;
    await ctx.page.waitForTimeout(100);
  }
  return atRest;
}

function clickPoint(l: Look | null): { x: number; y: number } | undefined {
  const vis = visibleOf(l);
  if (!vis.length) return undefined;
  const cx = vis.reduce((s, p) => s + p.x, 0) / vis.length;
  const cy = vis.reduce((s, p) => s + p.y, 0) / vis.length;
  return vis.reduce((best, p) =>
    Math.hypot(p.x - cx, p.y - cy) < Math.hypot(best.x - cx, best.y - cy) ? p : best
  );
}

/** Presses and releases where the pointer already is, then lets the page draw the result. */
async function click(ctx: Context) {
  await ctx.page.mouse.down();
  await ctx.page.mouse.up();
  await frames(ctx.page, 3);
}

function result(
  p: SightPromise,
  record: PromiseResult['record'],
  picture: PromiseResult['picture']
): PromiseResult {
  const verdict: Verdict =
    record.verdict === 'fail' || picture.verdict === 'fail'
      ? 'fail'
      : picture.verdict === 'not judged'
        ? 'not judged'
        : 'pass';
  return {
    id: p.id,
    kind: p.kind,
    object: p.object,
    line: p.line,
    says: p.says,
    record,
    picture,
    verdict,
  };
}

export interface LookOptions {
  thresholds: Thresholds;
  /** Save every photo here (for people to look at). */
  photosDir?: string;
}

export async function lookAtStarter(
  browser: { browser: Browser; executable: string },
  site: StarterSite,
  derived: DerivedPromises,
  options: LookOptions
): Promise<SightReceipt> {
  const scene = site.scene as CheckedScene;
  const t = options.thresholds;
  const page = await browser.browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') pageErrors.push(m.text());
  });
  const ctx: Context = { page, scene, t, photos: [], photosDir: options.photosDir };
  const results: PromiseResult[] = [];
  try {
    await page.goto(site.url);
    await page.waitForFunction(`!!${HOLO} && ${HOLO}.objects().length > 0`, null, {
      timeout: 20000,
    });
    await page.mouse.move(AWAY.x, AWAY.y);

    // 1. Let things fall and come to rest.
    const landing = derived.promises.filter((p) => p.kind === 'lands').map((p) => p.object);
    const rested = await settle(ctx, landing, predictedSettleMs(scene, t));

    // 2. One still photo of everything; glows are also photographed with the glow off.
    await pause(ctx, true);
    await frames(page, 3);
    const still = await photo(ctx, 'still');
    for (const p of derived.promises) {
      if (p.kind !== 'lands' && p.kind !== 'seen' && p.kind !== 'glows') continue;
      const l = await look(ctx, p.object);
      if (!l) {
        results.push(
          result(
            p,
            { verdict: 'fail', detail: 'the record has no such object' },
            {
              verdict: 'not judged',
              judged: 'none',
              detail: 'nothing to look at',
            }
          )
        );
        continue;
      }
      if (p.kind === 'glows') {
        const vis = visibleOf(l);
        const pixels = readPixels(still, vis);
        const record: PromiseResult['record'] = l.traits.includes('glowing')
          ? { verdict: 'pass', detail: 'the record says it glows' }
          : { verdict: 'fail', detail: 'the record says it does not glow' };
        if (vis.length < t.minVisible) {
          results.push(
            result(p, record, {
              verdict: 'not judged',
              judged: 'none',
              detail: 'not enough of it is visible',
            })
          );
          continue;
        }
        await holo(page, 'peek', [p.object, 'glowing', true]);
        await frames(page, 3);
        const dark = await photo(ctx, `${p.object}-without-glow`);
        await holo(page, 'peek', [p.object, 'glowing', false]);
        await frames(page, 3);
        const on = median(pixels.map(luma));
        const off = median(readPixels(dark, vis).map(luma));
        const change = on - off;
        const ok = change >= t.changeMin;
        results.push(
          result(p, record, {
            verdict: ok ? 'pass' : 'fail',
            judged: 'change',
            detail: ok
              ? `its glow brightens it by ${round(change)} (brightness ${round(on)} with, ${round(off)} without)`
              : `its glow changes almost nothing a person can see: brightness ${round(on)} with, ` +
                `${round(off)} without (needs ${t.changeMin} more)`,
            measured: { on: round(on), off: round(off), change: round(change) },
          })
        );
        continue;
      }
      const record: PromiseResult['record'] =
        p.kind === 'lands'
          ? rested.get(p.object) && l.record[1] >= 0
            ? { verdict: 'pass', detail: `at rest at [${l.record.join(', ')}]` }
            : { verdict: 'fail', detail: `not at rest (record at [${l.record.join(', ')}])` }
          : { verdict: 'pass', detail: `at [${l.record.join(', ')}]` };
      const seen = await appearanceOf(ctx, p.object, still);
      results.push(result(p, record, judgeAppearance(seen!, p.color, t)));
    }
    await pause(ctx, false);

    // 3. Clicks that switch a glow: judged at the moment of the click, pointer still there.
    for (const p of derived.promises) {
      if (p.kind !== 'click-toggles') continue;
      const clickedLook = await look(ctx, p.object);
      const at = clickPoint(clickedLook);
      const targetLook = p.target === p.object ? clickedLook : await look(ctx, p.target);
      const vis = visibleOf(targetLook);
      if (!at || vis.length < t.minVisible) {
        results.push(
          result(
            p,
            { verdict: 'pass', detail: 'not clicked' },
            {
              verdict: 'not judged',
              judged: 'none',
              detail: `${at ? p.target : p.object} is not visible enough to click and watch`,
            }
          )
        );
        continue;
      }
      const glowing = async () =>
        ((await objects(ctx)).find((o) => o.id === p.target)?.traits ?? []).includes('glowing');
      await page.mouse.move(at.x, at.y);
      await page.waitForTimeout(250);
      await frames(page, 2);
      const before = median(
        readPixels(await photo(ctx, `${p.object}-before-click`), vis).map(luma)
      );
      const recBefore = await glowing();
      await click(ctx);
      const after = median(readPixels(await photo(ctx, `${p.object}-clicked`), vis).map(luma));
      const recAfter = await glowing();
      await click(ctx);
      const again = median(
        readPixels(await photo(ctx, `${p.object}-clicked-again`), vis).map(luma)
      );
      const recAgain = await glowing();
      await page.mouse.move(AWAY.x, AWAY.y);
      await frames(page, 2);
      const sign = recBefore ? 1 : -1;
      const first = sign * (before - after);
      const second = sign * (again - after);
      const record: PromiseResult['record'] =
        recAfter !== recBefore && recAgain === recBefore
          ? {
              verdict: 'pass',
              detail: `the record switched the glow ${recBefore ? 'off then on' : 'on then off'}`,
            }
          : {
              verdict: 'fail',
              detail: `the record did not switch the glow (before ${recBefore}, after ${recAfter}, again ${recAgain})`,
            };
      const ok = first >= t.changeMin && second >= t.changeMin;
      results.push(
        result(p, record, {
          verdict: ok ? 'pass' : 'fail',
          judged: 'change',
          detail: ok
            ? `at the click, brightness went ${round(before)} → ${round(after)}, and back to ${round(again)}`
            : `at the click a person sees almost no change: brightness ${round(before)} → ${round(after)} → ` +
              `${round(again)} (each step needs ${t.changeMin})`,
          measured: {
            before: round(before),
            after: round(after),
            again: round(again),
            first: round(first),
            second: round(second),
          },
        })
      );
    }

    // 4. Clicks that add an object: the new one must be seen.
    for (const p of derived.promises) {
      if (p.kind !== 'click-spawns') continue;
      const known = new Set((await objects(ctx)).map((o) => o.id));
      const at = clickPoint(await look(ctx, p.object));
      if (!at) {
        results.push(
          result(
            p,
            { verdict: 'pass', detail: 'not clicked' },
            {
              verdict: 'not judged',
              judged: 'none',
              detail: `${p.object} is not visible enough to click`,
            }
          )
        );
        continue;
      }
      await page.mouse.move(at.x, at.y);
      await frames(page, 2);
      await click(ctx);
      await page.mouse.move(AWAY.x, AWAY.y);
      let added: string | undefined;
      const appearBy = Date.now() + t.spawnAppearMs;
      while (!added && Date.now() < appearBy) {
        added = (await objects(ctx)).find((o) => !known.has(o.id) && o.name === p.spawns)?.id;
        if (!added) await page.waitForTimeout(50);
      }
      if (!added) {
        results.push(
          result(
            p,
            { verdict: 'fail', detail: `no new ${p.spawns} in the record` },
            {
              verdict: 'not judged',
              judged: 'none',
              detail: 'nothing new to look at',
            }
          )
        );
        continue;
      }
      // Let the new object land (or give up waiting after spawnSeenMs), then look.
      await settle(ctx, [added], t.spawnSeenMs);
      await pause(ctx, true);
      await frames(page, 3);
      const seen = await appearanceOf(ctx, added, await photo(ctx, `${added}-added`));
      await pause(ctx, false);
      results.push(
        result(
          p,
          { verdict: 'pass', detail: `the record added ${added}` },
          seen
            ? judgeAppearance(seen, p.color, t)
            : { verdict: 'fail', judged: 'none', detail: `${added} vanished from the record` }
        )
      );
    }
  } finally {
    await page.close();
  }

  const failed = results.some((r) => r.verdict === 'fail') || pageErrors.length > 0;
  const unjudged = results.some((r) => r.verdict === 'not judged');
  const plain = [
    ...results.map(
      (r) =>
        `${r.verdict === 'pass' ? 'YES' : r.verdict === 'fail' ? 'NO ' : '-- '} ${r.says} ` +
        `${r.picture.detail}${r.record.verdict === 'fail' ? `; record: ${r.record.detail}` : ''}.`
    ),
    ...pageErrors.map((e) => `NO  The page ran without errors: ${e}`),
    ...derived.unchecked.map((u) => `--  Not checked: ${u}`),
  ];
  return {
    schema: 'holoscript.sight-receipt/v1',
    scene: { name: scene.name, sha256: site.sceneSha256 },
    page: { files: site.files },
    browser: {
      name: 'chromium',
      version: browser.browser.version(),
      executable: browser.executable,
    },
    viewport: { ...VIEWPORT, deviceScaleFactor: 1 },
    thresholds: t,
    measuredWithTimePaused: true,
    promises: results,
    unchecked: derived.unchecked,
    pageErrors,
    photos: ctx.photos,
    recordOnlyVerdict: results.every((r) => r.record.verdict === 'pass') ? 'pass' : 'fail',
    verdict: failed ? 'fail' : unjudged ? 'incomplete' : 'pass',
    plain,
  };
}
