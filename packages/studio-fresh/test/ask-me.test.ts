/**
 * @vitest-environment jsdom
 *
 * "Ask me before anything is taken away" (lib/askMe.ts), run as the page runs it.
 *
 *   1. Off until the visitor switches it on. Then nothing is taken away without a yes, by the AI either.
 *   2. Going back to before something was taken away offers it, the first time. It is never switched on by itself.
 *   3. A No is remembered.
 *   4. It only adds questions: what a scene asks for is asked with it on, off, or refused.
 *   5. One word is kept, in this browser. The scene is not written in, and nothing about it is sent.
 *   6. A browser that refuses, or holds junk, never stops Studio, and is said.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planFor } from '../lib/askFirst';
import { ASK_ME_KEY, askMe, keepAskMe, readAskMe, takenAway, takesMore, yesSoFar } from '../lib/askMe';
import { cardFor, readTeam } from '../lib/helpers';
import { readScene } from '../lib/sceneFromCode';
import { MSG_ASK_ME_NOT_KEPT, MSG_ASK_ME_OFF, MSG_ASK_ME_ON, useBuild } from '../lib/useBuild';

const thing = (name: string, colour: string, more = '') => `  object "${name}" {\n    geometry: "cylinder"\n    color: "${colour}"\n${more}  }\n`;
const [CUP, JUG, VASE] = [thing('Cup', 'white'), thing('Jug', 'green'), thing('Vase', 'blue', '    ask_first: "remove"\n')];
/** Stays, so that the scene is never empty: Studio refuses an answer with nothing in it. */
const FLOOR = thing('Floor', 'gray');
/** Asks too, so that the scene still says it asks when the vase is gone. */
const BOWL = thing('Bowl', 'black', '    ask_first: "any"\n');
const scene = (...things: string[]) => `composition "K" {\n${things.join('')}${FLOOR}}`;
const PLAIN = scene(CUP, JUG);
const made = (code: string) => { const read = readScene(code); return { code, scene: read.ok ? read.scene : null }; };
let page: ReturnType<typeof useBuild>;
let root: Root;
let sent: string[] = [];
/** What the AI answers, one after another; the last one again and again. */
let answers: string[] = [];
const Page = () => ((page = useBuild()), null);
const change = (words: string) => act(async () => page.change(words));
const press = (id = 0) => act(async () => page.pick(page.offers.all[id].id));
const set = (answer: 'yes' | 'no') => act(async () => page.setAskMe(answer));
const open = (code: string) => act(async () => page.openScene(code));
const back = (nth = 0) => act(async () => page.goBack(readTeam(localStorage).changes[nth].id));
const start = async () => {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(createElement(Page)));
};

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = () => undefined;
  localStorage.clear();
  sent = [];
  vi.stubGlobal('fetch', async (_to: string, { body }: { body: string }) => {
    sent.push(body);
    const asked = JSON.parse(body);
    const code = asked.open ?? (answers.length > 1 ? answers.shift() : answers[0]);
    const read = readScene(code);
    return { ok: read.ok, status: 200, json: async () => ({ code, scene: read.ok && read.scene, missing: [] }) };
  });
  await start();
  await open(PLAIN);
  sent = [];
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('rule 1: nothing is taken away without a yes', () => {
  it('off: it goes ahead, as before', async () => {
    answers = [scene(JUG)];
    await change('take away the cup');
    expect([page.asksMe, page.code, page.offers.any]).toEqual(['off', answers[0], '']);
  });
  it('on: it asks before anything is sent, and a yes does it with no second question', async () => {
    await set('yes');
    expect([page.asksMe, page.message]).toEqual(['on', MSG_ASK_ME_ON]);
    answers = [scene(JUG)];
    await change('take away the cup');
    expect([sent, page.code]).toEqual([[], PLAIN]);
    expect(page.message).toBe('Take away Cup? You told Studio to ask first. Nothing is changed yet.');
    await press();
    expect([sent.length, page.code, page.offers.any]).toEqual([1, answers[0], '']);
  });
  it('on: a request for everything is asked about, and a yes covers it', async () => {
    await set('yes');
    answers = [scene()];
    await change('remove everything');
    expect([sent, page.message]).toEqual([[], 'Go ahead? This may take things away. You told Studio to ask first. Nothing is changed yet.']);
    await press();
    expect([page.code, page.offers.any]).toEqual([answers[0], '']);
  });
  it('on: what the AI takes away by itself is held back, by name', async () => {
    await set('yes');
    answers = [scene(thing('Cup', 'red'))];
    await change('make the cup red');
    expect([page.code, page.message]).toEqual([PLAIN, "The AI's answer takes away Jug. You told Studio to ask first. Nothing is changed yet."]);
    await press();
    expect([page.code, page.offers.any]).toEqual([answers[0], '']);
  });
  it('on: a yes is for what it named, not for what the next answer takes', async () => {
    await set('yes');
    answers = [scene(JUG), scene()];
    await change('start over');
    expect(page.message).toContain('takes away Cup.');
    await press();
    expect([page.code, page.message]).toEqual([PLAIN, "The AI's answer takes away Jug. You told Studio to ask first. Nothing is changed yet."]);
    await press();
    expect(page.code).toBe(scene());
  });
  it('on: a yes to one thing is not a yes to another', async () => {
    await set('yes');
    answers = [scene()];
    await change('take away the cup');
    await press();
    expect(sent).toHaveLength(1);
    expect([page.code, page.offers.all[0].label]).toEqual([PLAIN, 'Yes, take away Jug']);
  });
  it('on: a request that also does something else is asked about by the names of what goes', async () => {
    await set('yes');
    answers = [scene(), scene()];
    await change('make the cup red and take away the jug');
    expect([page.code, page.offers.all[0].label]).toEqual([PLAIN, 'Yes, take away Cup (white) and Jug (green)']);
    answers = [scene(thing('Cup', 'red')), scene()];
    await change('make the cup red and take away the jug');
    expect([page.code, page.offers.all[0].label]).toEqual([PLAIN, 'Yes, take away Jug']);
    await press();
    expect([page.code, page.offers.all[0].label]).toEqual([PLAIN, 'Yes, take away Cup']);
  });
  it('on: the worlds behind a door are looked at too', async () => {
    const door = (to: string) => `  portal "To${to}" {\n    position: [0, 1.2, 3]\n    destination: "${to}"\n  }\n`;
    const world = (name: string, ...things: string[]) => `composition "${name}" {\n${things.join('')}}\n`;
    const [first, tree, rock] = [world('A', CUP, FLOOR, door('B')), thing('Tree', 'green'), thing('Rock', 'gray')];
    const had = (first + world('B', tree, rock, door('A'))).trim();
    await open(had);
    await set('yes');
    sent = [];
    answers = [first + world('B', rock, door('A'))];
    await change('make the cup red');
    expect([page.code, page.message]).toEqual([had, "The AI's answer takes away Tree (in B). You told Studio to ask first. Nothing is changed yet."]);
    await press();
    expect([page.code, page.offers.any]).toEqual([answers[0], '']);
    expect(JSON.parse(sent[1]).about).toEqual(['Cup']);
    await back();
    expect(page.code).toBe(had);
    answers = [world('A', CUP, FLOOR)];
    await change('make the cup red');
    expect(page.message).toMatch(/takes away ToB and the world B\./);
    answers = [world('A', CUP, FLOOR, door('C')) + world('C', tree, rock, door('A'))];
    await change('make the cup red');
    expect(page.message).not.toMatch(/Tree|Rock/);
    answers = [world('A', FLOOR)];
    await change('remove everything');
    await press();
    expect([page.code, page.offers.any]).toEqual([answers[0], '']);
  });
  it('on: saying which one is the yes', async () => {
    await open(scene(CUP, thing('Cup 2', 'red'), JUG));
    await set('yes');
    answers = [scene(CUP, JUG)];
    await change('take away the cup');
    expect(page.message).toBe('Which cup? Nothing is changed yet.');
    await press(1);
    expect([page.code, page.offers.any]).toEqual([answers[0], '']);
  });
  it('on: a change that takes nothing away is not asked about, a new name neither', async () => {
    await set('yes');
    for (const [words, answer] of [['make the cup red', scene(thing('Cup', 'red'), JUG)], ['add a pot', scene(thing('Cup', 'red'), JUG, thing('Pot', 'pink'))], ['call the jug Pitcher', scene(thing('Cup', 'red'), thing('Pitcher', 'green'), thing('Pot', 'pink'))]]) {
      answers = [answer];
      await change(words);
      expect([words, page.code, page.offers.any]).toEqual([words, answer, '']);
    }
  });
});

