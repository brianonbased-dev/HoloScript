/**
 * "I want a variety of fruit in a clear glass bowl" (Joseph, 2026-12-31): which fruit is asked only when nothing
 * says it (lib/whichFruit.ts), and the rest of the room is asked for once (lib/theRest.ts).
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planFor } from '../lib/askFirst';
import { readScene } from '../lib/sceneFromCode';
import { theRest } from '../lib/theRest';
import { outcomeOf } from '../lib/useBuild';
import { MATERIALS, studioGuide } from '../lib/whatStudioShows';
import { allFruit, FRUITS, namedFruit, whichFruit } from '../lib/whichFruit';
import buildRoute from '../pages/api/build';

const BAR = 'I want a variety of fruit in a clear glass bowl';
const ball = (name: string, more = '') => `object "${name}" { geometry: "sphere" radius: 0.04 material: "fruit" color: "#aa1111" ${more} }`;
const scene = (...things: string[]) => `composition "Strawberry stand" {\n${things.join('\n')}\n}`;
const kinds = (code: string) => [...code.matchAll(/material: "(\w+)"/g)].map(([, kind]) => kind);
const made = (code: string) => {
  const read = readScene(code);
  if (!read.ok) throw new Error(read.why);
  return { code, scene: read.scene };
};

async function post(body: unknown) {
  const out: { status?: number; body?: any } = {};
  const res = { status: (n: number) => ((out.status = n), res), json: (v: unknown) => ((out.body = v), res), setHeader: () => res };
  await buildRoute({ method: 'POST', body, headers: {}, cookies: {} } as any, res as any);
  return out;
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('which fruit', () => {
  it('the name says it: one, many, joined words, from a template, or from what it is in', () => {
    expect(kinds(namedFruit(scene(ball('Strawberry'), ball('RedApple 2'), ball('strawberries'))))).toEqual(['strawberry', 'apple', 'strawberry']);
    expect(kinds(namedFruit(scene(`template "Fruit" { ${ball('Body')} }`, 'object "Apple 1" using "Fruit" { }', 'object "Apple 2" using "Fruit" { }')))).toEqual(['apple']);
    expect(kinds(namedFruit(scene(`object "Apples" { ${ball('One')} }`)))).toEqual(['apple']);
    expect(whichFruit(scene(ball('Apple').replace('"fruit"', '"apple"')))).toEqual({ say: '', offers: [] });
  });
  it('a name that does not say it is asked about, once for all of them', () => {
    const code = scene(ball('Snack'), ball('Pineapple'), ball('Apple or strawberry'), ball('Apple'));
    expect(kinds(namedFruit(code))).toEqual(['fruit', 'fruit', 'fruit', 'apple']);
    const { say, offers } = whichFruit(code);
    expect(say).toBe(' Which fruit are “Snack”, “Pineapple” and “Apple or strawberry”? Studio knows apple, strawberry and orange.');
    expect(offers.map(({ label }) => label)).toEqual(['Apple', 'Strawberry', 'Orange', 'Studio picks']);
    expect(kinds(allFruit(code, 'strawberry'))).toEqual(['strawberry', 'strawberry', 'strawberry', 'apple']);
    expect(kinds(allFruit(code, ''))).toEqual(['apple', 'apple', 'apple', 'apple']);
    expect(whichFruit(allFruit(code, ''))).toEqual({ say: '', offers: [] });
    expect(whichFruit(scene(ball('Snack')))).toMatchObject({ say: ' Which fruit is “Snack”? Studio knows apple, strawberry and orange.', offers: [{ label: 'Apple' }, { label: 'Strawberry' }, { label: 'Orange' }] });
  });
  it('notes, texts and a fruit the scene made up itself are left alone', () => {
    const quiet = scene('// material: "fruit" in "Apple" {', '/* } material: "fruit" */', 'object "Sign" { geometry: "cube" text: "material: fruit {" }');
    expect(namedFruit(quiet)).toBe(quiet);
    expect(whichFruit(quiet).offers).toEqual([]);
    const own = scene('material "fruit" { color: "#00ff00" }', ball('Apple'));
    expect(namedFruit(own)).toBe(own);
    // After them it still knows where it is.
    expect(kinds(namedFruit(scene('// }', 'object "Sign" { text: "}" }', ball('Apple'))))).toEqual(['apple']);
  });
  it('opening a scene does it, and what was asked can be answered', async () => {
    const opened = await post({ open: scene(ball('Strawberry'), ball('Snack')) });
    expect(kinds(opened.body.code)).toEqual(['strawberry', 'fruit']);
    expect(opened.body.missing).toEqual(['the material "fruit"']);
    const told = await post({ open: allFruit(opened.body.code, 'apple') });
    expect(kinds(told.body.code)).toEqual(['strawberry', 'apple']);
    expect(told.body.missing).toEqual([]);
  });
  it('every fruit it offers is one Studio knows', () => {
    for (const fruit of FRUITS) expect(MATERIALS).toContain(fruit);
    expect(JSON.stringify(FRUITS.map((fruit) => made(scene(ball('It').replace('"fruit"', `"${fruit}"`))).scene)).match(/"rots":/g)).toHaveLength(FRUITS.length);
  });
});

it('what is asked is not told as missing as well, and anything else still is', () => {
  const body = (code: string) => ({ code, scene: made(code).scene, missing: ['the material "fruit"', 'the material "jelly"'] });
  expect(outcomeOf(true, 200, body(scene(ball('Snack')))).message).toBe('Your scene is ready. Studio can\'t show this yet: the material "jelly".');
  // A fruit it cannot ask about is told.
  expect(outcomeOf(true, 200, body(scene('object "It" { geometry: "sphere" }'))).message).toContain('the material "fruit"');
});

