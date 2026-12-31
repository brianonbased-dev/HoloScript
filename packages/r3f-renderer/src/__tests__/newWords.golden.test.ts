/**
 * Golden scenes for the new words, where Studio's window does their work: holes that are cut, things that
 * warm, cool, melt and dry, air that blows, and how large the parts of a thing are.
 *
 * The scenes are the same files as packages/core/src/compiler/__tests__/golden-output/new-words/scenes,
 * read by the real reader and drawn by the real window (HoloSceneIRRenderer), one after the other:
 *   shown   every thing as it stands when the scene opens: its shape, how many corners and faces that
 *           has, how many cubic metres it holds (a hole takes some away), where and how large it is,
 *           and its colour
 *   warmth  for the scenes that say a temperature or how damp the air is: how warm each thing is, how
 *           much of it is left and whether it glows, after so many seconds of the scene's own clock
 *   planet  for the scenes that are on a planet: where the sun is, the light and the warmth through its first day
 *
 * The warmth is worked out by the window's own `Heat`, started here and moved on by hand so that it can
 * be asked how warm a thing is; the window keeps its own to itself. Nothing falls here: things stand
 * where the scene puts them.
 *
 * What is saved is in ./new-words-saved/<scene>.golden.json. To change one after a change that is meant:
 *   HOLO_GOLDEN_WRITE=1 pnpm --filter @holoscript/r3f-renderer exec vitest run src/__tests__/newWords.golden.test.ts
 * then read the difference before it is committed. A plain run never writes one. NEVER edit them by hand.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { Box3, Vector3, type BufferGeometry, type Mesh, type MeshPhysicalMaterial, type Object3D } from 'three';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';
import { airOf, Heat } from '../utils/heat';
import { PlanetLife, planetIn } from '../utils/planetLife';
import { skyLook } from '../utils/planetSky';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);

const HERE = dirname(fileURLToPath(import.meta.url));
const SAVED = join(HERE, 'new-words-saved');
/** The scenes are core's own files, read as text. A package may not take code from another's folder, so the few lines that read and save are here again, as in core's new-words/readScene.ts. */
const SCENES = join(HERE, '..', '..', '..', 'core', 'src', 'compiler', '__tests__', 'golden-output', 'new-words', 'scenes');
const sceneText = (name: string): string => readFileSync(join(SCENES, `${name}.holo`), 'utf8').replace(/\r\n/g, '\n');
/** Numbers as far as they can be told apart by eye and by any machine: six places, and no -0. */
const tidy = <T,>(value: T): T => JSON.parse(JSON.stringify(value, (_key, one) => (typeof one === 'number' && Number.isFinite(one) ? Math.round(one * 1e6) / 1e6 + 0 : one)));
const savedNames = (): string[] =>
  existsSync(SAVED) ? readdirSync(SAVED).filter((file) => file.endsWith('.golden.json')).map((file) => file.slice(0, -'.golden.json'.length)).sort() : [];
/** What is saved for `name`, or a refusal: a plain run never writes one, which would make a lost answer pass. */
function savedAnswer(name: string, now: unknown): unknown {
  const file = join(SAVED, `${name}.golden.json`);
  if (process.env.HOLO_GOLDEN_WRITE === '1') {
    mkdirSync(SAVED, { recursive: true });
    writeFileSync(file, `${JSON.stringify(now, null, 2)}\n`);
  }
  if (!existsSync(file)) throw new Error(`no saved answer for "${name}" at ${file}: read what the scene becomes, and if it is right save it with HOLO_GOLDEN_WRITE=1`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** The scenes whose words the window acts on, and after how many seconds of the scene's own clock their warmth is saved. */
const ALL: Record<string, { warmthAfter?: number[]; days?: boolean }> = {
  'air-dryer': { warmthAfter: [60, 600] },
  'change-a-part-lamps': {},
  'cut-jar': {},
  'heat-breakfast': { warmthAfter: [60, 600, 3600] },
  'humidity-washing-day': { warmthAfter: [600, 18_000, 72_000] },
  'places-table': {},
  'planet-beach': { days: true },
  'planet-moon': { days: true },
  'planet-own': { days: true },
  'planet-pinned': { days: true },
  'repeat-herd': {},
  'repeat-stair': {},
  'scale-parts-towers': {},
};

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

function read(name: string): R3FNode {
  const parsed = parseHolo(sceneText(name));
  expect(parsed.errors ?? []).toEqual([]);
  return JSON.parse(JSON.stringify(toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!))));
}

