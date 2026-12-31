/**
 * A shape with a size the window cannot use is not drawn, and three.js says so only to developers.
 * Studio says how many there are, names up to three with the ground first, and the Build page stands
 * a wire box where each one should be. The world's text is never changed.
 *
 * What can be drawn is not written down here: it is measured on the shapes three.js makes from the
 * renderer's own getGeometry, so the rule in sceneFromCode.ts cannot drift from the renderer.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HoloCutGeometry } from '../../r3f-renderer/src/utils/cutShape';
import { getGeometry } from '../../r3f-renderer/src/utils/materialUtils';
import { HoloCrystalGeometry, HoloOutlineGeometry } from '../../r3f-renderer/src/utils/outlineGeometry';
import { hidden, readScene } from '../lib/sceneFromCode';
import { MSG_OPENED, openOutcomeOf } from '../lib/useBuild';
import { SHAPES, notShownNote } from '../lib/whatStudioShows';
import buildRoute from '../pages/api/build';

type Mesh = { type: string; id?: string; props: Record<string, any>; children?: Mesh[]; whenThen?: unknown };
type Said = { ok: boolean; scene: Mesh; missing: string[] };
const world = (inside: string) => `composition "W" { object "Fine" { geometry: "sphere" size: 2 position: [9, 0, 0] } ${inside} }`;
const open = (inside: string) => readScene(world(inside), { standIns: true }) as Said;
const find = (node: Mesh, id: string): Mesh | undefined => (node.id === id ? node : (node.children ?? []).map((child) => find(child, id)).find(Boolean));
const boxed = (said: Said, id: string) => find(said.scene, id)?.props.materialProps?.wireframe === true;
const one = (id: string) => `1 thing can't be seen, because Studio can't use its size: "${id}". A wire box marks the place.`;

const MAKERS = { ...createRequire(import.meta.url)('three'), HoloCutGeometry, HoloCrystalGeometry, HoloOutlineGeometry } as Record<string, any>;
/** Does what the renderer makes have a body: every point a number, and some way from side to side? */
function drawn(props: Record<string, any>): boolean {
  const element = getGeometry(props.hsType, props.size || 1, props) as any;
  // A shape the renderer works out from its own points, not from a size.
  if (typeof element.type !== 'string') return true;
  const geometry = new MAKERS[element.type[0].toUpperCase() + element.type.slice(1)](...element.props.args);
  const at = geometry.getAttribute('position');
  if (!at?.count || !Array.from(at.array as Float32Array).every(Number.isFinite)) return false;
  geometry.computeBoundingSphere();
  return geometry.boundingSphere.radius > 0;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('a size the window cannot use', () => {
  const odd = { 'a list': '[2, 1, 2]', 'a word': '"large"', 'a number with a unit': '"2m"', 'x, y and z': '{ x: 2, y: 1, z: 2 }' };
  for (const [kind, size] of Object.entries(odd))
    it(`${kind} is said, and a wire box stands there`, () => {
      const said = open(`object "Crate" { geometry: "cube" size: ${size} position: [1, 2, 3] rotation: [0, 45, 0] }`);
      expect(said.missing).toEqual([one('Crate')]);
      const box = find(said.scene, 'Crate')!;
      expect(box).toMatchObject({ type: 'mesh', props: { hsType: 'cube', size: 1, scale: [1, 1, 1], position: [1, 2, 3], rotation: [0, 45, 0], materialProps: { wireframe: true, fog: false } } });
      expect(drawn(box.props)).toBe(true);
    });

  it('keeps the place it has inside a group, its own parts, and what a click does', () => {
    const said = open(`spatial_group "Row" { position: [5, 0, 0] object "Crate" { geometry: "cube" size: [1, 2, 1] position: [0, 1, 0] on_click() { this.color = "#ff0000" }
      object "Knob" { geometry: "sphere" size: 0.2 position: [0, 1, 0] } } }`);
    const box = find(find(said.scene, 'Row')!, 'Crate')!;
    expect(find(said.scene, 'Row')!.props.position).toEqual([5, 0, 0]);
    expect(box.props.position).toEqual([0, 1, 0]);
    expect(find(box, 'Knob')!.props).toMatchObject({ hsType: 'sphere', size: 0.2 });
    expect(box.whenThen).toBeTruthy();
  });

  it('is not said of a shape that is drawn, and the scene is left as it was', () => {
    for (const fine of ['geometry: "cube"', 'geometry: "cube" size: 2', 'geometry: "cube" size: 0.01', 'geometry: "cube" scale: [2, 1, 2]', 'geometry: "sphere" radius: 1', 'geometry: "cylinder" size: [1, 2] radius: 0.5 height: 2', 'geometry: "cylinder" radiusTop: 0.5 radiusBottom: 0.5 height: 2 size: [1, 2]', 'geometry: "plane" size: "big" width: 4 height: 4', 'geometry: "tube" size: [1, 2] radius: 0.5 height: 2', 'geometry: "icosahedron" size: "big" radius: 1']) {
      const said = open(`object "Crate" { ${fine} }`);
      expect(said.missing, fine).toEqual([]);
      expect(boxed(said, 'Crate'), fine).toBe(false);
      expect(said.scene, fine).toEqual((readScene(world(`object "Crate" { ${fine} }`)) as Said).scene);
    }
  });

  it('is found exactly where the renderer draws nothing, for every shape', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {}); // three.js on points that are not numbers
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sizes = [undefined, null, 0, 2, -1, '', '3', [3], true, [2, 1, 2], [2, 1], [], 'large', '2m', { x: 2, y: 1, z: 2 }, {}];
    const measures = [{}, { radius: 1 }, { height: 2 }, { width: 3 }, { radius: 1, height: 2 }, { width: 3, height: 2 }, { radiusTop: 1, height: 2 }, { radiusTop: 1, radiusBottom: 1, height: 2 }, { radiusTop: 'wide', radius: 1, height: 2 }, { radius: 'wide', height: 2 },
      { teeth: 12 }, { teeth: 12, height: 2 }, { blobs: [] }, { points: [] }, { anchors: [] }, { cut: [{ geometry: 'cube', size: 0.2 }] }];
    const wrong: string[] = [];
    let unseen = 0;
    for (const hsType of [...SHAPES, 'a shape nobody has'])
      for (const size of sizes)
        for (const measure of measures) {
          if ('cut' in measure && !['cube', 'box', 'sphere', 'orb', 'capsule', 'cylinder', 'cone', 'pyramid'].includes(hsType)) continue;
          // Not this rule: a size below nothing is a number, but a cut in such a shape leaves none of it.
          if ('cut' in measure && size === -1) continue;
          // An empty list counts as 0. With only some of its measures given, the shape is a sliver no thicker than nothing.
          if (Array.isArray(size) && !size.length && Object.keys(measure).length) continue;
          const props = { hsType, size, ...measure };
          const nothing = !drawn(props);
          if (nothing) unseen++;
          if (nothing !== hidden(props)) wrong.push(`${JSON.stringify(props)}: ${nothing ? 'not drawn' : 'drawn'}`);
        }
    expect(wrong).toEqual([]);
    expect(unseen).toBeGreaterThan(500);
  });

  it('is found even when it cannot be made a number at all', () => {
    expect(hidden({ hsType: 'cube', size: { valueOf: 1, toString: 1 } })).toBe(true);
  });

  it('is found in one of our own examples', () => {
    const code = readFileSync(path.resolve(__dirname, '../../../examples/multi-target-demo/scene.holo'), 'utf8');
    expect((readScene(code, { standIns: true }) as Said).missing[0]).toMatch(/^2 things can't be seen, because Studio can't use their sizes: "Ground" and "SpinningCube"\./);
  });
});

