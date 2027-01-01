// @vitest-environment jsdom
/**
 * What Open says is said where Open was pressed. The button is far down the page, and its answer used
 * to be in the line under Build, out of sight above it: a refused scene looked like nothing happened.
 *
 * This presses the real page's own buttons, with the real Build route answering. Only the 3D window is
 * left out. jsdom lays nothing out, so that the words are in sight is measured in a browser, not here.
 *
 *   1. Every answer is in the line right under Open, and nowhere else on the page.
 *   2. The page is asked to bring that line into sight.
 *   3. It goes away when the page's own line speaks: a message is said once.
 *   4. An answer never moves the page of a visitor who has gone elsewhere on it meanwhile.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/SceneWindow', () => ({ SceneWindow: () => null }));
import { MSG_EMPTY, MSG_OPENED, MSG_OPENING, MSG_OPEN_EMPTY, MSG_OPEN_OFFLINE, MSG_OPEN_SIGNIN } from '../lib/useBuild';
import buildRoute from '../pages/api/build';
import Page from '../pages/index';

const BALL = 'composition "Ball" {\n  object "Ball" { geometry: "sphere" position: [0, 1, 0] }\n}';
const BAD = 'composition "A" {\n  object "B" { geometry: "cube" }\n  object "C" { geometry: : }\n}';

type Answer = { ok: boolean; status: number; json: () => Promise<unknown> };
let root: Root;
let scrolled: Element[] = [];
let listed = false; // whether the list of what happened was on the page when it was last scrolled
let answer: (body: unknown) => Promise<Answer>;

/** The real route, as the page reaches it. */
async function fromRoute(body: unknown): Promise<Answer> {
  const out = { status: 200, body: {} as unknown };
  const res = { status: (n: number) => ((out.status = n), res), json: (v: unknown) => ((out.body = v), res), setHeader: () => res };
  await buildRoute({ method: 'POST', body, headers: {}, cookies: {} } as any, res as any);
  return { ok: out.status < 400, status: out.status, json: async () => out.body };
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const button = (name: string) => [...document.querySelectorAll('button')].find((one) => one.textContent?.trim() === name)!;
const byOpen = () => document.querySelector('[data-open-said]')!;
/** Every line of the page that holds these words. */
const linesWith = (words: string) => [...document.querySelectorAll('p')].filter((one) => one.textContent?.includes(words));

async function open(text: string) {
  const box = document.querySelector<HTMLTextAreaElement>('[aria-label="Paste a scene"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => button('Open').click());
}

/** Said once, in the line right under Open, and brought into sight. */
function saidByOpen(words: string) {
  expect(byOpen().textContent).toContain(words);
  expect(linesWith(words)).toEqual([byOpen()]);
  expect(button('Open').nextElementSibling).toBe(byOpen());
  expect(byOpen().getAttribute('role')).toBe('status');
  expect(scrolled.at(-1)).toBe(byOpen());
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  scrolled = [];
  listed = false;
  Element.prototype.scrollIntoView = function () {
    scrolled.push(this);
    listed = linesWith('Opened a scene').length > 0;
  };
  answer = fromRoute;
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) =>
    url === '/api/build' ? answer(JSON.parse(String(init?.body))) : { ok: false, status: 404, json: async () => ({}) });
  localStorage.clear();
  document.body.innerHTML = '<div id="page"></div>';
  root = createRoot(document.getElementById('page')!);
  await act(async () => root.render(createElement(Page)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('what Open says', () => {
  it('is not there, and nothing is scrolled, before Open is pressed', () => {
    expect(byOpen().textContent?.trim()).toBe('');
    expect(scrolled).toEqual([]);
  });
  it('is beside Open when the scene is refused, with the line the trouble is on', async () => {
    await open(BAD);
    saidByOpen('line 3. Nothing was opened.');
  });
  it('is beside Open when nothing was pasted', async () => {
    await open('  ');
    saidByOpen(MSG_OPEN_EMPTY);
  });
  it('is beside Open when the server cannot be reached, or asks for sign-in', async () => {
    answer = async () => { throw new Error('offline'); };
    await open(BALL);
    saidByOpen(MSG_OPEN_OFFLINE);
    answer = async () => ({ ok: false, status: 401, json: async () => ({}) });
    await open(BALL);
    saidByOpen(MSG_OPEN_SIGNIN);
  });
  it('is beside Open while it is opening, and once it is open', async () => {
    let arrive = () => {};
    answer = (body) => new Promise((done) => (arrive = () => done(fromRoute(body))));
    await open(BALL);
    saidByOpen(MSG_OPENING);
    await act(async () => arrive());
    await vi.waitFor(() => act(async () => saidByOpen(MSG_OPENED)));
    // The list grows above it just after, and would push it out of sight again.
    await vi.waitFor(() => act(async () => expect(listed).toBe(true)));
  });
  it('leaves the page where it is for a visitor who has gone elsewhere while it opens', async () => {
    for (const [text, words] of [[BALL, MSG_OPENED], [BAD, 'near line 3'], ['offline', MSG_OPEN_OFFLINE]]) {
      let arrive = () => {};
      answer = (body) => new Promise((done, fail) => (arrive = () => (text === 'offline' ? fail(new Error('offline')) : done(fromRoute(body)))));
      await open(text);
      await act(async () => pause(350)); // past the second look at "Opening"
      const times = scrolled.length;
      // They went up to the scene: the line under Open is below the window now, however they got there.
      byOpen().getBoundingClientRect = () => ({ top: innerHeight + 900, bottom: innerHeight + 920 }) as DOMRect;
      await act(async () => arrive());
      await vi.waitFor(() => act(async () => expect(byOpen().textContent).toContain(words)));
      await act(async () => pause(350));
      expect(linesWith(words)).toEqual([byOpen()]);
      expect(scrolled, words).toHaveLength(times);
      delete (byOpen() as Partial<Element>).getBoundingClientRect;
    }
  });
  it('does not look again for a visitor who moves the page just after the answer', async () => {
    for (const how of ['wheel', 'touchmove', 'keydown', 'pointerdown']) {
      await open(BAD);
      saidByOpen('Nothing was opened.');
      const times = scrolled.length;
      await act(async () => document.body.dispatchEvent(new Event(how, { bubbles: true })));
      await act(async () => pause(350));
      expect(scrolled, how).toHaveLength(times);
    }
  });
  it('goes away when something else speaks, in the page\'s own line', async () => {
    await open(BAD);
    const times = scrolled.length;
    await act(async () => button('Build').click());
    expect(byOpen().textContent?.trim()).toBe('');
    expect(linesWith('Nothing was opened')).toEqual([]);
    expect(linesWith(MSG_EMPTY)).toHaveLength(1);
    expect(scrolled).toHaveLength(times);
  });
});
