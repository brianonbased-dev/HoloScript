/** How an apple rots and dries out. Each thing that it goes by is changed alone here, and what is expected is counted by hand. */
import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, Object3D, Scene, SphereGeometry, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { fullAt } from '../utils/damp';
import { DrawnTogether } from '../utils/drawnTogether';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { drawnFrom, foldedAt, ownOf, rotOn, soundOf, spreadAt, waitsAt, type Rots, type Rotting } from '../utils/rot';
import { windOf } from '../utils/wind';

const DAY = 86_400;
type Three = [number, number, number];
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function propsOf(words: string): Record<string, unknown> {
  const read = parseHolo(`composition "S" { object "It" { geometry: "sphere" radius: 0.04 ${words} } }`);
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  return all(new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node).find(({ id }) => id === 'It')!.props;
}
function thing(name: string, words: string, at: Three = [0, 0, 0], shape = new SphereGeometry(0.5, 32, 16)): Mesh {
  const props = propsOf(words);
  const mesh = new Mesh(shape, new MeshPhysicalMaterial({ color: '#aa1111' }));
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props), wind: windOf(props) };
  mesh.scale.setScalar(0.08);
  mesh.position.set(...at);
  return mesh;
}
const apple = (name = 'One apple', words = '', at?: Three) => thing(name, `material: "apple" ${words}`, at);
const APPLE = propsOf('material: "apple"').madeOf as { rots: Rots; density: number };
const { rots } = APPLE;
const AIR: Air = { temperature: 20, clock: 100_000, humidity: 50, asked: true };
/** In days of the scene. */
function run(root: Object3D, days: number, air: Partial<Air> = {}, heat = new Heat()): Heat {
  const now = { ...AIR, ...air };
  for (let done = 0; done < days * DAY - 1; done += 0.1 * now.clock) heat.update(root, 0.1, now);
  return heat;
}
const looks = ({ material }: Mesh) => material as MeshPhysicalMaterial;
/** The day it is no longer all sound, and the day less than a hundredth of it is. */
function daysOf(mesh: Mesh, air: Partial<Air> = {}, ...more: Mesh[]): [number, number] {
  const [root, heat, days] = [new Scene().add(mesh, ...more), new Heat(), [Infinity, Infinity] as [number, number]];
  for (let day = 1; day < 400 && days[1] === Infinity; day++) {
    run(root, 1, { clock: DAY * 5, ...air }, heat);
    if (days[0] === Infinity && heat.sound(mesh)! < 1) days[0] = day;
    if (heat.sound(mesh)! < 0.01) days[1] = day;
  }
  return days;
}

