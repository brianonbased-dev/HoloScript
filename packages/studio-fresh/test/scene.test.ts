/**
 * The 3D window's data: what the build route sends and what the build screen accepts.
 *
 *   1. The route reads the house AI's scene and sends it as plain scene data the 3D
 *      window draws ({ code, scene }), only if Studio could read all of it.
 *   2. Text with mistakes, an answer that is not a scene, or a scene with nothing in it
 *      to see gives no scene at all and a plain "nothing was made" answer.
 *   2b. Nothing that names a picture, model or sound file, or a web address, reaches the
 *      window: it would make each visitor's browser fetch them (from any site), and a missing
 *      picture can break the window. Such a scene is refused where scenes are kept or shared.
 *      On the Build page the rest of it is shown since 2026-12-23 (Joseph's pick): a wire box
 *      stands where a file would go, and the page names it. A file that could not be taken out
 *      still refuses the scene.
 *   3. The build screen shows a scene only when the answer carries both the scene text
 *      and the scene data. Anything else is a failure, with the scene cleared.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { MAX_SCENE_CHARS, hasSomethingToSee, namesAFile, readScene, sceneFromCode, withoutFiles } from '../lib/sceneFromCode';
import { MSG_BUILT, MSG_ERROR, outcomeOf } from '../lib/useBuild';
import buildRoute from '../pages/api/build';

const CUBE = 'composition "Red Cube" {\n  object "Cube" {\n    geometry: "cube"\n    color: "#ff0000"\n    position: [0, 1, 0]\n  }\n}';

type Mesh = { type: string; id?: string; props?: Record<string, unknown>; traits?: unknown; children?: Mesh[] };
function meshes(node: Mesh): Mesh[] {
  return [...(node.type === 'mesh' ? [node] : []), ...(node.children ?? []).flatMap(meshes)];
}

describe('rule 1: the scene is sent as plain data the window draws', () => {
  it('turns the scene text into scene data with its shapes', () => {
    const scene = sceneFromCode(CUBE) as Mesh;
    expect(scene).not.toBeNull();
    const [cube] = meshes(scene);
    expect(cube.id).toBe('Cube');
    expect(cube.props).toMatchObject({ hsType: 'cube', color: '#ff0000', position: [0, 1, 0] });
  });

  it('keeps how a thing moves and how fast, so the window can play it', () => {
    const moving = CUBE.replace('    color:', '    animate: "bounce"\n    animSpeed: 0.5\n    color:');
    const [cube] = meshes(sceneFromCode(moving) as Mesh);
    expect(cube.props).toMatchObject({ animate: 'bounce', animSpeed: 0.5 });
  });

  it('survives being sent as text, with what its traits did to the shape', () => {
    // In a compiled scene file a trait like @glowing becomes material settings on the shape.
    const scene = sceneFromCode(
      'composition "Glow" {\n  object "Orb" {\n    @glowing\n    geometry: "sphere"\n  }\n}'
    ) as Mesh;
    expect(JSON.parse(JSON.stringify(scene))).toEqual(scene);
    const [orb] = meshes(scene);
    expect(orb.props?.materialProps).toMatchObject({ emissive: expect.any(String) });
  });
});

describe('rule 2: no scene unless Studio could read all of it', () => {
  it('refuses text that is not a scene', () => {
    expect(sceneFromCode("Sorry, I can't help with that.")).toBeNull();
    expect(sceneFromCode('')).toBeNull();
    expect(sceneFromCode(undefined)).toBeNull();
  });

  it('refuses a scene with mistakes in it rather than showing part of it', () => {
    expect(sceneFromCode('composition "Broken" {\n  object "Cube" {\n    geometry: "cube"\n')).toBeNull();
  });

  it('refuses a scene with nothing in it to see', () => {
    expect(sceneFromCode('composition "Dark" {\n  light "Sun" {\n    type: "directional"\n  }\n}')).toBeNull();
    expect(hasSomethingToSee({ type: 'group', children: [{ type: 'ambientLight' }] })).toBe(false);
    expect(hasSomethingToSee({ type: 'group', children: [{ type: 'group', children: [{ type: 'mesh' }] }] })).toBe(true);
  });

  it('refuses an answer too long to read', () => {
    const padded = CUBE + '\n// ' + 'x'.repeat(MAX_SCENE_CHARS);
    expect(sceneFromCode(padded)).toBeNull();
  });
});

describe('rule 2b: no scene that makes the browser fetch files', () => {
  const withMaterial = (material: string) =>
    `composition "Linked" {\n  object "Floor" {\n    geometry: "plane"\n    material: { ${material} }\n  }\n}`;

  it('refuses a scene whose texture is a web address, and says why', () => {
    const result = readScene(withMaterial('albedo_map: "https://example.com/wood.png"'));
    expect(result).toEqual({ ok: false, why: 'files' });
    expect(sceneFromCode(withMaterial('albedo_map: "https://example.com/wood.png"'))).toBeNull();
  });

  it('shows a thing in its own colour when its picture is a web address, and says so', () => {
    const result = readScene(withMaterial('albedo_map: "https://example.com/wood.png" color: "#885522"'), { standIns: true });
    expect(result).toMatchObject({ ok: true, missing: expect.arrayContaining(['the files "Floor" uses']) });
    expect(JSON.stringify((result as { scene: Mesh }).scene)).not.toMatch(/example|wood|albedo/);
    expect((result as { missing: string[] }).missing.join()).not.toMatch(/example|wood/);
    const [floor] = meshes((result as { scene: Mesh }).scene);
    expect(floor.props).toMatchObject({ hsType: 'plane', materialProps: { color: '#885522' } });
  });

  const SHOP = [
    'composition "Shop" {',
    '  object "Table" { geometry: "cube" color: "#885522" }',
    '  object "Chair" { model: "models/chair.glb" position: [2, 0, 1] rotation: [0, 90, 0] scale: 0.5 }',
    '  object "Poster" { src: "https://example.com/poster.jpg" position: [0, 2, -1] scale: [2, 3, 1] }',
    '  spatial_group "Corner" { object "Plant" { source: "plant.glb" } }',
    '  object "Music" { src: "song.mp3" }',
    '}',
  ].join('\n');

  it('puts a wire box where a model goes, a thin one where a picture goes, and nothing for a sound', () => {
    const result = readScene(SHOP, { standIns: true }) as { ok: true; scene: Mesh; missing: string[] };
    const seen = new Map(meshes(result.scene).map((mesh) => [mesh.id, mesh.props]));
    expect([...seen.keys()]).toEqual(['Table', 'Chair', 'Poster', 'Plant']);
    expect(seen.get('Table')).toMatchObject({ color: '#885522' });
    expect(seen.get('Table')?.materialProps).toBeUndefined();
    expect(seen.get('Chair')).toMatchObject({ hsType: 'cube', position: [2, 0, 1], rotation: [0, 90, 0], scale: [0.5, 0.5, 0.5], materialProps: { wireframe: true }, castShadow: false });
    expect(seen.get('Poster')).toMatchObject({ hsType: 'cube', position: [0, 2, -1], scale: [2, 3, 0.02], materialProps: { wireframe: true } });
    expect(result.missing).toContain('"Chair", "Poster" and "Plant" from files (a wire box marks each place)');
    expect(result.missing).toContain('the sound of "Music"');
    expect(JSON.stringify(result.scene)).not.toMatch(/glb|jpg|mp3|example/);
  });

  it('names a few and counts the rest', () => {
    const many = ['A', 'B', 'C', 'D', 'E'].map((id) => `object "${id}" { model: "${id}.glb" }`).join('\n');
    expect(readScene(`composition "M" {\n${many}\n}`, { standIns: true })).toMatchObject({
      ok: true,
      missing: expect.arrayContaining(['"A", "B", "C" and 2 more from files (a wire box marks each place)']),
    });
  });

  it('takes a file out wherever it hides, and refuses the scene if one is left', () => {
    const hidden = {
      type: 'group',
      children: [
        { type: 'mesh', id: 'A', props: { color: '#111111', video: 'clips/intro.MP4', deep: { list: ['ok', '//cdn.example.com/n.jpg'] } } },
        { type: 'mesh', id: 'B', props: { materialProps: { roughness_map: 'stone', textures: [{ type: 'map', path: 'x' }] } } },
        { type: 'Environment', props: { preset: 'skies/park.hdr', background: true } },
        { type: 'mesh', id: 'C', props: { hsType: 'chair.glb' }, traits: { screen: { src: 'data:image/png;base64,AA' } }, whenThen: [{ to: 'a.png' }] },
      ],
    };
    expect(namesAFile(hidden)).toBe(true);
    const { scene, said } = withoutFiles(hidden);
    expect(namesAFile(scene)).toBe(false);
    expect(JSON.stringify(scene)).not.toMatch(/intro|cdn|stone|"x"|park|glb|data:|png/);
    expect(meshes(scene as Mesh)[0].props).toMatchObject({ color: '#111111' });
    expect(said.join()).toContain('"A"');
    // The gate stays: something that cannot be walked is not let through half done.
    const loop: Record<string, unknown> = { type: 'mesh' };
    loop.self = loop;
    expect(namesAFile(withoutFiles(loop).scene)).toBe(true);
  });

  it('control: a scene without files is not touched', () => {
    const scene = { type: 'group', children: [{ type: 'mesh', id: 'A', props: { color: '#fff' }, children: [] }] };
    expect(withoutFiles(scene)).toEqual({ scene, said: [] });
    expect(withoutFiles(scene).scene).toBe(scene);
  });

  it('refuses picture and model files by name, wherever they sit in the scene', () => {
    expect(namesAFile({ type: 'mesh', props: { materialProps: { textureMaps: { albedo_map: 'textures/wood.png' } } } })).toBe(true);
    expect(namesAFile({ type: 'group', children: [{ type: 'mesh', props: { src: 'models/chair.glb' } }] })).toBe(true);
    expect(namesAFile({ type: 'mesh', props: { normalMap: { path: '//cdn.example.com/n.jpg' } } })).toBe(true);
    expect(namesAFile({ type: 'mesh', props: { map: 'data:image/png;base64,AAAA' } })).toBe(true);
    expect(namesAFile({ type: 'mesh', props: { video: 'clips/intro.MP4' } })).toBe(true);
    // A texture setting is refused even without a file ending: the loader would still ask
    // Studio's own server for it, and a missing picture can break the window.
    expect(namesAFile({ type: 'mesh', props: { materialProps: { roughness_map: 'stone' } } })).toBe(true);
    expect(namesAFile({ type: 'mesh', props: { materialProps: { textures: [{ type: 'map', path: 'x' }] } } })).toBe(true);
  });

  it('lets ordinary words, colours and names through', () => {
    expect(namesAFile({ type: 'mesh', id: 'Sign', props: { text: 'Hello: welcome', color: '#ff0000', label: 'model.ship' } })).toBe(false);
    expect(namesAFile({ type: 'mesh', props: { materialProps: { emissiveMap: '#ff8800', textureMaps: {} } } })).toBe(false);
    expect(readScene(CUBE)).toMatchObject({ ok: true });
  });
});

describe('rule 3: the build screen needs both the text and the data', () => {
  it('shows the scene when both arrive', () => {
    const scene = { type: 'group', children: [{ type: 'mesh' }] };
    expect(outcomeOf(true, 200, { code: CUBE, scene })).toEqual({
      status: 'built',
      message: MSG_BUILT,
      code: CUBE,
      scene,
    });
  });

  it('treats text without scene data, or data that is not a scene, as a failure', () => {
    for (const body of [{ code: CUBE }, { code: CUBE, scene: null }, { code: CUBE, scene: [] }, { code: CUBE, scene: 'x' }, { scene: {} }]) {
      expect(outcomeOf(true, 200, body)).toEqual({ status: 'error', message: MSG_ERROR, code: '', scene: null });
    }
  });

  it('passes on the server\'s own words when a build fails', () => {
    expect(outcomeOf(false, 502, { message: 'The AI answered, but not with a scene. Nothing was made.' })).toEqual({
      status: 'error',
      message: 'The AI answered, but not with a scene. Nothing was made.',
      code: '',
      scene: null,
    });
  });
});

// The route end to end, against a stand-in for the house AI server.
let answer = '';
let ai: Server;
let aiUrl = '';

beforeAll(async () => {
  ai = createServer((rq, rs) => {
    rq.resume();
    rq.on('end', () => {
      if (rq.method === 'POST' && rq.url === '/v1/chat/completions') {
        rs.writeHead(200, { 'content-type': 'application/json' });
        rs.end(
          JSON.stringify({
            model: 'stand-in',
            choices: [{ message: { content: answer }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          })
        );
        return;
      }
      rs.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => ai.listen(0, '127.0.0.1', resolve));
  aiUrl = `http://127.0.0.1:${(ai.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => ai.close(() => resolve()));
});

beforeEach(() => {
  vi.stubEnv('HOLOLLAMA_URL', aiUrl);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function post(prompt = 'a red cube') {
  const out: { status?: number; body?: any } = {};
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(body: unknown) {
      out.body = body;
      return res;
    },
    setHeader() {
      return res;
    },
  };
  await buildRoute({ method: 'POST', body: { prompt }, headers: {}, cookies: {} } as any, res as any);
  return out;
}

describe('rules 1 and 2 through the build route', () => {
  it('answers with the scene text and the scene data', async () => {
    answer = '```holo\n' + CUBE + '\n```';
    const out = await post();
    expect(out.status, JSON.stringify(out.body)).toBe(200);
    expect(out.body.code).toContain('composition "Red Cube"');
    expect(meshes(out.body.scene as Mesh).map((m) => m.id)).toEqual(['Cube']);
  });

  it('answers "nothing was made", with no scene, when the AI\'s scene cannot be read', async () => {
    answer = '```holo\ncomposition "Broken" {\n  object "Cube" {\n```';
    const out = await post();
    expect(out.status).toBe(502);
    expect(out.body).toEqual({ message: 'The AI answered, but its scene had nothing Studio could show. Nothing was made.' });
  });

  it('answers "nothing was made" when the scene names files the browser would fetch', async () => {
    answer = '```holo\n' + 'composition "Linked" {\n  object "Floor" {\n    geometry: "plane"\n    material: { albedo_map: "https://example.com/wood.png" }\n  }\n}' + '\n```';
    const out = await post();
    expect(out.status).toBe(502);
    expect(out.body).toEqual({ message: "The AI's scene uses picture or model files, which Studio does not fetch. Nothing was made." });
  });

  it('answers "nothing was made" when the scene has nothing in it to see', async () => {
    answer = '```holo\ncomposition "Dark" {\n  light "Sun" {\n    type: "directional"\n  }\n}\n```';
    const out = await post();
    expect(out.status).toBe(502);
    expect(out.body).toEqual({ message: 'The AI answered, but its scene had nothing Studio could show. Nothing was made.' });
  });
});
