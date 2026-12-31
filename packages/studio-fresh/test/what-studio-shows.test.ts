/**
 * Studio never passes over a word it cannot show (lib/whatStudioShows.ts).
 *
 *   1. The 33 asks of 2026-12-22, frozen (the asks, not the answers): the ones the window gets
 *      right are not mentioned, and each it gets wrong or ignores is named. 10 were right that
 *      day; step 2 made it 25.
 *   2. A word nobody listed, a misspelled one, and one the parser leaves out are named too.
 *   3. The list is the renderer's own: a shape, movement or light on it is one the renderer
 *      draws, and none the renderer draws is missing from it.
 *   4. The house AI is sent the same list, for a build and for a change, and is told how to
 *      say what it left out.
 *   5. The page says it: built, changed, "same scene" and "nothing to see" answers.
 *
 * The house AI here is a stand-in: that the real one follows the list is not shown by this.
 */
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { SCENE_MOTIONS } from '../../core/src/compiler/SceneMotion';
import { MATERIAL_PRESETS } from '../../core/src/compiler/SceneIRCompiler';
import { resolveMaterial } from '../../core/src/compiler/render-modules/material-registry';
import { sceneIRRenderableKind } from '../../r3f-renderer/src/components/HoloSceneIRRenderer';
import { getGeometry } from '../../r3f-renderer/src/utils/materialUtils';
import { bodyOf } from '../../r3f-renderer/src/utils/sceneBodies';
import { airOf, warmthOf } from '../../r3f-renderer/src/utils/heat';
import { windOf } from '../../r3f-renderer/src/utils/wind';
import { sceneForWindow } from '../../r3f-renderer/src/utils/sceneForWindow';
import { SKY_WORDS, skyNamed } from '../../r3f-renderer/src/utils/skies';
import { readScene } from '../lib/sceneFromCode';
import { MSG_BUILT, MSG_CHANGED, changeOutcomeOf, outcomeOf } from '../lib/useBuild';
import { LIGHTS, MATERIALS, MAX_NAMED, MOTIONS, NOT_YET, SHADOW, SHAPES, SKIES, notShown, notShownNote, studioGuide } from '../lib/whatStudioShows';
import buildRoute from '../pages/api/build';

const scene = (body: string) => `composition "T" {\n${body}\n}`;
const ball = (more = '') => `object "Ball" {\n  geometry: "sphere"\n  position: [0, 1, 0]\n  color: "#cc3333"\n  ${more}\n}`;
const shape = (word: string) => `object "S" {\n  geometry: "${word}"\n  scale: 1.6\n  color: "#cc3333"\n}`;

/** What was asked, how it is written, and what the page must name ('' = the window gets it right). */
const ASKS: Array<[string, string, string]> = [
  ['make it blue', ball().replace('#cc3333', '#2255cc'), ''],
  ['make it glow', ball('emissive: "#ff0000"\n  emissiveIntensity: 2'), ''],
  ['see-through, by word', ball('@transparent'), ''],
  ['see-through, by number', ball('opacity: 0.3'), ''],
  ['a doughnut', shape('torus'), ''],
  ['a lamp lights it', `${ball()}\nlight "Lamp" {\n  type: "point"\n  color: "#33ff33"\n  intensity: 20\n  position: [1, 2, 2]\n}`, ''],
  ['six from one template', `template "T" {\n  geometry: "sphere"\n  scale: 0.6\n}\n${[0, 1, 2, 3, 4, 5].map((i) => `object "b${i}" using "T" { position: [${i - 2.5}, 1, 0] }`).join('\n')}`, ''],
  ['bounce', ball('animate: "bounce"'), ''],
  ['spin', ball('animate: "spin"'), ''],
  ['sway', ball('animate: "sway"'), ''],
  ['shiny metal', ball('metallic: 1\n  roughness: 0.1'), ''],
  ['a cone', shape('cone'), ''],
  ['a star', shape('star'), ''],
  ['a heart', shape('heart'), ''],
  ['flat ground', `${ball()}\nobject "G" {\n  geometry: "plane"\n  scale: 6\n}`, ''],
  ['a sign that says HELLO', `${ball()}\ntext "Sign" {\n  text: "HELLO"\n}`, ''],
  ['night sky', `environment { skybox: "night" }\n${ball()}`, ''],
  ['sunset sky', `environment { skybox: "sunset" }\n${ball()}`, ''],
  ['foggy', `environment { fog: { color: "#ffffff", near: 2, far: 9 } }\n${ball()}`, ''],
  ['shadow on the floor', ball('cast_shadows: true'), ''],
  ['rain', ball('@particle'), 'rain'],
  ['float gently', ball('animate: "float"'), ''],
  ['pulse', ball('animate: "pulse"'), ''],
  ['flicker', ball('animate: "flicker"'), ''],
  ['back and forth', ball('animate: "oscillate"'), ''],
  ['move along a path', ball('animation "go" { property: "position.x", from: -2, to: 2, duration: 1000 }'), 'the animation "go" of "Ball"'],
  ['fall down', ball('@physics'), ''],
  ['turn blue on click', ball('on_click { color: "#2255cc" }'), 'reacting to a click'],
  ['turn blue on click, by states', `${ball()}\nstate_machine "s" {\n  initial: "red"\n  state "red" {\n    transitions: [\n      {\n        target: "blue"\n        event: "click"\n      }\n    ]\n  }\n  state "blue" { color: "#2255cc" }\n}`, 'changing from one state to another'],
  ['pick it up', ball('@grabbable'), 'picking things up'],
  ['light up when pointed at', ball('@hoverable'), 'reacting when pointed at'],
  ['see it from above', `${ball()}\ncamera "perspective" {\n  position: [0, 9, 0.1]\n  look_at: [0, 0, 0]\n}`, ''],
  ['change after a moment', `${ball()}\ntimeline "t" {\n  autoplay: true\n  0.5: animate "Ball" { scale: 2 }\n}`, 'changes over time'],
];