describe('no two are alike', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => ownOf(i ? `Apple ${i + 1}` : 'Apple', rots));
  it('each has numbers of its own', () => {
    for (const of of ['waits', 'spreads', 'skin', 'wrinkles'] as const) {
      const all = twenty.map((one) => one[of] / rots[of]![0]);
      expect(new Set(all).size).toBe(20);
      expect(Math.max(...all) / Math.min(...all)).toBeGreaterThan(rots[of]![1] ** 2);
    }
    expect(new Set(twenty.map(({ way }) => way.toArray().join())).size).toBe(20);
    expect(new Set(twenty.map(({ pattern }) => pattern)).size).toBe(20);
  });
  it('of a thousand, half are over the middle one and two in three as near it as was said', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ownOf(`A${i}`, rots));
    for (const of of ['waits', 'spreads', 'skin'] as const) {
      const [middle, apart] = rots[of];
      const all = many.map((one) => one[of] / middle);
      expect(all.filter((n) => n > 1).length / 1000).toBeCloseTo(0.5, 1);
      expect(all.filter((n) => n < apart && n > 1 / apart).length / 1000).toBeCloseTo(0.68, 1);
      expect(Math.max(...all)).toBeLessThanOrEqual(apart ** 2.3 * 1.0001);
    }
  });
  it('a store of a thousand goes bad as one was seen to: 8 or 9 in 100 in 30 days, 28 in 60, 47 in 120', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ownOf(`A${i}`, rots));
    for (const [days, bad] of [[30, 0.085], [45, 0.155], [60, 0.28], [90, 0.38], [120, 0.47]]) {
      const gone = many.filter((one) => waitsAt(22, rots, one) * days * DAY > 1).length / 1000;
      expect(Math.abs(gone - bad), `${days} days`).toBeLessThan(0.06);
    }
  });
  it('one thing more to draw for each changes none of what is drawn', () => {
    const one = ownOf('One apple', rots);
    expect(ownOf('One apple', { ...rots, waits: [1, 2] })).toEqual({ ...one, waits: expect.any(Number) });
  });
  it('of a hundred, 62 get a firm rot, 28 blue mould and the rest grey', () => {
    const many = Array.from({ length: 1000 }, (_, i) => ownOf(`A${i}`, rots).mould);
    for (const [kind, share] of [[0, 0.63], [1, 0.28], [2, 0.09]]) expect(many.filter((n) => n === kind).length / 1000).toBeCloseTo(share, 1);
  });
  /** Written down, so that a change to how it is drawn, which would change everybody's bowl, is seen. */
  const FIRST = 0.9330464841332287;
  it('the same name draws the same, today and next year', () => {
    const [draw, again] = [drawnFrom('Apple'), drawnFrom('Apple')];
    expect([draw(), draw(), draw()]).toEqual([again(), again(), again()]);
    expect(ownOf('One apple', rots)).toEqual(ownOf('One apple', rots));
    expect(drawnFrom('Apple')()).toBeCloseTo(FIRST, 9);
  });

  const bowl = (names: string[]) => names.map((name, i) => apple(name, '', [i * 0.08, 0, 0]));
  const seen = (all: Mesh[], heat: Heat) => all.map((one) => [heat.sound(one), heat.left(one)]);
  it('a bowl comes back the same, and it is the same one that goes first', () => {
    const names = ['Apple', 'Apple 2', 'Apple 3', 'Apple 4', 'Apple 5', 'Apple 6'];
    const [one, two] = [bowl(names), bowl(names)];
    const first = seen(one, run(new Scene().add(...one), 80));
    expect(seen(two, run(new Scene().add(...two), 80))).toEqual(first);
    expect(new Set(first.map(([sound]) => sound)).size).toBeGreaterThan(2);
  });
  it('one more apple, first or last in the text and touching the others, changes none of them', () => {
    const names = ['Apple', 'Apple 2', 'Apple 3'];
    const alone = bowl(names);
    const before = seen(alone, run(new Scene().add(...alone), 75));
    expect(before.some(([sound]) => sound! < 1)).toBe(true);
    for (const more of [[...names, 'New'], ['New', ...names]]) {
      const all = bowl(more);
      const after = seen(all, run(new Scene().add(...all), 75)).filter((_, i) => more[i] !== 'New');
      expect(after).toEqual(before);
    }
  });
  it('two of one name differ too, and so do the same parts of two things', () => {
    const same = bowl(['Apple', 'Apple']);
    const [a, b] = seen(same, run(new Scene().add(...same), 25));
    expect(a[1]).not.toBe(b[1]);
    const trees = ['Tree', 'Tree 2'].map((name) => Object.assign(new Object3D(), { userData: { nodeId: name } }).add(apple()));
    const [c, d] = seen(trees.map(({ children }) => children[0] as Mesh), run(new Scene().add(...trees), 25));
    expect(c[1]).not.toBe(d[1]);
    // A tree more, ahead of them, and each still has its own apple.
    const more = ['New', 'Tree', 'Tree 2'].map((name) => Object.assign(new Object3D(), { userData: { nodeId: name } }).add(apple()));
    expect(seen(more.map(({ children }) => children[0] as Mesh), run(new Scene().add(...more), 25)).slice(1)).toEqual([c, d]);
  });
});

