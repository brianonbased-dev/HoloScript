/**
 * Studio never passes over a word it cannot show (lib/whatStudioShows.ts).
 *
 *   1. The 33 asks of 2026-12-22, frozen: the 10 the window gets right are not mentioned, and
 *      each of the 23 it gets wrong or ignores is named.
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
import { sceneIRRenderableKind } from '../../r3f-renderer/src/components/HoloSceneIRRenderer';
import { getGeometry } from '../../r3f-renderer/src/utils/materialUtils';
import { readScene } from '../lib/sceneFromCode';
import { MSG_BUILT, MSG_CHANGED, changeOutcomeOf, outcomeOf } from '../lib/useBuild';
import { LIGHTS, MATERIALS, MAX_NAMED, MOTIONS, SHAPES, notShown, notShownNote, studioGuide } from '../lib/whatStudioShows';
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
  ['shiny metal', ball('metallic: 1\n  roughness: 0.1'), 'shiny metal'],
  ['a cone', shape('cone'), 'a round cone'],
  ['a star', shape('star'), 'a star'],
  ['a heart', shape('heart'), 'a heart'],
  ['flat ground', `${ball()}\nobject "G" {\n  geometry: "plane"\n  scale: 6\n}`, 'flat ground'],
  ['a sign that says HELLO', `${ball()}\ntext "Sign" {\n  text: "HELLO"\n}`, 'signs and writing'],
  ['night sky', `environment { skybox: "night" }\n${ball()}`, 'the sky'],
  ['sunset sky', `environment { skybox: "sunset" }\n${ball()}`, 'the sky'],
  ['foggy', `environment { fog: { color: "#ffffff", near: 2, far: 9 } }\n${ball()}`, 'fog'],
  ['shadow on the floor', ball('cast_shadows: true'), 'shadows'],
  ['rain', ball('@particle'), 'rain'],
  ['float gently', ball('animate: "float"'), 'float'],
  ['pulse', ball('animate: "pulse"'), 'pulse'],
  ['flicker', ball('animate: "flicker"'), 'flicker'],
  ['back and forth', ball('animate: "oscillate"'), 'oscillate'],
  ['move along a path', ball('animation "go" { property: "position.x", from: -2, to: 2, duration: 1000 }'), 'moving along a path'],
  ['fall down', ball('@physics'), 'falling'],
  ['turn blue on click', ball('on_click { color: "#2255cc" }'), 'reacting to a click'],
  ['turn blue on click, by states', `${ball()}\nstate_machine "s" {\n  initial: "red"\n  state "red" {\n    transitions: [\n      {\n        target: "blue"\n        event: "click"\n      }\n    ]\n  }\n  state "blue" { color: "#2255cc" }\n}`, 'changing from one state to another'],
  ['pick it up', ball('@grabbable'), 'picking things up'],
  ['light up when pointed at', ball('@hoverable'), 'reacting when pointed at'],
  ['see it from above', `${ball()}\ncamera "perspective" {\n  position: [0, 9, 0.1]\n  look_at: [0, 0, 0]\n}`, 'where you look from'],
  ['change after a moment', `${ball()}\ntimeline "t" {\n  autoplay: true\n  0.5: animate "Ball" { scale: 2 }\n}`, 'changes over time'],
];

describe('rule 1: the 33 asks', () => {
  it('are 33: 10 the window gets right and 23 it does not', () => {
    expect(ASKS).toHaveLength(33);
    expect(ASKS.filter(([, , named]) => !named)).toHaveLength(10);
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

describe('rule 2: a word is named unless the list says the window draws it', () => {
  it.each([
    ['a misspelled setting', ball('colr: "#f00"'), 'the setting "colr"'],
    ['a misspelled ability', ball('@grabbbable'), 'the ability "grabbbable"'],
    ['a shape that is not one', shape('dragon'), 'a dragon (it comes out as a box)'],
    ['a block the parser leaves out', `rain { amount: 3 }\n${ball()}`, 'rain'],
    ['a setting the parser leaves out', `fog: true\n${ball()}`, 'fog'],
    ['a block nobody listed', `volcano "v" { heat: 3 }\n${ball()}`, 'the word "volcano"'],
    ['a block inside an object', ball('lava { heat: 3 }'), 'the word "lava"'],
    ['a material nobody listed', ball('material: "cheese"'), 'the material "cheese"'],
    ['clear glass', ball('material: "glass"'), 'clear glass'],
    ['clear glass, by number', ball('transmission: 0.9'), 'clear glass'],
    ['a material that changes nothing', ball('material: "wood"'), 'the material "wood"'],
    ['a setting inside a material', ball('material: { color: "#fff", bumpy: 1 }'), 'the setting "bumpy"'],
    ['something inside a group', `spatial_group "g" {\n  position: [1, 0, 0]\n  ${shape('star')}\n}`, 'a star'],
    ['something inside a scene block', `scene "s" {\n  ${shape('star')}\n}`, 'a star'],
    ['something in a template', `template "T" {\n  geometry: "star"\n}\nobject "a" using "T" { scale: 2 }`, 'a star'],
    ['a template that is not there', `object "a" using "Nope" { scale: 2 }\n${ball()}`, 'the template "Nope"'],
    ['degrees', ball('rotation: [0, 45, 0]'), 'turning things by degrees'],
    ['repeating by rule', `for i in [1, 2] {\n  ${ball()}\n}`, 'repeating things by rule'],
    ['metal by name', ball('material: "gold"'), 'shiny metal'],
  ])('%s', (_what, body, named) => {
    expect(notShown(scene(body)).join('\n')).toContain(named);
  });

  it('is not fooled by words in names, in writing or in comments', () => {
    expect(notShown(scene(`// a star, some fog\n/* rain { } */\n${ball().replace('"Ball"', '"rain { fog: 1 } @physics"')}`))).toEqual([]);
  });
  it('lets sums, short forms, a full turn in radians and notes for people through', () => {
    expect(
      notShown(scene('sphere "S" { color: "#f00" position: [1, 0 + 2, -1.5] scale: 2 * 3 rotation: [0, 3.14, 0] description: "x" }\npoint_light "p" { intensity: 2 }'))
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

describe('rule 3: the list is what the renderer draws', () => {
  const drawn = (word: string) => (getGeometry(word, 1) as { type: string }).type;
  it('every shape on it has its own drawing, and every shape with one is on it', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    for (const word of SHAPES) if (word !== 'cube' && word !== 'box') expect(drawn(word), word).not.toBe('boxGeometry');
    expect(drawn('star')).toBe('boxGeometry'); // the control: what an unknown shape comes out as
    const source = readFileSync(path.join(__dirname, '../../r3f-renderer/src/utils/materialUtils.tsx'), 'utf8');
    expect([...source.matchAll(/^ {4}case '(\w+)':/gm)].map((m) => m[1]).sort()).toEqual([...SHAPES].sort());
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
  it('every material on it is one the compiler knows, and none is a shiny metal', () => {
    for (const word of MATERIALS) {
      expect(MATERIAL_PRESETS[word], word).toBeTruthy();
      expect(Number(MATERIAL_PRESETS[word].metalness ?? 0), word).toBeLessThan(0.5);
    }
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
    // The cone is offered with its flat sides named by the page, until it is round.
    for (const word of shapes) if (word !== 'cone') expect(notShown(scene(shape(word))), word).toEqual([]);
    for (const word of offered('material')) expect(notShown(scene(ball(`material: "${word}"`))), word).toEqual([]);
    for (const word of offered('animate')) expect(notShown(scene(ball(`animate: "${word}"`))), word).toEqual([]);
  });
  it('every setting and ability the guide offers is one the page would not apologise for', () => {
    const line = studioGuide().split('\n').find((l) => l.startsWith('- position'))!;
    const words = line.slice(2).split(/, | with /);
    expect(words).toContain('color');
    const written = words.map((w) => (w.startsWith('@') ? w : `${w}: ${/color|emissive$/.test(w) ? '"#ffffff"' : '0.5'}`));
    expect(notShown(scene(`object "a" {\n  geometry: "cube"\n  ${written.join('\n  ')}\n}`))).toEqual([]);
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
    answer = scene(`// can't show: music\nenvironment { fog: { near: 1 } }\n${ball()}`);
    const { status, body } = await post({ prompt: 'x' });
    expect(status).toBe(200);
    expect(outcomeOf(true, 200, body).message).toBe("Your scene is ready. Studio can't show this yet: music; fog.");
    expect(changeOutcomeOf(true, 200, body, '', null).message).toBe("Your scene is changed. Studio can't show this yet: music; fog.");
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
    answer = scene('text "Sign" { text: "HELLO" }');
    const { status, body } = await post({ prompt: 'a sign' });
    expect(status).toBe(502);
    expect(body.message).toBe("The AI answered, but its scene had nothing Studio could show. Nothing was made. Studio can't show this yet: signs and writing.");
  });
  it('an answer without a list it can read does not claim all is well', () => {
    for (const missing of ['fog', [1], null]) {
      expect(outcomeOf(true, 200, { code: 'x', scene: {}, missing }).message).toBe(`${MSG_BUILT} Some of it may not show.`);
    }
  });
});