describe('found on 2026-12-22 while measuring "on top of": words that were passed over', () => {
  it('names an ability written before the {, as it does one written inside', () => {
    expect(notShown(scene('object "Lamp" @on_top_of("Table") {\n  geometry: "sphere"\n}'))).toEqual(['the ability "on top of"']);
    expect(notShown(scene('object "Lamp" @wobblefoo @glowing {\n  geometry: "sphere"\n}'))).toEqual(['the ability "wobblefoo"']);
    expect(notShown(scene('object "Rain" @particle(count: 5) {\n  geometry: "sphere"\n}'))).toEqual(['rain, smoke, sparks and other particles']);
  });

  it('names a place, turn or size given in words', () => {
    expect(notShown(scene('object "Lamp" {\n  geometry: "sphere"\n  position: "on top of Table"\n}'))).toEqual(['the position "on top of table"']);
    expect(notShown(scene('object "Lamp" {\n  geometry: "sphere"\n  position: on_top_of("Table")\n}'))).toEqual(['the position "on top of"']);
    expect(notShown(scene('object "Lamp" {\n  geometry: "sphere"\n  scale: "huge"\n}'))).toEqual(['the scale "huge"']);
  });

  it('control: the same things written so the window can follow are not mentioned', () => {
    expect(notShown(scene('object "Lamp" {\n  geometry: "sphere"\n  scale: 2\n  scale_parts: true\n}'))).toEqual([]);
    expect(notShown(scene('object "Lamp" @glowing @clickable {\n  geometry: "sphere"\n  position: [0, 1, 0]\n  scale: 2\n  on_click() { this.color = "#2255cc" }\n}'))).toEqual([]);
  });
});

describe('what a click remembers', () => {
  const flip = 'state.on = !state.on\n if (state.on) { this.color = "#2255cc" } else { this.color = "#cc3333" }';
  const said = (body: string) => notShownNote(readScene(scene(body)).missing);
  it.each([
    ['its own', ball(`state { on: false }\n on_click() {\n ${flip}\n }`)],
    ['the scene\'s', `state { on: false }\n${ball(`on_click() {\n ${flip}\n }`)}`],
    ['a template\'s', `template "T" {\n geometry: "sphere"\n state { on: false }\n on_click() {\n ${flip}\n }\n}\nobject "Ball" using "T" { position: [0, 1, 0] }`],
  ])('%s: nothing is missing', (_whose, body) => {
    expect(said(body)).toBe('');
  });
  it('a count is named, and a state machine still is', () => {
    expect(said(ball('state { n: 0 }\n on_click() {\n state.n = state.n + 1\n this.scale = 2\n }'))).toContain('the way "Ball" asks');
    expect(said(`${ball()}\nstate "red" { color: "#f00" }`)).toContain('changing from one state to another');
  });
});

describe('rule 1: the 33 asks', () => {
  it('are 33: 26 the window gets right and 7 it does not', () => {
    expect(ASKS).toHaveLength(33);
    expect(ASKS.filter(([, , named]) => !named)).toHaveLength(26);
  });
  it.each(ASKS)('%s', (_ask, body, named) => {
    const reading = readScene(scene(body));
    expect(reading.ok, 'Studio reads it').toBe(true);
    const missing = reading.ok ? reading.missing : [];
    if (!named) expect(missing).toEqual([]);
    else {
      expect(missing).toHaveLength(1);
      expect(missing[0]).toContain(named);
    }
  });
});