describe('rule 2: it is offered after going back', () => {
  it('it is gone when another scene is opened, or when Studio asks something else', async () => {
    answers = [scene(JUG)];
    for (const next of [() => open(scene(VASE)), () => change('make the boat red')]) {
      await open(PLAIN);
      await change('take away the cup');
      await back();
      expect(page.askNext).toBe('yes');
      await next();
      expect(page.askNext).toBe('');
    }
    expect(page.message).toContain('Studio sees no “boat”');
  });
  it('the first time, and only a yes switches it on', async () => {
    answers = [scene(JUG)];
    await change('take away the cup');
    await back();
    expect([page.code, page.askNext, page.asksMe, readAskMe(localStorage)]).toEqual([PLAIN, 'yes', 'off', '']);
    await set('yes');
    expect([page.askNext, page.asksMe]).toEqual(['', 'on']);
    await change('take away the cup');
    expect([page.code, page.offers.any]).toEqual([PLAIN, 'yes']);
  });
  it('also when something else was changed since', async () => {
    answers = [scene(JUG), scene(thing('Jug', 'red'))];
    await change('take away the cup');
    await change('make the jug red');
    await back(1);
    expect([page.code, page.askNext]).toEqual([PLAIN, 'yes']);
  });
  it('not after going back from a colour, or from something new, or from opening another scene', async () => {
    for (const answer of [scene(thing('Cup', 'red'), JUG), scene(CUP, JUG, VASE)]) {
      answers = [answer];
      await change('make the cup red');
      await back();
      expect([page.code, page.askNext]).toEqual([PLAIN, '']);
    }
    await open(scene(VASE));
    await back();
    expect([page.code, page.askNext]).toEqual([PLAIN, '']);
  });
  it('it is gone once the scene is changed again without an answer', async () => {
    answers = [scene(JUG), scene(thing('Cup', 'red'), JUG)];
    await change('take away the cup');
    await back();
    await change('make the cup red');
    expect([page.askNext, readAskMe(localStorage)]).toEqual(['', '']);
  });
});

