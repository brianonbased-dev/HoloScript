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

import { WINDOW_CAN } from '../../r3f-renderer/src/utils/ways';
import { CONTROL_GEOMETRIES, CONTROL_SHOWS } from '../../core/src/compiler/SceneControlWords';
import * as SceneWays from '../../core/src/compiler/SceneWays';
import { MOVES as LANGUAGE_MOVES } from '../../core/src/traits/ways/ViewsAndMoves';
import { BEACH_CODE } from '../lib/beach';
import { MOVES, WALK_AROUND, chooseControl, controlChoices } from '../lib/controls';
import { readScene } from '../lib/sceneFromCode';
import { STARTER_CODE } from '../lib/starterWorkspace';
import { SHAPES, WAY_MOVES, WAY_VIEWS, studioGuide } from '../lib/whatStudioShows';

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
  'a decoy in words and notes': `// controls { show: "none" } way "A" { @moves { fly } }\ncomposition "A" {\n  text "Sign" { text: 'way "Do" { @moves { fly } }' position: [0, 2, 0] }\n  way "Do" /* this */ {\n    // @moves { fly }\n    icon: "star"\n    @body {}\n    @moves /* these */ {\n      walk\n      // jump\n      run\n      jump: { label: "Hop" /* } */ }, crouch // last\n    }\n  }\n  controls /* these */ {\n    show: /* how */ 'shapes'\n  }\n  ${ball}\n}`,
  'two worlds, each its own': `composition "A" { ${ball} ${door('B')} way "Hop" { @body {} @moves { walk, jump, } } controls { show: "icons" } }\ncomposition "B" { ${ball} way "Soar" { @body {} @moves { walk, fly } } controls { until: 3 } }`,
  'a second Way, before the one they start in': `composition "A" { way "Other" { @body {} @moves { fly, jump } } way "Mine" { @body {} } start_way: "mine" ${ball} controls { show: "shapes" } }`,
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
      const rest = (text: string) => text.replace(/\n? *controls \{ show: "\w+" until: (?:"\w+"|\d+) \}/, '').replace(/\n? *way "Walk around" \{ icon: "walk" @body \{\} @moves \{[^}]*\} \}/, '').length;
      if (name === 'no block' || name === 'starter') expect(rest(now.code)).toBe(code.length);
    });
  }
  it('is ticked, and pressing a move again takes it away', () => {
    const start = { code: SCENES['no block'], scene: read(SCENES['no block']).scene };
    expect(ticks(start.scene)).toEqual(['run', 'jump', 'icons', 'used']);
    const fly = chooseControl(start.code, start.scene, 'moves', 'fly');
    expect(fly.code).toContain('@moves { walk, run, jump, fly }');
    expect(ticks(fly.scene)).toEqual(['run', 'jump', 'fly', 'icons', 'used']);
    const ten = chooseControl(fly.code, fly.scene, 'until', '10');
    expect(ten.code).toContain('until: 10');
    expect(ticks(chooseControl(ten.code, ten.scene, 'moves', 'jump').scene)).toEqual(['run', 'fly', 'icons', '10']);
  });
  it('of what people do goes into the Way they start in, and leaves the notes and the other Ways', () => {
    const code = SCENES['a decoy in words and notes'];
    const less = chooseControl(code, read(code).scene, 'moves', 'jump');
    expect(less.code).not.toContain('Hop');
    expect(less.code).toContain('// jump');
    const more = chooseControl(less.code, less.scene, 'moves', 'fly');
    expect(more.code).toContain('crouch, fly // last');
    expect(chooseControl(more.code, more.scene, 'moves', 'fly').code).toContain('crouch // last');
    const second = SCENES['a second Way, before the one they start in'];
    expect(chooseControl(second, read(second).scene, 'moves', 'jump').code).toContain('way "Other" { @body {} @moves { fly, jump } } way "Mine" { @moves { jump } @body {} }');
  });
  it('is not there where people do not walk', () => {
    for (const way of ['@view { kind: "overview" }', '@body { of: "Ball" }'])
      expect(controlChoices(read(`composition "A" { ${ball} way "W" { ${way} } }`).scene).moves).toEqual([]);
  });
  it('of a move, where people are seen from behind, leaves how they are seen, the other Ways and their locks', () => {
    const code = `composition "A" { ${ball} way "W" { @body {} @view { kind: "third_person", also: ["first_person"] } @moves { walk } } way "Later" { locked_until: "reach:Ball" @view { kind: "overview" } } }`;
    const before = read(code).scene as { ways: { moves: { name: string }[] }[] };
    const { code: next } = chooseControl(code, before, 'moves', 'jump');
    const after = read(next).scene as typeof before;
    expect(after.ways[0].moves.map(({ name }) => name)).toEqual(['walk', 'jump']);
    expect({ ...after.ways[0], moves: [] }).toEqual({ ...before.ways[0], moves: [] });
    expect(after.ways[1]).toEqual(before.ways[1]);
    expect(after.ways[1]).toMatchObject({ lockedUntil: { how: 'reach', what: 'Ball' } });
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
    const next = chooseControl(code, read(code).scene, 'show', 'shapes');
    const moved = chooseControl(next.code, next.scene, 'moves', 'prone');
    const { controls, ways, children } = moved.scene as { controls: unknown; ways: { moves: { name: string }[] }[]; children: { type: string; controls?: unknown; ways?: { moves: { name: string }[] }[] }[] };
    const other = children.find(({ type }) => type === 'World')!;
    expect([controls, other.controls]).toMatchObject([{ show: 'shapes' }, { show: 'shapes' }]);
    expect([ways, other.ways!].map(([way]) => way.moves.map(({ name }) => name))).toEqual([['walk', 'jump', 'prone'], ['walk', 'fly']]);
  });
  it('that is not one changes nothing', () => {
    const scene = read(BEACH_CODE).scene;
    for (const [kind, id] of [['moves', 'swim'], ['show', '" } x {'], ['until', '-1'], ['colour', 'red'], ['show', 3]])
      expect(chooseControl(BEACH_CODE, scene, kind, id)).toEqual({ code: BEACH_CODE, scene });
  });
});