describe('a movement the scene spells out', () => {
  it.each([
    ['move from side to side', ball('animation "go" { property: "position.x", from: -2, to: 2, duration: 1000, loop: infinite }'), ''],
    ['fade in and out', ball('animation: { property: "opacity" from: 1 to: 0.2 loop: infinite }'), ''],
    ['turn slowly, on the trait', ball('@animated(property: "rotation.y", from: 0, to: 360, duration: 8, loop: infinite)'), ''],
    ['open when clicked', ball('animation "open" { property: "position.y" from: 1 to: 3 duration: 1 }\n  on_click() { animate "Ball" { animation: "open" } }'), ''],
    ['a movement nothing starts', ball('animation "open" { property: "position.y" from: 1 to: 3 duration: 1 }'), 'the animation "open" of "Ball"'],
    ['a movement of something it does not have', ball('animation "wave" { property: "bone.arm" from: 0 to: 1 duration: 1 loop: infinite }'), 'the animation "wave" of "Ball"'],
    ['a movement by a word there is none of', ball('@animated(animation: "moonwalk")'), 'an animation of "Ball"'],
    ['open what has no such movement', ball('on_click() { animate "Ball" { animation: "open" } }'), 'reacting to a click the way "Ball" asks'],
    ['fall and move by itself', ball('@physics\n  animation "go" { property: "position.x", from: -2, to: 2, duration: 1000, loop: infinite }'), 'falling for "Ball", which has a movement of its own'],
    ['a path to follow', `${ball()}\npath "p" {\n  points: 3\n}`, 'moving along a path'],
    ['a bare @animated', ball('@animated'), 'this kind of movement'],
  ])('%s', (_what, body, named) => {
    const reading = readScene(scene(body));
    expect(reading.ok && reading.missing).toEqual(named ? [expect.stringContaining(named)] : []);
  });
  it('is what the guide shows how to write', () => {
    const lines = studioGuide().split('\n').filter((l) => /^  animation "/.test(l));
    expect(lines).toHaveLength(2);
    const reading = readScene(scene(ball(`${lines.join('\n')}\n  on_click() { animate "Ball" { animation: "open" } }`)));
    expect(reading.ok && reading.missing).toEqual([]);
  });
});

describe('rule 2: a word is named unless the list says the window draws it', () => {
  it.each([
    ['a misspelled setting', ball('colr: "#f00"'), 'the setting "colr"'],
    ['a misspelled ability', ball('@grabbbable'), 'the ability "grabbbable"'],
    ['a shape that is not one', shape('dragon'), 'a dragon (it comes out as a box)'],
    ['a block the parser leaves out', `rain { amount: 3 }\n${ball()}`, 'rain'],
    ['a setting the parser leaves out', `fog: true\n${ball()}`, 'fog'],
    ['fog with no colour or distances', `environment { fog: true }\n${ball()}`, 'fog written this way'],
    ['a sky nobody drew', `environment { skybox: "underwater" }\n${ball()}`, 'the sky "underwater"'],
    ['writing kept inside another thing', ball('text "t" { text: "HI" }'), 'writing on a thing'],
    ['a flat camera', `${ball()}\ncamera "orthographic" { position: [0, 5, 0] }`, 'camera'],
    ['a sky with an unknown setting', `environment { skybox: "night" moons: 2 }\n${ball()}`, 'the setting "moons"'],
    ['a block nobody listed', `volcano "v" { heat: 3 }\n${ball()}`, 'the word "volcano"'],
    ['a block inside an object', ball('lava { heat: 3 }'), 'the word "lava"'],
    ['a material nobody listed', ball('material: "cheese"'), 'the material "cheese"'],
    ['a material that changes nothing', ball('material: "velvet"'), 'the material "velvet"'],
    ['a setting inside a material', ball('material: { color: "#fff", bumpy: 1 }'), 'the setting "bumpy"'],
    ['something inside a group', `spatial_group "g" {\n  position: [1, 0, 0]\n  ${shape('dragon')}\n}`, 'a dragon'],
    ['something inside a scene block', `scene "s" {\n  ${shape('dragon')}\n}`, 'a dragon'],
    ['something in a template', `template "T" {\n  geometry: "dragon"\n}\nobject "a" using "T" { scale: 2 }`, 'a dragon'],
    ['a template that is not there', `object "a" using "Nope" { scale: 2 }\n${ball()}`, 'the template "Nope"'],
    ['repeating by rule', `for i in [1, 2] {\n  ${ball()}\n}`, 'repeating things by rule'],
  ])('%s', (_what, body, named) => {
    expect(notShown(scene(body)).join('\n')).toContain(named);
  });

  it('is not fooled by words in names, in writing or in comments', () => {
    expect(notShown(scene(`// a star, some fog\n/* rain { } */\n${ball().replace('"Ball"', '"rain { fog: 1 } @physics"')}`))).toEqual([]);
  });
  it('lets sums, short forms, degrees and notes for people through', () => {
    expect(
      notShown(scene('sphere "S" { color: "#f00" position: [1, 0 + 2, -1.5] scale: 2 * 3 rotation: [0, 270, 0] description: "x" }\npoint_light "p" { intensity: 2 }'))
    ).toEqual([]);
  });
  it('passes on what the AI says it left out, as plain short words', () => {
    expect(notShown(scene(`// can't show: rain, <b>loud</b> music\n${ball()}`))).toEqual(['rain', 'b loud b music']);
    expect(notShown(scene(`// can't show: ${'x'.repeat(500)}\n${ball()}`))[0]).toHaveLength(60);
    // Only a comment counts, not a name that looks like one.
    expect(notShown(scene(ball().replace('"Ball"', '"// can\'t show: rain"')))).toEqual([]);
  });
  it('counts what it does not name', () => {
    const many = Array.from({ length: MAX_NAMED + 3 }, (_, i) => `thing ${i}`);
    expect(notShownNote(many)).toContain('; and 3 more.');
    expect(notShownNote(many.slice(0, MAX_NAMED))).not.toContain('more');
    expect(notShownNote([])).toBe('');
  });
});

describe('clicking and pointing (step 3): it reacts, or the page says it does not', () => {
  const blue = 'this.color = "#2255cc"';
  const heads = ['on_click()', 'on_click', 'on_click:', 'onClick()', 'onClick', 'onClick:', 'on_hover_enter()', 'onHoverEnter:', 'on_hover_exit', 'onHoverExit()'];
  const places: Array<[string, (inside: string) => string]> = [
    ['a thing', (inside) => ball(inside)],
    ['a thing in a group', (inside) => `spatial_group "g" {\n${ball(inside)}\n}`],
    ['a template', (inside) => `template "T" {\n  geometry: "cube"\n  ${inside}\n}\nobject "Ball" using "T" { scale: 2 }`],
    ['a sign', (inside) => `object "Ball" {\n  geometry: "text"\n  text: "GO"\n  ${inside}\n}`],
    ['an orb', (inside) => `orb "Ball" {\n  color: "#cc3333"\n  ${inside}\n}`],
    ['a short-form shape', (inside) => `sphere "Ball" {\n  color: "#cc3333"\n  ${inside}\n}`],
    ['a short-form sign', (inside) => `text "Ball" {\n  text: "GO"\n  ${inside}\n}`],
    ['a light', (inside) => `${ball()}\nlight "L" {\n  type: "point"\n  ${inside}\n}`],
    ['a group', (inside) => `spatial_group "g" {\n${ball()}\n  ${inside}\n}`],
    ['the scene itself', (inside) => `${ball()}\n${inside}`],
    ['a part of a thing', (inside) => ball(`object "Ear" {\n  geometry: "cube"\n  ${inside}\n}`)],
  ];
  const reacts = (scene: unknown) => JSON.stringify(scene).includes('"whenThen":');
  it.each(places)('in %s, every spelling either reacts or is named, never neither or both', (where, put) => {
    let worked = 0;
    for (const head of heads) {
      const reading = readScene(scene(put(`${head} { ${blue} }`)));
      if (!reading.ok) continue; // Studio could not read it, says so, and shows nothing.
      expect(reacts(reading.scene), head).toBe(!/reacting/.test(reading.missing.join()));
      if (reacts(reading.scene)) worked++;
    }
    const works = ['a thing', 'a thing in a group', 'a template', 'a sign', 'an orb', 'a part of a thing'].includes(where);
    expect(worked).toBe(works ? heads.length : 0);
  });
  it.each([
    ['a function', 'on_click() { play_sound("ding") }', 'reacting to a click the way "Ball" asks'],
    ['a web address', 'on_click() { window.open("https://example.com") }', 'reacting to a click the way "Ball" asks'],
    ['an endless loop', 'on_click() { while (true) { this.color = "#00f" } }', 'reacting to a click the way "Ball" asks'],
    ['a pointing one', 'on_hover_enter() { boom() }', 'reacting when pointed at the way "Ball" asks'],
    ['words with nothing to do', '@clickable', 'reacting to a click'],
    ['pointing with nothing to do', '@hoverable', 'reacting when pointed at'],
    ['another spelling', 'on_tap() { this.scale = 2 }', 'reacting to a click'],
    ['a name for a reaction', 'on_click: "turn_blue"', 'reacting to a click'],
    ['a reaction with a name', 'on_click "x" { this.scale = 2 }', 'reacting to a click'],
    ['picking up', 'on_grab() { this.scale = 2 }', 'picking things up'],
  ])('%s is named and never runs', (_what, inside, named) => {
    const reading = readScene(scene(ball(inside)));
    expect(reading.ok).toBe(true);
    if (!reading.ok) return;
    expect(reading.missing).toEqual([named]);
    expect(reacts(reading.scene)).toBe(false);
    expect(JSON.stringify(reading.scene)).not.toContain('example.com');
  });
  it('@clickable next to a click that works is not named', () => {
    const reading = readScene(scene(ball(`@clickable\n  @hoverable\n  on_click() { ${blue} }\n  on_hover_enter() { this.scale = 2 }`)));
    expect(reading.ok && reading.missing).toEqual([]);
  });
  it('the AI\'s name for a thing goes on the page as plain short words', () => {
    const reading = readScene(scene(ball('on_click() { boom() }').replace('"Ball"', `"<b>${'x'.repeat(200)}"`)));
    expect(reading.ok && reading.missing[0]).toMatch(/^reacting to a click the way "b x+" asks$/);
    expect(reading.ok && reading.missing[0].length).toBeLessThan(110);
  });
  it('hiding a thing shows', () => {
    // On a group the compiler drops the word, so there it is named instead.
    const group = readScene(scene(`spatial_group "g" {\n  visible: false\n  ${ball()}\n}`));
    expect(group.ok && group.missing).toEqual(['hiding a whole group']);
    for (const body of [ball('visible: false'), 'object "Ball" {\n  geometry: "text"\n  text: "GO"\n  visible: false\n}']) {
      const reading = readScene(scene(`${body}\nobject "Box" { geometry: "cube" }`));
      expect(reading.ok && reading.missing).toEqual([]);
      expect(JSON.stringify(sceneForWindow((reading as { scene: never }).scene))).not.toContain('"Ball"');
    }
  });
  it('every click line in the guide is one that works', () => {
    const lines = studioGuide().split('\n').filter((l) => /^  (?:state .*)?on_(?:click|hover)/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(lines.filter((l) => l.includes('state {'))).toHaveLength(1);
    for (const line of lines) {
      // The door's own `animation "open"` is in the guide a few lines above.
      const reading = readScene(scene(`${ball(line)}\nobject "Lamp" { geometry: "cone" }\nobject "Door" { geometry: "cube" animation "open" { property: "rotation.y" from: 0 to: 90 duration: 1 autoplay: true } }`));
      expect(reading.ok && reading.missing, line).toEqual([]);
      expect(reading.ok && reacts(reading.scene), line).toBe(true);
    }
    expect(studioGuide()).not.toMatch(/Do not use[^\n]*click/);
  });
});

describe('on top of and next to (step 4): it is put there, or the page says it is not', () => {
  const table = 'object "Table" {\n  geometry: "box"\n  position: [2, 0.5, 0]\n}';
  const lamp = (more: string) => scene(`${table}\nobject "Lamp" {\n  geometry: "sphere"\n  ${more}\n}`);
  const missing = (code: string) => {
    const reading = readScene(code);
    expect(reading.ok).toBe(true);
    return reading.missing;
  };

  it('puts it there and mentions nothing', () => {
    const reading = readScene(lamp('on_top_of: "Table"'));
    expect(reading).toMatchObject({ ok: true, missing: [] });
    expect(JSON.stringify(reading)).toContain('"position":[2,1.5,0]');
    expect(missing(lamp('next_to: ["Table", "left"]'))).toEqual([]);
    expect(missing(scene(`${table}\nsphere "Lamp" { on_top_of: "Table" }`))).toEqual([]);
  });

  it('names what it could not do, by the names the scene uses', () => {
    expect(missing(lamp('on_top_of: "Tabel"'))).toEqual(['putting "Lamp" on top of "Tabel"']);
    expect(missing(lamp('next_to: "Chair"'))).toEqual(['putting "Lamp" next to "Chair"']);
    expect(missing(lamp('next_to: ["Table", "above"]'))).toEqual(['putting "Lamp" next to "Table"']);
    expect(missing(lamp('on_top_of: 4'))).toEqual(['putting "Lamp" on top of something']);
    expect(missing(lamp('next_to: "Table"\n  position: [9, 9, 9]'))).toEqual(['the position of "Lamp" (next to sets it)']);
    expect(missing(lamp('on_top_of: "<b>x</b>"'))).toEqual(['putting "Lamp" on top of "b x b"']);
  });

  it('names the words where they are not followed: on a light, a group or writing, and as an ability', () => {
    expect(missing(`${lamp('')}`.replace(/\}$/, 'light "Sun" { type: "point" on_top_of: "Table" }\n}'))).toEqual(['the setting "on top of"']);
    expect(missing(`${lamp('')}`.replace(/\}$/, 'spatial_group "G" { next_to: "Table" }\n}'))).toEqual(['the setting "next to"']);
    expect(missing(lamp('@on_top_of("Table")'))).toEqual(['the ability "on top of"']);
  });

  it('every place line in the guide is one that works', () => {
    const lines = studioGuide().split('\n').filter((l) => /^\s+(?:on_top_of|next_to):/.test(l));
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const line of lines) {
      const code = scene(`${table}\nobject "Plate" {\n  geometry: "cylinder"\n  scale: 0.2\n  on_top_of: "Table"\n}\nobject "Cup" {\n  geometry: "box"\n  scale: 0.1\n${line}\n}`);
      expect(missing(code), line).toEqual([]);
    }
  });
});

