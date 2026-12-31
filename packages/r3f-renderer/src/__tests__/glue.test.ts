/** The glue between a fruit's cells is cut by its own enzymes, and it goes soft (docs/proposals/fruit.md). */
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
const [APPLE, BERRY] = [madeOf('apple'), madeOf('strawberry')];
const fresh = ({ rots }: typeof APPLE): Rotting => ({ ...ownOf('One', rots), waits: rots.waits[0], spreads: rots.spreads[0], skin: rots.skin[0], softens: rots.softens[0], waited: 0, spot: 0, dried: 0, glue: 1 });
/** The glue left in one in the middle of its kind. */
const glue = (made: typeof APPLE, days: number, temperature: number, one = fresh(made), steps = 1, humidity = 90) => {
  for (let i = 0; i < steps; i++) rotOn(one, made.rots, (days * DAY) / steps, temperature, { temperature, humidity }, 3 / (0.015 * made.density));
  return one.glue;
};

describe('how firm it still is, against what was seen in the cold. No number was set by these', () => {
  // PMC13717806, PMC13115376, and the red and the white one of PMC10487069.
  const seen: [number, number, number][] = [[4, 10, 0.845], [4, 8, 0.756], [1, 9, 0.724], [1, 9, 0.956]];
  it('strawberries', () => {
    for (const [degrees, days, firm] of seen) expect(Math.abs(glue(BERRY, days, degrees) - firm), `${degrees} °C, ${days} days`).toBeLessThan(0.15);
    const off = seen.map(([degrees, days, firm]) => glue(BERRY, days, degrees) - firm).reduce((a, b) => a + b) / seen.length;
    expect(Math.abs(off)).toBeLessThan(0.03);
  });
  it('apples: 112 days at 4 °C left three kinds 68, 84 and 94 % of it (PMC11121378), and most apples are between', () => {
    const { rots } = APPLE;
    const all = Array.from({ length: 200 }, (_, i) => glue(APPLE, 112, 4, { ...fresh(APPLE), softens: ownOf(`Apple ${i}`, rots).softens })).sort();
    expect(all[20]).toBeLessThan(0.684);
    expect(all[195]).toBeGreaterThan(0.842);
  });
});

describe.each([['apple', APPLE], ['strawberry', BERRY]])('%s', (_, made) => {
  const half = made.rots.softens[0] / DAY;
  it('half of it is cut in its time at 20 °C, and it goes twice as fast for each 10 °C', () => {
    expect(glue(made, half, 20, undefined, 1, 100)).toBeCloseTo(0.5, 9);
    expect(glue(made, half / 2, 30, undefined, 1, 100)).toBeCloseTo(0.5, 9);
    expect(glue(made, half * 2, 10, undefined, 1, 100)).toBeCloseTo(0.5, 9);
    expect(glue(made, half / 4, 60, undefined, 1, 100)).toBeCloseTo(0.5, 9);
  });
  it('one long step comes to the same as many', () => {
    expect(glue(made, half, 25, undefined, 1000)).toBeCloseTo(glue(made, half, 25), 9);
  });
  it('not when it is frozen, and no more once it is too dry', () => {
    expect(glue(made, 1000, -5)).toBe(1);
    const dry = { ...fresh(made), dried: made.rots.water * 0.98 };
    expect(glue(made, 1000, 20, dry, 1, 50)).toBe(1);
  });
  it('no two are alike, and what else each has of its own is as it was', () => {
    const [a, b] = [ownOf('A', made.rots), ownOf('B', made.rots)];
    expect(a.softens).not.toBe(b.softens);
    expect({ ...ownOf('A', { ...made.rots, softens: [1, 3] }), softens: 0 }).toEqual({ ...a, softens: 0 });
  });
});

describe('in a scene', () => {
  function after(seconds: number, more: object = {}) {
    const mesh = new Mesh(new SphereGeometry(0.015), new MeshPhysicalMaterial({ color: '#cc1122' }));
    mesh.userData = { nodeId: 'Berry', warmth: warmthOf({ madeOf: BERRY, ...more }) };
    const [root, heat, air] = [new Scene().add(mesh), new Heat(), { temperature: 20, clock: 100_000, asked: true } as Air];
    for (let i = 0; i < seconds * 10; i++) heat.update(root, 0.1, air);
    return { mesh, heat, soft: () => {
      const made = { uniforms: {} as Record<string, { value: number }>, vertexShader: '', fragmentShader: '' };
      mesh.material.onBeforeCompile(made as never, undefined as never);
      return made.uniforms.rotSoft?.value ?? 0;
    } };
  }
  it('where it is rotten it is soft as well', () => {
    const { mesh, heat } = after(6, { cut: [{ position: [0, 0, 0.015] }] });
    const [firm, sound] = [heat.firm(mesh)!, heat.sound(mesh)!];
    expect(sound).toBeLessThan(0.95);
    expect(firm).toBeGreaterThan(0);
    expect(firm / sound).toBeCloseTo(0.5 ** ((6 * 100_000) / ownOf('Berry', BERRY.rots).softens), 2);
  });
  it('a fresh one holds its shape, and one with little glue left sags though none of it is rotten', () => {
    const { mesh, heat, soft } = after(0.1);
    expect(heat.firm(mesh)).toBeGreaterThan(0.97);
    expect(soft()).toBe(0);
    const made = { ...BERRY, rots: { ...BERRY.rots, waits: [1e12, 1], softens: [DAY, 1] } };
    const slack = after(2, { madeOf: made });
    expect(slack.heat.sound(slack.mesh)).toBe(1);
    expect(slack.heat.firm(slack.mesh)).toBeLessThan(0.3);
    expect(slack.soft()).toBeCloseTo(0.6 * (1 - 2 * slack.heat.firm(slack.mesh)!), 9);
  });
});
