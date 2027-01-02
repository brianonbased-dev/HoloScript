/**
 * @vitest-environment jsdom
 *
 * The build screen's own logic (lib/useBuild.ts), run as the page runs it, with a scene that says `ask_first`.
 * The server and its AI are a stand-in that answers with the scene it is told to.
 */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readScene } from '../lib/sceneFromCode';
import { MSG_CHANGED, useBuild } from '../lib/useBuild';

const SCENE = 'composition "K" {\n  object "Cup" {\n    geometry: "cylinder"\n    color: "white"\n  }\n  object "Vase" {\n    geometry: "cylinder"\n    color: "blue"\n    ask_first: "any"\n  }\n}';
let page: ReturnType<typeof useBuild>;
let root: Root;
let sent: { prompt?: string; about?: string[] }[] = [];
let answer = '';
const Page = () => ((page = useBuild()), null);
const change = (words: string) => act(async () => page.change(words));
const press = () => act(async () => page.pick(page.offers.all[0].id));

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = () => undefined;
  localStorage.clear();
  vi.stubGlobal('fetch', async (_to: string, { body }: { body: string }) => {
    const asked = JSON.parse(body);
    const code = asked.open ?? answer;
    if (!asked.open) sent.push(asked);
    const read = readScene(code);
    return { ok: read.ok, status: 200, json: async () => ({ code, scene: read.ok && read.scene, missing: [] }) };
  });
  sent = [];
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Page)));
  await act(async () => page.openScene(SCENE));
  expect(page.code).toBe(SCENE);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it('nothing is sent and nothing changes until the question is answered', async () => {
  answer = SCENE.replace('"blue"', '"red"');
  await change('make the vase red');
  expect([sent, page.code]).toEqual([[], SCENE]);
  expect(page.message).toBe('Change Vase? This scene asks first. Nothing is changed yet.');
  await press();
  expect(sent).toMatchObject([{ prompt: 'make the vase red', about: ['Vase'] }]);
  expect([page.code, page.message, page.offers.any]).toEqual([answer, MSG_CHANGED, '']);
});

it('what the AI does to a thing that asks first is held back until it is answered', async () => {
  answer = SCENE.replace('"white"', '"red"').replace('"blue"', '"pink"');
  await change('make the cup red');
  expect(sent).toHaveLength(1);
  expect(page.code).toBe(SCENE);
  expect(page.message).toContain('also changes Vase in a way this scene asks about first. Nothing is changed yet.');
  await press();
  expect(sent[1].about).toEqual(['Cup', 'Vase']);
  expect(page.code).toBe(answer);
});

it('a change that asks nothing goes ahead', async () => {
  answer = SCENE.replace('"white"', '"red"');
  await change('make the cup red');
  expect([page.code, page.offers.any]).toEqual([answer, '']);
});
