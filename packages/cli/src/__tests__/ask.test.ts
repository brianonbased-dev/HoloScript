/**
 * `holoscript ask`, as somebody types it: it says what it did not run, and where it has no answer it gives
 * no number. Runs the built dist/ask.mjs, so build this package first. Where things are is held to Studio's
 * window in r3f-renderer's sceneAt.test.ts.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseArgs } from '../args';
import { askScene, sayAnswer, type AskAnswer } from '../ask-scene';

const room = (more = '', start = 'object "Ball" { @physics geometry: "sphere" position: [1.2, 2, 0] scale: [0.2, 0.2, 0.2] }') => `composition "Room" {
  object "Floor" { geometry: "box" position: [0, -0.05, 0] scale: [10, 0.1, 10] }
  object "Coffee Table" { geometry: "box" position: [0, 0.375, 0] scale: [1.6, 0.75, 0.9] }
  ${start}
  ${more}
}`;
async function answer(code: string, thing?: string, at = 0.5): Promise<AskAnswer> {
  const asked = await askScene(code, 'room.holo', thing, at);
  if ('ok' in asked) throw new Error(asked.message);
  return asked;
}

describe('holoscript ask', () => {
  it('reads what was typed', () => {
    expect(parseArgs(['ask', 'room.holo', 'Ball', '--at', '0.5', '--json'])).toMatchObject({ command: 'ask', input: 'room.holo', name: 'Ball', at: 0.5, json: true });
    expect(parseArgs(['ask', 'room.holo', 'Coffee', 'Table'])).toMatchObject({ name: 'Coffee Table' });
    expect(parseArgs(['ask', 'room.holo', '--at', 'soon']).at).toBeNaN();
  });

  it('says where the ball is after half a second', async () => {
    const at = await answer(room(), 'Ball');
    expect(at.things).toHaveLength(1);
    expect(at.things[0].middle[1]).toBeCloseTo(2 - (9.81 * 0.25) / 2, 2);
    const said = sayAnswer(at);
    expect(said).toContain('up 0.774');
    expect(said).toContain('lowest point  0.674 m');
    expect(said).toContain('standing on nothing, moving');
    expect(said).toContain('90 steps of 1/180 of a second');
    expect(said).toContain('clicks, keys and walking');
  });

  it('gives the names there are, and no number, for a name there is not', async () => {
    const asked = await askScene(room(), 'room.holo', 'the table', 0.5);
    expect(asked).toMatchObject({ ok: false, message: 'Nothing in this scene is called "the table".' });
    expect(JSON.stringify(asked)).toMatch(/It has: \\"Coffee Table\\"/);
    expect(asked).not.toHaveProperty('things');
  });

  it('gives no number for a time it cannot run, or a scene it cannot read', async () => {
    for (const at of [NaN, -1, 61]) expect(await askScene(room(), 'room.holo', undefined, at)).toMatchObject({ ok: false, code: 'E003' });
    expect(await askScene('composition "S" {\n object "A" { geometry: ', 'room.holo', undefined, 0)).toMatchObject({ ok: false, code: 'E002' });
    expect(await askScene('composition "S" { }', 'room.holo', undefined, 0)).toMatchObject({ ok: false, message: 'There is nothing to see in this scene.' });
  });

  it('names what it did not run', async () => {
    const { notRun } = await answer(room('logic { on_start { launch() } }\n object "Cat" { @pathfinding geometry: "box" }\n object "Blob" { geometry: "blorp" }'));
    expect(notRun.join('; ')).toMatch(/reacting to what happens/);
    expect(notRun.join('; ')).toMatch(/characters that think for themselves/);
    expect(notRun.join('; ')).toMatch(/blorp/);
  });

  it('says when nothing can fall', async () => {
    expect((await answer(room('', ''))).notes.join()).toContain('Nothing in this scene can fall');
    expect((await answer(room())).notes).toEqual([]);
  });

  it('says when only the first of several worlds was run', async () => {
    const two = `${room('portal "Door" { destination: "Cave" position: [3, 1, 0] }')}\ncomposition "Cave" { object "Rock" { geometry: "box" } }`;
    expect((await answer(two)).notRun.join()).toContain('the world "Cave": only the first was run');
    expect((await answer(`${room()}\ncomposition "Attic" { object "Box" { geometry: "box" } }`)).notRun.join()).toContain('the scenes after the first');
  });

  it('says when a fall was held to the speed limit', async () => {
    const high = room('', 'object "Ball" { @physics geometry: "sphere" position: [1.2, 40, 0] scale: [0.2, 0.2, 0.2] }');
    expect((await answer(high, undefined, 2)).notes.join()).toContain('"Ball" fell at 12 m/s');
  });

  it('runs a scene with a mirror in it', async () => {
    const pond = readFileSync(new URL('../../../studio/public/scenes/lotus-pond.holo', import.meta.url), 'utf8');
    expect((await answer(pond)).things.length).toBeGreaterThan(3);
  });
});