describe('how long it takes', () => {
  const mine = ownOf('One apple', rots);
  it('it is sound for as long as it waits, and then goes as its spot spreads', () => {
    const [begins, ends] = daysOf(apple());
    expect(begins).toBe(Math.ceil(mine.waits / DAY + 1e-9));
    const across = 0.08 / (mine.spreads * spreadAt(20, rots.between)) / DAY;
    expect(ends - mine.waits / DAY).toBeGreaterThan(across * 0.85);
    expect(ends - mine.waits / DAY).toBeLessThan(across + 1);
  });
  it('a spot spreads as was measured on apples', () => {
    const wider = (degrees: number, days: number) => 2 * days * DAY * rots.spreads[0] * spreadAt(degrees, rots.between) * 1000;
    // At 20 °C from 7.1 to 36.3 mm between the 2nd and the 8th day (PMC6435981).
    expect(Math.abs(wider(20, 6) / 29.2 - 1)).toBeLessThan(0.15);
    // In 3 days at 25 °C from about 4 to between 22 and 37 mm, six strains (PMC3768942).
    expect(wider(25, 3)).toBeGreaterThan(18);
    expect(wider(25, 3)).toBeLessThan(33);
    // About as wide as an apple after 14 days at 22 to 25 °C (PMC10673114, as the page of twenty apples read it), the first two still.
    expect(Math.abs(wider(23.5, 12) / 75 - 1)).toBeLessThan(0.15);
    // And in 30 days at 4 °C to between 3 and 5 mm, its wound with it. No number was set by this one.
    expect(wider(4, 30)).toBeGreaterThan(0.5);
    expect(wider(4, 30)).toBeLessThan(5);
  });
  it('what is sound is what is left of a ball, counted by throwing a million darts at it', () => {
    const draw = drawnFrom('darts');
    let [all, sound] = [0, 0];
    while (all < 200_000) {
      const [x, y, z] = [draw() * 2 - 1, draw() * 2 - 1, draw() * 2 - 1];
      if (x * x + y * y + z * z > 1) continue;
      all++;
      if ((x - 1) ** 2 + y * y + z * z > 1.1 ** 2) sound++;
    }
    expect(soundOf(0.04, 0.044)).toBeCloseTo(sound / all, 2);
    expect([soundOf(0.04, 0), soundOf(0.04, 0.08), soundOf(0.04, 9)]).toEqual([1, 0, 0]);
  });
  it('one long step comes to the same as many short ones, over the end of its waiting too', () => {
    const fresh = (): Rotting => ({ ...mine, waited: 0, spot: 0, dried: 0, glue: 1 });
    const [once, often] = [fresh(), fresh()];
    rotOn(once, rots, 60 * DAY, 20, AIR, 0.09);
    for (let i = 0; i < 6000; i++) rotOn(often, rots, DAY / 100, 20, AIR, 0.09);
    expect(once.spot).toBeGreaterThan(0);
    expect(often.spot).toBeCloseTo(once.spot, 9);
    expect(often.dried).toBeCloseTo(once.dried, 9);
  });
});

