/**
 * Golden examples for things you can touch: small scenes whose answers were worked out on paper first
 * (examples/golden/README.md). They are read from the file, compiled and let go, as Studio does.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, MathUtils, Mesh, Scene, SphereGeometry, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { HoloCutGeometry } from '../utils/cutShape';
import { Falling } from '../utils/falling';
import { airOf, Heat, warmthOf } from '../utils/heat';
import { getGeometry } from '../utils/materialUtils';
import { bodyOf, volumeOf } from '../utils/sceneBodies';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const file = (name: string) => readFileSync(fileURLToPath(new URL(`../../../../examples/${name}`, import.meta.url)), 'utf8');
const known = new Map<string, Node>();
function compiled(text: string): Node {
  if (known.has(text)) return known.get(text)!;
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  known.set(text, new SceneIRCompiler().compileComposition(ast!) as unknown as Node);
  return known.get(text)!;
}

/** The scene, or only those things of it, drawn and let go. */
function open(text: string, only?: string[]) {
  const root = new Scene();
  const nodes = all(compiled(text));
  for (const { id, props } of nodes) {
    if (!props.cut && !['box', 'cube', 'sphere'].includes(props.hsType)) continue;
    if (only && !only.includes(id!)) continue;
    const ball = props.hsType === 'sphere';
    const shape = () => (props.cut ? new HoloCutGeometry(...((getGeometry(props.hsType, props.size, props) as any).props.args as [string])) : new BoxGeometry(1, 1, 1));
    const mesh = new Mesh(ball ? new SphereGeometry(...(props.args as Three)) : shape());
    if (!ball && props.scale) mesh.scale.set(...(props.scale as Three));
    mesh.position.set(...(props.position as Three));
    if (props.rotation) mesh.rotation.set(...((props.rotation as Three).map(MathUtils.degToRad) as Three));
    mesh.userData = { nodeId: id, body: bodyOf(props), warmth: warmthOf(props) };
    root.add(new Group().add(mesh));
  }
  const falling = new Falling();
  const mesh = (id: string) => {
    let found!: Mesh;
    root.traverse((one) => void (one.userData.nodeId === id && (found = one as Mesh)));
    return found;
  };
  const place = (id: string) => mesh(id).getWorldPosition(new Vector3());
  const [heat, air] = [new Heat(), airOf(nodes.find(({ props }) => props.humidity !== undefined)?.props)];
  /** How many seconds have gone by in the scene when that is so, looked at every `step` of them. */
  const when = (step: number, most: number, so: () => boolean) => {
    for (let gone = step; gone <= most; gone += step) {
      heat.update(root, 0.1, { ...air, clock: step / 0.1 });
      if (so()) return gone;
    }
    return Infinity;
  };
  return { root, mesh, heat, when, place, on: (seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) falling.update(root, 1 / 60); } };
}

/**
 * Worked out with a pencil, not read off a run. The physics starts half a step late, so 0.4972 s have gone by
 * after half a second. `loses` is what the house takes off anything that rolls: 0.35 m/s² and 0.4 of its speed, a guess.
 */
const [G, T] = [9.81, 0.4972];
const [sin, cos] = [(a: number) => Math.sin((a * Math.PI) / 180), (a: number) => Math.cos((a * Math.PI) / 180)];
const goes = (pull: number) => (pull * T * T) / 2;
const loses = (pull: number) => ((pull - 0.35) / 0.4) * (T - (1 - Math.exp(-0.4 * T)) / 0.4);

describe('golden: slopes', () => {
  const scene = open(file('golden/slopes.holo'));
  const names = ['Block that holds', 'Block that slides', 'Apple that rolls', 'Apple that slips', 'Apple that falls'];
  const before = names.map(scene.place);
  scene.on(0.5);
  const went = (name: string) => scene.place(name).distanceTo(before[names.indexOf(name)]);
  /** As near to the paper as this, in hundredths of it. */
  const near = (name: string, paper: number, percent: number) => {
    expect(went(name), name).toBeGreaterThan(paper * (1 - percent / 100));
    expect(went(name), name).toBeLessThan(paper * (1 + percent / 100));
  };
  it('P1 the paper says what it says', () => {
    expect([goes(G), goes(G * (sin(35) - 0.5 * cos(35))), loses((5 / 7) * G * sin(20)), loses(G * (sin(30) - 0.05 * cos(30)))].map((n) => +n.toFixed(3))).toEqual([1.213, 0.199, 0.237, 0.478]);
  });
  it('P2 an apple falls as anything does', () => near('Apple that falls', goes(G), 1));
  // tan 20° is 0.36, and wood holds on to wood by 0.5.
  it('P3 a wooden block stays on a gentle wooden slope', () => expect(went('Block that holds')).toBeLessThan(0.0005));
  it('P4 and slides down a steep one', () => near('Block that slides', goes(G * (sin(35) - 0.5 * cos(35))), 1));
  // Two sevenths of the pull goes into turning it.
  it('P5 an apple rolls down the gentle one', () => near('Apple that rolls', loses((5 / 7) * G * sin(20)), 1));
  // To roll on a slope of 30° it needs 2/7 of tan 30°, or 0.16. Ice gives 0.05.
  it('P6 and slips on ice, where it cannot get hold', () => near('Apple that slips', loses(G * (sin(30) - 0.05 * cos(30))), 1));
});

