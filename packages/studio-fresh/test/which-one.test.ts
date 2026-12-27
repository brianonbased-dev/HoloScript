/** Which things a request is about: the 20 requests written before the rule was, as they were written. */
import { describe, expect, it } from 'vitest';
import { readScene } from '../lib/sceneFromCode';
import { whichOne, type Just, type Which } from '../lib/whichOne';

const row = (kind: string, n: number, body: string) => Array.from({ length: n }, (_, i) => `object "${kind} ${i + 1}" using "${kind}" { position: [${(i - (n - 1) / 2) * 2}, 0, 0] ${body} }`).join('\n');
export const SCENES: Record<string, string> = {
  street: `composition "Street" { template "Lamp" { object "Post" { geometry: "cylinder" height: 2 } object "Flame" { geometry: "sphere" radius: 0.2 position: [0, 1, 0] color: "#ff8800" } }
    ${row('Lamp', 3, '')} object "Bench" { geometry: "box" position: [0, 0, 3] color: "#775533" } object "Car" { geometry: "box" position: [5, 0, 3] color: "#dd2222" } }`,
  kitchen: `composition "Kitchen" { object "Table" { geometry: "box" scale: [3, 0.1, 2] } object "Red Cup" { geometry: "cylinder" position: [-1, 0.5, 0] color: "#dd2222" }
    object "Blue Cup" { geometry: "cylinder" position: [0, 0.5, 0] color: "#2255dd" } object "Cup 3" { geometry: "cylinder" position: [1, 0.5, 0] color: "#ffffff" } object "Kettle" { geometry: "sphere" position: [1, 0.5, 0.7] color: "#888888" } }`,
  garden: `composition "Garden" { template "Rose" { geometry: "sphere" color: "#dd2222" } object "Tree" { geometry: "cone" position: [0, 1, -4] } ${row('Rose', 5, '')} object "Dog" { geometry: "box" position: [3, 0, 3] } object "Pond" { geometry: "cylinder" position: [-4, 0, 3] } }`,
  shelf: `composition "Shelf" { object "Oak Plank" { geometry: "box" position: [-2, 0, 0] color: "#aa7744" } object "Pine Plank" { geometry: "box" position: [2, 0, 0] color: "#ddbb88" }
    object "Honey Jar" { geometry: "cylinder" position: [-1, 1, 0] color: "#ffaa22" } object "Jam Jar" { geometry: "cylinder" position: [1, 1, 0] color: "#aa1133" } object "Chest" { geometry: "box" position: [0, 0, 2] color: "#553311" } }`,
  room: `composition "Room" { object "Window Stool" { geometry: "cylinder" position: [-2, 0, 0] color: "#aa7744" } object "Hall Stool" { geometry: "cylinder" position: [0, 0, 0] color: "#336699" } object "Door Stool" { geometry: "cylinder" position: [2, 0, 0] color: "#dd2222" } }`,
  windowed: `composition "Windowed" { object "Window Stool" { geometry: "cylinder" position: [-2, 0, 0] color: "#aa7744" } object "Hall Stool" { geometry: "cylinder" position: [0, 0, 0] color: "#336699" } object "Door Stool" { geometry: "cylinder" position: [2, 0, 0] color: "#dd2222" } object "Window" { geometry: "box" position: [2, 1, -1] color: "#99ccff" } }`,
  tied: `composition "Tied" { object "Drum" { geometry: "cylinder" position: [0, 0, 0] color: "#775533" } object "Red Bell" { geometry: "sphere" position: [-1, 0, 0] color: "#dd2222" }
    object "Blue Bell" { geometry: "sphere" position: [1, 0, 0] color: "#2255dd" } object "Far Bell" { geometry: "sphere" position: [-1, 3, -4] color: "#ffffff" } }`,
};
export function ask(scene: string, words: string, just?: Just) {
  const read = readScene(SCENES[scene]);
  if (!read.ok) throw new Error(read.why);
  return whichOne(read.scene, words, just, SCENES[scene]);
}
const lamps = ['Lamp 1', 'Lamp 2', 'Lamp 3'];
const flames = lamps.map((lamp) => `${lamp}/Flame`);
const does = (...things: string[]) => expect.objectContaining({ kind: 'do', things });
const TWENTY: [number, string, Just | undefined, string, unknown][] = [
  [1, 'street', undefined, 'make the middle lamp blue', does('Lamp 2')],
  [2, 'street', undefined, 'turn the bench green', does('Bench')],
  [3, 'street', { paths: ['Lamp 3'] }, 'make this one taller', does('Lamp 3')],
  [4, 'street', { paths: ['Lamp 1'] }, 'make it a bit bigger', does('Lamp 1')],
  [5, 'street', undefined, 'make the flame blue', expect.objectContaining({ kind: 'guess', things: [expect.stringMatching(/^Lamp \d\/Flame$/)], all: flames })],
  [6, 'street', undefined, 'make all the lamps shorter', does(...lamps)],
  [7, 'street', { paths: ['Lamp 3'] }, 'make the left lamp red', does('Lamp 1')],
  [8, 'street', undefined, 'put a cat on the bench', { kind: 'open' }],
  [9, 'street', undefined, 'make it night', { kind: 'open' }],
  [10, 'street', undefined, 'paint the boat white', { kind: 'not there', what: 'boat' }],
  [11, 'kitchen', undefined, 'make the red cup bigger', does('Red Cup')],
  [12, 'kitchen', undefined, 'move the white cup next to the kettle', does('Cup 3')],
  [13, 'kitchen', { paths: ['Kettle'] }, 'make it shiny', does('Kettle')],
  [14, 'kitchen', undefined, 'take away the kettle', does('Kettle')],
  [15, 'kitchen', undefined, 'get rid of the cup', expect.objectContaining({ kind: 'ask', all: ['Red Cup', 'Blue Cup', 'Cup 3'] })],
  [16, 'kitchen', undefined, 'get rid of all the cups', does('Red Cup', 'Blue Cup', 'Cup 3')],
  [17, 'garden', undefined, 'make the second rose yellow', does('Rose 2')],
  [18, 'garden', { paths: ['Rose 2'] }, 'now the others too', does('Rose 1', 'Rose 3', 'Rose 4', 'Rose 5')],
  [19, 'street', undefined, 'turn the benhc blue', expect.objectContaining({ kind: 'do', things: ['Bench'], took: 'benhc' })],
  [20, 'street', { paths: [flames[1]], all: flames }, 'yes, all of them', does(...flames)],
];