describe('each cause does its own, and nothing else', () => {
  const after = (days: number, air: Partial<Air> = {}, one = apple(), ...more: Mesh[]) => {
    const heat = run(new Scene().add(one, ...more), days, air);
    return { sound: heat.sound(one)!, left: heat.left(one)! };
  };
  // That the two are kept apart is a rule of ours. That real rot does not mind damp is not confirmed (decay.md).
  it('damp air keeps it from drying, and does nothing at all to the rot', () => {
    const [dry, usual, damp, full] = [0, 50, 90, 100].map((humidity) => after(50, { humidity }));
    expect(dry.sound).toBeLessThan(1);
    for (const one of [usual, damp, full]) expect(one.sound).toBe(dry.sound);
    // Half as dry, half as fast, while it has nearly all of its water: a rotten one leaks, and runs low.
    const [dried, half, tenth] = [0, 50, 90].map((humidity) => after(10, { humidity })).map(({ sound, left }) => (expect(sound).toBe(1), 1 - left));
    expect(half / dried).toBeCloseTo(0.5, 1);
    expect(tenth / dried).toBeCloseTo(0.1, 1);
    expect([dry, usual, damp, full].map(({ left }) => left)).toEqual([dry, usual, damp, full].map(({ left }) => left).sort((a, b) => a - b));
    expect(full.left).toBeCloseTo(1, 9);
  });
  it('a rotten one is drawn much smaller than a sound one, and being drawn smaller does nothing to the rot', () => {
    const [bitten, sound] = [apple('One apple', 'cut { geometry: "box" scale: [0.02, 0.02, 0.02] position: [0, 0, 0.04] }'), apple()];
    const heat = run(new Scene().add(bitten), 45);
    run(new Scene().add(sound), 45, {}, new Heat());
    expect(heat.sound(bitten)).toBeLessThan(0.02);
    expect(bitten.scale.x / sound.scale.x).toBeLessThan(0.95);
    for (const days of [55, 60]) for (const humidity of [20, 70]) expect(after(days, { humidity }).sound).toBe(after(days, { humidity: 100 }).sound);
  });
  it('in a day it loses as much as goes through that much skin', () => {
    const lost = ((1 - after(1).left) * 1000) / APPLE.density;
    const skin = 3 / (0.04 * APPLE.density);
    expect(lost / (ownOf('One apple', rots).skin * skin * 0.5 * fullAt(20) * DAY)).toBeCloseTo(1, 1);
  });
  it('a middle one loses as much weight as apples were seen to', () => {
    const one: Rotting = { ...ownOf('One apple', rots), skin: rots.skin[0], waited: 0, spot: 0, dried: 0, glue: 1 };
    const weighed = (days: number, temperature: number, humidity: number) => {
      const now = { ...one };
      rotOn(now, rots, days * DAY, temperature, { temperature, humidity }, 0.09);
      return now.dried;
    };
    // 5.5 to 6.5 % in 45 days at 18 to 25 °C and 70 % (PMC3550911), 6.4 % in 30 days at 22 °C and 65 % (PMC10493510).
    expect(weighed(45, 21.5, 70)).toBeGreaterThan(0.055 / rots.skin[1]);
    expect(weighed(45, 21.5, 70)).toBeLessThan(0.065 * rots.skin[1]);
    expect(weighed(30, 22, 65)).toBeGreaterThan(0.064 / rots.skin[1]);
    expect(weighed(30, 22, 65)).toBeLessThan(0.064 * rots.skin[1]);
  });
  it('a small one dries sooner than a big one', () => {
    const small = apple();
    small.scale.setScalar(0.04);
    expect((1 - after(5, {}, small).left) / (1 - after(5).left)).toBeCloseTo(2, 1);
  });
  it('cold makes it keep twice as long for each 10 °C', () => {
    const mine = ownOf('One apple', rots);
    expect(waitsAt(20, rots, mine) * mine.waits).toBeCloseTo(1, 12);
    expect(waitsAt(20, rots, mine) / waitsAt(10, rots, mine)).toBeCloseTo(2, 12);
    const [warm, cool] = [daysOf(apple())[0], daysOf(apple(), { temperature: 10 })[0]];
    expect(Math.abs(cool - 2 * warm)).toBeLessThanOrEqual(2);
  });
  it('frozen it keeps for ever, and hot it does not rot', () => {
    for (const temperature of [-10, 40]) expect(after(300, { temperature }).sound).toBe(1);
    // Nor does it get older while it is frozen: thawed, it waits as a fresh one does.
    const one = apple();
    const root = new Scene().add(one);
    const heat = run(root, 300, { temperature: -5 });
    expect(run(root, 5, {}, heat).sound(one)).toBe(1);
    // The control: just inside both.
    expect(after(300, { temperature: 8 }).sound).toBeLessThan(1);
    expect(after(300, { temperature: 33 }).sound).toBeLessThan(1);
  });
  it('it is its own warmth that counts, not that of the air: one kept cold in a warm room keeps', () => {
    const cold = apple('One apple', 'temperature: -5 stays_at: true');
    expect(after(60, {}, cold).sound).toBe(1);
    expect(after(60).sound).toBeLessThan(1);
  });
  it('wind does nothing to one that is whole', () => {
    const fan = thing('Fan', '@wind(direction: [1, 0, 0], strength: 5, radius: 4)', [-1, 0, 0]);
    expect(after(40, {}, apple(), fan)).toEqual(after(40));
  });
  it('no time, no change', () => {
    const one = apple('One apple', 'temperature: 20');
    const [root, heat] = [new Scene().add(one), new Heat()];
    for (let i = 0; i < 100; i++) heat.update(root, 0.1, { ...AIR, clock: 0 });
    expect([heat.sound(one), heat.left(one)]).toEqual([1, 1]);
  });
  it('nothing else rots', () => {
    for (const material of ['wood', 'plastic', 'flesh', 'stone']) {
      const heat = run(new Scene().add(thing('It', `material: "${material}"`)), 1);
      expect(heat.sound(new Mesh())).toBeUndefined();
    }
    const wood = thing('It', 'material: "wood"');
    expect(run(new Scene().add(wood), 100).sound(wood)).toBe(1);
    expect(looks(wood).customProgramCacheKey()).not.toMatch(/^rot /);
  });
});

it('it has no folds until about as much is gone as it says, and they get deeper after', () => {
  const at = (dried: number) => foldedAt({ dried, wrinkles: 0.09 });
  expect([at(0), at(0.06), at(0.5)]).toEqual([0, 0, 1]);
  expect(at(0.09)).toBeGreaterThan(0.02);
  expect(at(0.2)).toBeGreaterThan(at(0.12));
  expect(foldedAt({ dried: 0.09, wrinkles: 0.14 })).toBe(0);
});
describe('one that is bitten', () => {
  const BITE = 'cut { geometry: "sphere" radius: 0.02 position: [0.04, 0, 0] }';
  it('does not wait, and goes from the bite', () => {
    const bitten = apple('One apple', BITE);
    expect(daysOf(bitten)[0]).toBe(1);
    const [whole, cut] = [apple(), apple('One apple', BITE)];
    run(new Scene().add(whole), 60);
    run(new Scene().add(cut), 5);
    const from = (mesh: Mesh) => shader(mesh).uniforms.rotFrom.value as Vector3;
    expect(from(cut).x).toBeCloseTo(0.04, 2);
    expect(from(whole).distanceTo(ownOf('One apple', rots).way.clone().multiplyScalar(0.04))).toBeLessThan(0.006);
  });
});