const [HOUR, DAY] = [3600, 86_400];
const within = (got: number, paper: number, percent: number) => {
  expect(got).toBeGreaterThan(paper * (1 - percent / 100));
  expect(got).toBeLessThan(paper * (1 + percent / 100));
};
/** The scene with some of its words changed. */
const but = (name: string, ...words: [string, string][]) =>
  words.reduce((text, [from, to]) => {
    expect(text).toContain(from);
    return text.replace(from, to);
  }, file(name));

/** All the numbers from here on were worked out before the scenes were run (examples/golden/README.md). */
describe('golden: a cube of ice in the air', () => {
  const lasts = (...words: [string, string][]) => {
    const { mesh, heat, when } = open(but('golden/melting.holo', ...words));
    const half = when(60, 40 * HOUR, () => heat.left(mesh('Ice'))! <= 0.5) / HOUR;
    return [half, half + when(60, 40 * HOUR, () => heat.left(mesh('Ice'))! <= 0.001) / HOUR];
  };
  it.each<[string, number, number, ...[string, string][]]>([
    ['M1 as written', 1.495, 6.521],
    ['M2 twice as wide takes twice as long', 2.989, 13.042, ['[0.04, 0.04, 0.04]', '[0.08, 0.08, 0.08]']],
    ['M3 in a room of 10 degrees', 3.731, 16.278, ['temperature: 20', 'temperature: 10']],
    ['M4 in dry air, which leaves no dew on it', 2.396, 10.454, ['humidity: 50', 'humidity: 0']],
  ])('%s', (_, half, crumb, ...words) => {
    const [itsHalf, itsCrumb] = lasts(...words);
    within(itsHalf, half, 2);
    within(itsCrumb, crumb, 2);
  });
  it('M5 in frost it stays', () => expect(lasts(['temperature: 20', 'temperature: -5'])).toEqual([Infinity, Infinity]));
});

describe('golden: what is wet dries', () => {
  it.each<[string, number, ...[string, string][]]>([
    ['D1 a board of 2 cm goes from a quarter of its weight in water to an eighth', 21.67],
    ['D2 one of 4 cm takes nearly four times as long', 83.04, ['0.02, 0.2]', '0.04, 0.2]']],
  ])('%s', (_, days, ...words) => {
    const { mesh, heat, when } = open(but('golden/drying.holo', ...words));
    const to = (water: number) => when(2 * HOUR, 2000 * DAY, () => heat.wet(mesh('Board'))! * 0.68 <= water) / DAY;
    expect(to(0.25)).toBeLessThan(Infinity);
    within(to(0.125), days, 2);
  });
  it.each<[string, number, number, ...[string, string][]]>([
    ['D3 a film on steel cools it, and is gone', 15.52, 86.3],
    ['D4 in dry air more, and sooner', 10.37, 38.6, ['humidity: 50', 'humidity: 0']],
    ['D5 in damp air less, and later', 18.28, 230.4, ['humidity: 50', 'humidity: 80']],
  ])('%s', (_, coldest, minutes, ...words) => {
    const { mesh, heat, when } = open(but('golden/drying.holo', ...words));
    let least = Infinity;
    const gone = when(10, 10 * HOUR, () => ((least = Math.min(least, heat.of(mesh('Ball'))!)), !heat.wet(mesh('Ball')))) / 60;
    expect(Math.abs(least - coldest)).toBeLessThan(0.1);
    within(gone, minutes, 1);
  });
});

