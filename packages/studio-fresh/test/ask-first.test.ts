/** What Studio says and offers about which thing a change is for, and what the house AI is told (lib/askFirst.ts). */
import { describe, expect, it } from 'vitest';
import { afterwards, planFor, type Last } from '../lib/askFirst';
import { readScene } from '../lib/sceneFromCode';
import { changeRequest } from '../pages/api/build';

function made(code: string) {
  const read = readScene(code);
  if (!read.ok) throw new Error(read.why);
  return { code, scene: read.scene };
}
const lamp = (n: number, body = '') => `object "Lamp ${n}" using "Lamp" { position: [${n * 2 - 4}, 0, 0] ${body} }`;
const street = (...lamps: string[]) => made(`composition "Street" { template "Lamp" { object "Flame" { geometry: "sphere" color: "#ff8800" } } ${lamps.join('\n')} object "Bench" { geometry: "box" } }`);
const BLUE = 'object "Flame" { color: "#0000ff" }';
const now = street(lamp(1), lamp(2), lamp(3));
const cups = made('composition "Kitchen" { object "Red Cup" { geometry: "cylinder" color: "#dd2222" } object "Cup 2" { geometry: "cylinder" color: "#ffffff" } }');
const said = ({ offers }: { offers: { label: string }[] }) => offers.map(({ label }) => label);

describe('before the AI is asked', () => {
  it('a guess goes on, says what it picked, and has the others one tap away', () => {
    const plan = planFor(now, 'make the flame blue');
    expect(plan).toMatchObject({ stop: false, paths: ['Lamp 2/Flame'], say: ' There is more than one flame, so Studio picked Lamp 2.' });
    expect(said(plan)).toEqual(['All of them', 'Lamp 1 instead', 'Lamp 3 instead']);
  });

  it('a question changes nothing, and tells the things apart', () => {
    const plan = planFor(cups, 'get rid of the cup');
    expect(plan).toMatchObject({ stop: true, say: 'Which cup? Nothing is changed yet.' });
    expect(said(plan)).toEqual(['Red Cup', 'Cup 2 (white)', 'Both of them']);
    expect(planFor(cups, '', undefined, plan.offers[1])).toMatchObject({ stop: false, words: 'get rid of the cup', paths: ['Cup 2'], had: cups });
  });

  it('a thing that is not there is said, and the AI may still try', () => {
    const plan = planFor(now, 'paint the boat white');
    expect(plan).toMatchObject({ stop: true, say: 'Studio sees no “boat” in your scene. Nothing was changed.' });
    expect(planFor(now, '', undefined, plan.offers[0])).toMatchObject({ stop: false, words: 'paint the boat white', paths: [] });
  });

  it('another pick starts from the scene before the guess, with the words of the guess', () => {
    const after = street(lamp(1), lamp(2, BLUE), lamp(3));
    const flames = [1, 2, 3].map((n) => `Lamp ${n}/Flame`);
    const last: Last = { scene: after.scene, words: 'make the flame blue', had: now, paths: [flames[1]], all: flames };
    for (const [words, paths] of [['yes, all of them', flames], ['no, the right one', [flames[2]]]] as const) {
      expect(planFor(after, words, last)).toMatchObject({ words: 'make the flame blue', had: now, paths, stop: false });
    }
    // Once the scene is another one, it is forgotten.
    expect(planFor(now, 'yes, all of them', last).paths).toEqual([]);
  });

  it('a word read as another is said', () => {
    expect(planFor(now, 'turn the benhc blue').say).toBe(' Studio read “benhc” as Bench.');
  });
});

describe('after the AI answers', () => {
  const plan = planFor(now, 'make the middle lamp blue');
  it('says what else is not as it was, and nothing when only that thing is', () => {
    expect(afterwards(plan, street(lamp(1), lamp(2, BLUE), lamp(3)))).toEqual({ fresh: [], say: '' });
    expect(afterwards(plan, street(lamp(1, BLUE), lamp(2, BLUE), lamp(3))).say).toBe(' The AI also changed Lamp 1, which you did not ask for. You can go back below.');
    expect(afterwards(plan, street(lamp(2, BLUE), lamp(3))).say).toContain('also changed Lamp 1,');
  });
  it('knows what is new, so "it" can be that', () => {
    expect(afterwards(planFor(now, 'add another lamp'), street(lamp(1), lamp(2), lamp(3), lamp(4))).fresh).toContain('Lamp 4');
  });
});

it('the house AI is told which thing, and how to change one of a family', () => {
  const sent = changeRequest(now.code, 'make it blue', ['Lamp 2/Flame'], 'make it bigger');
  expect(sent).toContain('Change only this: "Flame" in "Lamp 2".');
  expect(sent).toContain('leave the template as it is');
  expect(sent).toContain('already made, was: make it bigger');
  expect(changeRequest(now.code, 'make it night')).not.toMatch(/Change only|template as it is|before this one/);
});
