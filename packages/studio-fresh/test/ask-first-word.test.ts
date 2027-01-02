/**
 * A scene that says `ask_first` is asked about it (docs/proposals/ask-first.md): by Studio before the house AI
 * is sent anything, and after the house AI answers, about whatever else it did. The scene is the agreed one.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ASK_FIRST_KINDS, needsAsking as coreNeedsAsking } from '@holoscript/core/compiler';
import { describe, expect, it } from 'vitest';
import { planFor, unasked } from '../lib/askFirst';
import { kindsOf, needsAsking } from '../lib/kindOfChange';
import { readScene } from '../lib/sceneFromCode';
import { changeRequest } from '../pages/api/build';

const KITCHEN = readFileSync(join(__dirname, '../../core/src/compiler/__tests__/golden-output/new-words/scenes/ask-first-kitchen.holo'), 'utf8');
const PLAIN = KITCHEN.split('\n').filter((line) => !line.trimEnd().endsWith('//~')).join('\n');
function made(code: string) {
  const read = readScene(code);
  if (!read.ok) throw new Error(read.why);
  return { code, scene: read.scene, missing: read.missing };
}
const [kitchen, plain] = [made(KITCHEN), made(PLAIN)];
const change = (from: string, to: string) => {
  expect(KITCHEN).toContain(from);
  return made(KITCHEN.replace(from, to));
};

const SAYS = {
  look: (name: string) => [`make the ${name} red`, `paint the ${name} pink`, `turn the ${name} black`, `make the ${name} shiny`],
  size: (name: string) => [`make the ${name} bigger`, `shrink the ${name}`, `make the ${name} tiny`],
  place: (name: string) => [`move the ${name} left`, `raise the ${name}`, `spin the ${name}`],
  contents: (name: string) => [`fill the ${name} with tea`, `empty the ${name}`, `pour milk into the ${name}`],
  remove: (name: string) => [`remove the ${name}`, `get rid of the ${name}`, `take away the ${name}`, `throw the ${name} away`],
  other: (name: string) => [`engrave the ${name}`, `sell the ${name}`, `rename the ${name} to Bob`],
};
const TABLE: [string, string][] = [['cup', 'contents remove other'], ['vase', 'look size place contents remove other'], ['jug', 'size contents remove other']];
const rows = TABLE.flatMap(([name, asks]) => Object.entries(SAYS).flatMap(([kind, says]) => says(name).map((words) => [words, asks.split(' ').includes(kind)] as const)));

describe('the agreed table, in plain requests', () => {
  it.each(rows)('%s: a question %s', (words, question) => {
    const plan = planFor(kitchen, words);
    expect(plan.stop).toBe(question);
    if (question) expect(plan.say).toMatch(/Nothing is changed yet\.$/);
  });
  it('the scene shows, with nothing said to be missing', () => {
    expect(kitchen.missing).toEqual([]);
  });
  it('signs, lamps and groups say it too; where it does nothing, Studio says so', () => {
    const say = (inside: string) => made(`composition "K" { object "Box" { geometry: "box" }\n ${inside} }`);
    const others = say('text "Sign" { text: "HELLO"\n ask_first: "any" }\n light "Lamp" { type: "point"\n ask_first: "any" }\n spatial_group "Shelf" { ask_first: "any"\n object "Cup" { geometry: "cylinder" } }');
    expect(others.missing).toEqual([]);
    for (const name of ['sign', 'shelf', 'cup', 'lamp']) expect(planFor(others, `make the ${name} red`).stop, name).toBe(true);
    expect(planFor(others, 'make the box red').stop).toBe(false);
    expect(say('environment { ask_first: "any" }').missing).toEqual(['the setting "ask first"']);
  });
  it('the page and core give the same answer for every kind and list', () => {
    const lists = [[], ...ASK_FIRST_KINDS.map((kind) => [kind]), [...ASK_FIRST_KINDS]];
    for (const kind of [...ASK_FIRST_KINDS, 'anything', 'paint', '']) for (const asks of lists) expect(needsAsking(kind, asks), `${kind} ${asks}`).toBe(coreNeedsAsking(kind, asks));
  });
});

describe('the question', () => {
  it('names the thing, and yes goes on with the same words', () => {
    const plan = planFor(kitchen, 'make the vase red');
    expect(plan.say).toBe('Change Vase? This scene asks first. Nothing is changed yet.');
    expect(plan.offers.map(({ label }) => label)).toEqual(['Yes, go ahead']);
    expect(planFor(kitchen, '', undefined, plan.offers[0])).toMatchObject({ stop: false, words: 'make the vase red', paths: ['Vase'], had: kitchen });
  });
  it('two things, one of which asks', () => {
    expect(planFor(kitchen, 'make the cup and the vase red').stop).toBe(true);
    expect(planFor(kitchen, 'make the cup and the jug red').stop).toBe(false);
  });
  it('two changes, one of which asks', () => {
    expect(planFor(kitchen, 'make the jug red and bigger').stop).toBe(true);
    expect(planFor(kitchen, 'move the cup left and remove it').stop).toBe(true);
  });
  it('"the same" is what it was before', () => {
    const last = { scene: kitchen.scene, words: 'make the cup bigger', had: kitchen, paths: ['Cup'] };
    expect(planFor(kitchen, 'do the same to the jug', last).stop).toBe(true);
    expect(planFor(kitchen, 'do the same to the jug', { ...last, words: 'make the cup red' }).stop).toBe(false);
  });
  it('a change to the whole scene is asked about when something in it asks', () => {
    const plan = planFor(kitchen, 'make everything red');
    expect(plan).toMatchObject({ stop: true, say: 'Go ahead? This scene asks first. Nothing is changed yet.' });
    expect(plan.offers[0].paths).toBeNull();
    expect(planFor(kitchen, 'add a spoon').stop).toBe(true);
  });
  it('which one and whether are one question, not two', () => {
    const two = made('composition "K" { object "Cup 1" { geometry: "cylinder"\n ask_first: "look" }\n object "Cup 2" { geometry: "cylinder" } }');
    const plan = planFor(two, 'make the cup red');
    expect(plan).toMatchObject({ stop: true, say: 'Which one? This scene asks first. Nothing is changed yet.' });
    expect(plan.offers.map(({ label }) => label)).toEqual(['Cup 1', 'Cup 2', 'Both of them']);
    expect(planFor(two, '', undefined, plan.offers[1])).toMatchObject({ stop: false, paths: ['Cup 2'] });
  });
  it('changing a thing asks for the parts of it that ask', () => {
    const jar = made('composition "K" { object "Jar" { geometry: "cylinder"\n object "Lid" { geometry: "cylinder"\n ask_first: "size" } } }');
    expect(planFor(jar, 'make the jar bigger').stop).toBe(true);
    expect(planFor(jar, 'make the jar red').stop).toBe(false);
  });
});

describe('a scene that never says the word', () => {
  it('is as it was: a clear request goes ahead', () => {
    for (const [words] of rows) expect(planFor(plain, words).stop, words).toBe(false);
    expect(unasked(planFor(plain, 'make the cup red'), made(PLAIN.replace('object "Vase"', 'object "Pot"')))).toBeNull();
  });
});

describe('what the house AI does beside it', () => {
  const plan = planFor(kitchen, 'make the cup red');
  const red = change('"white"', '"red"');
  const beside = (from: string, to: string) => unasked(plan, made(red.code.replace(from, to)));
  it('only what was asked for: no question', () => {
    expect(unasked(plan, red)).toBeNull();
  });
  it('a kind that is not asked about goes on, and is said afterwards as before', () => {
    expect(beside('"green"', '"pink"')).toBeNull();
  });
  it.each([
    ['the look of the vase', '"blue"', '"pink"', 'Vase'],
    ['the vase gone', 'object "Vase"', 'object "Pot"', 'Vase'],
    ['the size of the jug', 'color: "green"', 'color: "green"\n scale: [2, 2, 2]', 'Jug'],
    ['something in the jug', 'color: "green"', 'color: "green"\n object "Milk" { geometry: "sphere" }', 'Jug'],
    ['another kind of change to the cup itself', 'color: "red"', 'color: "red"\n object "Tea" { geometry: "sphere" }', 'Cup'],
    ['no more asking about the vase', 'ask_first: "any"', '', 'Vase'],
  ])('asked about: %s', (_what, from, to, name) => {
    expect(red.code).toContain(from);
    const question = beside(from, to)!;
    expect(question.say).toBe(`The AI's answer also changes ${name} in a way this scene asks about first. Nothing is changed yet.`);
    // Yes is a yes to it.
    const yes = planFor(kitchen, '', undefined, question.offers[0]);
    expect(yes).toMatchObject({ stop: false, words: 'make the cup red', had: kitchen });
    expect(yes.paths).toContain(name);
    expect(unasked(yes, made(red.code.replace(from, to)))).toBeNull();
  });
  it('a yes to one thing is not a yes to another', () => {
    const yes = planFor(kitchen, '', undefined, planFor(kitchen, 'remove the vase').offers[0]);
    const gone = KITCHEN.replace(/ {2}object "Vase" \{[^}]*\}\n/, '');
    expect(gone).not.toContain('Vase');
    expect(unasked(yes, made(gone))).toBeNull();
    expect(unasked(yes, made(gone.replace(/ {2}object "Jug" \{[^}]*\}\n/, '')))!.say).toContain('Jug');
  });
  it('is told to leave the word where it is, when it is there', () => {
    expect(changeRequest(KITCHEN, 'make the cup red')).toContain('Leave every ask_first line as it is');
    expect(changeRequest(PLAIN, 'make the cup red')).not.toContain('Leave every ask_first');
  });
});

it('words nobody listed are a kind nobody named', () => {
  for (const words of ['engrave it', 'xyzzy', 'yes', '']) expect(kindsOf(words)).toEqual(['anything']);
});