describe('golden: mould on a dry beam', () => {
  const comes = (...words: [string, string][]) => {
    const { root, heat, when } = open(but('golden/mould.holo', ...words));
    return when(DAY / 4, 1000 * DAY, () => heat.sound(root.children[0].children[0])! < 1) / DAY;
  };
  const first = comes();
  it('G1 half of 99 beams have it in 27 days, and two in three within 1.5 times of that', () => {
    const days = Array.from({ length: 99 }, (_, i) => comes(['object "Beam"', `object "Beam ${i + 1}"`])).sort((a, b) => a - b);
    within(days[49], 27.27, 15);
    within(Math.sqrt(days[83] / days[15]), 1.5, 15);
  });
  it('G2 ten degrees warmer, and it is there in half the time', () => within(comes(['temperature: 20', 'temperature: 30']) / first, 0.5, 2));
  it('G3 in air of 85 % it takes 4.12 times as long', () => within(comes(['humidity: 95', 'humidity: 85']) / first, 4.116, 2));
  it('G4 in air of 75 %, or in frost, it never comes', () => {
    expect(comes(['humidity: 95', 'humidity: 75'])).toBe(Infinity);
    expect(comes(['temperature: 20', 'temperature: -1'])).toBe(Infinity);
  });
});

describe('golden: said once with `repeat`', () => {
  const scene = open(file('golden/repeat.holo'));
  const at = (name: string, ...paper: number[]) => scene.place(name).toArray().forEach((n, i) => expect(n).toBeCloseTo(paper[i], 3));
  it('R1 eight posts in a ring, each leaning outwards', () => {
    at('Post 1', 1.5, 0.5, 0);
    at('Post 2', 1.0607, 0.5, -1.0607);
    at('Post 4', -1.0607, 0.5, -1.0607);
    at('Post 7', 0, 0.5, 1.5);
    const top = (name: string) => new Vector3(0, 1, 0).transformDirection(scene.mesh(name).matrixWorld).toArray();
    [0.2418, 0.9397, -0.2418].forEach((n, i) => expect(top('Post 2')[i]).toBeCloseTo(n, 3));
    [0, 0.9397, 0.342].forEach((n, i) => expect(top('Post 7')[i]).toBeCloseTo(n, 3));
  });
  it('R2 a stair that winds once round', () => {
    at('Tread 4', 0, 0.7, -0.5);
    at('Tread 8', -0.433, 1.5, 0.25);
    at('Tread 12', 0.433, 2.3, 0.25);
  });
  it('R3 a grid of three by two', () => at('Pin 2 3', -2, 0.05, -2.5));
  it('R4 and that is all there is', () => {
    const names: string[] = [];
    scene.root.traverse(({ userData }) => void (userData.nodeId && names.push(userData.nodeId.replace(/ .*/, ''))));
    expect(['Slab', 'Post', 'Tread', 'Pin', 'Ball'].map((name) => names.filter((one) => one === name).length)).toEqual([1, 8, 12, 6, 3]);
  });
  it('R5 each ball falls by itself: after half a second the third is still on its way', () => {
    const { on, place } = open(file('golden/repeat.holo'));
    on(0.5);
    within(place('Ball 3').y, 0.3274, 2);
    on(2.5);
    [1, 2, 3].forEach((n) => expect(place(`Ball ${n}`).y).toBeCloseTo(0.04, 2));
  });
});

describe('golden: what `cut` takes out', () => {
  const scene = open(file('golden/cut.holo'));
  const weighs = (name: string) => volumeOf(scene.mesh(name)) * scene.mesh(name).userData.body.density;
  scene.on(3);
  const off = (name: string, paper: number) => expect(Math.abs(scene.place(name).y - paper)).toBeLessThan(0.001);
  it('C1 a ball of 5 cm goes through a hole of 6', () => off('Small ball', 0.025));
  it('C2 a ball of 7 cm stays in it, 1.8 cm over the plate', () => off('Large ball', 0.328));
  it('C3 a marble lies on the floor of a cup', () => off('Marble', 0.02));
  it('C4 what is cut out weighs nothing', () => {
    within(weighs('Plate 1'), 5.836, 1);
    within(weighs('Cup'), 1.227, 2);
  });
  it('C5 ice with a hole lasts 0.6 times as long', () => {
    const half = (name: string) => {
      const { mesh, heat, when } = open(file('golden/cut.holo'));
      return when(60, 40 * HOUR, () => heat.left(mesh(name))! <= 0.5) / HOUR;
    };
    within(half('Ice'), 1.495, 2);
    within(half('Ice with a hole'), 0.897, 2);
  });
});

