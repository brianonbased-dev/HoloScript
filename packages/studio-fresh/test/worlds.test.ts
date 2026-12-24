/**
 * Worlds and the doors between them (Joseph's yes, 2026-12-24): more than one composition in a
 * text, each reached by a `portal` whose destination is its name.
 */
import { describe, expect, it } from 'vitest';

import { sameWorld, worldsOf } from '../../r3f-renderer/src/utils/doors';
import { gatherParts, sameName } from '../lib/gatherParts';
import { MAX_WORLDS, readScene } from '../lib/sceneFromCode';
import { studioGuide } from '../lib/whatStudioShows';

const ball = (name: string) => `object "${name}" { geometry: "sphere" position: [0, 1, 0] }`;
const door = (to: string) => `portal "To${to}" { position: [0, 1.2, 3] destination: "${to}" }`;
const world = (name: string, ...inside: string[]) => `composition "${name}" {\n  ${inside.join('\n  ')}\n}\n`;
const worlds = (code: string) => {
  const read = readScene(code);
  if (!read.ok) throw new Error(JSON.stringify(read));
  return { names: worldsOf(read.scene as never).map((one) => one.id), missing: read.missing, scene: read.scene };
};

describe('worlds', () => {
  it('a door leads to the composition it names, and all of both shows', () => {
    const { names, missing, scene } = worlds(world('Beach', ball('Shell'), door('Forest')) + world('Forest', ball('Cone'), door('Beach')));
    expect(names).toEqual(['Beach', 'Forest']);
    expect(missing).toEqual([]);
    expect(worldsOf(scene as never)[1].children!.some((c) => c.id === 'Cone')).toBe(true);
  });

  it('a door in the second world leads on to a third', () => {
    expect(worlds(world('A', ball('a'), door('B')) + world('B', ball('b'), door('C')) + world('C', ball('c'))).names).toEqual(['A', 'B', 'C']);
  });

  it('a door to a world that is not there is named, not guessed at', () => {
    const { names, missing } = worlds(world('A', ball('a'), door('Mars')));
    expect(names).toEqual(['A']);
    expect(missing).toEqual(['where the door "ToMars" leads (there is no world of that name)']);
  });

  it('a world no door leads to is named', () => {
    expect(worlds(world('A', ball('a'), door('B')) + world('B', ball('b')) + world('C', ball('c')))).toMatchObject({ names: ['A', 'B'], missing: ['the scenes after the first'] });
  });

  it('what the second world asks for and does not get is named too', () => {
    expect(worlds(world('A', ball('a'), door('B')) + world('B', ball('b'), 'weather "Rain" { type: "rain" }')).missing.join()).toMatch(/weather/);
    expect(worlds(world('A', ball('a'), 'portal "P" { destination: "A" transition: "fade" }')).missing.join()).toBe('changes over time');
  });

  it('a picture file in the second world is refused as in the first', () => {
    const file = 'object "F" { geometry: "cube" texture: "https://elsewhere.example/a.png" }';
    expect(readScene(world('A', ball('a'), door('B')) + world('B', file))).toMatchObject({ ok: false, why: 'files' });
  });

  it('a mistake in the second world is given its own line', () => {
    const code = world('A', ball('a'), door('B')) + 'composition "B" {\n  object "b" {\n    geometry: = "cube"\n  }\n}\n';
    const [wrong, alone] = [readScene(code), readScene(code.slice(code.indexOf('composition "B"')))];
    expect(wrong).toMatchObject({ ok: false, why: 'unreadable' });
    expect(alone).toMatchObject({ ok: false, why: 'unreadable' });
    const line = (read: typeof wrong) => (read as { line?: number }).line!;
    expect(line(alone)).toBeGreaterThan(0);
    expect(line(wrong)).toBe(line(alone) + 4);
  });

  it('only so many are read, quickly, and the rest are named', () => {
    const many = Array.from({ length: 900 }, (_, i) => world(`W${i}`, ball('b'), door(`W${i + 1}`))).join('');
    const from = performance.now();
    const read = readScene(many.slice(0, many.lastIndexOf('composition', 99_000)));
    expect(performance.now() - from).toBeLessThan(3000);
    expect(read).toMatchObject({ ok: true });
    if (!read.ok) return;
    expect(worldsOf(read.scene as never)).toHaveLength(MAX_WORLDS);
    expect(read.missing).toContain('the scenes after the first');
  });

  it('a world behind a door comes along when a scene takes parts from other files', () => {
    const main = `import { Lamp } from "./lamp.holo"\n${world('A', 'object "L" using "Lamp" { position: [0, 1, 0] }', door('B'))}`;
    const parts = world('Lamp Parts', 'template "Lamp" { geometry: "sphere" }') + world('B', ball('b')) + world('Unasked', ball('u'));
    const gathered = gatherParts(main + parts);
    expect(gathered).not.toContain('Unasked');
    expect(worlds(gathered)).toMatchObject({ names: ['A', 'B'], missing: [] });
  });

  it('the page and the window agree on when two names are the same', () => {
    for (const [a, b] of [['Forest', 'forest '], ['Forest', 'Forests'], ['', ' '], ['É', 'é']]) expect(sameName(a, b)).toBe(sameWorld(a, b));
  });

  it('the house AI is told how to make a door, in words that open', () => {
    const line = studioGuide().split('\n').find((said) => said.includes('portal "'))!;
    const portal = line.slice(line.indexOf('portal "'));
    expect(worlds(world('Home', ball('a'), portal) + world('Forest', ball('b'))).missing).toEqual([]);
  });
});