/** The scene in the real window, with nothing falling. */
async function open(node: R3FNode): Promise<RootState> {
  const canvas = Object.assign(new EventTarget(), { style: {}, width: 100, height: 100 });
  const gl = {
    domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } });
  let state!: RootState;
  close = async () => act(async () => root.unmount());
  await act(async () => void (state = root.render(createElement(HoloSceneIRRenderer, { node, falls: false } as never)).getState()));
  state.scene.updateMatrixWorld(true);
  return state;
}

/** Every thing of the scene that is drawn, in the order it is drawn, with the names of what it is in. */
function things(scene: Object3D): { name: string; mesh: Mesh }[] {
  const all: { name: string; mesh: Mesh }[] = [];
  const look = (one: Object3D, inside: string[]) => {
    const id = one.userData.nodeId as string | undefined;
    const within = id && inside[inside.length - 1] !== id ? [...inside, id] : inside;
    if (id && (one as Mesh).isMesh) all.push({ name: within.join(' / '), mesh: one as Mesh });
    one.children.forEach((child) => look(child, within));
  };
  look(scene, []);
  return all;
}

/** How many cubic metres a closed shape holds as it stands in the scene. */
function holds(mesh: Mesh): number {
  const { index, attributes } = mesh.geometry as BufferGeometry;
  const at = (i: number) => new Vector3().fromBufferAttribute(attributes.position as never, i).applyMatrix4(mesh.matrixWorld);
  const count = index ? index.count : attributes.position.count;
  let six = 0;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => at(index ? index.getX(i + k) : i + k));
    six += a.dot(b.cross(c));
  }
  return Math.abs(six) / 6;
}

/** The colour it is painted, however the window holds it. Null when it has none that can be read. */
function colourOf(mesh: Mesh): string | null {
  const paint = (mesh.material as { color?: unknown } | undefined)?.color;
  if (paint instanceof THREE.Color) return `#${paint.getHexString()}`;
  return typeof paint === 'string' || typeof paint === 'number' ? `#${new THREE.Color(paint).getHexString()}` : null;
}

function shown({ name, mesh }: { name: string; mesh: Mesh }) {
  const box = new Box3().setFromObject(mesh);
  const geometry = mesh.geometry as BufferGeometry;
  return {
    name,
    shape: geometry.type,
    corners: geometry.getAttribute('position')?.count ?? 0,
    faces: (geometry.index ? geometry.index.count : geometry.getAttribute('position')?.count ?? 0) / 3,
    cubicMetres: holds(mesh),
    middle: box.getCenter(new Vector3()).toArray(),
    size: box.getSize(new Vector3()).toArray(),
    colour: colourOf(mesh),
    seen: mesh.visible,
  };
}

/** Two places are enough for how warm a thing is, and four for how much of it is left: finer than that is the machine's own. */
const places = (n: number | undefined, to: number) => (typeof n === 'number' ? Math.round(n * 10 ** to) / 10 ** to + 0 : null);

function warmth(scene: Object3D, air: ReturnType<typeof airOf>, after: number[]) {
  const heat = new Heat();
  scene.add(heat.group);
  const all = things(scene);
  const record: Record<string, unknown> = {};
  let done = 0;
  for (const seconds of after) {
    // A tenth of a second of the window at a time, as it draws; the scene's clock makes more of it.
    for (; done < seconds - 1e-6; done += 0.1 * air.clock) heat.update(scene, 0.1, air);
    record[`after ${seconds} s`] = Object.fromEntries(
      all.map(({ name, mesh }) => {
        const glow = (mesh.material as MeshPhysicalMaterial).emissive;
        return [name, { degrees: places(heat.of(mesh), 2), sideDegrees: places(heat.side(mesh), 2), left: places(heat.left(mesh), 4), seen: mesh.visible, glows: glow && glow.getHex() ? `#${glow.getHexString()}` : null }];
      })
    );
  }
  heat.stop();
  scene.remove(heat.group);
  return record;
}