describe('what is said', () => {
  const many = (names: string[]) => names.map((name) => `object "${name}" { geometry: "cube" size: [1, 1, 1] }`).join(' ');
  it('counts them all, names three, and puts the ground first', () => {
    expect(open(many(['A', 'B', 'C', 'D', 'arena_floor'])).missing).toEqual(['5 things can\'t be seen, because Studio can\'t use their sizes: "arena floor", "A", "B" and 2 more. A wire box marks each place.']);
    expect(open(`${many(['Playground', 'B'])} plane "sand" { size: [50, 1, 50] }`).missing[0]).toContain(': "sand", "Playground" and "B".');
  });
  it('comes before the list, and is never cut off by it', () => {
    const list = Array.from({ length: 12 }, (_, i) => `the setting "${i}"`);
    const note = notShownNote([...list, one('Crate')]);
    expect(note.startsWith(` ${one('Crate')} Studio can't show this yet: the setting "0";`)).toBe(true);
    expect(note).toContain('; and 4 more.');
    expect(notShownNote([one('Crate')])).toBe(` ${one('Crate')}`);
  });
});

describe('where it is said', () => {
  const HIDDEN = world('object "Crate" { geometry: "cube" size: [1, 2, 1] }');
  async function post(body: unknown) {
    const out: { status?: number; body?: any } = {};
    const res = { status: (n: number) => ((out.status = n), res), json: (v: unknown) => ((out.body = v), res), setHeader: () => res };
    await buildRoute({ method: 'POST', body, headers: {}, cookies: {} } as any, res as any);
    return out;
  }
  it('on the Build page, with the text as it was', async () => {
    const out = await post({ open: HIDDEN });
    expect(out.body.code).toBe(HIDDEN);
    expect(boxed(out.body, 'Crate')).toBe(true);
    expect(openOutcomeOf(true, 200, out.body, '', null).message).toBe(`${MSG_OPENED} ${one('Crate')}`);
  });
  it('for a scene the AI wrote, and the same scene again is still no change', async () => {
    vi.stubEnv('HOLOLLAMA_URL', 'http://127.0.0.1:9');
    const answer = { model: 'stand-in', choices: [{ message: { content: `\`\`\`holo\n${HIDDEN}\n\`\`\`` }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } };
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } }));
    const built = await post({ prompt: 'a crate' });
    expect(built.body.missing).toEqual([one('Crate')]);
    expect(boxed(built.body, 'Crate')).toBe(true);
    expect((await post({ current: HIDDEN, prompt: 'the same' })).body.message).toBe(`The AI answered with the same scene. Nothing changed. ${one('Crate')}`);
    vi.unstubAllEnvs();
  });
  it('not where a scene is shared: that page stays as it is', () => {
    const shared = readScene(HIDDEN) as Said;
    expect(shared.missing).toEqual([]);
    expect(find(shared.scene, 'Crate')!.props).toMatchObject({ hsType: 'cube', size: [1, 2, 1] });
  });
});