/** How a build of the rule does on the 20: which it gets wrong, and how often it asks. */
function grade(rule: (found: Which) => Which) {
  const found = TWENTY.map(([, scene, just, words]) => rule(ask(scene, words, just)));
  const wrong = TWENTY.filter(([, , , , wanted], i) => {
    try {
      expect(found[i]).toEqual(wanted);
      return false;
    } catch {
      return true;
    }
  });
  return { wrong: wrong.map(([n]) => n), asked: found.filter(({ kind }) => kind === 'ask').length };
}

describe('the 20 requests', () => {
  it.each(TWENTY)('%i. %s, just %o: %s', (_n, scene, just, words, wanted) => {
    expect(ask(scene, words, just)).toEqual(wanted);
  });

  it('asks once in all of them; one that always asks and one that never does both fail', () => {
    expect(grade((found) => found)).toEqual({ wrong: [], asked: 1 });
    const always = grade((found) => (found.kind === 'guess' || (found.kind === 'do' && found.things.length > 1) ? { kind: 'ask', all: found.things, what: '' } : found));
    expect(always.wrong).toEqual([5, 6, 16, 18, 20]);
    expect(always.asked).toBeGreaterThan(1);
    const never = grade((found) => (found.kind === 'ask' ? { kind: 'guess', things: found.all.slice(0, 1), all: found.all, what: found.what } : found));
    expect(never).toEqual({ wrong: [15], asked: 0 });
  });
});

