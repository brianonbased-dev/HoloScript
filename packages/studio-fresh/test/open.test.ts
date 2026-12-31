/**
 * Opening a scene the visitor already has (Joseph, 2026-12-22: Studio can be used with no house AI,
 * by a person through their own AI agent, in a window like this one; no API is plugged in).
 *
 *   1. It opens with no AI at all: none is asked, even when one is there.
 *   2. It goes through the same door: sign-in on a server, no files or web addresses, all of it read.
 *   3. When it can't be read, it says where the trouble starts, and what was on screen stays.
 *   4. Parts from other files are pasted after it. Only what it asks for by name comes in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_SCENE_CHARS, readScene } from '../lib/sceneFromCode';
import { gatherParts } from '../lib/gatherParts';
import { MSG_OPENED, noteIn, openOutcomeOf } from '../lib/useBuild';
import { notShown } from '../lib/whatStudioShows';
import buildRoute from '../pages/api/build';

const BALL = 'composition "Ball" {\n  object "Ball" { geometry: "sphere" color: "#ff0000" position: [0, 1, 0] }\n}';
const SCENE = `// my toy
import { Lid, Knob } from "../parts/lids.holo"
import { pine } from "../parts/woods.holo"
// what it is, and "how" it { opens
composition "Toy" {
  object "Top" using "Lid" { position: [0, 1, 0] material: "pine" }
}
`;
const LIDS = `import { oak } from "./woods.holo"
composition "Lids" {
  // a } in a note, and "one in text }"
  template "Lid" { geometry: "cube" scale: [1, 0.1, 1] }
  template "Knob" { geometry: "sphere" scale: 0.1 material: "oak" }
  template "Spare" { geometry: "torus" }
  object "TryLid" using "Lid" { }
}
`;
const WOODS = `composition "Woods" {
  material "pine" @advanced_pbr { base_color: "#d9c4a0" roughness: 0.6 }
  material "oak" @advanced_pbr { base_color: "#8a5a35" roughness: 0.6 }
  object "Swatch" { geometry: "cube" material: "pine" }
}
`;

async function post(body: unknown) {
  const out: { status?: number; body?: any } = {};
  const res = { status: (n: number) => ((out.status = n), res), json: (v: unknown) => ((out.body = v), res), setHeader: () => res };
  await buildRoute({ method: 'POST', body, headers: {}, cookies: {} } as any, res as any);
  return out;
}
const ids = (node: any): string[] => [...(node.type === 'mesh' ? [node.id] : []), ...(node.children ?? []).flatMap(ids)];

let calls = 0;
beforeEach(() => {
  calls = 0;
  vi.stubEnv('HOLOLLAMA_URL', 'http://127.0.0.1:9');
  vi.stubGlobal('fetch', async () => { calls++; throw new Error('no network in this test'); });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('rule 1: no AI', () => {
  it('opens the scene, and asks no AI', async () => {
    const out = await post({ open: BALL });
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.code).toBe(BALL);
    expect(ids(out.body.scene)).toEqual(['Ball']);
    expect(out.body.missing).toEqual([]);
    expect(calls).toBe(0);
  });
});

describe('rule 2: the same door', () => {
  it('needs sign-in on a server', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(await post({ open: BALL })).toMatchObject({ status: 503, body: { message: expect.stringMatching(/switched off.*Nothing was opened/) } });
    for (const key of ['ID', 'SECRET']) vi.stubEnv(`STUDIO_FRESH_GITHUB_${key}`, 'x');
    vi.stubEnv('STUDIO_FRESH_SIGNIN', 'on');
    vi.stubEnv('STUDIO_FRESH_AUTH_SECRET', 'a-throwaway-secret-0123456789abcdef');
    vi.stubEnv('NEXTAUTH_URL', 'http://127.0.0.1');
    expect((await post({ open: BALL })).status).toBe(401);
  });
  it('shows a scene that names files without them: none reaches the browser, and each is named', async () => {
    const out = await post({ open: `${BALL.replace(/\}\s*$/, '')}  object "Chair" { src: "https://example.com/a.glb" }\n}` });
    expect(out.status).toBe(200);
    expect(JSON.stringify(out.body.scene)).toContain('"wireframe":true');
    expect(JSON.stringify(out.body.scene)).toContain('#ff0000');
    expect(JSON.stringify(out.body.scene)).not.toMatch(/example|glb/);
    expect(out.body.missing).toContain('"Chair" from files (a wire box marks each place)');
  });
  it('refuses too much text, and nothing', async () => {
    const said = async (open: unknown) => { const { status, body } = await post({ open }); expect(status).toBe(400); expect(body.scene).toBeUndefined(); return body.message; };
    expect(await said(BALL + ' '.repeat(3) + '//' + 'x'.repeat(MAX_SCENE_CHARS))).toMatch(/too long.*Nothing was opened/);
    expect(await said('  ')).toMatch(/Paste/);
    expect(await said(7)).toMatch(/Paste/);
    expect(await said('composition "E" { }')).toMatch(/nothing in it.*Nothing was opened/i);
  });
  it('names what cannot be shown', async () => {
    expect((await post({ open: BALL.replace('color', '@particle color') })).body.missing).toHaveLength(1);
  });
});

describe('rule 3: when it cannot be read', () => {
  it('says the line the trouble starts on', async () => {
    const out = await post({ open: 'composition "A" {\n  object "B" { geometry: "cube" }\n  object "C" { geometry: : }\n}' });
    expect(out.status).toBe(400);
    expect(out.body.message).toMatch(/line 3\b.*Nothing was opened/);
  });
  it('keeps what was on screen', () => {
    const had = { code: BALL, scene: { type: 'group' } };
    expect(openOutcomeOf(false, 400, { message: 'No.' }, had.code, had.scene)).toEqual({ status: 'built', message: 'No.', ...had });
    expect(openOutcomeOf(true, 200, {}, had.code, had.scene)).toMatchObject(had);
    expect(openOutcomeOf(false, 401, {}, had.code, had.scene)).toMatchObject({ status: 'signin', ...had });
    const opened = openOutcomeOf(true, 200, { code: 'x', scene: { type: 'group' }, missing: ['rain'] }, had.code, had.scene);
    expect(opened).toMatchObject({ status: 'built', code: 'x' });
    expect(opened.message.startsWith(MSG_OPENED)).toBe(true);
    expect(noteIn(opened.message)).toBe(" Studio can't show this yet: rain.");
  });
});

describe('what cannot be followed is named', () => {
  const missing = (body: string) => (readScene(`composition "T" { ${body} }`) as any).missing;
  const BOX = (hollow: string, shape = 'cube') => `object "Chest" { @hollow ${hollow} geometry: "${shape}" }`;
  it('a hollow thing the window draws solid', () => {
    expect(missing(BOX('{ wall_thickness: 0.1 }'))).toEqual([]);
    for (const solid of [BOX(''), BOX('{ wall_thickness: 0.1 }', 'sphere'), BOX('{ wall_thickness: 0.5 }'), BOX('{ wall_thickness: 0.1 open_side: "nowhere" }')])
      expect(missing(solid), solid).toEqual(['the inside of "Chest"']);
  });
  it('a cut that cannot be made, and a word a cut does not know', () => {
    const box = (cut: string) => missing(`object "Chest" { geometry: "cube" ${cut} }`);
    expect(box('cut { geometry: "cylinder" radius: 0.2 height: 2 }')).toEqual([]);
    expect(box('cut { geometry: "star" }')).toEqual(['a cut in "Chest"']);
    expect(box('cut { geometry: "cube" scale: 0.5 sparkle: 2 }')).toEqual(['the setting "sparkle"']);
  });
  it('teeth that cannot be drawn: the gear is still there', () => {
    const wheel = (teeth: string, shape = 'gear') => missing(`object "Deco" { geometry: "${shape}" teeth: ${teeth} }`);
    for (const fine of ['5', '1000', '[1, 2, 3]']) expect(wheel(fine), fine).toEqual([]);
    for (const odd of ['3', '2000', '[1]', '[1, 0]', '5.5']) expect(wheel(odd), odd).toEqual(['the teeth of "Deco"']);
    expect(wheel('12', 'cube')).toEqual(['the teeth of "Deco"']);
  });
  it('a view from a distance that cannot be worked out', () => {
    const view = (target: string) => missing(`camera perspective { target: "${target}" distance_m: 2 pitch_deg: 20 } ${BOX('{ wall_thickness: 0.1 }')}`);
    expect(view('Chest')).toEqual([]);
    expect(view('Nobody')).toEqual(['looking at "Nobody" from the distance asked for']);
  });
  it('world mode shows; another way to draw it is named', () => {
    const drawn = (mode: string) => missing(`environment { render_mode: "${mode}" } ${BOX('{ wall_thickness: 0.1 }')}`);
    expect(drawn('world')).toEqual([]);
    expect(drawn('stereo')).toHaveLength(1);
  });
});

describe('two scenes in one text', () => {
  it('says that only the first shows', async () => {
    const out = await post({ open: `${BALL}\n${BALL.replace(/Ball/g, 'Cup')}` });
    expect(ids(out.body.scene)).toEqual(['Ball']);
    expect(out.body.missing).toEqual(['the scenes after the first']);
  });
});

describe('rule 4: parts from other files', () => {
  it('come in by name, with what they need, and nothing else does', () => {
    const code = gatherParts(SCENE + LIDS + WOODS);
    const reading = readScene(code);
    expect(reading).toMatchObject({ ok: true, missing: [] });
    expect(ids((reading as any).scene)).toEqual(['Top']);
    expect(code).toMatch(/^\/\/ my toy/);
    expect(code).not.toMatch(/import|Spare|TryLid|Swatch/);
    expect(code).toMatch(/material "oak"/);
    expect(gatherParts(code), 'opening it again changes nothing').toBe(code);
  });
  it('that are not there are named, and the import stays', () => {
    const code = gatherParts(SCENE + LIDS);
    expect(code).toMatch(/import \{ pine \}/);
    expect(notShown(code)).toEqual(['"pine" from another file', 'the material "oak"']);
    expect(notShown(SCENE)).toEqual(['"Lid" from another file', '"Knob" from another file', '"pine" from another file']);
  });
  it('are not guessed at when two files have the same name', () => {
    const twice = gatherParts(SCENE + LIDS + WOODS + WOODS.replace('#d9c4a0', '#000000'));
    expect(notShown(twice)).toContain('"pine" from another file');
  });
  it('one scene on its own, or text it cannot follow, is left as it is', () => {
    for (const text of [BALL, '', 'composition "A" {', '}}}', `${BALL}\n${BALL}`, 'import { A } from "x"', 'hello'])
      expect(gatherParts(text)).toBe(text);
  });
});