function shader(mesh: Mesh) {
  const made = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <normal_fragment_maps>' };
  looks(mesh).onBeforeCompile(made as never, undefined as never);
  return made;
}
describe('how it looks', () => {
  it('its spot and folds are what was counted, and it is smaller by the water that left it, on its foot', () => {
    const one = apple();
    const root = new Scene().add(one);
    const heat = run(root, 60);
    const { uniforms, fragmentShader } = shader(one);
    expect(uniforms.rotSpot.value).toBeGreaterThan(0);
    expect(uniforms.rotDry.value).toBeGreaterThan(0);
    expect(uniforms.rotFolds.value).toBeGreaterThan(0);
    expect([uniforms.rotMould.value, uniforms.rotPattern.value]).toEqual([ownOf('One apple', rots).mould, ownOf('One apple', rots).pattern]);
    // Firm rot is not as soft as mould is.
    expect(uniforms.rotSoft.value).toBeCloseTo(0.6 * (1 - heat.sound(one)!), 9);
    expect((uniforms.rotDown.value as Vector3).toArray()).toEqual([0, -1, 0]);
    one.rotation.x = Math.PI; // it lies on its other end now, and sags that way
    run(root, 0.1, {}, heat);
    expect((shader(one).uniforms.rotDown.value as Vector3).y).toBeCloseTo(1, 9);
    one.rotation.x = 0;
    // Its folds are drawn as big as it is, whether its size is in its shape or in its scale.
    expect(uniforms.rotAcross.value).toBeCloseTo(0.08, 3);
    const other = thing('One apple', 'material: "apple"', [0, 0, 0], new SphereGeometry(0.04, 32, 16));
    other.scale.setScalar(1);
    run(new Scene().add(other), 60);
    expect(shader(other).uniforms.rotAcross.value).toBeCloseTo(0.08, 3);
    expect(fragmentShader).toContain('rotFold(vRotAt)');
    const left = heat.left(one)!;
    expect(left).toBeLessThan(0.95);
    expect((one.scale.x / 0.08) ** 3 / left).toBeCloseTo(1, 1);
    expect(one.position.y - one.scale.y / 2).toBeCloseTo(-0.04, 2);
  });
  it('a fresh one is as it was made, and drawn together with others like it', () => {
    const [one, two] = [apple(), apple('Apple 2', '', [1, 0, 0])];
    const root = new Scene().add(one, two);
    run(root, 0.1);
    expect(looks(one).customProgramCacheKey()).not.toMatch(/^rot /);
    const together = new DrawnTogether(() => root);
    together.gather();
    expect(together.group.children).toHaveLength(1);
    run(root, 60);
    together.group.updateMatrixWorld();
    expect(together.group.children).toHaveLength(0);
  });
  it('stopped, or changed by the scene, it is fresh again', () => {
    const one = apple();
    const root = new Scene().add(one);
    const heat = run(root, 60);
    heat.stop();
    expect(looks(one).customProgramCacheKey()).not.toMatch(/^rot /);
    expect(looks(one).userData.glows).toBeUndefined();
    expect(one.scale.x).toBe(0.08);
    run(root, 60, {}, heat);
    one.position.x = 3;
    run(root, 0.1, {}, heat);
    expect(heat.sound(one)).toBe(1);
    expect(heat.left(one)).toBeGreaterThan(0.99);
  });
  it('and so is one that did not get smaller, when the scene says something else of it', () => {
    const one = apple();
    const root = new Scene().add(one);
    const heat = run(root, 60, { humidity: 100 });
    expect(heat.sound(one)).toBeLessThan(1);
    one.userData.warmth = { ...one.userData.warmth, temperature: 15 };
    run(root, 0.1, { humidity: 100 }, heat);
    expect(heat.sound(one)).toBe(1);
    expect(looks(one).customProgramCacheKey()).not.toMatch(/^rot /);
  });
  it('where a scene says neither a warmth nor how damp it is, it stays as it is', () => {
    const one = apple();
    const heat = run(new Scene().add(one), 100, { asked: false });
    expect(heat.sound(one)).toBeUndefined();
  });
});