it('rule 3: a No is remembered, in the next visit too, and the switch still works', async () => {
  answers = [scene(JUG)];
  await change('take away the cup');
  await back();
  await set('no');
  expect([page.askNext, page.asksMe, page.message]).toEqual(['', 'off', MSG_ASK_ME_OFF]);
  await act(async () => root.unmount());
  await start();
  await change('take away the cup');
  await back();
  expect(page.askNext).toBe('');
  await set('yes');
  expect(page.asksMe).toBe('on');
});

describe("rule 4: a scene's own question always comes", () => {
  for (const mine of ['yes', 'no', ''] as const) {
    it(`with the switch at "${mine}"`, async () => {
      await open(scene(CUP, VASE, BOWL));
      if (mine) await set(mine);
      answers = [scene(CUP, BOWL)];
      sent = [];
      await change('take away the vase');
      expect([sent, page.message]).toEqual([[], 'Change Vase? This scene asks first. Nothing is changed yet.']);
      await press();
      expect([page.code, page.offers.any]).toEqual([answers[0], '']);
    });
  }
  it('a yes to one of the two questions is kept through the other', async () => {
    const had = scene(CUP, VASE, BOWL);
    await open(had);
    await set('yes');
    answers = [scene(BOWL)];
    await change('take away the cup');
    expect(page.message).toBe('Change Cup? This scene asks first. Nothing is changed yet.');
    await press();
    expect([page.code, page.message]).toEqual([had, "The AI's answer also changes Vase in a way this scene asks about first. Nothing is changed yet."]);
    await press();
    expect([page.code, page.message]).toEqual([had, "The AI's answer takes away Vase. You told Studio to ask first. Nothing is changed yet."]);
    await press();
    expect(page.code).toBe(answers[0]);
  });
});