/** A planet's first day in eighths, by its own clock: where the sun is, the light, and how warm the air and the ground are. */
function aDay(node: R3FNode) {
  const life = new PlanetLife(planetIn(node)!);
  const props = node.children?.find(({ type }) => type === 'Environment')?.props;
  return Array.from({ length: 9 }, () => {
    const { sun, warmth, hours } = life;
    const look = skyLook(life.planet, sun);
    const now = {
      hours: places(hours, 3), clockFace: places(sun.hour, 3), sunHeight: places(sun.height, 3), sunTowards: sun.towards.map((n) => places(n, 4)),
      sunlight: look.sun.map((n) => places(n, 4)), skylight: places(look.sky, 4), air: places(life.air(props).temperature, 2), ground: places(warmth.ground, 2),
    };
    life.go(life.planet.day / 8, 3600);
    return now;
  });
}

/** The hottest a thing gets in so many seconds of the scene's clock. */
function hottest(scene: Object3D, air: ReturnType<typeof airOf>, name: string, seconds: number): number {
  const heat = new Heat();
  scene.add(heat.group);
  const { mesh } = things(scene).find((one) => one.name === name)!;
  let most = -Infinity;
  for (let done = 0; done < seconds - 1e-6; done += 0.1 * air.clock) {
    heat.update(scene, 0.1, air);
    most = Math.max(most, heat.of(mesh) ?? -Infinity);
  }
  heat.stop();
  scene.remove(heat.group);
  return most;
}

describe('golden scenes of the new words, in the window', () => {
  it('every scene here has a saved answer, and every saved answer a scene', () => {
    expect(savedNames()).toEqual(Object.keys(ALL).sort());
  });

  it.each(Object.entries(ALL))('%s becomes what is saved', async (name, { warmthAfter, days }) => {
    const node = read(name);
    const { scene } = await open(node);
    const record: Record<string, unknown> = { scene: name, shown: things(scene).map(shown) };
    if (warmthAfter) {
      const air = airOf(node.children?.find(({ type }) => type === 'Environment')?.props);
      Object.assign(record, { air, warmth: warmth(scene, air, warmthAfter) });
    }
    if (days) record.planet = aDay(node);
    const now = tidy(record);
    expect(now).toEqual(savedAnswer(name, now));
  }, 120_000);

  /**
   * A FAULT, and not a saved answer. Ice that melts in a hot pan leaves water that boils off: it is at
   * 100 degrees for a minute and a half. So it is in this scene with its clock at 1 or 6, and at 60 in air
   * of 25 degrees. At 60 in air of 15 degrees the water is gone in the same step as the ice, and never
   * gets warmer than 18 degrees. This holds while the fault is there. When it fails the fault is mended:
   * take this test out.
   */
  it('FAULT in heat-breakfast: in cooler air and on a fast clock the meltwater is gone at once, and never boils', async () => {
    const node = (text: string) => {
      const parsed = parseHolo(text);
      expect(parsed.errors ?? []).toEqual([]);
      return JSON.parse(JSON.stringify(toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!)))) as R3FNode;
    };
    const most = async (text: string) => {
      const said = node(text);
      const { scene } = await open(said);
      const most = hottest(scene, airOf(said.children?.find(({ type }) => type === 'Environment')?.props), 'Ice', 600);
      await close!();
      close = undefined;
      return most;
    };
    const text = sceneText('heat-breakfast');
    expect(text).toContain('temperature: 25 //~');
    const cooler = text.replace('temperature: 25 //~', 'temperature: 15');
    // As it should be: the water boils.
    expect(await most(text)).toBeGreaterThanOrEqual(100);
    expect(await most(cooler.replace('clock: 60 //~', 'clock: 6'))).toBeGreaterThanOrEqual(100);
    // The fault: it does not.
    expect(await most(cooler)).toBeLessThan(30);
  }, 120_000);
});