describe('controls in a scene', () => {
  const all = (inside: string) => read(`composition "A" { ${ball} ${inside} }`).missing;
  it('all of a good block shows, and what cannot be followed is named', () => {
    expect(all('controls { show: "shapes" until: 8 jump: { geometry: "star" } }')).toEqual([]);
    expect(all('controls { show: "none" jump: { geometry: "dragon" } }')).toEqual(['"show" in the controls', '"jump geometry" in the controls']);
    expect(all('object "Box" { geometry: "cube" controls { show: "shapes" } }').join()).toMatch(/controls/);
  });
  it('all of a Way the window can do shows, and what it cannot is named', () => {
    expect(all('way "Go" { icon: "star" @body {} @view { kind: "first_person" } @moves { walk, run, jump, crouch, prone, fly, interact } } start_way: "Go"')).toEqual([]);
    expect(all('way "Go" { @body {} @view { kind: "first_person", also: "third_person" } @moves { walk, swim, knead: { label: "Knead", icon: "hands" } } } way "Tour" { }')).toEqual([
      'swimming in the Way "Go"', 'what "Knead" does (it has its button)',
    ]);
    expect(all('object "Nut" { geometry: "sphere" @viewable { inside: [0, 0, 0] } } way "Be the nut" { @body { of: "Nut", control: "ride" } @view { kind: "inside" } }')).toEqual([]);
    expect(all('way "Go" { @body {} @moves { walk } } way "Later" { locked_until: "move:walk" @view { kind: "overview", also: ["free"] } @moves { swim } }')).toEqual(['swimming in the Way "Later"']);
    expect(all('way "Bad" { @view { kind: "first_person" } }')).toEqual(['Way "Bad" has a first person view but no body to see from']);
    expect(read(`composition "A" { ${ball} ${door('B')} } composition "B" { ${ball} way "Go" { @body {} @moves { swim } } }`).missing).toEqual(['swimming in the Way "Go"']);
  });
  it('a file in it is not sent to the window', () => {
    expect(JSON.stringify(read(`composition "A" { ${ball} controls { jump: { geometry: "https://x.example/a.glb" color: "url(x.png)" } } }`).scene)).not.toMatch(/example|png/);
  });
  it('the house AI is told about it in words the language has', () => {
    const [, way] = /(way "Walk around" \{.*\})/.exec(studioGuide())!;
    const [, block] = /(controls \{ show.*\})/.exec(studioGuide())!;
    const { scene, missing } = read(`composition "A" { ${ball} ${way} ${block} }`);
    expect(missing).toEqual([]);
    expect((scene as { ways: { moves: unknown[] }[] }).ways[0].moves).toHaveLength(WAY_MOVES.length);
  });
  it('the choices are the moves and ways the language has, and its shapes are ones the window draws', () => {
    const { moves, show } = controlChoices(null);
    expect(moves.map(({ id }) => id)).toEqual(WAY_MOVES.filter((name) => name !== 'walk'));
    for (const [name, label, icon] of MOVES) expect(LANGUAGE_MOVES[name]).toMatchObject({ label, icon });
    expect(WALK_AROUND).toEqual(SceneWays.WALK_AROUND);
    expect({ views: WAY_VIEWS, moves: WAY_MOVES }).toEqual(WINDOW_CAN);
    expect(show.map(({ id }) => id).sort()).toEqual([...CONTROL_SHOWS].sort());
    for (const shape of CONTROL_GEOMETRIES) expect(SHAPES).toContain(shape);
  });
  it('the choices are on the page while walking', () => {
    const page = readFileSync(path.join(__dirname, '../pages/index.tsx'), 'utf8');
    for (const kind of ['moves', 'show', 'until']) expect(page).toContain(`setControl('${kind}', item.id)`);
  });
});