describe('rule 3: the list is what the renderer draws', () => {
  const drawn = (word: string) => (getGeometry(word, 1) as { type: string }).type;
  it('every shape on it has its own drawing, and every shape with one is on it', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const word of SHAPES) if (word !== 'cube' && word !== 'box') expect(drawn(word), word).not.toBe('boxGeometry');
    expect(drawn('dragon')).toBe('boxGeometry'); // the control: what an unknown shape comes out as
    const source = readFileSync(path.join(__dirname, '../../r3f-renderer/src/utils/materialUtils.tsx'), 'utf8');
    expect([...source.matchAll(/^ {4}case '(\w+)':/gm)].map((m) => m[1]).sort()).toEqual([...SHAPES].sort());
  });
  it('every way it lets a thing ask for a shadow makes one, and a light is not one of them', () => {
    const shadowOf = (line: string) => {
      const reading = readScene(scene(ball(line)));
      expect(reading.ok && reading.missing, line).toEqual([]);
      const drawn = sceneForWindow((reading as { scene: never }).scene);
      return drawn.children!.find((n) => n.id === 'Ball')!.props.sceneShadow;
    };
    const casts = SHADOW.filter((word) => word.startsWith('cast'));
    expect(casts).toHaveLength(4);
    for (const line of [...casts.map((word) => `${word}: true`), '@shadow', '@cast_shadow']) expect(shadowOf(line), line).toEqual({ cast: true, receive: true });
    for (const word of SHADOW.filter((w) => w.startsWith('receive'))) expect(shadowOf(`cast_shadows: true\n  ${word}: false`), word).toEqual({ cast: true, receive: false });
    expect(notShown(scene(`light "L" { type: "point" castShadow: true }\n${ball()}`)).join()).toContain('shadows');
  });
  it('the movements are the language\'s', () => {
    expect([...MOTIONS]).toEqual([...SCENE_MOTIONS]);
  });
  it('every light word gives its own kind of light, and one the renderer has', () => {
    const kinds = new Set<string>();
    for (const word of LIGHTS) {
      const reading = readScene(scene(`light "L" { type: "${word}" }\n${ball()}`));
      const nodes = (reading.ok ? (reading.scene as { children: Array<{ id?: string; type: string }> }).children : []);
      const type = nodes.find((n) => n.id === 'L')?.type ?? '';
      expect(sceneIRRenderableKind(type), word).toBe('light');
      kinds.add(type);
    }
    // The compiler turns a light word it does not know into a directional light.
    expect(kinds.size).toBe(LIGHTS.length);
    expect(sceneIRRenderableKind('fog')).toBe('group'); // the control: drawn as nothing
  });
  it('a lamp written as an object is a lamp, in both spellings', () => {
    for (const word of LIGHTS.flatMap((kind) => [kind, `${kind}_light`])) {
      for (const block of ['light', 'object']) {
        const reading = readScene(scene(`${block} "L" { type: "${word}" intensity: 0.5 color: "#ffeedd" }\n${ball()}`));
        expect(reading.ok && reading.missing, `${block} ${word}`).toEqual([]);
        const nodes = (reading as { scene: { children: Array<{ id?: string; type: string }> } }).scene.children;
        expect(sceneIRRenderableKind(nodes.find((n) => n.id === 'L')!.type), `${block} ${word}`).toBe('light');
      }
    }
    // The controls: no such lamp, a lamp's words on a shape, and a shape's words on a lamp.
    expect(notShown(scene('object "L" { type: "traffic_light" }')).join()).toContain('traffic light');
    expect(notShown(scene('object "L" { geometry: "cube" intensity: 2 }'))).toEqual(['the setting "intensity"']);
    expect(notShown(scene('object "L" { type: "point_light" roughness: 1 }'))).toEqual(['the setting "roughness"']);
    expect(notShown(scene('object "L" { type: "point_light" on_click() { this.color = "#fff" } }')).join()).toContain('click');
  });
  it('shadows for the whole scene are there, or named', () => {
    const cast = (said: string) => {
      const reading = readScene(scene(`environment { shadows: ${said} }\n${ball()}`)) as { scene: never; missing: string[] };
      const shadow = sceneForWindow(reading.scene).children!.find((n) => n.id === 'Ball')!.props.sceneShadow as { cast: boolean } | undefined;
      return [shadow?.cast ?? false, reading.missing];
    };
    for (const said of ['true', '"pcf"', '"pcf_soft"', '"soft"']) expect(cast(said), said).toEqual([true, []]);
    expect(cast('false')).toEqual([false, []]);
    const lamp = (env: string, said = 'true') => notShown(scene(`${env}\nlight "L" { type: "point" cast_shadows: ${said} }\n${ball()}`));
    expect(lamp('environment { shadows: true }')).toEqual([]);
    expect(lamp('')).toEqual(['shadows written this way']);
    expect(lamp('environment { shadows: false }')).toEqual(['shadows written this way']);
    expect(lamp('', 'false')).toEqual([]);
    expect(cast('"purple"')).toEqual([false, ['shadows written this way']]);
  });
  it('the simplest starter HoloScript gives new people shows in full', () => {
    const starter = readFileSync(path.join(__dirname, '../../create-holoscript/templates/instant/src/scene.holo'), 'utf8');
    expect(readScene(starter)).toMatchObject({ ok: true, missing: [] });
  });
  it('every sky word on it has a sky, and every sky has a word', () => {
    expect([...SKIES].sort()).toEqual(SKY_WORDS.map(([word]) => word).sort());
    for (const word of SKIES) expect(skyNamed(`old_${word}`), word).toBeTruthy();
    expect(skyNamed('underwater')).toBeNull(); // the control
    // A file is no sky, whatever word is in its name.
    expect(notShown(scene(`environment { skybox: "hdri/dawn_pond.hdr" }\n${ball()}`))).toEqual(['the sky from a file']);
  });
  it('every material on it is one the compiler knows', () => {
    for (const word of MATERIALS) {
      expect(MATERIAL_PRESETS[word], word).toBeTruthy();
      expect(resolveMaterial(word).defaulted, word).toBe(false);
    }
  });
});

