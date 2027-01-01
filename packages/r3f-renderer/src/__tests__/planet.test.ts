/**
 * A scene on a planet, in the real window: what docs/proposals/planet.md and its four agreed answers say of the
 * light, the warmth and the falling. The numbers are the agreed ones, and not what the code gave.
 *
 * The scenes are core's own golden files, read by the real reader and opened by the real window.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { act, createRoot, extend, type RootState } from '@react-three/fiber';
import * as THREE from 'three';
import { BoxGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, Scene, type Fog, type Object3D } from 'three';
import { parseHolo, SceneIRCompiler, toPlainSceneIR } from '@holoscript/core/compiler/scene-ir';
import { planetOf, sunAt, type ScenePlanet } from '@holoscript/core/compiler/scene-render-helpers';
import type { R3FNode } from '@holoscript/core';
import { HoloSceneIRRenderer } from '../components/HoloSceneIRRenderer';
import { Falling } from '../utils/falling';
import { Heat } from '../utils/heat';
import { PlanetLife, planetIn } from '../utils/planetLife';
import { skyLook } from '../utils/planetSky';
import { PlanetWarmth } from '../utils/planetWarmth';
import { bodyOf } from '../utils/sceneBodies';
import { findNode } from '../utils/sceneForWindow';
import { Walker } from '../utils/walker';
import { beatSeconds } from '../utils/works';

/** What the window itself makes its walkers and its pendulums with. They are the real ones. */
const made = vi.hoisted(() => ({ walkers: [] as unknown[][], works: [] as unknown[][] }));
vi.mock('../utils/walker', async (real) => {
  const all = await real<typeof import('../utils/walker')>();
  return { ...all, Walker: class extends all.Walker { constructor(...said: ConstructorParameters<typeof all.Walker>) { super(...said); made.walkers.push(said); } } };
});
vi.mock('../utils/works', async (real) => {
  const all = await real<typeof import('../utils/works')>();
  return { ...all, Works: class extends all.Works { constructor(...said: ConstructorParameters<typeof all.Works>) { super(...said); made.works.push(said); } } };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
extend(THREE as never);

const SCENES = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'core', 'src', 'compiler', '__tests__', 'golden-output', 'new-words', 'scenes');
const text = (name: string) => readFileSync(join(SCENES, `planet-${name}.holo`), 'utf8').replace(/\r\n/g, '\n');
function read(source: string): R3FNode {
  const parsed = parseHolo(source);
  expect(parsed.errors ?? []).toEqual([]);
  return JSON.parse(JSON.stringify(toPlainSceneIR(new SceneIRCompiler({}).compileComposition(parsed.ast!))));
}
const planet = (source: string): ScenePlanet => planetIn(read(source))!;

let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** The scene in the real window, beside the page's own lamp, with a way to let time go by. */
async function open(source: string, walk = false) {
  const node = read(source);
  const canvas = Object.assign(new EventTarget(), {
    style: {}, width: 100, height: 100, clientHeight: 100, tabIndex: -1, focus() {}, blur() {}, removeAttribute() {}, setAttribute() {}, setPointerCapture() {}, ownerDocument: new EventTarget(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
  });
  const gl = {
    domElement: canvas, render() {}, setSize() {}, setPixelRatio() {}, dispose() {}, shadowMap: {},
    xr: Object.assign(new EventTarget(), { setAnimationLoop() {} }),
  };
  const root = createRoot(canvas as never);
  await root.configure({ gl: () => gl as never, frameloop: 'never', size: { width: 100, height: 100, top: 0, left: 0 } });
  let state!: RootState;
  close = async () => act(async () => root.unmount());
  const draw = async (inside: boolean) =>
    act(async () => void (state = root.render([createElement('pointLight', { key: 'page', name: 'page', intensity: 1.2 }), inside && createElement(HoloSceneIRRenderer, { key: 'scene', node, falls: true, walk } as never)] as never).getState()));
  await draw(true);
  let now = 0;
  const { scene } = state;
  return {
    scene,
    gl: gl as unknown as { shadowMap: { enabled?: boolean } },
    named: <T extends Object3D>(name: string) => scene.getObjectByName(name) as T,
    /** So many of the visitor's seconds, a twentieth at a time. */
    on: async (seconds: number) => act(async () => { for (const until = now + seconds - 1e-9; now < until; ) state.advance((now += 0.05)); }),
    leave: () => draw(false),
  };
}
type Opened = Awaited<ReturnType<typeof open>>;
const sunOf = ({ named }: Opened) => named<Group>('scene-planet').children.find((one) => one instanceof DirectionalLight) as DirectionalLight;
const skyOf = ({ named }: Opened) => named<Group>('scene-planet').children.find((one) => one instanceof HemisphereLight) as HemisphereLight;
const domeOf = ({ named }: Opened) => named<Group>('scene-planet').children[0] as Mesh<BoxGeometry, THREE.ShaderMaterial>;

describe('the light of a scene on a planet', () => {
  it('has a noon, a dark midnight 12 seconds on, and a noon again, by itself', async () => {
    const beach = await open(text('beach'));
    const [sun, sky] = [sunOf(beach), skyOf(beach)];
    await beach.on(0.05);
    expect(sun.intensity).toBeGreaterThan(2);
    expect(sun.castShadow).toBe(true);
    expect(beach.gl.shadowMap.enabled).toBe(true);
    const noon = sky.intensity;
    // The pole is 2 high, and its shadow is 0.34 long and points north.
    const towards = sun.position.clone().sub(sun.target.position).normalize();
    expect((2 * towards.z) / towards.y).toBeCloseTo(0.34, 1);
    expect(beach.named<THREE.PointLight>('page').intensity).toBe(0);
    await beach.on(12);
    expect(sun.intensity).toBe(0);
    expect(sky.intensity).toBeLessThan(noon / 5);
    await beach.on(12);
    expect(sun.intensity).toBeGreaterThan(2);
    await beach.leave();
    expect(beach.named<THREE.PointLight>('page').intensity).toBe(1.2);
    expect(beach.named('scene-planet')).toBeUndefined();
  });

  it('leaves the last light in the sky until the sun is 18 degrees down, and none straight from it', () => {
    const earth = planet(text('beach'));
    const at = (height: number) => skyLook(earth, { height, towards: [0, 0, 1], hour: 0 });
    expect(at(-0.01).sun).toEqual([0, 0, 0]);
    expect(at(-6).sky).toBeGreaterThan(0.01);
    expect(at(-17).sky).toBeGreaterThan(0);
    expect(at(-18).sky).toBe(0);
    // A low sun is red, and the noon one nearly white.
    const [low, noon] = [at(3).sun, at(80).sun];
    expect(low[0] / low[2]).toBeGreaterThan(5);
    expect(noon[0] / noon[2]).toBeLessThan(1.5);
  });

  it('is blue at noon with air and black without, and dark at once', async () => {
    const moon = await open(text('moon'));
    await moon.on(0.05);
    const top = () => (domeOf(moon).material.uniforms.top.value as Color).getHSL({ h: 0, s: 0, l: 0 });
    expect(top().l).toBe(0);
    expect(sunOf(moon).intensity).toBeGreaterThan(2.5);
    const blue = (air: number) => skyLook({ ...planet(text('own')), air }, { height: 50, towards: [0, 0, 1], hour: 12 }).sky;
    expect(blue(0.6)).toBeGreaterThan(0.4);
    expect(blue(0)).toBe(0);
    expect(skyLook(planet(text('moon')), { height: -0.1, towards: [0, 0, 1], hour: 18 })).toMatchObject({ sun: [0, 0, 0], sky: 0 });
    // Less sunlight is less light.
    const lit = (sunlight: number) => skyLook({ ...planet(text('own')), sunlight }, { height: 50, towards: [0, 0, 1], hour: 12 }).sun[0];
    expect(lit(0.43)).toBeLessThan(lit(1) * 0.8);
  });

  it('keeps the fog that is written, and has it dark at night', async () => {
    const foggy = await open(text('pinned'));
    await foggy.on(0.05);
    const fog = foggy.scene.fog as Fog;
    expect([fog.near, fog.far]).toEqual([2, 30]);
    const noon = fog.color.getHSL({ h: 0, s: 0, l: 0 }).l;
    await foggy.on(12);
    expect([fog.near, fog.far]).toEqual([2, 30]);
    expect(fog.color.getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(noon / 10);
    expect(sunOf(foggy).intensity).toBe(0);
  });

  it('holds a sky or an ambient light that is written, while the hours go on', async () => {
    const own = text('beach').replace('clock: 3600', 'clock: 3600 ambient_light: 0.3');
    const lit = await open(own);
    await lit.on(12);
    expect(skyOf(lit).intensity).toBe(0);
    const ambient: number[] = [];
    lit.scene.traverse((one) => void ((one as THREE.AmbientLight).isAmbientLight && ambient.push((one as THREE.AmbientLight).intensity)));
    expect(ambient).toEqual([0.3]);
    await close!();
    const named = await open(text('beach').replace('clock: 3600', 'clock: 3600 skybox: "day"'));
    await named.on(12);
    expect(named.named('scene-planet')).toBeUndefined();
    expect(named.named<THREE.PointLight>('page').intensity).toBe(1.2);
  });

  it('is all left out where no planet is said', async () => {
    const plain = await open(text('beach').split('\n').filter((line) => !line.trimEnd().endsWith('//~')).join('\n'));
    await plain.on(1);
    expect(plain.named('scene-planet')).toBeUndefined();
    expect(plain.named<THREE.PointLight>('page').intensity).toBe(1.2);
    expect(plain.gl.shadowMap.enabled).toBeFalsy();
  });
});

/** The coldest and warmest of the air on the day that begins so many days into the run, with what the clock face said. */
function dayOf(planet: ScenePlanet, after = 4, of: 'air' | 'ground' = 'air') {
  const warms = new PlanetWarmth(planet);
  const all = Array.from({ length: 289 }, (_, i) => {
    const hours = (after + i / 288) * planet.day;
    return { degrees: warms.at(hours)[of], hour: sunAt(planet, hours).hour };
  });
  const by = [...all].sort((a, b) => a.degrees - b.degrees);
  return { coldest: by[0], warmest: by[by.length - 1], all };
}
const between = (value: number, least: number, most: number) => {
  expect(value).toBeGreaterThanOrEqual(least);
  expect(value).toBeLessThanOrEqual(most);
};

describe('the warmth of a planet', () => {
  it.each([
    ['2027-06-21', [14, 29], [19, 43], [4.9, 14.5], 4 + 55 / 60],
    ['2027-12-21', [4, 13], [16, 22], [6, 15], 7 + 5 / 60],
  ] as [string, [number, number], [number, number], [number, number], number][])('on the beach on %s is inside all the ranges that were agreed at once', (date, cold, warm, apart, sunrise) => {
    const { coldest, warmest } = dayOf(planet(text('beach').replace('2027-06-21', date)));
    between(coldest.degrees, ...cold);
    between(warmest.degrees, ...warm);
    between(warmest.degrees - coldest.degrees, ...apart);
    between(warmest.hour, 12, 17);
    between(coldest.hour, sunrise - 1.5, sunrise + 1.5);
  });

  it.each(['beach', 'own', 'moon'])('of %s loses nothing: what came in and did not go out is still there', (name) => {
    const warms = new PlanetWarmth(planet(text(name)));
    warms.at(planet(text(name)).day * 20);
    const { sun, sky, afar, kept } = warms.books;
    expect(sun).toBeGreaterThan(1e6);
    expect(Math.abs(sun - sky + afar - kept) / sun).toBeLessThan(1e-9);
    // And it is really kept: as much as the ground, the air and the deep have warmed.
    expect(Math.abs(kept)).toBeLessThan(sun);
  });

  it('of a dimmer sun is colder at every hour, and without air day and night are further apart', () => {
    const own = planet(text('own'));
    const bright = dayOf({ ...own, sunlight: 1 }).all;
    dayOf(own).all.forEach(({ degrees }, i) => expect(degrees).toBeLessThan(bright[i].degrees));
    const swing = (one: ScenePlanet) => { const { coldest, warmest } = dayOf(one); return warmest.degrees - coldest.degrees; };
    expect(swing({ ...own, air: 0 })).toBeGreaterThan(5 * swing(own));
  });

  it('on the Moon is above 90 in the noon sun and below -100 at the end of the night', async () => {
    const life = new PlanetLife(planet(text('moon')));
    const moon = await open(text('moon'));
    // The floor itself, warmed by the window's own heat, an hour a step for a month of the Moon's days.
    const floor = (() => { let found!: Mesh; moon.scene.traverse((one) => { if (one.userData.nodeId === 'Floor' && (one as Mesh).isMesh) found = one as Mesh; }); return found; })();
    const heat = new Heat();
    moon.scene.add(heat.group);
    const seen = new Map<number, number>();
    for (let hour = 1; hour <= 709 * 2; hour++) {
      life.go(0.1, 36_000);
      heat.update(moon.scene, 0.1, { ...life.air(), clock: 36_000 });
      seen.set(hour, heat.of(floor)!);
    }
    expect(seen.get(709)).toBeGreaterThan(90);
    expect(seen.get(709 + 530)).toBeLessThan(-100); // a little before the sun comes up
    heat.stop();
  }, 60_000);

  it('is held where the scene says it, and the rest goes on', () => {
    const props = findNode(read(text('pinned')), 'Environment')!.props;
    const life = new PlanetLife(planetIn(read(text('pinned')))!);
    const [held, free, high]: number[][] = [[], [], []];
    for (let i = 0; i < 48; i++) {
      life.go(0.5, 3600);
      held.push(life.air(props).temperature);
      free.push(life.air({ clock: 3600 }).temperature);
      high.push(life.sun.height);
    }
    expect(new Set(held)).toEqual(new Set([12]));
    expect(Math.max(...free) - Math.min(...free)).toBeGreaterThan(4.9);
    expect(Math.max(...high) - Math.min(...high)).toBeGreaterThan(110);
    expect(life.air({ humidity: 80 }).humidity).toBe(80);
  });

  it('is the same every time, however the seconds are cut', () => {
    const run = (step: number) => {
      const life = new PlanetLife(planet(text('beach')));
      for (let i = 0; i < 30 / step; i++) life.go(step, 3600);
      return life;
    };
    expect(run(0.5).warmth).toEqual(run(0.5).warmth);
    expect(run(0.5).warmth.air).toBeCloseTo(run(0.125).warmth.air, 6);
  });

  it('reaches the things in the scene: a puddle dries, on the Moon it does not', async () => {
    const pool = (name: string) => text(name).replace('  object ', '  object "Pool" { geometry: "cylinder" radius: 0.3 height: 0.002 position: [2, 0.001, 0] material: "water" }\n  object ');
    const left = async (source: string) => {
      const { scene } = await open(source);
      const life = new PlanetLife(planet(source));
      const heat = new Heat();
      scene.add(heat.group);
      let water!: Mesh;
      scene.traverse((one) => { if (one.userData.nodeId === 'Pool' && (one as Mesh).isMesh) water = one as Mesh; });
      for (let i = 0; i < 100; i++) { life.go(0.1, 600); heat.update(scene, 0.1, { ...life.air(findNode(read(source), 'Environment')!.props), clock: 600 }); }
      const now = heat.left(water)!;
      heat.stop();
      await close!();
      close = undefined;
      return now;
    };
    const wet = await left(pool('beach'));
    expect(wet).toBeLessThan(0.99);
    const foggy = pool('pinned');
    expect(await left(foggy)).toBe(await left(foggy.replace(/fog: \{[^}]*\}/, '')));
    const airless = planetOf({ planet: 'moon' })!;
    expect(new PlanetLife(airless).air({ humidity: 90 })).toMatchObject({ none: true, humidity: undefined });
  }, 60_000);
});

describe('what a planet pulls with', () => {
  it('is what the window gives its walkers and its pendulums, and nothing where no planet is said', async () => {
    made.walkers.length = made.works.length = 0;
    await open(text('own'), true);
    expect(made.walkers[0]).toEqual([1, 3.7]);
    expect(made.works[0][0]).toBe(3.7);
    await close!();
    made.walkers.length = made.works.length = 0;
    await open('composition "S" { object "Floor" { geometry: "box" scale: [6, 0.1, 6] } }', true);
    expect(made.walkers[0]).toEqual([1, undefined]);
    expect(made.works[0][0]).toBeUndefined();
  });

  it.each([
    ['beach', 1.01, 1, 2.01],
    ['own', 1.64, 2.65, 3.27],
    ['moon', 2.48, 6.06, 4.94],
  ])('%s: a fall of 5 metres, a jump and a pendulum of 1 metre', async (name, falls, jumps, swings) => {
    const { gravity } = planet(text(name));
    // In the window itself: the ball of the scene, as the page draws it.
    const scene = await open(name === 'beach' ? text('beach').replace('object "Pole"', 'object "Ball" @physics { geometry: "sphere" radius: 0.2 position: [3, 5.2, 0] material: "steel" }\n  object "Pole"') : text(name));
    let ball!: Mesh;
    scene.scene.traverse((one) => { if (one.userData.nodeId === 'Ball' && (one as Mesh).isMesh) ball = one as Mesh; });
    let time = 0;
    // Until it lies there or, being steel, comes up again.
    for (let was = Infinity, now = 5.2; time < 5 && now < was && now > 0.21; time += 0.05) {
      was = now;
      await scene.on(0.05);
      now = ball.getWorldPosition(new THREE.Vector3()).y;
    }
    expect(Math.abs(time - falls)).toBeLessThan(0.08);

    // To a hundredth of a second, with the falling alone.
    const drop = new Mesh(new THREE.SphereGeometry(0.2));
    drop.position.y = 5.2;
    drop.userData = { nodeId: 'drop', body: bodyOf({ rigidBody: { type: 'dynamic' } }) };
    const floor = new Mesh(new BoxGeometry(6, 0.1, 6));
    floor.position.y = -0.05;
    floor.userData = { nodeId: 'floor', body: bodyOf({}) };
    const root = new Scene().add(new Group().add(drop), new Group().add(floor));
    const falling = new Falling(gravity);
    let gone = 0;
    const heights: number[] = [];
    for (; gone < 5; gone += 1 / 120) {
      falling.update(root, 1 / 120);
      const now = drop.getWorldPosition(new THREE.Vector3()).y;
      if (now < 0.21) break;
      heights.push(now);
    }
    // Its speed over the last tenth of a second, and what it gains in the rest of that.
    const [last, before] = [heights[heights.length - 1], heights[heights.length - 13]];
    const speed = (before - last) / 0.1 + gravity * 0.05;
    expect(Math.abs(gone - falls)).toBeLessThan(0.02);
    expect(Math.abs(speed / (gravity * falls) - 1)).toBeLessThan(0.05);

    const walker = new Walker(1, gravity);
    walker.see(new Scene().add(new Group().add(floor)));
    walker.settle(1 / 60);
    const ground = walker.feet.y;
    expect(walker.jump()).toBe(true);
    let top = 0;
    for (let i = 0; i < 600; i++) { walker.settle(1 / 60); top = Math.max(top, walker.feet.y - ground); }
    expect(top).toBeCloseTo(jumps, 1);
    expect(walker.feet.y).toBeCloseTo(ground, 3); // and comes down again

    expect(2 * beatSeconds(1, gravity, 0)).toBeCloseTo(swings, 1);
  }, 30_000);
});
