/** A strawberry goes by the apple's rules with numbers of its own. What was seen of real ones is held against it here. */
import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, Scene, SphereGeometry } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { bodyOf } from '../utils/sceneBodies';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { ownOf, rotOn, spreadAt, waitsAt, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
const RADIUS = 0.015;
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function propsOf(material: string, radius: number): Record<string, unknown> {
  const read = parseHolo(`composition "S" { object "It" { geometry: "sphere" radius: ${radius} material: "${material}" } }`);
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  return all(new SceneIRCompiler().compileComposition(read.ast!) as unknown as Node).find(({ id }) => id === 'It')!.props;
}
function fruit(name: string, material = 'strawberry', radius = RADIUS, x = 0): Mesh {
  const props = propsOf(material, radius);
  const mesh = new Mesh(new SphereGeometry(0.5, 32, 16), new MeshPhysicalMaterial({ color: '#cc1122' }));
  mesh.userData = { nodeId: name, body: bodyOf(props), warmth: warmthOf(props) };
  mesh.scale.setScalar(2 * radius);
  mesh.position.x = x;
  return mesh;
}
const MADE = propsOf('strawberry', RADIUS).madeOf as { rots: Rots; density: number };
const { rots } = MADE;
const AIR: Air = { temperature: 20, clock: 100_000, humidity: 50, asked: true };
const many = Array.from({ length: 1000 }, (_, i) => ownOf(`Berry ${i}`, rots));
const badAfter = (days: number, degrees: number) => many.filter((one) => waitsAt(degrees, rots, one) * days * DAY > 1).length / 1000;
const SKIN = 3 / (RADIUS * MADE.density);

describe('how long they keep', () => {
  // Four stores were used to set two numbers, so this shows only that they fit, and how badly. It is no proof.
  it.each([
    [25, 2, 0.1], [25, 4, 0.8], [25, 6, 1], [6, 4, 0.15], [6, 8, 0.45], [6, 12, 1], // PMC9002491
    [4, 5, 0], [4, 10, 0.455], // PMC13717806
    [6, 5, 0], [6, 10, 0.3], // PMC6723068
  ])('at %i °C after %i days about %f of them are bad', (degrees, days, bad) => {
    expect(Math.abs(badAfter(days, degrees) - bad)).toBeLessThan(0.35);
  });
  it('one store kept them about twice as long, and they are not that far off', () => {
    // 58 in 100 at 20 °C on day 8 (PMC13382588). Here that is so on day 4.
    expect(badAfter(8, 20)).toBeGreaterThan(0.9);
    expect(badAfter(4, 20)).toBeGreaterThan(0.45);
    expect(badAfter(4, 20)).toBeLessThan(0.65);
  });
});

it('a spot spreads as was measured on strawberries', () => {
  const wide = (wound: number, degrees: number, days: number) => wound + 2 * days * DAY * rots.spreads[0] * spreadAt(degrees, rots.between) * 1000;
  expect(Math.abs(wide(3, 20, 6) / 26.1 - 1)).toBeLessThan(0.15); // PMC10573041
  expect(Math.abs(wide(4, 16, 8) / 20.4 - 1)).toBeLessThan(0.15); // PMC6200042
});

it('one that lies open loses as much weight as was seen. No number was set by this', () => {
  const lost = (days: number) => {
    const one: Rotting = { ...ownOf('Berry', rots), skin: rots.skin[0], waited: 0, spot: 0, dried: 0, glue: 1 };
    rotOn(one, rots, days * DAY, 20, { temperature: 20, humidity: 90 }, SKIN);
    return one.dried;
  };
  // 2.5 to 3 % in 2.5 to 3 days at 20 °C and 85 to 95 %, unpacked (as PMC8909511 has it from another).
  expect(lost(2.75) / 0.0275).toBeGreaterThan(1 / rots.skin[1]);
  expect(lost(2.75) / 0.0275).toBeLessThan(rots.skin[1]);
});

it('all of them get grey mould, and an apple still gets what it got', () => {
  expect(new Set(many.map(({ mould }) => mould))).toEqual(new Set([2]));
  const apples = Array.from({ length: 1000 }, (_, i) => ownOf(`Apple ${i}`, (propsOf('apple', 0.04).madeOf as { rots: Rots }).rots).mould);
  for (const [kind, share] of [[0, 0.63], [1, 0.28], [2, 0.09]]) expect(apples.filter((n) => n === kind).length / 1000).toBeCloseTo(share, 1);
});

it('in one bowl the strawberries are bad and dry in a week or two, and the apples nearly as they were', () => {
  const [berries, apples] = [
    Array.from({ length: 10 }, (_, i) => fruit(`Berry ${i}`, 'strawberry', RADIUS, i * 0.1)),
    Array.from({ length: 10 }, (_, i) => fruit(`Apple ${i}`, 'apple', 0.04, 2 + i * 0.1)),
  ];
  const [root, heat] = [new Scene().add(...berries, ...apples), new Heat()];
  for (let done = 0; done < 12 * DAY; done += 10_000) heat.update(root, 0.1, AIR);
  expect(berries.filter((one) => heat.sound(one)! < 1).length).toBeGreaterThanOrEqual(9);
  expect(apples.filter((one) => heat.sound(one)! < 1).length).toBeLessThanOrEqual(1);
  const mean = (all: Mesh[]) => all.reduce((sum, one) => sum + 1 - heat.left(one)!, 0) / all.length;
  expect(mean(berries)).toBeGreaterThan(8 * mean(apples));
});