describe('golden: round things on a hot plate', () => {
  const open4 = (name: string) => open(file('golden/round.holo'), ['Plate', name]);
  it.each<[string, string, number, number, number, number]>([
    ['R1 copper is at 60 degrees, and ends at 76.6', 'Copper ball', 60, 11.38, 76.6, 3],
    ['R2 steel is at 40, and ends at 50.1', 'Steel ball', 40, 25.94, 50.1, 3],
    ['R3 glass is at 30, and ends at 35.1', 'Glass ball', 30, 19.36, 35.1, 9],
    ['R4 a steel cube lies flat and is at 60', 'Steel cube', 60, 1.65, 94.95, 1],
  ])('%s', (_, name, to, minutes, ends, percent) => {
    const { mesh, heat, when } = open4(name);
    const now = () => heat.of(mesh(name))!;
    within(when(0.5, HOUR, () => now() >= to) / 60, minutes, percent);
    when(10, 10 * HOUR, () => false);
    within(now() - 20, ends - 20, Math.min(percent, 5));
  });
});

describe('golden: `temperature`', () => {
  const until = (name: string, so: (now: number) => boolean, ...words: [string, string][]) => {
    const { mesh, heat, when } = open(but('golden/temperature.holo', ...words));
    return when(1, 10 * HOUR, () => so(heat.of(mesh(name))!)) / 60;
  };
  it.each<[string, string, number, (now: number) => boolean, ...[string, string][]]>([
    ['T1 a steel ball of 100 degrees is at 60', 'Hot', 24.97, (now) => now <= 60],
    ['T2 and at 30', 'Hot', 80.14, (now) => now <= 30],
    ['T3 one twice as wide is at 60', 'Hot', 49.93, (now) => now <= 60, ['radius: 0.02', 'radius: 0.04']],
    ['T4 in air of 0 degrees it is at 50', 'Hot', 26.66, (now) => now <= 50, ['temperature: 20 humidity', 'temperature: 0 humidity']],
    ['T5 a ball of -60 is at 0', 'Cold', 65.02, (now) => now >= 0],
  ])('%s', (_, name, minutes, so, ...words) => within(until(name, so, ...words), minutes, 1));
  it('T6 two blocks that touch are half as far apart, and meet in the middle', () => {
    const { mesh, heat, when } = open(file('golden/temperature.holo'));
    const [hot, cold] = [() => heat.of(mesh('Hot block'))!, () => heat.of(mesh('Cold block'))!];
    within(when(1, HOUR, () => hot() - cold() <= 40) / 60, 5.22, 2);
    expect((hot() + cold()) / 2).toBeCloseTo(20, 0);
  });
  it('T8 two of 2 cm are so after 23 seconds', () => {
    const small: [string, string][] = ['-0.05', '0.05'].map((x) => [`scale: [0.1, 0.1, 0.1] position: [${x}, 2`, `scale: [0.02, 0.02, 0.02] position: [${Number(x) / 5}, 2`]);
    const { mesh, heat, when } = open(but('golden/temperature.holo', ...small));
    within(when(0.1, HOUR, () => heat.of(mesh('Hot block'))! - heat.of(mesh('Cold block'))! <= 40), 23.46, 1);
  });
  it('T7 what nothing is said of is as warm as the room, and stays so', () => {
    const { mesh, heat, when } = open(file('golden/temperature.holo'));
    when(60, HOUR, () => false);
    expect(heat.of(mesh('Plain'))).toBeCloseTo(20, 1);
  });
});

describe('golden: `humidity`', () => {
  it.each<[string, number, number]>([
    ['H1 a ball of 2 degrees is at 15 in air of 90 %', 90, 33.62],
    ['H2 in air of 50 %', 50, 53.09],
    ['H3 in air of 30 %, whose dew point is 1.9, it gets no dew', 30, 55.4],
    ['H4 as in dry air', 0, 55.4],
  ])('%s', (_, humidity, minutes) => {
    const { mesh, heat, when } = open(but('golden/humidity.holo', ['humidity: 90', `humidity: ${humidity}`]));
    within(when(1, 10 * HOUR, () => heat.of(mesh('Ball'))! >= 15) / 60, minutes, 1);
  });
});