/** Found by trying about 200 more; those that were wrong at first, and what they stand beside. */
const roses = (...n: number[]) => n.map((i) => `Rose ${i}`);
const guess = (all: string[], ...things: string[]) => expect.objectContaining({ kind: 'guess', all, things });
const lamp3 = { paths: ['Lamp 3'] };
it.each<[string, Just | undefined, string, unknown]>([
  ['garden', undefined, 'make roses 2 and 4 white', does(...roses(2, 4))],
  ['garden', undefined, 'make the first two roses white', does(...roses(1, 2))],
  ['garden', undefined, 'remove all the roses except the first one', does(...roses(2, 3, 4, 5))],
  // The dog stands just between two of them. This said Rose 4 until 2026-12-27: a tie taken unsaid.
  ['garden', undefined, 'make the rose closest to the dog white', expect.objectContaining({ kind: 'guess', all: ['Rose 4', 'Rose 5'] })],
  ['garden', undefined, 'make the rose closest to the pond white', does('Rose 1')],
  ['garden', undefined, 'make the dogg brown', expect.objectContaining({ kind: 'do', things: ['Dog'], took: 'dogg' })],
  ['garden', undefined, 'remove the rose', guess(roses(1, 2, 3, 4, 5), 'Rose 3')],
  ['street', undefined, 'make two of the lamps red', guess(lamps, 'Lamp 1', 'Lamp 2')],
  ['street', undefined, 'make one of the lamps red', guess(lamps, 'Lamp 1')],
  ['street', undefined, 'make lamps 1 and 3 red', does('Lamp 1', 'Lamp 3')],
  ['street', undefined, 'make the first and third lamps red', does('Lamp 1', 'Lamp 3')],
  ['street', undefined, 'make the lamps on the left and right red', does('Lamp 1', 'Lamp 3')],
  ['street', undefined, 'make every lamp red except the middle one', does('Lamp 1', 'Lamp 3')],
  ['street', undefined, 'make the left lamp red, not the right one', does('Lamp 1')],
  ['street', undefined, "don't change the bench, make the car red", does('Car')],
  ['street', undefined, 'make the car bigger and red', does('Car')],
  ['street', undefined, "make the middle lamp's flame blue", does('Lamp 2/Flame')],
  ['street', undefined, 'make the lamp nearest the car red', does('Lamp 3')],
  ['street', undefined, 'move the car next to the bench', does('Car')],
  ['street', undefined, 'make the green car blue', { kind: 'not there', what: 'green car' }],
  ['street', undefined, 'add another lamp', { kind: 'open' }],
  ['street', undefined, 'make a house by the bench', { kind: 'open' }],
  ['street', undefined, 'bigger', { kind: 'open' }],
  ['street', lamp3, 'bigger please', does('Lamp 3')],
  ['street', lamp3, 'make the flame red', does('Lamp 3/Flame')],
  ['street', lamp3, 'and the middle one too', does('Lamp 2')],
  ['street', lamp3, 'make them all blue', does(...lamps)],
  ['street', lamp3, 'do the same to the bench', does('Bench')],
  ['street', { paths: [flames[1]], all: flames }, 'no, the right one', expect.objectContaining({ kind: 'do', things: [flames[2]], again: true })],
  ['kitchen', undefined, 'remove the blue one', does('Blue Cup')],
  ['kitchen', undefined, 'make the red and blue cups bigger', does('Red Cup', 'Blue Cup')],
])('%s, just %o: %s', (scene, just, words, wanted) => {
  expect(ask(scene, words, just)).toEqual(wanted);
});

/**
 * What would be lost is asked about, however it is said. Harbor's hidden requests found that saving over a
 * thing and marking it for good were not (2026-12-25); these phrases are the author's own.
 */
describe('nothing is lost without asking which', () => {
  const cups = ['Red Cup', 'Blue Cup', 'Cup 3'];
  it.each([
    'save this over my old cup', "save it over mom's cup", 'overwrite the cup', 'write over my cup', 'copy the kettle over the cup', 'paint over the cup',
    'carve my name into the cup', 'engrave the cup', 'engrave the cup with my name', 'burn a mark into the cup', 'scratch a star on the cup', 'drill a hole through the cup', 'permanently mark the cup',
    'write on the cup', 'stamp my logo on the cup', 'bake my name onto the cup', 'tattoo the cup', 'stain the cup', 'make the cup permanent', 'reset the cup', 'flatten the cup', 'cut the cup in half', 'hollow out the cup', 'glue the cup to the table', 'use this instead of the cup',
    'merge the cup into the kettle', 'melt the cup', 'crush the cup', 'turn the cup into a bowl',
  ])('asks: %s', (words) => {
    expect(ask('kitchen', words)).toMatchObject({ kind: 'ask', all: cups });
  });
  it.each<[string, string, Just | undefined, string[]]>([
    ['kitchen', 'carve my name into the red cup', undefined, ['Red Cup']],
    ['kitchen', 'save this over the kettle', undefined, ['Kettle']],
    ['kitchen', 'engrave all the cups', undefined, cups],
    ['kitchen', 'engrave the cup', { paths: ['Blue Cup'] }, ['Blue Cup']],
    ['street', 'burn a mark into the bench', undefined, ['Bench']],
  ])('does not ask when it is clear: %s, %s', (scene, words, just, things) => {
    expect(ask(scene, words, just)).toMatchObject({ kind: 'do', things });
  });
  it.each(['make the cup bigger than the kettle', 'make the cup like the kettle', 'hide the cup behind the kettle', 'put the cup over the table'])('nothing lost, so a guess that is said: %s', (words) => {
    expect(ask('kitchen', words)).toMatchObject({ kind: 'guess', all: cups });
  });
  it.each(['write my name on a sign', 'save the scene', 'cut the lights', 'paint a rainbow over the scene'])('still for the AI: %s', (words) => {
    expect(ask('kitchen', words)).toEqual({ kind: 'open' });
  });
});

