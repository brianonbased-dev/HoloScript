/**
 * Golden examples for things you can touch: small scenes whose answers were worked out on paper first
 * (examples/golden/README.md). They are read from the file, compiled and let go, as Studio does.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, MathUtils, Mesh, Scene, SphereGeometry, Vector3 } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { Falling } from '../utils/falling';
import { airOf, Heat, warmthOf } from '../utils/heat';
import { bodyOf } from '../utils/sceneBodies';

type Three = [number, number, number];
interface Node { id?: string; props: Record<string, any>; children?: Node[] }
const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
const file = (name: string) => readFileSync(fileURLToPath(new URL(`../../../../examples/${name}`, import.meta.url)), 'utf8');
function compiled(text: string): Node {
  const { ast, errors } = parseHolo(text);
  expect(errors ?? []).toEqual([]);
  return new SceneIRCompiler().compileComposition(ast!) as unknown as Node;
}

/** The scene, drawn and let go. */
function open(text: string) {
  const root = new Scene();
  const nodes = all(compiled(text));
  for (const { id, props } of nodes) {
    if (!['box', 'cube', 'sphere'].includes(props.hsType)) continue;
    const ball = props.hsType === 'sphere';
    const mesh = new Mesh(ball ? new SphereGeometry(...(props.args as Three)) : new BoxGeometry(1, 1, 1));
    if (!ball) mesh.scale.set(...(props.scale as Three));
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

/** What the language makes of our fruit and wood. Any change to these is to be looked at before it is taken. */
describe('golden: what the scenes are compiled to', () => {
  it.each(['golden/slopes', 'golden/melting', 'golden/drying', 'golden/mould', 'fruit/bowl', 'fruit/together', 'fruit/orange', 'fruit/strawberry', 'damp/after-the-flood', 'damp/cellar', 'damp/creeping', 'damp/deathwatch', 'damp/forgotten'])('%s', async (name) => {
    await expect(JSON.stringify(compiled(file(`${name}.holo`)), null, 1) + '\n').toMatchFileSnapshot(`./golden/${name.replace('/', '-')}.json`);
  });
});