describe('rule 5: one word is kept, here', () => {
  it('nothing about it is in the scene, or sent', async () => {
    answers = [scene(JUG)];
    await change('take away the cup');
    const plain = sent;
    await back();
    sent = [];
    await set('yes');
    expect([sent, page.code, localStorage.getItem(ASK_ME_KEY)]).toEqual([[], PLAIN, 'yes']);
    await change('take away the cup');
    await press();
    expect(sent.map((body) => JSON.parse(body))).toEqual(plain.map((body) => JSON.parse(body)));
    expect(Object.keys(localStorage).filter((key) => key.includes('ask'))).toEqual([ASK_ME_KEY]);
  });
  it('starting over leaves it as the visitor set it', async () => {
    await set('yes');
    await act(async () => page.startOver());
    expect([page.asksMe, readAskMe(localStorage)]).toEqual(['on', 'yes']);
  });
});

describe('rule 6: a browser that refuses', () => {
  it('junk is no answer', () => {
    for (const junk of ['', 'YES', '{"v":1}', 'null']) {
      localStorage.setItem(ASK_ME_KEY, junk);
      expect(readAskMe(localStorage)).toBe('');
    }
    const refuses = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => undefined };
    expect([readAskMe(refuses), keepAskMe(refuses, 'yes'), readAskMe(null), keepAskMe(null, 'yes')]).toEqual(['', false, '', false]);
  });
  it('the page says it was not switched', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    await set('yes');
    expect([page.asksMe, page.message]).toEqual(['off', MSG_ASK_ME_NOT_KEPT]);
  });
});

it('what is gone is named once: a thing for its parts, and two alike are counted', () => {
  const lamp = '  object "Lamp" {\n    geometry: "box"\n    object "Bulb" { geometry: "sphere" }\n  }\n';
  const gone = (was: string, is: string) => takenAway(made(was), made(is)).map(({ path: one }) => one);
  expect(gone(scene(CUP, lamp), scene(CUP))).toEqual(['Lamp']);
  expect(gone(scene(CUP, lamp), scene(CUP, '  object "Lamp" {\n    geometry: "box"\n  }\n'))).toEqual(['Lamp/Bulb']);
  expect(gone(scene(thing('A', 'red'), thing('B', 'red')), scene(thing('C', 'red')))).toHaveLength(1);
});