describe('falling and being solid', () => {
  it.each([
    ['@physics', []],
    ['@collidable', []],
    ['@physics @collidable', []],
    ['@physics(mass: 2, restitution: 0.5)', []],
    ['@physics { mass: 2\n friction: 0.4 }', []],
    ['@physics(type: "static")', []],
    ['@collidable(false)', []],
    ['physics: false', []],
    ['physics: true', []],
    ['physics: { type: "dynamic" mass: 2 }', []],
    ['@physics(type: "soft")', ['things that squash and bend']],
    ['physics: { type: "soft" }', ['things that squash and bend']],
    ['@physics(mass: 2, wobble: 3)', ['the setting "wobble"']],
    ['@collidable { layer: "seeds" }', ['the setting "layer"']],
    ['@soft_body', ['things that squash and bend']],
    ['@rigidbody', ['falling written this way']],
    ['mass: 3', ['falling written this way']],
    ['on_collision() { this.color = "#ff0000" }', ['something happening when things bump']],
    ['@physics\n animate: "spin"', ['falling for "Ball", which has a movement of its own']],
  ])('%s', (words, said) => {
    const read = readScene(scene(ball(words)));
    expect(read.ok && read.missing).toEqual(said);
  });

  it('writing, lamps and groups do not fall, and that is said', () => {
    for (const body of ['text "T" { text: "hi" @physics }', 'light "L" { type: "point" @physics }', 'spatial_group "G" { @physics object "B" { geometry: "box" } }', 'spatial_group "G" @physics { object "B" { geometry: "box" } }'])
      expect(notShown(scene(body)), body).toEqual(['falling written this way']);
  });

  it('the renderer takes the same words the same way', () => {
    const fallsIn = (words: string) => {
      const read = readScene(scene(ball(words)));
      return read.ok && bodyOf((read.scene as { children: { id?: string; props: Record<string, unknown> }[] }).children.find((c) => c.id === 'Ball')!.props);
    };
    expect(fallsIn('@physics(mass: 2, restitution: 0.5)')).toMatchObject({ solid: true, falls: true, mass: 2, bounce: 0.5 });
    expect(fallsIn('physics: true')).toMatchObject({ solid: true, falls: true });
    expect(fallsIn('@physics(type: "static")')).toMatchObject({ solid: true, falls: false });
    expect(fallsIn('')).toMatchObject({ solid: true, falls: false });
    for (const off of ['physics: false', '@collidable(false)', '@collidable { enabled: false }']) expect(fallsIn(off), off).toMatchObject({ solid: false, falls: false });
  });

  it('the house AI is told how to make things fall and how to let people wade', () => {
    expect(studioGuide()).toMatch(/@physics on an object that should fall/);
    expect(studioGuide()).toMatch(/physics: false/);
    expect(studioGuide()).not.toMatch(/Do not use files, physics/);
  });
});