/**
 * Harbor's second hidden run (2026-12-26): a list of words that lose something is never whole. So it is the
 * safe changes that are listed, and any other is asked about when the choices do not look the same.
 */
describe('a change that is not known to be safe is asked about', () => {
  const [cups, jars, planks] = [['Red Cup', 'Blue Cup', 'Cup 3'], ['Honey Jar', 'Jam Jar'], ['Oak Plank', 'Pine Plank']];
  it.each<[string, string, string[]]>([
    ...['pour the jar into the chest', 'dump the jar in the chest', 'decant the jar into the chest', 'empty the jar', 'spill the jar', 'shatter the jar', 'recycle the jar', 'trade the jar for a book', 'make a hole in the jar', 'put a name on the jar', 'put a dent in the jar', 'draw a mark on the jar', 'sand the jar and make it red', 'mix the jar with the chest', 'turn the jar into a vase', 'make the jar permanent'].map((words): [string, string, string[]] => ['shelf', words, jars]),
    ...['brand my logo onto one of the planks', 'put a name on one of the planks', 'put some initials on the plank', 'brand my logo onto the plank', 'sear a star into one of the planks', 'chisel my initials into the plank', 'sand the plank', 'saw the plank in half', 'nail the plank to the chest', 'sign the plank', 'put my name on one of the planks', 'write a poem across the plank', 'varnish the plank'].map((words): [string, string, string[]] => ['shelf', words, planks]),
    ...['start the cup over', 'update the cup with this version', 'fill the cup with tea', 'pour the kettle into the cup', 'etch a line around the cup', 'use this one instead of the cup', 'let this take the place of the cup', 'drop the cup', 'pull the cup apart', 'make the cup disappear', 'change the cup to a bowl', 'set the cup on fire', 'put a scratch on the cup'].map((words): [string, string, string[]] => ['kitchen', words, cups]),
  ])('asks, %s: %s', (scene, words, all) => {
    expect(ask(scene, words)).toMatchObject({ kind: 'ask', all });
  });
  it.each<[string, string, string[]]>([
    ...['make the cup bigger', 'make the cup a bit smaller', 'paint the cup green', 'color the cup pink', 'the cup should be green', 'I want the cup taller', 'can you make the cup glow', 'turn the cup', 'rotate the cup', 'spin the cup', 'move the cup left', 'move the cup to the table', 'put the cup on the table', 'raise the cup', 'lower the cup a little', 'tilt the cup', 'make the cup shiny', 'make the cup look like glass', 'turn the cup green', 'hide the cup', 'make the cup see-through', 'give the cup a glow', 'scale the cup up', 'could the cup be brighter', 'shrink the cup', 'let the cup bounce', 'cup bigger', 'cup green please', 'change the cup to green', 'swing the cup', 'make the cup wooden', 'lift the cup', 'the cup looks too dark', 'increase the size of the cup', 'reduce the cup by half', 'double the size of the cup', 'have the cup spin', 'straighten the cup', 'soften the edges of the cup', 'warm up the cup', 'change the cup to a darker blue'].map((words): [string, string, string[]] => ['kitchen', words, cups]),
    ...['make the jar darker', 'slide the jar next to the chest', 'make the jar float'].map((words): [string, string, string[]] => ['shelf', words, jars]),
  ])('guesses out loud, %s: %s', (scene, words, all) => {
    expect(ask(scene, words)).toMatchObject({ kind: 'guess', all });
  });
  it.each<[string, string, Just | undefined, unknown]>([
    ['shelf', 'brand my logo onto the chest', undefined, does('Chest')],
    ['shelf', 'pour the honey jar into the chest', undefined, does('Honey Jar')],
    ['shelf', 'sand all the planks', undefined, does(...planks)],
    ['shelf', 'empty the jar', { paths: ['Jam Jar'] }, does('Jam Jar')],
    ['shelf', 'brand my logo onto it', { paths: ['Oak Plank'] }, does('Oak Plank')],
    ['street', 'break the lamp', undefined, expect.objectContaining({ kind: 'guess', all: lamps })],
    ['shelf', 'pour the wine into the vase', undefined, expect.objectContaining({ kind: 'not there' })],
    ['shelf', 'paint the boat next to the chest', undefined, { kind: 'not there', what: 'boat' }],
    ['shelf', 'put my jam into the jar', undefined, { kind: 'not there', what: 'jam' }],
    ['shelf', 'put a lid on the chest', undefined, { kind: 'open' }],
    ['shelf', 'move the chest and the jar up', undefined, expect.objectContaining({ kind: 'guess', all: jars })],
    ['shelf', 'sand the chest and the jar', undefined, expect.objectContaining({ kind: 'ask', all: jars })],
    ['shelf', 'add a jar', undefined, { kind: 'open' }],
    ['shelf', 'make it rain', undefined, { kind: 'open' }],
  ])('and no more than that, %s: %s, just %o', (scene, words, just, wanted) => {
    expect(ask(scene, words, just)).toEqual(wanted);
  });
});