describe('a variety', () => {
  it('knows an orange by its colour, and not a red or a yellow apple', () => {
    const like = (color: string) => kinds(allFruit(scene(ball('It').replace('"fruit"', `"fruit" color: "${color}"`)), ''));
    for (const color of ['#ec7a12', '#ff8c00', '#EE8418']) expect(like(color), color).toEqual(['orange']);
    for (const color of ['#a81c1c', '#c04a2c', '#c9a227', '#8fae3a']) expect(like(color), color).toEqual(['apple']);
  });
  it('is what each looks like, small and red being a strawberry, and nothing is asked', () => {
    const like = (n: number, size: string, color: string) => `object "Fruit ${n}" { geometry: "sphere" ${size} material: "fruit" color: "${color}" object "Leaf" { geometry: "cone" scale: 0.001 color: "#00aa00" } }`;
    const code = scene(like(1, 'radius: 0.036', '#aa1111'), like(2, 'scale: [0.03, 0.034, 0.03]', '#aa1111'), like(3, 'radius: 0.015', '#8fae3a'));
    for (const said of [BAR, 'mixed fruit', 'different kinds of fruit', 'a fruit salad']) expect(kinds(namedFruit(code, said)), said).toEqual(['apple', 'strawberry', 'apple']);
    expect(kinds(namedFruit(code, 'fruit in a bowl. A different lamp'))).toEqual(['fruit', 'fruit', 'fruit']);
  });
});

it('the house AI may still write "fruit": the words it was asked with say which', async () => {
  vi.stubEnv('HOLOLLAMA_URL', 'http://127.0.0.1:9');
  const code = scene(ball('Fruit 1'), ball('Fruit 2').replace('0.04', '0.015'));
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: '1', model: 'm', choices: [{ message: { content: `\`\`\`holo\n${code}\n\`\`\`` }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }), { status: 200, headers: { 'content-type': 'application/json' } }));
  expect(kinds((await post({ prompt: BAR })).body.code)).toEqual(['apple', 'strawberry']);
  expect(kinds((await post({ prompt: 'fruit in a bowl' })).body.code)).toEqual(['fruit', 'fruit']);
});

describe('the rest of the room', () => {
  const bowl = made(scene('object "Bowl" { geometry: "sphere" radius: 0.14 }', ball('Apple')));
  const asks = (said: string, had = bowl) => theRest(said, had).map(({ label }) => label);
  it('is asked for when there is no table and no room', () => {
    expect(asks(BAR)).toEqual(['A table', 'A whole room', 'Just this']);
    // Bare ground is neither.
    expect(asks(BAR, made(scene('object "Ground" { geometry: "plane" size: 20 }', ball('Apple'))))).toHaveLength(3);
  });
  it('is not asked for when the words say it, or say "only"', () => {
    for (const more of [' on a kitchen table', ' in a sunny room', ' on a blue blanket', ' in a meadow', ', nothing else']) expect(asks(BAR + more), more).toEqual([]);
    expect(asks('only a glass bowl and fruit')).toEqual([]);
    expect(asks('just a bowl of fruit')).toEqual([]);
  });
  it('is not asked for when the AI already made one, or where a table would be odd', () => {
    for (const name of ['WoodTable', 'Kitchen_Counter 2', 'Back wall']) expect(asks(BAR, made(scene(`object "${name}" { geometry: "cube" }`, ball('Apple')))), name).toEqual([]);
    for (const said of ['a castle on the hill', 'a red ball bouncing', 'the moon and the stars', 'a bookshop', 'an orange balloon', 'orange balls']) expect(asks(said), said).toEqual([]);
    for (const said of ['oranges', 'an orange', 'an orange, cut in half', 'an orange and a lemon']) expect(asks(said), said).toHaveLength(3);
  });
  it('an answer is a change that keeps what is there', () => {
    const [table, room] = theRest(BAR, bowl);
    for (const picked of [table, room]) {
      const plan = planFor(bowl, '', undefined, picked);
      expect(plan).toMatchObject({ stop: false, had: bowl, paths: [], offers: [] });
      expect(plan.words).toMatch(/table.*Keep everything that is there now as it is\./);
    }
    expect(room.words).toContain('a floor, walls and a window');
  });
});

describe('what the house AI is told', () => {
  it('a bowl Studio can show in full, and never the word fruit alone', () => {
    const guide = studioGuide();
    const [, line] = /\n\s+(object "Bowl".*)\n/.exec(guide)!;
    expect(readScene(`composition "S" { ${line} }`)).toMatchObject({ ok: true, missing: [] });
    expect(line).toMatch(/cut \{.*cut \{/);
    expect(guide).toContain('- fruit: only apple, strawberry, orange, never material: "fruit".');
  });
});

it.each([['bowl', 9], ['strawberry', 2], ['orange', 2]])('the %s to take and change shows in full', (file, fruit) => {
  const { scene: read, code } = made(readFileSync(new URL(`../../../examples/fruit/${file}.holo`, import.meta.url), 'utf8'));
  expect(readScene(code)).toMatchObject({ missing: [] });
  // The wooden table can mould too, and has no water in it.
  expect(JSON.stringify(read).match(/"water":0\.\d/g)).toHaveLength(fruit as number);
});