describe('what goes is asked about by its right name, and a yes is for what was named', () => {
  const door = (to: string) => `  portal "To${to}" {\n    position: [0, 1.2, 3]\n    destination: "${to}"\n  }\n`;
  const world = (name: string, ...things: string[]) => `composition "${name}" {\n${things.join('')}}\n`;
  const lamp = (name: string, ...parts: string[]) => `  object "${name}" {\n    geometry: "box"\n${parts.join('')}  }\n`;
  const [FLAME, ROCK, TREE] = ['    object "Flame" { geometry: "sphere" }\n', thing('Rock', 'gray'), thing('Tree', 'green')];
  const first = (...things: string[]) => world('A', CUP, FLOOR, door('B'), ...things);
  const held = (was: string, is: string) => takesMore(planFor(made(was), 'make the cup red'), made(is));
  const named = (was: string, is: string) => /takes away (.*)\. You told/.exec(held(was, is)?.say ?? '')?.[1];
  const lamps = [lamp('Lamp 1', FLAME), lamp('Lamp 2', FLAME)];
  const unlit = [lamp('Lamp 1'), lamp('Lamp 2')];

  it('two of one name in a world behind a door', () => {
    expect(named(first() + world('B', thing('Cup', 'green'), thing('Cup', 'red'), ROCK), first() + world('B', ROCK))).toBe('Cup (green) (in B) and Cup (red) (in B)');
  });
  it('two parts of one name, each with what it is a part of, here and behind a door', () => {
    expect(named(first() + world('B', ...lamps), first() + world('B', ...unlit))).toBe('Flame of Lamp 1 (in B) and Flame of Lamp 2 (in B)');
    expect(named(first(...lamps), first(...unlit))).toBe('Flame of Lamp 1 and Flame of Lamp 2');
  });
  it('a thing that is called what a world is called', () => {
    const [had, now] = [first(thing('the world B', 'pink')) + world('B', ROCK), first() + world('B', ROCK)];
    expect(named(had, now)).toBe('the thing “the world B”');
    // It is a thing the visitor can name to the AI, and a yes to it is not a yes to the world.
    const offer = held(had, now)!.offers[0];
    expect(offer.paths).toEqual(['Cup', 'the world B']);
    const again = takesMore(planFor(made(had), '', undefined, offer), made(first()), offer);
    expect(again?.say).toContain('takes away the world B.');
  });
  it('two names where one begins with the other: each is named, and a yes to one is not a yes to both', () => {
    const had = first(door('B/2')) + world('B', ROCK) + world('B/2', TREE);
    expect(named(had, first(door('B/2')))).toBe('the world B and the world B/2');
    const offer = held(had, first(door('B/2')) + world('B/2', TREE))!.offers[0];
    expect(offer.label).toBe('Yes, take away the world B');
    expect(takesMore(planFor(made(had), '', undefined, offer), made(first(door('B/2'))), offer)?.say).toContain('takes away the world B/2.');
    expect(named(scene(CUP, JUG, thing('Jug/2', 'blue')), scene(CUP))).toBe('Jug (green) and Jug/2 (blue)');
  });
  it('every world is named, however many things go', () => {
    const worlds = ['B', 'C', 'D', 'E'];
    const had = world('A', CUP, FLOOR, JUG, TREE, ...worlds.map(door)) + worlds.map((name) => world(name, ROCK)).join('');
    expect(named(had, world('A', CUP, FLOOR, ...worlds.map(door)))).toBe('the world B, the world C, the world D, the world E and 2 more');
  });

  const had = made(scene(CUP, thing('Cup 2', 'red', '    scale: 3\n'), JUG, thing('Lamp', 'yellow')));
  const asks = (words: string) => { const plan = askMe(planFor(had, words)); return plan.stop ? /Take away (.*)\? You told/.exec(plan.say)?.[1] : 'sent'; };
  it('a thing told from others by how it looks is asked about before anything is sent, and the yes is for it alone', () => {
    for (const [words, name] of [
      ['take away the big cup', 'Cup 2'], ['take the big cup away', 'Cup 2'], ['take away the shiny jug', 'Jug'], ['delete small jug', 'Jug'], ['take away the big, shiny jug', 'Jug'], ['take away the big shiny jug', 'Jug'], ['take away the big jug.', 'Jug'], ['take away big cup', 'Cup 2'],
      ['take away the big one', 'Cup 2'], ['take away the big jug and the small lamp', 'Jug (green) and Lamp (yellow)'], ['take away the jug next to the big lamp', 'Jug'],
    ]) expect([words, asks(words)]).toEqual([words, name]);
    const offer = askMe(planFor(had, 'take away the shiny jug')).offers[0];
    expect(yesSoFar(planFor(had, '', undefined, offer), offer)).toEqual(['Jug']);
  });
  it('a request that does something else too is still asked about after, by what goes', () => {
    for (const words of [
      'make the cup 2 red and take away the big jug', 'take away the big jug and make the lamp bigger', 'take away the jug and make it big',
      'take away the glow of the lamp', 'take away the glow on lamp', 'take the jug away shrink lamp', 'take away the shiny finish of the jug', 'take away everything but the big jug',
    ]) expect([words, asks(words)]).toEqual([words, 'sent']);
  });
});

it('a helper is told that the answer and the switch are not its to press', () => {
  expect(cardFor('Claude', 'x')).toContain('Only I answer when Studio asks first, and switch that on or off.');
  expect(readFileSync(path.join(__dirname, '../pages/index.tsx'), 'utf8')).toContain('and answer when Studio asks first or switch that on or off');
});

it('the page has the switch, the question, and both answers', () => {
  const made = readFileSync(path.join(__dirname, '../pages/index.tsx'), 'utf8');
  expect(made).toMatch(/\(asksMe\) === "off" && \([\s\S]{0,200}setAskMe\('yes'\)[\s\S]{0,120}Ask me before anything is taken away/);
  expect(made).toMatch(/\(asksMe\) === "on" && \([\s\S]{0,200}setAskMe\('no'\)[\s\S]{0,120}Stop asking me/);
  expect(made).toMatch(/\(askNext\) === "yes" && \([\s\S]{0,500}Ask you first next time\?[\s\S]{0,300}setAskMe\('no'\)[\s\S]{0,300}setAskMe\('yes'\)/);
});
