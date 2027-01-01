/** An apple makes a gas that ripens it: it waits, and then goes soft all at once (docs/proposals/fruit.md). */
import { describe, expect, it } from 'vitest';
import { Mesh, MeshPhysicalMaterial, Scene, SphereGeometry } from 'three';
import { parseHolo, SceneIRCompiler } from '@holoscript/core/compiler/scene-ir';
import { Heat, warmthOf, type Air } from '../utils/heat';
import { ownOf, rotOn, type Rots, type Rotting } from '../utils/rot';

const DAY = 86_400;
interface Node { id?: string; props: Record<string, unknown>; children?: Node[] }
function madeOf(name: string): { rots: Rots; density: number } {
  const all = (node: Node): Node[] => [node, ...(node.children ?? []).flatMap(all)];
  const { ast } = parseHolo(`composition "S" { object "It" { geometry: "sphere" material: "${name}" } }`);
  return all(new SceneIRCompiler().compileComposition(ast!) as unknown as Node).find(({ id }) => id === 'It')!.props.madeOf as never;
}
const APPLE = madeOf('apple');
const { rots } = APPLE;
/** One in the middle of its kind, just picked. */
const picked = (more: Partial<Rotting> = {}): Rotting => ({ ...ownOf('One', rots), softens: rots.softens![0], starts: rots.gas!.starts[0], waited: 0, spot: 0, dried: 0, glue: 1, ...more });
const keep = (one: Rotting, days: number, temperature: number, steps = 1, humidity = 90) => {
  for (let i = 0; i < steps; i++) rotOn(one, rots, (days * DAY) / steps, temperature, { temperature, humidity }, 3 / (0.04 * APPLE.density));
  return one;
};

describe('how firm it still is', () => {
  // Gala lost 4.4 of about 8.5 (PMC3095317); 11.87 to 7.68 newtons (PMC8365379); three kinds in the cold (PMC11121378).
  it.each([[60, 24, 0.48, 0.05], [30, 24, 0.65, 0.08], [112, 4, 0.76, 0.08]])('after %i days at %i °C, as was seen. These set its numbers', (days, degrees, seen, off) => {
    expect(Math.abs(keep(picked(), days, degrees).glue - seen)).toBeLessThan(off);
  });
  it('three months in a cold store left 79 % (told in PMC8365379), which set nothing', () => {
    for (const degrees of [1, 2, 3]) expect(Math.abs(keep(picked(), 90, degrees).glue - 0.79), `${degrees} °C`).toBeLessThan(0.05);
  });
  it('without its gas 60 days at 24 °C hardly matter: 1.2 of about 8.5 was lost', () => {
    const { glue } = keep(picked({ starts: 1e6 * DAY }), 60, 24);
    expect(glue).toBeGreaterThan(0.82);
    expect(glue).toBeLessThan(0.92);
  });
});

describe('the gas', () => {
  it('is most on about day 26 at 24 °C, and has taken hold long before', () => {
    expect(keep(picked(), 26, 24).gas).toBeGreaterThan(180);
    expect(keep(picked(), 9, 20).gas).toBeCloseTo(1, 1);
    expect(keep(picked(), 4, 20).gas).toBeLessThan(0.3);
    expect(keep(picked(), 1000, 20).gas).toBeCloseTo(200, 6);
  });
  it('makes it wait, and then go: hardly a hundredth in four days, and five times as fast later', () => {
    const early = 1 - keep(picked(), 4, 20).glue;
    const late = keep(picked(), 14, 20).glue - keep(picked(), 18, 20).glue;
    expect(early).toBeLessThan(0.025);
    expect(late).toBeGreaterThan(4 * early);
  });
  it('has built up in a cold store, so that a warm room then softens it sooner than a fresh one', () => {
    const cold = keep(picked(), 60, 1);
    const before = cold.glue;
    expect(before).toBeGreaterThan(0.85);
    expect(before - keep(cold, 6, 20).glue).toBeGreaterThan(3 * (1 - keep(picked(), 6, 20).glue));
  });
  it('one long step comes to the same as many', () => {
    const [one, many] = [keep(picked(), 40, 15), keep(picked(), 40, 15, 2000)];
    expect(many.glue).toBeCloseTo(one.glue, 9);
    expect(many.gas).toBeCloseTo(one.gas!, 6);
  });
  it('is not made when it is frozen, nor when it is too dry', () => {
    expect(keep(picked(), 1000, -5)).toMatchObject({ gas: 0.05, glue: 1 });
    expect(keep(picked({ dried: rots.water * 0.98 }), 1000, 20, 1, 50)).toMatchObject({ gas: 0.05, glue: 1 });
  });
  it('however long it lies, its enzymes leave some glue, and give back none that was gone', () => {
    expect(keep(picked(), 5000, 20).glue).toBeCloseTo(0.45, 6);
    expect(keep(picked({ glue: 0.3 }), 50, 20).glue).toBe(0.3);
  });
  it('is none in a strawberry', () => {
    expect(ownOf('One', madeOf('strawberry').rots)).not.toHaveProperty('gas');
  });
  it('starts in each at its own time, and leaves what else each has as it was', () => {
    const [a, b] = [ownOf('A', rots), ownOf('B', rots)];
    expect(a.starts).not.toBe(b.starts);
    const { starts, gas, ...rest } = a;
    expect(ownOf('A', { ...rots, gas: undefined })).toEqual(rest);
    expect([starts! > 0, gas]).toEqual([true, 0.05]);
  });
});

it('in a scene, an apple waits and then goes', () => {
  const mesh = new Mesh(new SphereGeometry(0.04), new MeshPhysicalMaterial());
  mesh.userData = { nodeId: 'Apple', warmth: warmthOf({ madeOf: { ...APPLE, rots: { ...rots, waits: [1e12, 1] } } }) };
  const [root, heat, air] = [new Scene().add(mesh), new Heat(), { temperature: 20, clock: 100_000, asked: true } as Air];
  const at = (seconds: number) => { for (let i = 0; i < seconds * 10; i++) heat.update(root, 0.1, air); return heat.firm(mesh)!; };
  const { starts, softens } = ownOf('Apple', rots);
  const [early, late] = [at(3), at(27)];
  const one = keep(picked({ starts, softens }), (30 * 100_000) / DAY, 20, 1, 100);
  expect(early).toBeGreaterThan(0.95);
  expect(late).toBeLessThan(0.75);
  expect(late).toBeCloseTo(one.glue, 2);
});
