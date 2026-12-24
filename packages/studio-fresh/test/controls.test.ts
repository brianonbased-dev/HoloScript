/**
 * The choices for controls (Joseph's ask, 2026-12-24): how they are shown, when they go away, and
 * what visitors may do besides walk.
 *
 *   1. A choice is written in the scene's own text, and the data shown is what Studio reads from it.
 *   2. Nothing else in the text changes.
 *   3. What a scene asks for that cannot be followed is named.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { CONTROL_GEOMETRIES, CONTROL_MOVES, CONTROL_SHOWS } from '../../core/src/compiler/SceneControlWords';
import { BEACH_CODE } from '../lib/beach';
import { chooseControl, controlChoices } from '../lib/controls';
import { readScene } from '../lib/sceneFromCode';
import { STARTER_CODE } from '../lib/starterWorkspace';
import { SHAPES, studioGuide } from '../lib/whatStudioShows';

const read = (code: string) => {
  const reading = readScene(code);
  if (!reading.ok) throw new Error(JSON.stringify(reading));
  return reading;
};
const ball = 'object "Ball" { geometry: "sphere" position: [0, 1, 0] }';
const door = (to: string) => `portal "To${to}" { position: [0, 1.2, 3] destination: "${to}" }`;
const ticks = (scene: unknown) => Object.values(controlChoices(scene)).flat().filter(({ label }) => label.startsWith('✓')).map(({ id }) => id);

const SCENES = {
  beach: BEACH_CODE,
  starter: STARTER_CODE,
  'no block': `composition "A" { ${ball} }`,
  'a block with some of it': `composition "A" {\n  ${ball}\n  controls { until: 4, jump: { geometry: "star" } /* show: "none" */ }\n}`,
  'a decoy in words and notes': `// controls { show: "none" }\ncomposition "A" {\n  text "Sign" { text: "controls { show: 1 }" position: [0, 2, 0] }\n  controls /* these */ {\n    // moves: ["fly"]\n    moves: [\n      "jump",\n      "fly"\n    ]\n    show: /* how */ 'words'\n  }\n  ${ball}\n}`,
  'two worlds, each its own': `composition "A" { ${ball} ${door('B')} controls { moves: ["jump"] show: "words" } }\ncomposition "B" { ${ball} controls { moves: ["fly"] until: 3 } }`,
  'one kept in a thing, before the real one': `composition "A" { object "Box" { geometry: "cube" controls { show: "none" } } ${ball} controls { show: "both" } }`,
  'a second world that says nothing': `composition "A" { ${ball} ${door('B')} }\ncomposition "B" { ${ball} }`,
};

describe('a choice', () => {
  for (const [name, code] of Object.entries(SCENES)) {
    it(`is in the text and in the data alike, one after another: ${name}`, () => {
      let now = { code, scene: read(code).scene };
      for (const [kind, ids] of Object.entries(controlChoices(now.scene)))
        for (const { id } of [...ids, ids[0]]) {
          const next = chooseControl(now.code, now.scene, kind, id);
          expect(next.scene, `${kind} ${id}`).toEqual(read(next.code).scene);
          expect(read(next.code).missing).toEqual(read(code).missing);
          now = next;
        }
      // Everything but the block is as it was.
      const rest = (text: string) => text.replace(/\n? *controls \{ moves: \[[^\]]*\] show: "\w+" until: (?:"\w+"|\d+) \}/, '').length;
      if (name === 'no block' || name === 'starter') expect(rest(now.code)).toBe(code.length);
    });
  }
  it('is ticked, and pressing a move again takes it away', () => {
    const start = { code: SCENES['no block'], scene: read(SCENES['no block']).scene };
    expect(ticks(start.scene)).toEqual(['words', 'always']);
    const jump = chooseControl(start.code, start.scene, 'moves', 'jump');
    expect(ticks(jump.scene)).toEqual(['jump', 'words', 'always']);
    const ten = chooseControl(jump.code, jump.scene, 'until', '10');
    expect(ten.code).toContain('until: 10');
    expect(ticks(ten.scene)).toEqual(['jump', 'words', '10']);
    expect(ticks(chooseControl(ten.code, ten.scene, 'moves', 'jump').scene)).toEqual(['words', '10']);
  });
  it("a scene's own number of seconds is among them", () => {
    expect(controlChoices(read(SCENES['a block with some of it']).scene).until.map(({ label }) => label)).toEqual(['Once used', 'After 10 seconds', '✓ After 4 seconds', 'Never']);
  });
  it('keeps the shapes a scene chose for itself', () => {
    const code = SCENES['a block with some of it'];
    const { code: next, scene } = chooseControl(code, read(code).scene, 'show', 'shapes');
    expect(scene).toMatchObject({ controls: { show: 'shapes', until: 4, shapes: { jump: { geometry: 'star' } } } });
    expect(next).toContain('/* show: "none" */');
  });
  it('is shown the same way in every world, but each keeps its own moves', () => {
    const code = SCENES['two worlds, each its own'];
    const next = chooseControl(code, read(code).scene, 'show', 'both');
    const moved = chooseControl(next.code, next.scene, 'moves', 'prone');
    const { controls, children } = moved.scene as { controls: unknown; children: { type: string; controls?: unknown }[] };
    expect(controls).toMatchObject({ moves: ['jump', 'prone'], show: 'both' });
    expect(children.find(({ type }) => type === 'World')!.controls).toMatchObject({ moves: ['fly'], show: 'both' });
  });
  it('that is not one changes nothing', () => {
    const scene = read(BEACH_CODE).scene;
    for (const [kind, id] of [['moves', 'swim'], ['show', '" } x {'], ['until', '-1'], ['colour', 'red'], ['show', 3]])
      expect(chooseControl(BEACH_CODE, scene, kind, id)).toEqual({ code: BEACH_CODE, scene });
  });
});

describe('controls in a scene', () => {
  it('all of a good block shows, and what cannot be followed is named', () => {
    const all = (inside: string) => read(`composition "A" { ${ball} ${inside} }`).missing;
    expect(all('controls { moves: ["jump", "crouch", "prone", "fly"] show: "both" until: 8 jump: { geometry: "star" } }')).toEqual([]);
    expect(all('controls { moves: ["swim"] jump: { geometry: "dragon" } }')).toEqual(['"swim" in the controls', '"jump geometry" in the controls']);
    expect(all('object "Box" { geometry: "cube" controls { show: "both" } }').join()).toMatch(/controls/);
  });
  it('a file in it is not sent to the window', () => {
    expect(JSON.stringify(read(`composition "A" { ${ball} controls { jump: { geometry: "https://x.example/a.glb" color: "url(x.png)" } } }`).scene)).not.toMatch(/example|png/);
  });
  it('the house AI is told about it in words the language has', () => {
    const [, block] = /(controls \{ moves.*\})/.exec(studioGuide())!;
    expect(read(`composition "A" { ${ball} ${block} }`).missing).toEqual([]);
  });
  it('the choices are the moves and ways the language has, and its shapes are ones the window draws', () => {
    const { moves, show } = controlChoices(null);
    expect(moves.map(({ id }) => id)).toEqual([...CONTROL_MOVES]);
    expect(show.map(({ id }) => id).sort()).toEqual([...CONTROL_SHOWS].sort());
    for (const shape of CONTROL_GEOMETRIES) expect(SHAPES).toContain(shape);
  });
  it('the choices are on the page while walking', () => {
    const page = readFileSync(path.join(__dirname, '../pages/index.tsx'), 'utf8');
    for (const kind of ['moves', 'show', 'until']) expect(page).toContain(`setControl('${kind}', item.id)`);
  });
});