describe('being warm', () => {
  it.each([
    ['temperature: 400', []],
    ['temperature: -5', []],
    ['temperature: 400 stays_at: true', []],
    ['stays_at: false', []],
    ['temperature: "hot"', ['the temperature "hot"']],
    ['stays_at: 400', ['the stays at "400"']],
  ])('%s', (words, said) => {
    expect(notShown(scene(ball(words)))).toEqual(said);
  });
  it.each([
    ['temperature: 5 clock: 60', []],
    ['humidity: 40', []],
    ['clock: "fast"', ['the clock "fast"']],
    ['stays_at: true', ['the setting "stays at"']],
  ])('environment { %s }', (words, said) => {
    expect(notShown(scene(`environment { ${words} }\n${ball()}`))).toEqual(said);
  });
  it('the renderer takes them, from a scene as Studio reads it', () => {
    const read = readScene(scene(`environment { skybox: "day" temperature: 5 humidity: 30 clock: 60 }\n${ball('material: "copper" temperature: 400 stays_at: true')}`));
    const nodes = (read.ok ? (read.scene as unknown as { children: { id?: string; type: string; props: Record<string, unknown> }[] }) : { children: [] }).children;
    expect(airOf(nodes.find(({ type }) => type === 'Environment')!.props)).toEqual({ temperature: 5, clock: 60, humidity: 30, asked: true });
    expect(warmthOf(nodes.find(({ id }) => id === 'Ball')!.props)).toMatchObject({ temperature: 400, stays: true, conductivity: 385 });
  });
  it('the house AI is told, and told what does not happen', () => {
    expect(studioGuide()).toMatch(/only if the request is about heat: temperature: 400/);
    expect(studioGuide()).toMatch(/Ice at 0, gold and copper melt.*"water" boils away at 100 and steams.*Wood above 350 burns.*Nothing else melts, boils or burns/);
    expect(studioGuide()).toMatch(/humidity: 80 is how damp it is in percent \(50 if not said.*puddle.*ice melts sooner in damp air/);
  });
});

describe('being on a planet', () => {
  it.each([
    ['planet: "earth" latitude: 33 start: "2027-06-21 12:00" clock: 3600', []],
    ['planet: { day: 30 year: 200 tilt: 10 gravity: 3.7 sunlight: 0.43 air: 0.6 }', []],
    ['planet: "earth" season: "summer"', ['the setting "season"']],
  ])('environment { %s }', (words, said) => {
    expect(notShown(scene(`environment { ${words} }\n${ball()}`))).toEqual(said);
  });
  it('a word that is wrong does not open, and the line it is on is named', () => {
    expect(readScene(scene(`environment { planet: "erth" }\n${ball()}`))).toMatchObject({ ok: false, line: expect.any(Number) });
  });
  it('is on what the window is given, with where and when', () => {
    const read = readScene(scene(`environment { planet: "moon" latitude: 10 }\n${ball()}`));
    expect(JSON.stringify(read)).toMatch(/"gravity":1.62.*"latitude":10/);
  });
  it('the house AI is told', () => {
    expect(studioGuide()).toMatch(/planet: "earth" \(or "moon", "mars"\), latitude: 33.*clock: 3600, which makes it a second/);
  });
});

describe('wind', () => {
  const SAID = 'direction: [0, 0, 1], strength: 20, radius: 1.5, falloff: "linear"';
  it.each([
    [`@wind(${SAID})`, []],
    ['@wind', []],
    ['@wind(strength: 4, turbulence: 0.7, gust_frequency: 0.3)', ['wind that comes and goes']],
    ['@wind(strength: 4, colour: "red")', ['the setting "colour"']],
  ])('%s', (words, said) => {
    expect(notShown(scene(ball(words)))).toEqual(said);
  });
  it('the renderer takes it, from a scene as Studio reads it, and the house AI is told', () => {
    const read = readScene(scene(ball(`@wind(${SAID})`)));
    const nodes = (read.ok ? (read.scene as unknown as { children: { id?: string; props: Record<string, unknown> }[] }) : { children: [] }).children;
    expect(windOf(nodes.find(({ id }) => id === 'Ball')!.props)).toMatchObject({ way: { x: 0, y: 0, z: 1 }, speed: 20, reach: 1.5, falloff: 'linear' });
    expect(studioGuide()).toMatch(/only if asked for wind.*@wind\(direction: \[1, 0, 0\], strength: 8, radius: 2, falloff: "linear"\).*at one side it also turns it round/);
  });
});

describe('the house build list', () => {
  const list = readFileSync(path.join(__dirname, '../HOUSE-BUILD-LIST.md'), 'utf8');
  const waiting = [...list.matchAll(/^\| \d+ \| (.+?) \|/gm)].map((m) => m[1]);
  it('has every line of NOT_YET once, and nothing else', () => {
    expect([...waiting].sort()).toEqual([...new Set(NOT_YET.values())].sort());
  });
  it('is numbered in order', () => {
    expect([...list.matchAll(/^\| (\d+) \|/gm)].map((m) => Number(m[1]))).toEqual(waiting.map((_, i) => i + 1));
  });
});

let answer = '';
let sent = '';
let ai: Server;
beforeAll(async () => {
  ai = createServer((rq, rs) => {
    let raw = '';
    rq.on('data', (d) => (raw += String(d)));
    rq.on('end', () => {
      sent = JSON.parse(raw || '{"messages":[]}').messages.map((m: { content: string }) => m.content).join('\n');
      rs.writeHead(200, { 'content-type': 'application/json' });
      rs.end(JSON.stringify({ model: 'stand-in', choices: [{ message: { content: answer }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    });
  });
  await new Promise<void>((resolve) => ai.listen(0, '127.0.0.1', resolve));
});
afterAll(async () => {
  await new Promise<void>((resolve) => ai.close(() => resolve()));
});
beforeEach(() => {
  sent = '';
  vi.stubEnv('HOLOLLAMA_URL', `http://127.0.0.1:${(ai.address() as AddressInfo).port}`);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
async function post(body: Record<string, unknown>) {
  const out: { status?: number; body?: any } = {};
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(value: unknown) {
      out.body = value;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  await buildRoute({ method: 'POST', body, headers: {}, cookies: {} } as any, res as any);
  return out;
}

describe('rule 4: the house AI gets the same list', () => {
  it('everything the guide offers is something the page would not apologise for', () => {
    const guide = studioGuide();
    const offered = (start: string) => guide.split('\n').find((l) => l.startsWith(`- ${start}: `))!.slice(start.length + 4).replace(/ \(.*|,? *with animSpeed/g, '').split(', ').filter(Boolean);
    const shapes = offered('shapes');
    expect(shapes).toContain('sphere');
    for (const word of shapes) expect(notShown(scene(shape(word))), word).toEqual([]);
    for (const word of offered('material')) expect(notShown(scene(ball(`material: "${word}"`))), word).toEqual([]);
    for (const word of offered('animate')) expect(notShown(scene(ball(`animate: "${word}"`))), word).toEqual([]);
  });
  it('every setting and ability the guide offers is one the page would not apologise for', () => {
    const line = studioGuide().split('\n').find((l) => l.startsWith('- position'))!;
    const words = line.slice(2).split(/, | with /);
    expect(words).toContain('color');
    const written = words.map((w) => (w.startsWith('@') ? w : `${w}: ${/color|emissive$/.test(w) ? '"#ffffff"' : '0.5'}`.replace('rotation in degrees: 0.5', 'rotation: [0, 45, 0]').replace(': true: 0.5', ': true')));
    expect(notShown(scene(`object "a" {\n  geometry: "cube"\n  ${written.join('\n  ')}\n}`))).toEqual([]);
  });
  it('the sign, sky, fog and camera lines are scenes the page would not apologise for', () => {
    const lines = studioGuide().split('\n').filter((l) => /^- (text|environment|camera) /.test(l));
    expect(lines).toHaveLength(3);
    for (const line of lines) expect(notShown(scene(`${line.slice(2, line.lastIndexOf(' }') + 2).replace(/ \(or .*? fog: (.*)$/, '\nenvironment { fog: $1 }')}\n${ball()}`)), line).toEqual([]);
    for (const sky of ['sunset', 'dawn', 'overcast', 'day', 'studio']) expect(SKIES).toContain(sky);
  });
  it('is sent with a build and with a change', async () => {
    answer = scene(ball());
    await post({ prompt: 'a red ball in the rain' });
    expect(sent).toContain(studioGuide());
    expect(sent).toContain('a red ball in the rain');
    answer = scene(ball('animate: "spin"'));
    await post({ prompt: 'make it spin', current: scene(ball()) });
    expect(sent).toContain(studioGuide());
    expect(sent).toContain('make it spin');
  });
});

describe('rule 5: the page says it', () => {
  it('a build with something missing', async () => {
    answer = scene(`// can't show: music\nenvironment { fog: { near: 1, thick: 2 } }\n${ball()}`);
    const { status, body } = await post({ prompt: 'x' });
    expect(status).toBe(200);
    expect(outcomeOf(true, 200, body).message).toBe('Your scene is ready. Studio can\'t show this yet: music; the setting "thick".');
    expect(changeOutcomeOf(true, 200, body, '', null).message).toBe('Your scene is changed. Studio can\'t show this yet: music; the setting "thick".');
  });
  it('a build with nothing missing says only that it is ready', async () => {
    answer = scene(ball());
    const { body } = await post({ prompt: 'x' });
    expect(body.missing).toEqual([]);
    expect(outcomeOf(true, 200, body).message).toBe(MSG_BUILT);
    expect(changeOutcomeOf(true, 200, body, '', null).message).toBe(MSG_CHANGED);
  });
  it('a change that could not be shown', async () => {
    answer = scene(`rain { amount: 3 }\n${ball()}`);
    const { status, body } = await post({ prompt: 'make it rain', current: scene(ball()) });
    expect(status).toBe(502);
    expect(body.message).toBe("The AI answered with the same scene. Nothing changed. Studio can't show this yet: rain.");
  });
  it('a scene with nothing in it Studio can show', async () => {
    answer = scene('text "Sign" { text: "" }\nrain { amount: 3 }');
    const { status, body } = await post({ prompt: 'a sign' });
    expect(status).toBe(502);
    expect(body.message).toBe("The AI answered, but its scene had nothing Studio could show. Nothing was made. Studio can't show this yet: rain.");
  });
  it('an answer without a list it can read does not claim all is well', () => {
    for (const missing of ['fog', [1], null]) {
      expect(outcomeOf(true, 200, { code: 'x', scene: {}, missing }).message).toBe(`${MSG_BUILT} Some of it may not show.`);
    }
  });
});

describe('a change to a part that is not there', () => {
  const said = (part: string) => {
    const read = readScene(`composition "T" { template "Lamp" { object "Post" { geometry: "cylinder" } object "Flame" { geometry: "sphere" } } object "A" using "Lamp" { object "${part}" { color: "blue" } } }`);
    return read.ok && read.missing;
  };
  it('is named, and one that is there is not', () => {
    expect(said('Flaem')).toEqual(['the change to "Flaem" ("Lamp" has no such part)']);
    expect(said('Flame')).toEqual([]);
  });
});