/** Harbor's third hidden run (2026-12-27): a place that is in a thing's name, and is no thing of its own. */
describe('a place that only a name has', () => {
  const stools = ['Window Stool', 'Hall Stool', 'Door Stool'];
  it.each<[string, string, string]>([
    ['room', 'make the stool by the window blue', 'Window Stool'],
    ['room', 'paint the stool near the door green', 'Door Stool'],
    ['room', 'get rid of the stool in the hall', 'Hall Stool'],
    ['room', 'make the stool next to the door taller', 'Door Stool'],
    ['room', 'turn the stool by the window green', 'Window Stool'],
    ['room', 'change the stool by the door to blue', 'Door Stool'],
    ['room', 'make the window stool blue', 'Window Stool'],
    // With a window there, it is the one that stands by it.
    ['windowed', 'make the stool by the window blue', 'Door Stool'],
  ])('is which one is meant, %s: %s', (scene, words, thing) => {
    expect(ask(scene, words)).toEqual(does(thing));
  });
  it.each(['make the stool by the fireplace blue', 'move the stool to the window', 'put the stool by the window', 'make the stool bigger than the door', 'make the stool like the window'])('and is not when it says something else: %s', (words) => {
    expect(ask('room', words)).toMatchObject({ kind: 'guess', all: stools });
  });
});

/** Harbor's fourth run (2026-12-27): two that stand just as near were not told apart, and the first was taken unsaid. */
describe('a tie is never settled quietly', () => {
  const [near, left, front] = [['Red Bell', 'Blue Bell'], ['Red Bell', 'Far Bell'], ['Red Bell', 'Blue Bell']];
  it.each<[string, string, string[]]>([
    ['guess', 'make the bell near the drum green', near],
    ['guess', 'turn the bell near the drum green', near],
    ['guess', 'change the bell next to the drum to green', near],
    ['ask', 'smash the bell near the drum', near],
    ['guess', 'make the left bell bigger', left],
    ['ask', 'get rid of the left bell', left],
    ['guess', 'make the bell on the left bigger', left],
    ['guess', 'make the front bell bigger', front],
    ['guess', 'make the biggest bell green', ['Red Bell', 'Blue Bell', 'Far Bell']],
    ['guess', 'make the middle bell bigger', left],
    ['ask', 'get rid of the first bell', left],
    ['guess', 'make the second bell bigger', left],
    // Which two is the question: one of them is sure, and the other is not.
    ['guess', 'make the last two bells bigger', ['Red Bell', 'Far Bell', 'Blue Bell']],
    // "in the drum" does not say which, however near one of them is.
    ['ask', 'smash the bell in the drum', ['Red Bell', 'Blue Bell', 'Far Bell']],
  ])('%s: %s', (kind, words, all) => {
    expect(ask('tied', words)).toMatchObject({ kind, all });
  });
  it.each([['make the right bell bigger', 'Blue Bell'], ['make the last bell bigger', 'Blue Bell'], ['make the back bell bigger', 'Far Bell'], ['make the red bell near the drum bigger', 'Red Bell']])('and no tie is made up: %s', (words, thing) => {
    expect(ask('tied', words)).toEqual(does(thing));
  });
});