describe('golden: fruit left alone', () => {
  type Spoiling = { dried: number; glue: number; brown: number; gas: number; near: number };
  const after = (days: number, names: string[], words: [string, string][] = [], row = '') => {
    const { root, mesh, heat, when } = open(but('golden/fruit.holo', ...words), names.length > 1 ? names : undefined);
    // What each has of its own is drawn from its name.
    root.traverse(({ userData }) => void (userData.nodeId &&= row + userData.nodeId));
    for (let i = 0; i < 8; i++) when((days * DAY) / 8, (days * DAY) / 8, () => false);
    // Not all of it can be asked for from outside.
    return names.map((name) => (heat as unknown as { things: Map<Mesh, { rot: Spoiling }> }).things.get(mesh(row + name))!.rot);
  };
  /** The middle one of 396, in four rows with names of their own, for no two are alike. */
  const middle = (kind: string, days: number, what: keyof Spoiling) => {
    const names = Array.from({ length: 99 }, (_, i) => `${kind} ${i + 1}`);
    const all = ['A ', 'B ', 'C ', 'D '].flatMap((row) => after(days, names, [['repeat 3', 'repeat 99']], row).map((one) => one[what]));
    return all.sort((a, b) => a - b)[198];
  };
  it('F1 the middle apple loses 2.2 % of its weight in ten days', () => within(middle('Apple', 10, 'dried'), 0.02246, 5));
  it('F2 the middle strawberry loses 4.1 % in one day', () => within(middle('Strawberry', 1, 'dried'), 0.04146, 5));
  it.each<[string, number, [string, string]]>([
    ['F3 in air of 80 % the same apple loses 0.38 times as much', 0.3846, ['humidity: 50', 'humidity: 80']],
    ['F4 one twice as wide half as much', 0.5034, ['radius: 0.04', 'radius: 0.08']],
    ['F5 and at 5 degrees 0.22 times as much', 0.2246, ['temperature: 20', 'temperature: 5']],
  ])('%s', (_, times, words) => within(after(10, ['Apple 1'], [words])[0].dried / after(10, ['Apple 1'])[0].dried, times, 2));
  it('B1 a cut apple is half as brown as it gets after two hours, and seven eighths after six', () => {
    within(middle('Cut apple', 1 / 12, 'brown'), 0.5, 8);
    within(middle('Cut apple', 1 / 4, 'brown'), 0.875, 5);
  });
  it('B2 ten degrees colder it takes twice as long, and in frost it stays pale', () => {
    const [warm, cold, frost] = [after(1 / 8, ['Cut apple 1']), after(1 / 4, ['Cut apple 1'], [['temperature: 20', 'temperature: 10']]), after(5, ['Cut apple 1'], [['temperature: 20', 'temperature: -5']])];
    within(cold[0].brown, warm[0].brown, 1);
    expect(frost[0].brown).toBe(0);
  });
  it('S1 half the glue of the middle strawberry is cut after nine days, and three quarters after eighteen', () => {
    within(middle('Strawberry', 9, 'glue'), 0.5, 8);
    within(middle('Strawberry', 18, 'glue'), 0.25, 16);
  });
  it('A1 the gas of the middle apple takes hold after nine days', () => {
    expect(middle('Apple', 8, 'gas')).toBeLessThan(1);
    expect(middle('Apple', 10, 'gas')).toBeGreaterThan(1);
  });
  it('A2 and its glue is at 0.6 after 43 days', () => within(middle('Apple', 43.5, 'glue'), 0.6, 4));
  it('A3 beside a ripe apple there is 0.27 millionths of it', () => within(after(120, ['Beside'])[0].near, 0.2684, 2));
});

/** What the language makes of our fruit and wood. Any change to these is to be looked at before it is taken. */
describe('golden: what the scenes are compiled to', () => {
  it.each(['golden/fruit', 'golden/repeat', 'golden/cut', 'golden/temperature', 'golden/humidity', 'golden/round', 'damp/inside', 'golden/slopes', 'golden/melting', 'golden/drying', 'golden/mould', 'fruit/bowl', 'fruit/together', 'fruit/orange', 'fruit/strawberry', 'damp/after-the-flood', 'damp/cellar', 'damp/creeping', 'damp/deathwatch', 'damp/forgotten'])('%s', async (name) => {
    await expect(JSON.stringify(compiled(file(`${name}.holo`)), null, 1) + '\n').toMatchFileSnapshot(`./golden/${name.replace('/', '-')}.json`);
  });
});
